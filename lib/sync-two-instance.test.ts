import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import net from "node:net";

// Local two-instance test: HP mode on a dynamic port, backup mode on another dynamic port (SPEC Milestone 4).
let HP = "";
let BACKUP = "";
const SYNC_KEY = "two-instance-sync-key-0123456789";
const ADMIN_KEY = "two-instance-admin-key-01234567";
const SOL = "sol-local";
const root = process.cwd();
const TSX = path.join(root, "node_modules", "tsx", "dist", "loader.mjs");
const hpDir = () => path.join(tmpDir, "hp");
const backupDir = () => path.join(tmpDir, "backup");

let tmpDir = "";
const procs: ChildProcess[] = [];

async function getFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on("error", reject);
    srv.listen(0, "127.0.0.1", () => {
      const addr = srv.address();
      const port = typeof addr === "object" && addr ? addr.port : 0;
      srv.close(() => (port ? resolve(port) : reject(new Error("no free port"))));
    });
  });
}

function start(port: number, env: Record<string, string>) {
  const p = spawn(process.execPath, ["--import", TSX, path.join(root, "scripts", "sync-test-instance.ts")], {
    cwd: env.BACKUP_MODE === "1" ? backupDir() : hpDir(),
    env: { ...process.env, PORT: String(port), ADMIN_KEY, SYNC_PUSH_KEY: SYNC_KEY, ...env },
    stdio: ["ignore", "pipe", "pipe"],
  });
  procs.push(p);
  return new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("instance " + port + " did not start")), 20000);
    p.stdout!.on("data", (d) => {
      if (String(d).includes("ready")) {
        clearTimeout(timer);
        resolve();
      }
    });
    p.on("exit", (code) => {
      clearTimeout(timer);
      reject(new Error("instance " + port + " exited " + code));
    });
  });
}

function runCli(script: string, args: string[], env: Record<string, string>) {
  return new Promise<{ code: number; out: string }>((resolve) => {
    const p = spawn(process.execPath, ["--import", TSX, path.join(root, "scripts", script), ...args], {
      cwd: hpDir(),
      env: { ...process.env, SYNC_PUSH_KEY: SYNC_KEY, BACKUP_URL: BACKUP, BACKUP_MODE: "", ...env },
    });
    let out = "";
    p.stdout.on("data", (d) => (out += d));
    p.stderr.on("data", (d) => (out += d));
    p.on("exit", (code) => resolve({ code: code ?? 1, out }));
  });
}

const admin = { "Content-Type": "application/json", Authorization: "Bearer " + ADMIN_KEY };
const sync = { Authorization: "Bearer " + SYNC_KEY };

async function thread(base: string) {
  const r = await fetch(base + "/api/admin/chat?id=" + SOL, { headers: admin });
  assert.equal(r.status, 200);
  return ((await r.json()).messages as { id: string; text: string; at: string }[]);
}

test.before(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "outpost-two-"));
  await fs.mkdir(path.join(hpDir(), "data", "videos"), { recursive: true });
  await fs.mkdir(backupDir(), { recursive: true });
  const hpPort = await getFreePort();
  let backupPort = await getFreePort();
  while (backupPort === hpPort) backupPort = await getFreePort();
  HP = "http://127.0.0.1:" + hpPort;
  BACKUP = "http://127.0.0.1:" + backupPort;
  await start(hpPort, { DB_PATH: path.join(tmpDir, "hp.db"), BACKUP_MODE: "" });
  await start(backupPort, { DB_PATH: path.join(tmpDir, "backup.db"), BACKUP_MODE: "1" });
});

test.after(async () => {
  for (const p of procs) p.kill("SIGTERM");
  await fs.rm(tmpDir, { recursive: true, force: true });
});

test("two instances: push, outage replies on backup, pull back, idempotent re-runs", async () => {
  // HP has a user message and a bot reply.
  const { DatabaseSync } = await import("node:sqlite");
  const hpDb = new DatabaseSync(path.join(tmpDir, "hp.db"));
  hpDb.exec("CREATE TABLE IF NOT EXISTS messages (seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT NOT NULL UNIQUE, bot_id TEXT NOT NULL, role TEXT NOT NULL, text TEXT NOT NULL, at TEXT NOT NULL, in_reply_to TEXT, video_id TEXT, synced_at TEXT, pending_sync INTEGER NOT NULL DEFAULT 0)");
  hpDb.prepare("INSERT INTO messages (id, bot_id, role, text, at) VALUES (?, ?, ?, ?, ?)").run("hp-1", SOL, "user", "hello from HP", "2026-12-18T10:00:00.000Z");
  hpDb.close();
  const reply = await fetch(HP + "/api/admin/chat", { method: "POST", headers: admin, body: JSON.stringify({ botId: SOL, text: "hp reply" }) });
  assert.equal(reply.status, 200);

  // A video on the HP.
  const vid = "123e4567-e89b-42d3-a456-426614174000";
  const bytes = Buffer.alloc(300_000, 7);
  await fs.writeFile(path.join(hpDir(), "data", "videos", vid + ".mp4"), bytes);

  // Sync endpoints are hidden on the HP instance and reject a wrong key on the backup.
  assert.equal((await fetch(HP + "/api/sync/status", { headers: sync })).status, 404);
  assert.equal((await fetch(BACKUP + "/api/sync/status", { headers: { Authorization: "Bearer wrong-wrong-wrong-wrong-wrong" } })).status, 404);
  assert.equal((await fetch(BACKUP + "/api/sync/status")).status, 404);

  // Dry run sends nothing.
  const dry = await runCli("sync-push.ts", ["--dry-run"], { DB_PATH: path.join(tmpDir, "hp.db") });
  assert.equal(dry.code, 0, dry.out);
  assert.match(dry.out, /Dry run/);
  assert.equal((await thread(BACKUP)).length, 0);

  // Push with small chunks to exercise chunking; then push again (idempotent, video already present).
  const push1 = await runCli("sync-push.ts", ["--chunk-bytes", "65536"], { DB_PATH: path.join(tmpDir, "hp.db") });
  assert.equal(push1.code, 0, push1.out);
  assert.match(push1.out, /Videos: uploaded 1/);
  const push2 = await runCli("sync-push.ts", ["--chunk-bytes", "65536"], { DB_PATH: path.join(tmpDir, "hp.db") });
  assert.equal(push2.code, 0, push2.out);
  assert.match(push2.out, /already on backup 1/);
  assert.deepEqual(await fs.readFile(path.join(backupDir(), "data", "videos", vid + ".mp4")), bytes);
  const backupThread1 = await thread(BACKUP);
  assert.equal(backupThread1.length, 2);

  // Backup state writes are read-only.
  const ro = await fetch(BACKUP + "/api/admin/data", { method: "POST", headers: admin, body: JSON.stringify({ usage: {} }) });
  assert.equal(ro.status, 403);

  // Outage: a bot replies on the backup.
  const outage = await fetch(BACKUP + "/api/admin/chat", { method: "POST", headers: admin, body: JSON.stringify({ botId: SOL, text: "reply during outage" }) });
  assert.equal(outage.status, 200);
  const outageId = (await outage.json()).id;
  const pend = await (await fetch(BACKUP + "/api/sync/pending", { headers: sync })).json();
  assert.deepEqual(pend.messages.map((m: { id: string }) => m.id), [outageId]);

  // A push during the outage must not drop the backup reply.
  const push3 = await runCli("sync-push.ts", ["--no-videos"], { DB_PATH: path.join(tmpDir, "hp.db") });
  assert.equal(push3.code, 0, push3.out);
  assert.equal((await thread(BACKUP)).length, 3);

  // HP returns: dry-run pull changes nothing, real pull merges once, second pull is a no-op.
  const pullDry = await runCli("sync-pull.ts", ["--dry-run"], { DB_PATH: path.join(tmpDir, "hp.db") });
  assert.equal(pullDry.code, 0, pullDry.out);
  assert.equal((await thread(HP)).length, 2);
  const pull1 = await runCli("sync-pull.ts", [], { DB_PATH: path.join(tmpDir, "hp.db") });
  assert.equal(pull1.code, 0, pull1.out);
  assert.match(pull1.out, /inserted 1/);
  const hpThread = await thread(HP);
  assert.equal(hpThread.length, 3);
  assert.equal(hpThread[2].text, "reply during outage");
  const pull2 = await runCli("sync-pull.ts", [], { DB_PATH: path.join(tmpDir, "hp.db") });
  assert.equal(pull2.code, 0, pull2.out);
  assert.match(pull2.out, /0 pending/);
  assert.equal((await thread(HP)).length, 3);

  // Final push: backup ends with the same three messages, none pending.
  const push4 = await runCli("sync-push.ts", [], { DB_PATH: path.join(tmpDir, "hp.db") });
  assert.equal(push4.code, 0, push4.out);
  assert.equal((await thread(BACKUP)).length, 3);
  const st = await (await fetch(BACKUP + "/api/sync/status", { headers: sync })).json();
  assert.equal(st.pending, 0);
  assert.equal(st.messages, 3);
});
