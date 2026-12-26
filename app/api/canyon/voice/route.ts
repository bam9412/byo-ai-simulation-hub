import { isAuthed, notFound404 } from "../../../../lib/auth";
import { canyonHubEnabled } from "../../../../lib/canyonHub/hubToggle";
import { joinVoice, leaveVoice, pollVoice, signalVoice, voiceStore, VOICE_ID_RE, VOICE_MAX_BYTES } from "../../../../lib/canyonHub/voiceStore";
export const dynamic = "force-dynamic";
export const runtime = "nodejs";
const headers = { "Cache-Control": "no-store, max-age=0", "CDN-Cache-Control": "no-store", "Vercel-CDN-Cache-Control": "no-store" };
const response = (body: unknown, status = 200) => Response.json(body, { status, headers });
export async function POST(request: Request) {
  if (!(await isAuthed()) || !canyonHubEnabled()) return notFound404();
  let raw: string; try { raw = await request.text(); } catch { return response({ error: "Invalid body" }, 400); }
  if (new TextEncoder().encode(raw).byteLength > VOICE_MAX_BYTES) return response({ error: "Body too large" }, 400);
  let body: Record<string, unknown>; try { body = JSON.parse(raw); } catch { return response({ error: "Invalid JSON" }, 400); }
  if (!body || typeof body !== "object" || Array.isArray(body)) return response({ error: "Invalid body" }, 400);
  const id = body.clientId; if (typeof id !== "string" || !VOICE_ID_RE.test(id)) return response({ error: "Invalid clientId" }, 400);
  const store = voiceStore();
  try {
    switch (body.action) {
      case "join": { const result = joinVoice(store, id); return result.ok ? response({ peers: result.peers }) : response({ error: "Voice peer limit reached" }, 429); }
      case "leave": leaveVoice(store, id); return response({ ok: true });
      case "poll": return response(pollVoice(store, id));
      case "signal": {
        if (typeof body.to !== "string" || !VOICE_ID_RE.test(body.to)) return response({ error: "Invalid target id" }, 400);
        const result = signalVoice(store, id, body.to, body.kind, body.data);
        return result === "ok" ? response({ ok: true }) : response({ ok: false, error: "Target voice peer not found" }, 404);
      }
      default: return response({ error: "Unknown action" }, 400);
    }
  } catch (error) { return response({ error: error instanceof Error ? error.message : "Invalid request" }, 400); }
}
