import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { appendThread, newChatMessage, readThread } from "./chat";
import { closeDb, getDb } from "./db";
import { writeJson } from "./persist";
import { rosterById } from "./roster";
import {
  applySnapshot,
  exportSnapshot,
  listPendingMessages,
  markSynced,
  mergeMessages,
  mergePulledIntoHp,
  tagPending,
} from "./sync";
import { isBackupMode, isSyncAuthorized } from "./backup";
import { POST as adminChatPost } from "../app/api/admin/chat/route";
import { POST as adminDataPost } from "../app/api/admin/data/route";
import { POST as syncPush } from "../app/api/sync/push/route";
import { GET as syncPendingGet, POST as syncPendingPost } from "../app/api/sync/pending/route";
import { GET as syncStatusGet } from "../app/api/sync/status/route";

const sol = rosterById("sol-local")!;
const SYNC_KEY = "test-sync-push-key-0123456789";
const ADMIN_KEY = "test-admin-key-0123456789";

let tmpDir = "";
const prior: Record<string, string | undefined> = {};
const ENV = ["DB_PATH", "BACKUP_MODE", "SYNC_PUSH_KEY", "ADMIN_KEY", "OUTPOST_STORAGE_DISABLED"];

test.before(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "outpost-sync-"));
  for (const k of ENV) prior[k] = process.env[k];
  process.env.ADMIN_KEY = ADMIN_KEY;
  process.env.SYNC_PUSH_KEY = SYNC_KEY;
  delete process.env.OUTPOST_STORAGE_DISABLED;
});

test.beforeEach(async () => {
  closeDb();
  for (const suffix of ["", "-wal", "-shm"]) await fs.rm(path.join(tmpDir, "hp.db" + suffix), { force: true });
  process.env.DB_PATH = path.join(tmpDir, "hp.db");
  delete process.env.BACKUP_MODE;
});

test.after(async () => {
  closeDb();
  for (const k of ENV) {
    if (prior[k] === undefined) delete process.env[k];
    else process.env[k] = prior[k];
  }
  await fs.rm(tmpDir, { recursive: true, force: true });
});

async function add(role: "user" | "bot", text: string, at: string, id?: string) {
  const m = { ...newChatMessage(sol.id, role, text), at, ...(id ? { id } : {}) };
  const r = await appendThread(m);
  assert.equal(r.ok, true);
  return m;
}

function ids() {
  return (getDb().prepare("SELECT id FROM messages ORDER BY at ASC, seq ASC").all() as { id: string }[]).map((r) => r.id);
}

function pendingFlag(id: string): number {
  return Number((getDb().prepare("SELECT pending_sync FROM messages WHERE id = ?").get(id) as { pending_sync: number }).pending_sync);
}

function count(): number {
  return Number((getDb().prepare("SELECT COUNT(*) AS n FROM messages").get() as { n: number }).n);
}

function syncReq(pathname: string, key: string | null, init: RequestInit = {}) {
  const headers = new Headers(init.headers || {});
  if (key !== null) headers.set("Authorization", "Bearer " + key);
  return new Request("http://localhost" + pathname, { ...init, headers });
}

test("backup mode flag and sync key auth are timing-safe and fail closed", () => {
  assert.equal(isBackupMode(), false);
  process.env.BACKUP_MODE = "1";
  assert.equal(isBackupMode(), true);
  assert.equal(isSyncAuthorized(syncReq("/api/sync/status", SYNC_KEY)), true);
  assert.equal(isSyncAuthorized(syncReq("/api/sync/status", null)), false);
  assert.equal(isSyncAuthorized(syncReq("/api/sync/status", "wrong-key-wrong-key-wrong")), false);
  assert.equal(isSyncAuthorized(syncReq("/api/sync/status", SYNC_KEY + "x")), false);
  process.env.SYNC_PUSH_KEY = "";
  assert.equal(isSyncAuthorized(syncReq("/api/sync/status", "")), false);
  process.env.SYNC_PUSH_KEY = "short";
  assert.equal(isSyncAuthorized(syncReq("/api/sync/status", "short")), false);
  process.env.SYNC_PUSH_KEY = SYNC_KEY;
});

test("sync routes 404 on the main server (no BACKUP_MODE) and on missing or wrong key", async () => {
  assert.equal((await syncStatusGet(syncReq("/api/sync/status", SYNC_KEY))).status, 404);
  process.env.BACKUP_MODE = "1";
  assert.equal((await syncStatusGet(syncReq("/api/sync/status", null))).status, 404);
  assert.equal((await syncStatusGet(syncReq("/api/sync/status", "nope-nope-nope-nope-nope"))).status, 404);
  const ok = await syncStatusGet(syncReq("/api/sync/status", SYNC_KEY));
  assert.equal(ok.status, 200);
  assert.equal((await ok.json()).role, "backup");
  const pushNoKey = await syncPush(syncReq("/api/sync/push", null, { method: "POST", body: "{}" }));
  assert.equal(pushNoKey.status, 404);
  const pendWrong = await syncPendingGet(syncReq("/api/sync/pending", "bad-bad-bad-bad-bad-bad-bad"));
  assert.equal(pendWrong.status, 404);
  const ackWrong = await syncPendingPost(syncReq("/api/sync/pending", null, { method: "POST", body: '{"ids":[]}' }));
  assert.equal(ackWrong.status, 404);
});

test("backup mode: board writes are read-only, bot replies are stored pending_sync=1", async () => {
  process.env.BACKUP_MODE = "1";
  const json = (url: string, body: unknown, admin = false) =>
    new Request(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(admin ? { Authorization: "Bearer " + ADMIN_KEY } : {}) },
      body: JSON.stringify(body),
    });
  const data = await adminDataPost(json("http://localhost/api/admin/data", { usage: {} }, true));
  assert.equal(data.status, 403);
  assert.equal((await data.json()).readOnly, true);

  const reply = await adminChatPost(json("http://localhost/api/admin/chat", { botId: sol.id, text: "Reply during outage" }, true));
  assert.equal(reply.status, 200);
  const body = await reply.json();
  assert.equal(pendingFlag(body.id), 1);
  const pending = listPendingMessages();
  assert.equal(pending.length, 1);
  assert.equal(pending[0].id, body.id);
});

test("main server mode: bot replies are not pending", async () => {
  const reply = await adminChatPost(
    new Request("http://localhost/api/admin/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + ADMIN_KEY },
      body: JSON.stringify({ botId: sol.id, text: "Normal reply" }),
    }),
  );
  assert.equal(reply.status, 200);
  assert.equal(pendingFlag((await reply.json()).id), 0);
});

test("snapshot export excludes webhook settings and includes state and recent messages", async () => {
  await writeJson("outpost/bots/" + sol.id + ".json", { id: sol.id, status: "ok" });
  await writeJson("outpost/config.json", { url: "https://example.invalid", key: "secret-sender-key" });
  await writeJson("outpost/webhooks/" + sol.id + ".json", { key: "secret" });
  await add("user", "hello", "2026-12-18T10:00:00.000Z");
  const snap = await exportSnapshot({ includeVideos: false });
  assert.deepEqual(snap.kv.map((k) => k.key), ["outpost/bots/" + sol.id + ".json"]);
  assert.equal(snap.messages.length, 1);
  assert.equal(JSON.stringify(snap).includes("secret"), false);
});

test("snapshot apply is idempotent and never touches webhook keys on the backup", async () => {
  const snap = {
    kv: [
      { key: "outpost/usage.json", value: '{"reset":"x"}', updatedAt: "2026-12-18T00:00:00.000Z" },
      { key: "outpost/config.json", value: '{"key":"leak"}', updatedAt: "2026-12-18T00:00:00.000Z" },
    ],
    messages: [
      { id: "m1", botId: sol.id, role: "user", text: "one", at: "2026-12-18T10:00:00.000Z" },
      { id: "m2", botId: sol.id, role: "bot", text: "two", at: "2026-12-18T10:01:00.000Z" },
      { id: "bad", botId: "not-a-bot", role: "bot", text: "x", at: "2026-12-18T10:02:00.000Z" },
    ],
  };
  const first = applySnapshot(snap);
  assert.equal(first.kv, 1);
  assert.deepEqual(first.messages, { inserted: 2, skipped: 0, invalid: 1 });
  const second = applySnapshot(snap);
  assert.deepEqual(second.messages, { inserted: 0, skipped: 2, invalid: 1 });
  assert.equal(count(), 2);
  const keys = (getDb().prepare("SELECT key FROM kv").all() as { key: string }[]).map((r) => r.key);
  assert.deepEqual(keys, ["outpost/usage.json"]);
});

test("outage merge keeps new messages from both sides, no duplicates, chronological", async () => {
  // main server before outage: a, b. Snapshot pushed to backup.
  const a = await add("user", "a", "2026-12-18T10:00:00.000Z", "a");
  const b = await add("bot", "b", "2026-12-18T10:01:00.000Z", "b");
  const snap = await exportSnapshot({ includeVideos: false });

  // Switch to the backup DB.
  closeDb();
  process.env.DB_PATH = path.join(tmpDir, "backup.db");
  for (const suffix of ["", "-wal", "-shm"]) await fs.rm(path.join(tmpDir, "backup.db" + suffix), { force: true });
  applySnapshot(snap);
  applySnapshot(snap);
  // Outage: bot replies on the backup.
  const c = await add("bot", "c on backup", "2026-12-18T10:05:00.000Z", "c");
  tagPending(c.id);
  const d = await add("bot", "d on backup", "2026-12-18T10:03:00.000Z", "d");
  tagPending(d.id);
  const pending = listPendingMessages();
  assert.deepEqual(pending.map((m) => m.id), ["d", "c"]);

  // main server meanwhile (e.g. messages written on the main server that the backup never saw).
  closeDb();
  process.env.DB_PATH = path.join(tmpDir, "hp.db");
  const e = await add("user", "e on hp", "2026-12-18T10:04:00.000Z", "e");

  const merged = mergePulledIntoHp(pending);
  assert.deepEqual(merged, { inserted: 2, skipped: 0, invalid: 0 });
  const again = mergePulledIntoHp(pending);
  assert.deepEqual(again, { inserted: 0, skipped: 2, invalid: 0 });
  assert.deepEqual(ids(), ["a", "b", "d", "e", "c"]);
  const thread = await readThread(sol.id);
  assert.deepEqual(thread!.map((m) => m.id), ["a", "b", "d", "e", "c"]);
  for (const m of [a, b, c, d, e]) assert.equal(pendingFlag(m.id), 0);

  // Backup ack clears pending; second ack is a no-op.
  closeDb();
  process.env.DB_PATH = path.join(tmpDir, "backup.db");
  assert.equal(markSynced(["c", "d"]), 2);
  assert.equal(markSynced(["c", "d"]), 0);
  assert.equal(listPendingMessages().length, 0);

  // Next push from main server merges into backup without duplicating or dropping anything.
  closeDb();
  process.env.DB_PATH = path.join(tmpDir, "hp.db");
  const hpSnap = await exportSnapshot({ includeVideos: false });
  closeDb();
  process.env.DB_PATH = path.join(tmpDir, "backup.db");
  const r1 = applySnapshot(hpSnap);
  const r2 = applySnapshot(hpSnap);
  assert.equal(r1.messages.inserted, 1);
  assert.equal(r2.messages.inserted, 0);
  assert.deepEqual(ids(), ["a", "b", "d", "e", "c"]);
});

test("mergeMessages ignores malformed entries", () => {
  const r = mergeMessages([null, 5, { id: "" }, { id: "x", botId: sol.id, role: "bot", text: "", at: "t" }]);
  assert.equal(r.invalid, 4);
  assert.equal(count(), 0);
});
