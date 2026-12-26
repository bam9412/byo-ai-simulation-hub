import { isBackupMode } from "../../../../lib/backup";
import { tagPending } from "../../../../lib/sync";
import { isAdmin } from "../../../../lib/admin";
import { notFound404 } from "../../../../lib/auth";
import { appendThread, CHAT_REPLY_TO_MAX, CHAT_TEXT_MAX, newChatMessage, readThread } from "../../../../lib/chat";
import { scheduleBotReplyNotify } from "../../../../lib/notify";
import { isFailure } from "../../../../lib/result";
import { rosterById } from "../../../../lib/roster";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const headers = { "Cache-Control": "no-store" };

// Read one spot's thread. Authorization: Bearer <ADMIN_KEY>. A failed check is a 404.
// This does not mark messages read and does not call a webhook.
export async function GET(req: Request) {
  if (!isAdmin(req)) return notFound404();
  const botId = new URL(req.url).searchParams.get("id") || "";
  const spot = rosterById(botId);
  if (!spot) return Response.json({ ok: false, error: "Unknown bot id" }, { status: 400, headers });
  const messages = await readThread(spot.id);
  return Response.json({ botId: spot.id, messages: messages || [] }, { headers });
}

// Bot reply into one spot's thread. Authorization: Bearer <ADMIN_KEY>. A failed check is a 404.
// The text is stored in full, up to 4000 characters. It is not scrubbed.
// A stored reply then fires a best-effort GET to NOTIFY_WEBHOOK_URL when that env var is set.
export async function POST(req: Request) {
  if (!isAdmin(req)) return notFound404();
  let body: any = null;
  try {
    body = await req.json();
  } catch {
    body = null;
  }
  const botId = String(body?.botId || "");
  const spot = rosterById(botId);
  if (!spot) return Response.json({ ok: false, error: "Unknown bot id" }, { status: 400, headers });
  const text = typeof body?.text === "string" ? body.text : "";
  if (text.length === 0 || text.length > CHAT_TEXT_MAX) {
    return Response.json({ ok: false, error: "Reply text must be 1 to 4000 characters" }, { status: 400, headers });
  }
  const inReplyTo = typeof body?.inReplyTo === "string" ? body.inReplyTo.slice(0, CHAT_REPLY_TO_MAX) : "";
  const videoId = typeof body?.videoId === "string" ? body.videoId : undefined;
  const result = await appendThread(newChatMessage(botId, "bot", text, inReplyTo || undefined, videoId));
  if (isFailure(result)) return Response.json({ ok: false, error: result.error }, { status: result.status, headers });
  // Backup mode: keep the bot reply, tagged pending_sync=1, for the main server to pull after the outage.
  if (isBackupMode()) tagPending(result.message.id);
  scheduleBotReplyNotify(spot.name, result.message.text);
  return Response.json({ ok: true, id: result.message.id, botId: result.message.botId, at: result.message.at, ...(result.message.videoId ? { videoId: result.message.videoId } : {}) }, { headers });
}
