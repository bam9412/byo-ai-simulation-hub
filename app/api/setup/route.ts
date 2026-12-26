import { backupReadOnlyResponse, isBackupMode } from "../../../lib/backup";
import { isAuthed, notFound404 } from "../../../lib/auth";
import { parseWebhookInput, saveBotWebhook, saveConfig, webhookStatus } from "../../../lib/config";
import { storageMode } from "../../../lib/persist";
import { isFailure } from "../../../lib/result";
import { rosterById } from "../../../lib/roster";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// Cookie-protected. The user pastes the webhook URL and sender key here. The response never echoes them.
export async function GET() {
  if (!(await isAuthed())) return notFound404();
  const status = await webhookStatus();
  return Response.json(status, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(req: Request) {
  if (!(await isAuthed())) return notFound404();
  if (isBackupMode()) return backupReadOnlyResponse();
  let body: any = null;
  try {
    body = await req.json();
  } catch {
    body = null;
  }
  const parsed = parseWebhookInput(body || {});
  if (isFailure(parsed)) return Response.json({ ok: false, error: parsed.error }, { status: 400 });
  if (storageMode() === "none") return Response.json({ ok: false, error: "Storage is not connected" }, { status: 503 });
  const botId = String(body?.botId || "").trim();
  if (botId) {
    if (!rosterById(botId)) return Response.json({ ok: false, error: "That bot is not on the allowlist" }, { status: 400 });
    await saveBotWebhook(botId, parsed.config);
    return Response.json({ ok: true, configured: true, botId });
  }
  await saveConfig(parsed.config);
  return Response.json({ ok: true, configured: true });
}
