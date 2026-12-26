import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

let _db: DatabaseSync | null = null;
let _openPath = "";

/**
 * Resolve the SQLite database path dynamically from DB_PATH / OUTPOST_DB_PATH,
 * defaulting to `../data/outpost.db` (i.e. `.//data/outpost.db`).
 */
export function resolveDbPath(): string {
  const configured = (process.env.DB_PATH || process.env.OUTPOST_DB_PATH || "").trim();
  if (configured) return path.resolve(configured);
  return path.resolve(process.cwd(), "data", "outpost.db");
}

function initSchema(db: DatabaseSync): void {
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA busy_timeout = 5000;

    CREATE TABLE IF NOT EXISTS kv (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS messages (
      seq INTEGER PRIMARY KEY AUTOINCREMENT,
      id TEXT NOT NULL UNIQUE,
      bot_id TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('user', 'bot')),
      text TEXT NOT NULL,
      at TEXT NOT NULL,
      in_reply_to TEXT,
      video_id TEXT,
      synced_at TEXT,
      pending_sync INTEGER NOT NULL DEFAULT 0
    );

    CREATE INDEX IF NOT EXISTS idx_messages_bot_at_seq
      ON messages(bot_id, at, seq);

    CREATE INDEX IF NOT EXISTS idx_messages_pending
      ON messages(pending_sync, seq);
  `);
}

/** Return the shared SQLite DatabaseSync handle, reopening if DB_PATH changed. */
export function getDb(): DatabaseSync {
  const target = resolveDbPath();
  if (_db && _openPath === target) return _db;
  closeDb();
  fs.mkdirSync(path.dirname(target), { recursive: true });
  const db = new DatabaseSync(target);
  initSchema(db);
  _db = db;
  _openPath = target;
  return db;
}

/** Close the cached SQLite connection (used in tests and graceful shutdown). */
export function closeDb(): void {
  if (_db) {
    try {
      _db.close();
    } catch {
      /* already closed */
    }
    _db = null;
    _openPath = "";
  }
}
