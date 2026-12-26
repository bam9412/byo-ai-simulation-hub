import fs from "node:fs/promises";
import path from "node:path";
import { getDb } from "./db";
import { CHAT_REPLY_TO_MAX, CHAT_TEXT_MAX } from "./chat";
import { rosterById } from "./roster";

// Milestone 4 sync core. Snapshot = board state (kv, WITHOUT webhook settings) + messages (+ video list).
// Merges are idempotent by message id (INSERT OR IGNORE), so re-syncing never duplicates rows and
// never removes messages written on either side during an outage.

export const SNAPSHOT_VERSION = 1;
export const SYNC_MESSAGES_PER_BOT_DEFAULT = 200;
export const SYNC_MAX_MESSAGES_PER_REQUEST = 5000;
export const SYNC_MAX_JSON_BYTES = 16 * 1024 * 1024;
export const SYNC_KV_PREFIXES = ["outpost/bots/", "outpost/usage.json", "outpost/refresh/", "outpost/inbox/"];

export type SyncKv = { key: string; value: string; updatedAt: string };
export type SyncMessage = {
  id: string;
  botId: string;
  role: "user" | "bot";
  text: string;
  at: string;
  inReplyTo?: string | null;
  videoId?: string | null;
};
export type SyncVideo = { id: string; ext: string; size: number };
export type Snapshot = {
  version: number;
  exportedAt: string;
  kv: SyncKv[];
  messages: SyncMessage[];
  videos: SyncVideo[];
};

const VIDEO_EXTS = ["mp4", "webm", "mov"];
const UUID_RE = /^[a-f0-9-]{36}$/i;

export function videoDir(): string {
  return path.join(process.cwd(), "data", "videos");
}

/** Only board state is synced. Webhook URL/sender key (outpost/config.json, outpost/webhooks/*) never leave the main server. */
export function isSyncableKvKey(key: string): boolean {
  return SYNC_KV_PREFIXES.some((p) => (p.endsWith("/") ? key.startsWith(p) : key === p));
}

export async function listVideos(dir = videoDir()): Promise<SyncVideo[]> {
  let names: string[] = [];
  try {
    names = await fs.readdir(dir);
  } catch {
    return [];
  }
  const out: SyncVideo[] = [];
  for (const name of names.sort()) {
    const m = /^([a-f0-9-]{36})\.(mp4|webm|mov)$/i.exec(name);
    if (!m) continue;
    try {
      const st = await fs.stat(path.join(dir, name));
      if (st.isFile()) out.push({ id: m[1].toLowerCase(), ext: m[2].toLowerCase(), size: st.size });
    } catch {
      /* raced with cleanup */
    }
  }
  return out;
}

type Row = {
  id: string;
  bot_id: string;
  role: string;
  text: string;
  at: string;
  in_reply_to: string | null;
  video_id: string | null;
};

function rowToSync(r: Row): SyncMessage {
  return {
    id: r.id,
    botId: r.bot_id,
    role: r.role === "user" ? "user" : "bot",
    text: r.text,
    at: r.at,
    inReplyTo: r.in_reply_to,
    videoId: r.video_id,
  };
}

/** Export the main server snapshot: state kv + the most recent `perBot` messages of each bot (chronological). */
export async function exportSnapshot(opts: { perBot?: number; includeVideos?: boolean } = {}): Promise<Snapshot> {
  const perBot = Math.max(1, Math.min(opts.perBot ?? SYNC_MESSAGES_PER_BOT_DEFAULT, SYNC_MAX_MESSAGES_PER_REQUEST));
  const db = getDb();
  const kv = (db.prepare("SELECT key, value, updated_at FROM kv ORDER BY key ASC").all() as {
    key: string;
    value: string;
    updated_at: string;
  }[])
    .filter((r) => isSyncableKvKey(r.key))
    .map((r) => ({ key: r.key, value: r.value, updatedAt: r.updated_at }));
  const bots = db.prepare("SELECT DISTINCT bot_id FROM messages").all() as { bot_id: string }[];
  const messages: SyncMessage[] = [];
  for (const { bot_id } of bots) {
    const rows = db
      .prepare(
        `SELECT id, bot_id, role, text, at, in_reply_to, video_id FROM (
           SELECT seq, id, bot_id, role, text, at, in_reply_to, video_id FROM messages
           WHERE bot_id = ? ORDER BY at DESC, seq DESC LIMIT ?
         ) ORDER BY at ASC, seq ASC`,
      )
      .all(bot_id, perBot) as Row[];
    for (const r of rows) messages.push(rowToSync(r));
  }
  messages.sort((a, b) => a.at.localeCompare(b.at) || a.id.localeCompare(b.id));
  return {
    version: SNAPSHOT_VERSION,
    exportedAt: new Date().toISOString(),
    kv,
    messages,
    videos: opts.includeVideos === false ? [] : await listVideos(),
  };
}

export function validateSyncMessage(m: unknown): SyncMessage | null {
  if (!m || typeof m !== "object") return null;
  const r = m as Record<string, unknown>;
  if (typeof r.id !== "string" || !r.id || r.id.length > 80) return null;
  if (typeof r.botId !== "string" || !rosterById(r.botId)) return null;
  if (r.role !== "user" && r.role !== "bot") return null;
  if (typeof r.text !== "string" || r.text.length === 0) return null;
  if (typeof r.at !== "string" || !r.at) return null;
  const out: SyncMessage = {
    id: r.id,
    botId: rosterById(r.botId)!.id,
    role: r.role,
    text: r.text.slice(0, CHAT_TEXT_MAX),
    at: r.at,
  };
  if (typeof r.inReplyTo === "string" && r.inReplyTo) out.inReplyTo = r.inReplyTo.slice(0, CHAT_REPLY_TO_MAX);
  if (typeof r.videoId === "string" && /^[a-zA-Z0-9_-]{1,80}$/.test(r.videoId)) out.videoId = r.videoId;
  return out;
}

export type MergeResult = { inserted: number; skipped: number; invalid: number };

/**
 * Idempotently merge messages by id. Existing rows are never overwritten or deleted.
 * pending=true stores new rows as pending_sync=1 (used only on the backup).
 */
export function mergeMessages(messages: readonly unknown[], opts: { pending?: boolean } = {}): MergeResult {
  const db = getDb();
  const stmt = db.prepare(
    `INSERT OR IGNORE INTO messages (id, bot_id, role, text, at, in_reply_to, video_id, pending_sync, synced_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  const now = new Date().toISOString();
  const valid: SyncMessage[] = [];
  let invalid = 0;
  for (const m of messages) {
    const v = validateSyncMessage(m);
    if (v) valid.push(v);
    else invalid++;
  }
  valid.sort((a, b) => a.at.localeCompare(b.at));
  let inserted = 0;
  let skipped = 0;
  db.exec("BEGIN");
  try {
    for (const m of valid) {
      const res = stmt.run(
        m.id,
        m.botId,
        m.role,
        m.text,
        m.at,
        m.inReplyTo ?? null,
        m.videoId ?? null,
        opts.pending ? 1 : 0,
        opts.pending ? null : now,
      );
      if (Number(res.changes) > 0) inserted++;
      else skipped++;
    }
    db.exec("COMMIT");
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
  return { inserted, skipped, invalid };
}

/** Backup: apply a pushed snapshot (synced state keys upserted, messages merged by id). */
export function applySnapshot(snapshot: { kv?: unknown; messages?: unknown }): { kv: number; messages: MergeResult } {
  const db = getDb();
  const kvIn = Array.isArray(snapshot.kv) ? snapshot.kv : [];
  const rows: SyncKv[] = [];
  for (const k of kvIn) {
    if (!k || typeof k !== "object") continue;
    const r = k as Record<string, unknown>;
    if (typeof r.key !== "string" || typeof r.value !== "string" || !isSyncableKvKey(r.key)) continue;
    try {
      JSON.parse(r.value);
    } catch {
      continue;
    }
    rows.push({
      key: r.key,
      value: r.value,
      updatedAt: typeof r.updatedAt === "string" ? r.updatedAt : new Date().toISOString(),
    });
  }
  const upsert = db.prepare(
    `INSERT INTO kv (key, value, updated_at) VALUES (?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
  );
  db.exec("BEGIN");
  try {
    for (const r of rows) upsert.run(r.key, r.value, r.updatedAt);
    db.exec("COMMIT");
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
  const messages = mergeMessages(Array.isArray(snapshot.messages) ? snapshot.messages : []);
  return { kv: rows.length, messages };
}

/** Backup: messages written on the backup during the outage and not yet pulled by the main server. */
export function listPendingMessages(limit = SYNC_MAX_MESSAGES_PER_REQUEST): SyncMessage[] {
  const rows = getDb()
    .prepare(
      `SELECT id, bot_id, role, text, at, in_reply_to, video_id FROM messages
       WHERE pending_sync = 1 ORDER BY at ASC, seq ASC LIMIT ?`,
    )
    .all(limit) as Row[];
  return rows.map(rowToSync);
}

/** Backup: mark ids as pulled by the main server. */
export function markSynced(ids: readonly unknown[]): number {
  const db = getDb();
  const stmt = db.prepare("UPDATE messages SET pending_sync = 0, synced_at = ? WHERE id = ? AND pending_sync = 1");
  const now = new Date().toISOString();
  let n = 0;
  db.exec("BEGIN");
  try {
    for (const id of ids) {
      if (typeof id !== "string" || !id) continue;
      n += Number(stmt.run(now, id).changes);
    }
    db.exec("COMMIT");
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
  return n;
}

/** main server: merge pulled pending messages (by id, no duplicates) and stamp synced_at. */
export function mergePulledIntoHp(messages: readonly unknown[]): MergeResult {
  const res = mergeMessages(messages);
  const db = getDb();
  const stmt = db.prepare("UPDATE messages SET synced_at = COALESCE(synced_at, ?), pending_sync = 0 WHERE id = ?");
  const now = new Date().toISOString();
  for (const m of messages) {
    const v = validateSyncMessage(m);
    if (v) stmt.run(now, v.id);
  }
  return res;
}

/** Store a bot reply on the backup tagged pending_sync=1. */
export function tagPending(id: string): void {
  getDb().prepare("UPDATE messages SET pending_sync = 1, synced_at = NULL WHERE id = ?").run(id);
}

export function syncStatus(): { role: "backup" | "hp"; messages: number; pending: number; kv: number } {
  const db = getDb();
  const one = (sql: string) => Number((db.prepare(sql).get() as { n: number }).n);
  return {
    role: (process.env.BACKUP_MODE || "").trim() === "1" ? "backup" : "hp",
    messages: one("SELECT COUNT(*) AS n FROM messages"),
    pending: one("SELECT COUNT(*) AS n FROM messages WHERE pending_sync = 1"),
    kv: one("SELECT COUNT(*) AS n FROM kv"),
  };
}

export function validVideoName(id: string, ext: string): boolean {
  return UUID_RE.test(id) && VIDEO_EXTS.includes(ext);
}

/** Bytes of a video already stored (for resume). */
export async function storedVideoSize(id: string, ext: string, dir = videoDir()): Promise<number> {
  const base = path.join(dir, `${id.toLowerCase()}.${ext}`);
  try {
    return (await fs.stat(base)).size;
  } catch {
    /* not complete yet */
  }
  try {
    return (await fs.stat(`${base}.syncpart`)).size;
  } catch {
    return 0;
  }
}
