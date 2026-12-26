import crypto from "node:crypto";

// Milestone 4: backup mode (BACKUP_MODE=1). The backup copy (a backup host during main server outages) serves the
// last pushed snapshot read-only behind its own secret code. Bot replies (POST /api/admin/chat) are
// still stored, tagged pending_sync=1, so the main server can pull them back after the outage.
// The shared sync key is SYNC_PUSH_KEY (Authorization: Bearer ...). Never log it.

export const BACKUP_READONLY_ERROR =
  "Backup copy is read-only during the outage. Only bot replies are saved here; they sync back to the main server later.";

export function isBackupMode(): boolean {
  return (process.env.BACKUP_MODE || "").trim() === "1";
}

/** Videos are pushed to the backup unless BACKUP_SYNC_VIDEOS=0 (host cannot store them). */
export function backupStoresVideos(): boolean {
  return (process.env.BACKUP_SYNC_VIDEOS || "").trim() !== "0";
}

export function syncKey(): string {
  return (process.env.SYNC_PUSH_KEY || "").trim();
}

/** Timing-safe check of Authorization: Bearer <SYNC_PUSH_KEY>. Fails closed if the key is unset or < 24 chars. */
export function isSyncAuthorized(req: Request): boolean {
  const key = syncKey();
  const got = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "").trim();
  if (!key || key.length < 24 || !got) return false;
  const h = (s: string) => crypto.createHash("sha256").update(s).digest();
  return crypto.timingSafeEqual(h(got), h(key));
}

export function backupReadOnlyResponse(): Response {
  return Response.json(
    { ok: false, error: BACKUP_READONLY_ERROR, backup: true, readOnly: true },
    { status: 403, headers: { "Cache-Control": "no-store" } },
  );
}
