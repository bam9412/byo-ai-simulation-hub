import { applySnapshot, SNAPSHOT_VERSION, SYNC_MAX_MESSAGES_PER_REQUEST } from "../../../../lib/sync";
import { readJsonLimited, syncGuard, syncHeaders } from "../../../../lib/sync-route";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// Backup only. main server pushes a snapshot batch { version, kv?, messages? }. Idempotent: messages merge by id,
// so re-pushing (or resuming after a failed batch) never duplicates rows or drops backup-written replies.
export async function POST(req: Request) {
  const denied = syncGuard(req);
  if (denied) return denied;
  const parsed = await readJsonLimited(req);
  if (parsed.ok === false) return parsed.res;
  const body = parsed.body;
  if (!body || typeof body !== "object" || (body.version !== undefined && body.version !== SNAPSHOT_VERSION)) {
    return Response.json({ ok: false, error: "Unsupported snapshot" }, { status: 400, headers: syncHeaders });
  }
  if (Array.isArray(body.messages) && body.messages.length > SYNC_MAX_MESSAGES_PER_REQUEST) {
    return Response.json({ ok: false, error: "Too many messages in one batch" }, { status: 413, headers: syncHeaders });
  }
  try {
    const result = applySnapshot(body);
    return Response.json({ ok: true, kv: result.kv, messages: result.messages }, { headers: syncHeaders });
  } catch {
    return Response.json({ ok: false, error: "Storage is not connected" }, { status: 503, headers: syncHeaders });
  }
}
