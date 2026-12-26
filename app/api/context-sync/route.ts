import { backupReadOnlyResponse, isBackupMode } from "../../../lib/backup";
import { isAuthed, notFound404 } from "../../../lib/auth";
import {
  buildPullPayload,
  buildSendPayload,
  lastCleanThreadMessages,
  postSyncWebhook,
  syncWebhookFor,
  type SyncAction,
} from "../../../lib/context-sync";
import { isFailure } from "../../../lib/result";
import { rosterById } from "../../../lib/roster";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 20;

const headers = { "Cache-Control": "no-store" };
const COOLDOWN_MS = 5000;
const lastSyncAt = new Map<string, number>();

// Which bots can sync (buttons hidden otherwise). Cookie-protected, never returns webhook data.
export async function GET(req: Request) {
  if (!(await isAuthed())) return notFound404();
  const botId = new URL(req.url).searchParams.get("botId") || "";
  const spot = rosterById(botId);
  if (!spot) return Response.json({ ok: false, error: "Unknown bot id" }, { status: 400, headers });
  return Response.json({ ok: true, botId: spot.id, configured: !!(await syncWebhookFor(spot)) }, { headers });
}

// Two-way context sync buttons. Cookie-protected. Only fires the bot webhook when called.
// body: { botId, action: "pull_from_chat" | "send_to_chat", dryRun?: boolean }
export async function POST(req: Request) {
  if (!(await isAuthed())) return notFound404();
  if (isBackupMode()) return backupReadOnlyResponse();
  let body: any = null;
  try {
    body = await req.json();
  } catch {
    body = null;
  }
  const spot = rosterById(String(body?.botId || ""));
  if (!spot) return Response.json({ ok: false, error: "That bot is not on the allowlist" }, { status: 400, headers });
  const action = body?.action as SyncAction;
  if (action !== "pull_from_chat" && action !== "send_to_chat") {
    return Response.json({ ok: false, error: "Unknown sync action" }, { status: 400, headers });
  }
  const hook = await syncWebhookFor(spot);
  if (!hook) return Response.json({ ok: false, configured: false, error: spot.name + " has no webhook configured" }, { status: 409, headers });

  let payload: object;
  let count = 0;
  let dropped = 0;
  if (action === "pull_from_chat") {
    payload = buildPullPayload(spot);
  } else {
    const last = lastCleanThreadMessages(spot.id);
    count = last.messages.length;
    dropped = last.dropped;
    payload = buildSendPayload(spot, last.messages, last.dropped);
  }
  if (body?.dryRun === true) {
    return Response.json({ ok: true, dryRun: true, action, botId: spot.id, configured: true, count, dropped, payload }, { headers });
  }
  const key = spot.id + ":" + action;
  const now = Date.now();
  const prev = lastSyncAt.get(key) || 0;
  if (now - prev < COOLDOWN_MS) {
    return Response.json({ ok: false, error: "Already sent, give it a few seconds" }, { status: 429, headers });
  }
  lastSyncAt.set(key, now);
  const sent = await postSyncWebhook(hook, payload);
  if (isFailure(sent)) {
    lastSyncAt.delete(key);
    return Response.json({ ok: false, error: sent.error }, { status: sent.status, headers });
  }
  return Response.json({ ok: true, action, botId: spot.id, count, dropped }, { headers });
}
