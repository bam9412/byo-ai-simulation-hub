import { listPendingMessages, markSynced } from "../../../../lib/sync";
import { readJsonLimited, syncGuard, syncHeaders } from "../../../../lib/sync-route";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// Backup only. GET: bot replies written on the backup during the outage (pending_sync=1), chronological.
export async function GET(req: Request) {
  const denied = syncGuard(req);
  if (denied) return denied;
  try {
    return Response.json({ ok: true, messages: listPendingMessages() }, { headers: syncHeaders });
  } catch {
    return Response.json({ ok: false, error: "Storage is not connected" }, { status: 503, headers: syncHeaders });
  }
}

// Backup only. POST { ids: [...] }: the main server confirms it merged these; clears pending_sync and stamps synced_at.
export async function POST(req: Request) {
  const denied = syncGuard(req);
  if (denied) return denied;
  const parsed = await readJsonLimited(req);
  if (parsed.ok === false) return parsed.res;
  const ids = Array.isArray(parsed.body?.ids) ? parsed.body.ids : null;
  if (!ids) return Response.json({ ok: false, error: "Send { ids: [...] }" }, { status: 400, headers: syncHeaders });
  try {
    return Response.json({ ok: true, marked: markSynced(ids) }, { headers: syncHeaders });
  } catch {
    return Response.json({ ok: false, error: "Storage is not connected" }, { status: 503, headers: syncHeaders });
  }
}
