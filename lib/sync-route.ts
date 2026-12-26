import { isBackupMode, isSyncAuthorized } from "./backup";
import { notFound404 } from "./auth";
import { SYNC_MAX_JSON_BYTES } from "./sync";

export const syncHeaders = { "Cache-Control": "no-store" };

/** Sync routes exist only on the backup (BACKUP_MODE=1) and need Authorization: Bearer <SYNC_PUSH_KEY>. Otherwise 404. */
export function syncGuard(req: Request): Response | null {
  if (!isBackupMode()) return notFound404();
  if (!isSyncAuthorized(req)) return notFound404();
  return null;
}

export async function readJsonLimited(req: Request): Promise<{ ok: true; body: any } | { ok: false; res: Response }> {
  const len = Number(req.headers.get("content-length") || "0");
  if (Number.isFinite(len) && len > SYNC_MAX_JSON_BYTES) {
    return { ok: false, res: Response.json({ ok: false, error: "Sync payload too large" }, { status: 413, headers: syncHeaders }) };
  }
  const text = await req.text();
  if (Buffer.byteLength(text) > SYNC_MAX_JSON_BYTES) {
    return { ok: false, res: Response.json({ ok: false, error: "Sync payload too large" }, { status: 413, headers: syncHeaders }) };
  }
  try {
    return { ok: true, body: JSON.parse(text) };
  } catch {
    return { ok: false, res: Response.json({ ok: false, error: "Expected JSON" }, { status: 400, headers: syncHeaders }) };
  }
}

