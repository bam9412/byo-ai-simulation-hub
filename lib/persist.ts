import { getDb } from "./db";

export type StorageMode = "sqlite" | "none";

export function storageMode(): StorageMode {
  if (process.env.OUTPOST_STORAGE_DISABLED === "1") return "none";
  if ((process.env.DB_PATH || "").trim() === ":none:") return "none";
  return "sqlite";
}

export function normalizeKey(rel: string): string {
  return rel
    .split(/[/\\]+/)
    .filter((part) => part && part !== "." && part !== "..")
    .join("/");
}

export async function readJson(rel: string): Promise<unknown | null> {
  if (storageMode() === "none") return null;
  const key = normalizeKey(rel);
  if (!key) return null;
  try {
    const row = getDb()
      .prepare("SELECT value FROM kv WHERE key = ?")
      .get(key) as { value?: string } | undefined;
    if (!row || typeof row.value !== "string") return null;
    return JSON.parse(row.value);
  } catch {
    return null;
  }
}

export async function writeJson(rel: string, value: unknown): Promise<void> {
  if (storageMode() === "none") throw new Error("Storage is not connected");
  const key = normalizeKey(rel);
  if (!key) throw new Error("Invalid storage key");
  const text = JSON.stringify(value);
  const now = new Date().toISOString();
  getDb()
    .prepare(
      `INSERT INTO kv (key, value, updated_at)
       VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET
         value = excluded.value,
         updated_at = excluded.updated_at`,
    )
    .run(key, text, now);
}

export async function deleteJson(rel: string): Promise<void> {
  if (storageMode() === "none") return;
  const key = normalizeKey(rel);
  if (!key) return;
  getDb().prepare("DELETE FROM kv WHERE key = ?").run(key);
}

export async function listJsonKeys(prefix = ""): Promise<string[]> {
  if (storageMode() === "none") return [];
  const norm = normalizeKey(prefix);
  const rows = norm
    ? (getDb()
        .prepare("SELECT key FROM kv WHERE key LIKE ? ORDER BY key ASC")
        .all(`${norm}%`) as { key: string }[])
    : (getDb().prepare("SELECT key FROM kv ORDER BY key ASC").all() as { key: string }[]);
  return rows.map((row) => row.key);
}
