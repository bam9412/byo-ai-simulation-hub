import { COOKIE, notFound404, validToken } from "../../../../../lib/auth";
import { secretRoomConfigured } from "../../../../../lib/canyonHub/hubToggle";
import { SECRET_COOKIE, allowedSecretModels, secretOllamaUrl, validUnlockToken } from "../../../../../lib/canyonHub/secretPin";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// Server-side proxy from the secret room to Sol's local Ollama on the local machine.
// The browser never talks to Ollama directly, and only allowlisted local models may be used.
// Replies are streamed back and are NOT stored in the board database, so they never sync to the backup.

function cookieValue(req: Request, name: string): string | undefined {
  return req.headers
    .get("cookie")
    ?.split(";")
    .map((p) => p.trim())
    .find((p) => p.startsWith(name + "="))
    ?.slice(name.length + 1);
}

type ChatMessage = { role: "user" | "assistant" | "system"; content: string };

function cleanMessages(input: unknown): ChatMessage[] | null {
  if (!Array.isArray(input) || input.length === 0 || input.length > 40) return null;
  const out: ChatMessage[] = [];
  for (const m of input) {
    const role = m?.role;
    const content = m?.content;
    if ((role !== "user" && role !== "assistant" && role !== "system") || typeof content !== "string") return null;
    if (content.length > 8000) return null;
    out.push({ role, content });
  }
  return out;
}

export async function POST(req: Request) {
  if (!secretRoomConfigured() || !validToken(cookieValue(req, COOKIE))) return notFound404();
  if (!validUnlockToken(cookieValue(req, SECRET_COOKIE))) return notFound404();

  let body: { model?: unknown; messages?: unknown };
  try {
    body = await req.json();
  } catch {
    return Response.json({ ok: false, error: "Expected JSON" }, { status: 400 });
  }
  const models = allowedSecretModels();
  const model = typeof body.model === "string" && body.model ? body.model : models[0];
  if (!models.includes(model)) return Response.json({ ok: false, error: "Model not allowed in the secret room" }, { status: 400 });
  const messages = cleanMessages(body.messages);
  if (!messages) return Response.json({ ok: false, error: "Send 1 to 40 messages" }, { status: 400 });

  try {
    const upstream = await fetch(`${secretOllamaUrl()}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model, messages, stream: false }),
      signal: AbortSignal.timeout(120_000),
    });
    if (!upstream.ok) return Response.json({ ok: false, error: "Sol's local model is not available" }, { status: 502 });
    const data = await upstream.json();
    const text = typeof data?.message?.content === "string" ? data.message.content : "";
    return Response.json({ ok: true, model, text }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return Response.json({ ok: false, error: "Sol's local model is not reachable (local machine off or Ollama down)" }, { status: 503 });
  }
}
