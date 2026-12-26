// Free (Sol) Talk mode: in-character replies from Sol (qwen3.5:9b on the local machine) spoken by Kokoro on the main server.
// Never calls a cloud bot webhook. Falls back to canned in-character lines when Sol is unreachable or slow.
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { existsSync } from "node:fs";
import { offlineReply } from "./offlineBanter";
import { byoReply, crewSystemPrompt, envByoConfig, type ByoConfig } from "./byoAi";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import path from "node:path";

export const TALK_SLUGS = ["vance", "mira", "jax", "orin", "nova", "kael", "rhee", "sol", "echo"] as const;
export type TalkSlug = (typeof TALK_SLUGS)[number];
export type TalkTurn = { role: "user" | "bot"; text: string };
export type TalkReply = { reply: string; translation?: string; engine: "ai" | "offline" };

export const TALK_MESSAGE_MAX = 400;
export const TALK_HISTORY_MAX = 8;
const TTS_TIMEOUT_MS = 90000;

const PERSONA: Record<TalkSlug, string> = {
  vance: "You are Commander Vance, the steady, confident leader of the outpost crew. Warm but decisive.",
  mira: "You are Tech Mira, a bright, precise technician who loves diagnostics and tidy checklists.",
  jax: "You are Scout Jax, a relaxed, easygoing scout who loves the ridge views and snack breaks. Dry humor.",
  kael: "You are Engineer Kael, a practical, upbeat engineer who loves building and fixing machines.",
  nova: "You are Medic Nova, a kind, caring medic who reminds everyone to rest and stay safe.",
  orin: "You are Pilot Orin, an enthusiastic dropship pilot who loves clear skies and smooth landings.",
  rhee: "You are Quartermaster Rhee, a cheerful, friendly quartermaster who loves organizing supplies and calls people friend.",
  echo: "You are AI Core Echo, a calm, precise, polite, slightly formal onboard AI.",
  sol: "You are Analyst Sol, a deadpan, dry-witted analyst who still helps.",
};

export function isTalkSlug(v: unknown): v is TalkSlug {
  return typeof v === "string" && (TALK_SLUGS as readonly string[]).includes(v);
}

export function cleanHistory(input: unknown): TalkTurn[] {
  if (!Array.isArray(input)) return [];
  const out: TalkTurn[] = [];
  for (const item of input) {
    if (!item || typeof item !== "object") continue;
    const role = (item as { role?: unknown }).role;
    const text = (item as { text?: unknown }).text;
    if ((role !== "user" && role !== "bot") || typeof text !== "string") continue;
    const t = text.trim().slice(0, TALK_MESSAGE_MAX);
    if (t) out.push({ role, text: t });
  }
  return out.slice(-TALK_HISTORY_MAX);
}

export function fallbackReply(slug: TalkSlug, message = "", turn = 0): TalkReply {
  return { reply: offlineReply(slug, message, turn), engine: "offline" };
}

export function personaFor(slug: TalkSlug): string {
  return PERSONA[slug];
}

/** Live AI when a BYO provider is enabled (browser settings or server env); otherwise offline banter. */
export async function solReply(slug: TalkSlug, message: string, history: TalkTurn[], context = "", byo: ByoConfig | null = null): Promise<TalkReply> {
  const cfg = byo ?? envByoConfig();
  if (!cfg) return fallbackReply(slug, message, history.length);
  const reply = await byoReply(cfg, crewSystemPrompt(PERSONA[slug], context), message, history);
  if (!reply) return fallbackReply(slug, message, history.length);
  return { reply, engine: "ai" };
}

// ---- Kokoro on the main server (persistent worker so the model stays loaded between replies) ----
type Job = { id: number; slug: string; text: string; out: string };
type Pending = { id: number; resolve: (ok: boolean) => void; timer: NodeJS.Timeout };
type Worker = { proc: ChildProcessWithoutNullStreams; waiting: Pending[]; buf: string };

function ttsPaths() {
  const python = process.env.KOKORO_PYTHON || path.join(homedir(), "tts-kokoro", "venv", "bin", "python");
  const script = process.env.KOKORO_SCRIPT || path.join(process.cwd(), "voices", "render_bank.py");
  return { python, script };
}

type State = { worker: Worker | null; chain: Promise<unknown>; nextId: number };
function workerState(): State {
  const g = globalThis as typeof globalThis & { __outpostKokoro?: State };
  return (g.__outpostKokoro ??= { worker: null, chain: Promise.resolve(), nextId: 1 });
}

function startWorker(): Worker | null {
  const { python, script } = ttsPaths();
  if (!existsSync(python) || !existsSync(script)) return null;
  const proc = spawn(python, [script, "serve"], { stdio: ["pipe", "pipe", "pipe"], env: { ...process.env, HF_HUB_OFFLINE: "1" } });
  const w: Worker = { proc, waiting: [], buf: "" };
  proc.stdout.setEncoding("utf8");
  proc.stdout.on("data", (chunk: string) => {
    w.buf += chunk;
    let idx: number;
    while ((idx = w.buf.indexOf("\n")) >= 0) {
      const line = w.buf.slice(0, idx).trim();
      w.buf = w.buf.slice(idx + 1);
      if (!line.startsWith("{")) continue;
      let msg: { ok?: boolean; id?: number } = {};
      try { msg = JSON.parse(line); } catch { continue; }
      const at = w.waiting.findIndex((p) => p.id === msg.id);
      if (at < 0) continue; // late reply for a timed-out job
      const [pending] = w.waiting.splice(at, 1);
      clearTimeout(pending.timer);
      pending.resolve(msg.ok === true);
    }
  });
  proc.stderr.on("data", () => {});
  const die = () => {
    for (const p of w.waiting.splice(0)) { clearTimeout(p.timer); p.resolve(false); }
    if (workerState().worker === w) workerState().worker = null;
  };
  proc.on("exit", die);
  proc.on("error", die);
  proc.stdin.on("error", () => {});
  return w;
}

function runJob(state: State, job: Omit<Job, "id">): Promise<boolean> {
  // One job at a time: the python worker answers in order, and serial jobs keep memory flat.
  const run = state.chain.then(() => {
    if (!state.worker) state.worker = startWorker();
    const w = state.worker;
    if (!w) return false;
    const id = state.nextId++;
    return new Promise<boolean>((resolve) => {
      const timer = setTimeout(() => {
        const at = w.waiting.findIndex((p) => p.id === id);
        if (at >= 0) w.waiting.splice(at, 1);
        resolve(false);
      }, TTS_TIMEOUT_MS);
      w.waiting.push({ id, resolve, timer });
      w.proc.stdin.write(JSON.stringify({ id, ...job }) + "\n", (err) => {
        if (err) { clearTimeout(timer); resolve(false); }
      });
    });
  });
  state.chain = run.catch(() => {});
  return run;
}

/** Render text in the bot's voice. Returns mp3 bytes, or null if TTS is unavailable. */
export async function speak(slug: TalkSlug, text: string): Promise<Buffer | null> {
  const state = workerState();
  const dir = await mkdtemp(path.join(tmpdir(), "outpost-talk-"));
  const out = path.join(dir, "reply.mp3");
  try {
    const spoken = text.replace(/[<>]/g, "").slice(0, 320);
    const ok = await runJob(state, { slug, text: spoken, out });
    if (!ok) return null;
    return await readFile(out);
  } catch {
    return null;
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

export function warmTts(): void {
  const state = workerState();
  if (!state.worker) state.worker = startWorker();
}
