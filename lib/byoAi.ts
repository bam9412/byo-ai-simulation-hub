// Optional Bring-Your-Own-AI providers. Disabled by default (Offline / No-AI Mode).
// The browser stores the user's settings locally and sends them with each Talk request;
// the server only uses them for that request and never stores or logs keys.
import type { TalkSlug, TalkTurn } from "./talk";

export const BYO_PROVIDERS = ["ollama", "openai", "gemini", "groq", "anthropic"] as const;
export type ByoProvider = (typeof BYO_PROVIDERS)[number];
export type ByoConfig = { enabled: boolean; provider: ByoProvider; baseUrl?: string; model?: string; apiKey?: string };

const DEFAULT_MODEL: Record<ByoProvider, string> = {
  ollama: "llama3.2",
  openai: "gpt-4o-mini",
  gemini: "gemini-2.5-flash",
  groq: "llama-3.1-8b-instant",
  anthropic: "claude-3-5-haiku-latest",
};

export function parseByoConfig(input: unknown): ByoConfig | null {
  if (!input || typeof input !== "object" || Array.isArray(input)) return null;
  const o = input as Record<string, unknown>;
  if (o.enabled !== true) return null;
  const provider = String(o.provider || "") as ByoProvider;
  if (!(BYO_PROVIDERS as readonly string[]).includes(provider)) return null;
  const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
  const baseUrl = str(o.baseUrl, 300);
  if (baseUrl && !/^https?:\/\/[^\s]+$/i.test(baseUrl)) return null;
  const model = str(o.model, 120);
  if (model && !/^[A-Za-z0-9._:\/-]+$/.test(model)) return null;
  const apiKey = str(o.apiKey, 400);
  if (provider !== "ollama" && !apiKey) return null;
  return { enabled: true, provider, baseUrl, model, apiKey };
}

/** Server-side default from env (optional). Used when the browser has not enabled its own provider. */
export function envByoConfig(env: Record<string, string | undefined> = process.env): ByoConfig | null {
  const ollama = (env.OLLAMA_URL || "").trim();
  const provider = (env.BYO_AI_PROVIDER || (ollama ? "ollama" : "")).trim() as ByoProvider;
  if (!(BYO_PROVIDERS as readonly string[]).includes(provider)) return null;
  const apiKey = (env.BYO_AI_API_KEY || "").trim();
  if (provider !== "ollama" && !apiKey) return null;
  return { enabled: true, provider, baseUrl: (env.BYO_AI_BASE_URL || ollama).trim(), model: (env.BYO_AI_MODEL || env.OLLAMA_MODEL || "").trim(), apiKey };
}

type Msg = { role: "system" | "user" | "assistant"; content: string };

function clean(text: string | undefined): string | null {
  if (!text) return null;
  let t = text.trim().replace(/^<think>[\s\S]*?<\/think>/i, "").trim();
  if (t.startsWith("{")) {
    try { const o = JSON.parse(t) as { reply?: unknown }; if (typeof o.reply === "string") t = o.reply; } catch {}
  }
  t = t.replace(/\*[^*]*\*/g, "").replace(/\s+/g, " ").trim().slice(0, 320);
  return t || null;
}

export async function byoReply(cfg: ByoConfig, system: string, message: string, history: TalkTurn[]): Promise<string | null> {
  const model = cfg.model || DEFAULT_MODEL[cfg.provider];
  const msgs: Msg[] = [
    { role: "system", content: system },
    ...history.map((t) => ({ role: t.role === "user" ? "user" as const : "assistant" as const, content: t.text })),
    { role: "user", content: message },
  ];
  const signal = AbortSignal.timeout(45000);
  const chat = msgs.filter((m) => m.role !== "system");
  try {
    if (cfg.provider === "ollama") {
      const base = (cfg.baseUrl || "http://127.0.0.1:11434").replace(/\/+$/, "");
      const res = await fetch(base + "/api/chat", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ model, messages: msgs, stream: false, think: false }), signal, cache: "no-store" });
      if (!res.ok) return null;
      const data = (await res.json()) as { message?: { content?: string } };
      return clean(data.message?.content);
    }
    if (cfg.provider === "openai" || cfg.provider === "groq") {
      const base = (cfg.baseUrl || (cfg.provider === "openai" ? "https://api.openai.com/v1" : "https://api.groq.com/openai/v1")).replace(/\/+$/, "");
      const res = await fetch(base + "/chat/completions", { method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + cfg.apiKey }, body: JSON.stringify({ model, messages: msgs, max_tokens: 200, temperature: 0.85 }), signal, cache: "no-store" });
      if (!res.ok) return null;
      const data = (await res.json()) as { choices?: { message?: { content?: string } }[] };
      return clean(data.choices?.[0]?.message?.content);
    }
    if (cfg.provider === "anthropic") {
      const base = (cfg.baseUrl || "https://api.anthropic.com").replace(/\/+$/, "");
      const res = await fetch(base + "/v1/messages", { method: "POST", headers: { "Content-Type": "application/json", "x-api-key": cfg.apiKey || "", "anthropic-version": "2023-06-01" }, body: JSON.stringify({ model, max_tokens: 200, system, messages: chat }), signal, cache: "no-store" });
      if (!res.ok) return null;
      const data = (await res.json()) as { content?: { text?: string }[] };
      return clean(data.content?.map((c) => c.text || "").join(" "));
    }
    if (cfg.provider === "gemini") {
      const base = (cfg.baseUrl || "https://generativelanguage.googleapis.com").replace(/\/+$/, "");
      const res = await fetch(base + "/v1beta/models/" + encodeURIComponent(model) + ":generateContent", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": cfg.apiKey || "" },
        body: JSON.stringify({ systemInstruction: { parts: [{ text: system }] }, contents: chat.map((m) => ({ role: m.role === "assistant" ? "model" : "user", parts: [{ text: m.content }] })), generationConfig: { maxOutputTokens: 200, temperature: 0.85 } }),
        signal,
        cache: "no-store",
      });
      if (!res.ok) return null;
      const data = (await res.json()) as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
      return clean(data.candidates?.[0]?.content?.parts?.map((p) => p.text || "").join(" "));
    }
  } catch {
    return null;
  }
  return null;
}

export function crewSystemPrompt(persona: string, context: string): string {
  return [persona, "You are a crew member at Outpost Hub, a friendly sci-fi outpost in a desert canyon with an orbital station.", "Reply in character, casually, like spoken conversation. Keep it short: 1 or 2 sentences, under 35 words. No stage directions, emoji, lists, or asterisks.", context ? "Context: " + context : ""].filter(Boolean).join("\n");
}
