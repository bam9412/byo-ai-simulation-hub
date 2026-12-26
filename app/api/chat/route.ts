import { isAuthed, notFound404 } from "../../../lib/auth";
import { readThread } from "../../../lib/chat";
import { rosterById } from "../../../lib/roster";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const headers = { "Cache-Control": "no-store, max-age=0" };

// Cookie-protected read of one bot's chat. Does not call a webhook.
export async function GET(req: Request) {
  if (!(await isAuthed())) return notFound404();
  const botId = new URL(req.url).searchParams.get("botId") || "";
  if (!rosterById(botId)) return Response.json({ ok: false, error: "Unknown bot id" }, { status: 400, headers });
  const messages = await readThread(botId);
  return Response.json({ botId: rosterById(botId)!.id, messages: messages || [] }, { headers });
}
