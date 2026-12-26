import { isAuthed, notFound404 } from "../../../../lib/auth";
import { ROSTER, rosterById } from "../../../../lib/roster";
import { parseByoConfig } from "../../../../lib/byoAi";
import { solReply, cleanHistory, isTalkSlug, speak, TALK_MESSAGE_MAX, warmTts, type TalkSlug } from "../../../../lib/talk";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 120;

const headers = { "Cache-Control": "no-store, max-age=0" };
const response = (body: unknown, status = 200) => Response.json(body, { status, headers });

function slugFor(botId: unknown): TalkSlug | null {
  if (typeof botId !== "string" || !botId) return null;
  if (isTalkSlug(botId)) return botId;
  const spot = rosterById(botId);
  return spot && isTalkSlug(spot.slug) ? spot.slug : null;
}

// Free (Sol) Talk mode. Cookie-protected. Never calls a cloud bot webhook.
export async function POST(req: Request) {
  if (!(await isAuthed())) return notFound404();
  let raw = "";
  try { raw = await req.text(); } catch { return response({ ok: false, error: "Invalid body" }, 400); }
  if (new TextEncoder().encode(raw).byteLength > 16 * 1024) return response({ ok: false, error: "Body too large" }, 400);
  let body: Record<string, unknown>;
  try { body = JSON.parse(raw); } catch { return response({ ok: false, error: "Invalid JSON" }, 400); }
  if (!body || typeof body !== "object" || Array.isArray(body)) return response({ ok: false, error: "Invalid body" }, 400);
  const slug = slugFor(body.botId ?? body.slug);
  if (!slug) return response({ ok: false, error: "Unknown bot" }, 400);
  const message = typeof body.message === "string" ? body.message.trim() : "";
  if (!message) return response({ ok: false, error: "Message is empty" }, 400);
  if (message.length > TALK_MESSAGE_MAX) return response({ ok: false, error: "Message is too long" }, 400);
  const history = cleanHistory(body.history);
  const spot = ROSTER.find((s) => s.slug === slug);
  const context = spot ? `${spot.name}'s job on the board is ${spot.role}.` : "";

  warmTts();
  const result = await solReply(slug, message, history, context, parseByoConfig(body.ai));
  const audio = body.audio === false ? null : await speak(slug, result.reply);
  return response({
    ok: true,
    botId: spot?.id ?? slug,
    slug,
    name: spot?.name ?? slug,
    reply: result.reply,
    ...(result.translation ? { translation: result.translation } : {}),
    engine: result.engine,
    audioMime: audio ? "audio/mpeg" : null,
    audioBase64: audio ? audio.toString("base64") : null,
  });
}
