import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test, { mock } from "node:test";
import { closeDb } from "./db";
import { sampleBot } from "./sample";

const session = { token: "" };
mock.module("next/headers", { exports: { cookies: async () => ({ get: (name: string) => name === "outpost_session" && session.token ? { value: session.token } : undefined }) } } as Parameters<typeof mock.module>[1]);
let post: (req: Request) => Promise<Response>;
let tmp = "";
let fetchCalls = 0;
const oldPath = process.env.DB_PATH;
const oldBackup = process.env.BACKUP_MODE;
const oldFetch = globalThis.fetch;

test.before(async () => {
  tmp = await fs.mkdtemp(path.join(os.tmpdir(), "outpost-task-clear-"));
  process.env.DB_PATH = path.join(tmp, "test.db");
  delete process.env.OUTPOST_STORAGE_DISABLED;
  process.env.SESSION_SECRET = "task-test-session-secret";
  process.env.CONTROL_ACCESS_TOKEN = "task-test-access-token-0123456789";
  const auth = await import("./auth");
  session.token = auth.makeToken();
  ({ POST: post } = await import("../app/api/tasks/clear/route"));
  globalThis.fetch = async () => { fetchCalls++; return new Response(null, { status: 204 }); };
});
test.beforeEach(async () => {
  closeDb();
  await fs.rm(path.join(tmp, "test.db"), { force: true });
  session.token = (await import("./auth")).makeToken();
  delete process.env.BACKUP_MODE;
  fetchCalls = 0;
});
test.after(async () => {
  closeDb(); globalThis.fetch = oldFetch;
  if (oldPath === undefined) delete process.env.DB_PATH; else process.env.DB_PATH = oldPath;
  if (oldBackup === undefined) delete process.env.BACKUP_MODE; else process.env.BACKUP_MODE = oldBackup;
  await fs.rm(tmp, { recursive: true, force: true });
});
function request(body: unknown) { return post(new Request("http://localhost/api/tasks/clear", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })); }

test("task clearing is authenticated, local, and preserves sample fields", async () => {
  const { readDashboard, readStoredBot } = await import("./store");
  const { rosterById } = await import("./roster");
  const botId = rosterById("crew-vance")!.id;
  session.token = "";
  assert.equal((await request({ botId, all: true })).status, 404);
  session.token = (await import("./auth")).makeToken();
  process.env.BACKUP_MODE = "1";
  assert.equal((await request({ botId, all: true })).status, 403);
  delete process.env.BACKUP_MODE;
  assert.equal((await request({ botId: "unknown", all: true })).status, 400);
  const sample = sampleBot(botId)!;
  const one = await request({ botId, index: 0 });
  assert.equal(one.status, 200);
  const oneBody = await one.json();
  assert.deepEqual(oneBody.tasks, sample.tasks.slice(1));
  const stored = await readStoredBot(botId);
  assert.ok(stored);
  assert.deepEqual(stored.tasks, sample.tasks.slice(1));
  assert.equal(stored.work, sample.work);
  assert.equal(stored.sample, false);
  const all = await request({ botId, all: true });
  assert.deepEqual((await all.json()).tasks, []);
  const before = await readDashboard();
  const missing = await request({ botId, taskText: "not a task" });
  assert.equal(missing.status, 404);
  assert.deepEqual((await readDashboard()).bots.find((bot) => bot.id === botId)?.tasks, before.bots.find((bot) => bot.id === botId)?.tasks);
  assert.equal(fetchCalls, 0);
});
