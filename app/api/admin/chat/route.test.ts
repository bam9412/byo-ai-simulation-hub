import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { readThread } from "../../../../lib/chat";
import { closeDb } from "../../../../lib/db";
import { GET, POST } from "./route";

const adminKey = "test-admin-key-0123456789";
const botId = "sol-local";
let tmpDir = "";
let priorDbPath: string | undefined;
let priorAdminKey: string | undefined;
let priorStorageDisabled: string | undefined;
let priorNotifyUrl: string | undefined;
let originalFetch: typeof fetch;

test.before(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "outpost-admin-chat-"));
  priorDbPath = process.env.DB_PATH;
  priorAdminKey = process.env.ADMIN_KEY;
  priorStorageDisabled = process.env.OUTPOST_STORAGE_DISABLED;
  priorNotifyUrl = process.env.NOTIFY_WEBHOOK_URL;
  process.env.DB_PATH = path.join(tmpDir, "outpost.db");
  process.env.ADMIN_KEY = adminKey;
  delete process.env.OUTPOST_STORAGE_DISABLED;
  delete process.env.NOTIFY_WEBHOOK_URL;
  originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(null, { status: 204 });
});

test.beforeEach(async () => {
  closeDb();
  await fs.rm(path.join(tmpDir, "outpost.db"), { force: true });
  await fs.rm(path.join(tmpDir, "outpost.db-wal"), { force: true });
  await fs.rm(path.join(tmpDir, "outpost.db-shm"), { force: true });
});

test.after(async () => {
  globalThis.fetch = originalFetch;
  closeDb();
  if (priorDbPath === undefined) delete process.env.DB_PATH;
  else process.env.DB_PATH = priorDbPath;
  if (priorAdminKey === undefined) delete process.env.ADMIN_KEY;
  else process.env.ADMIN_KEY = priorAdminKey;
  if (priorStorageDisabled === undefined) delete process.env.OUTPOST_STORAGE_DISABLED;
  else process.env.OUTPOST_STORAGE_DISABLED = priorStorageDisabled;
  if (priorNotifyUrl === undefined) delete process.env.NOTIFY_WEBHOOK_URL;
  else process.env.NOTIFY_WEBHOOK_URL = priorNotifyUrl;
  await fs.rm(tmpDir, { recursive: true, force: true });
});

function postReply(body: unknown, key = adminKey) {
  return POST(new Request("http://localhost/api/admin/chat", {
    method: "POST",
    headers: {
      ...(key ? { Authorization: `Bearer ${key}` } : {}),
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  }));
}

test("admin chat POST stores and returns videoId and readThread preserves it", async () => {
  const unauthorized = await postReply({ botId, text: "nope" }, "");
  assert.equal(unauthorized.status, 404);

  const videoId = "550e8400-e29b-41d4-a716-446655440000";
  const res = await postReply({ botId, text: "Check this clip.", inReplyTo: "u-1", videoId });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.ok, true);
  assert.equal(body.botId, botId);
  assert.equal(body.videoId, videoId);
  assert.equal(typeof body.id, "string");
  assert.equal(typeof body.at, "string");

  const thread = await readThread(botId);
  assert.ok(thread);
  assert.equal(thread.length, 1);
  assert.equal(thread[0].id, body.id);
  assert.equal(thread[0].role, "bot");
  assert.equal(thread[0].text, "Check this clip.");
  assert.equal(thread[0].inReplyTo, "u-1");
  assert.equal(thread[0].videoId, videoId);

  const getRes = await GET(new Request(`http://localhost/api/admin/chat?id=${botId}`, {
    headers: { Authorization: `Bearer ${adminKey}` },
  }));
  assert.equal(getRes.status, 200);
  const getBody = await getRes.json();
  assert.equal(getBody.messages.length, 1);
  assert.equal(getBody.messages[0].videoId, videoId);
});

test("admin chat POST drops invalid videoId and omits it when absent", async () => {
  const invalidRes = await postReply({ botId, text: "Bad id.", videoId: "../secret" });
  assert.equal(invalidRes.status, 200);
  const invalidBody = await invalidRes.json();
  assert.equal("videoId" in invalidBody, false);

  const plainRes = await postReply({ botId, text: "No video." });
  assert.equal(plainRes.status, 200);
  const plainBody = await plainRes.json();
  assert.equal("videoId" in plainBody, false);

  const thread = await readThread(botId);
  assert.ok(thread);
  assert.equal(thread.length, 2);
  assert.equal(thread[0].videoId, undefined);
  assert.equal(thread[1].videoId, undefined);
});
