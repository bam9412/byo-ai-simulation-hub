import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test, { mock } from "node:test";
import { readThread } from "./chat";
import { closeDb } from "./db";
import { readJson, writeJson } from "./persist";
import { REFRESH_WINDOW_MS } from "./rules";

const session = { token: "" };
const adminKey = "test-admin-key-0123456789";
let tmpDir = "";

mock.module("next/headers", {
  exports: {
    cookies: async () => ({
      get(name: string) {
        if (name !== "outpost_session" || !session.token) return undefined;
        return { value: session.token };
      },
    }),
  },
} as Parameters<typeof mock.module>[1]);

let sendPost: (req: Request) => Promise<Response>;
let adminChatGet: (req: Request) => Promise<Response>;
let adminChatPost: (req: Request) => Promise<Response>;
let adminDataGet: (req: Request) => Promise<Response>;
let originalFetch: typeof fetch;
const priorDbPath = process.env.DB_PATH;

test.before(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "outpost-sol-"));
  process.env.DB_PATH = path.join(tmpDir, "outpost.db");
  delete process.env.OUTPOST_STORAGE_DISABLED;
  delete process.env.WEBHOOK_URL;
  delete process.env.WEBHOOK_KEY;
  delete process.env.WEBHOOK_KEY_HEADER;
  process.env.SESSION_SECRET = "test-session-secret-0123456789";
  process.env.CONTROL_ACCESS_TOKEN = "test-access-token-0123456789abcdef";
  process.env.ADMIN_KEY = adminKey;
  delete process.env.NOTIFY_WEBHOOK_URL;
  originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(null, { status: 204 });
  const auth = await import("./auth");
  session.token = auth.makeToken();
  ({ POST: sendPost } = await import("../app/api/send/route"));
  ({ GET: adminChatGet, POST: adminChatPost } = await import("../app/api/admin/chat/route"));
  ({ GET: adminDataGet } = await import("../app/api/admin/data/route"));
});

test.beforeEach(async () => {
  closeDb();
  await fs.rm(path.join(tmpDir, "outpost.db"), { force: true });
  await fs.rm(path.join(tmpDir, "outpost.db-wal"), { force: true });
  await fs.rm(path.join(tmpDir, "outpost.db-shm"), { force: true });
  session.token = (await import("./auth")).makeToken();
  globalThis.fetch = async () => new Response(null, { status: 204 });
});

test.after(async () => {
  globalThis.fetch = originalFetch;
  closeDb();
  if (priorDbPath === undefined) delete process.env.DB_PATH;
  else process.env.DB_PATH = priorDbPath;
  await fs.rm(tmpDir, { recursive: true, force: true });
});

function adminGet(id?: string, key = adminKey) {
  const url = id === undefined ? "http://localhost/api/admin/chat" : `http://localhost/api/admin/chat?id=${encodeURIComponent(id)}`;
  return adminChatGet(new Request(url, { headers: { authorization: `Bearer ${key}` } }));
}

function send(body: unknown) {
  return sendPost(new Request("http://localhost/api/send", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  }));
}

test("admin chat GET requires the admin key and an allowlisted id", async () => {
  const missing = await adminGet("sol-local", "");
  assert.equal(missing.status, 404);
  const wrong = await adminGet("sol-local", "not-the-admin-key");
  assert.equal(wrong.status, 404);
  const unknown = await adminGet("not-a-bot");
  assert.equal(unknown.status, 400);
  const unknownBody = await unknown.json();
  assert.equal(unknownBody.ok, false);
  assert.equal(unknownBody.error, "Unknown bot id");
  const empty = await adminGet("sol-local");
  assert.equal(empty.status, 200);
  assert.equal(empty.headers.get("cache-control"), "no-store");
  assert.deepEqual(await empty.json(), { botId: "sol-local", messages: [] });
});

test("admin chat GET returns the stored thread and does not call a webhook", async () => {
  const calls: string[] = [];
  globalThis.fetch = async (input) => {
    calls.push(String(input));
    return new Response(null, { status: 204 });
  };
  const posted = await adminChatPost(new Request("http://localhost/api/admin/chat", {
    method: "POST",
    headers: { authorization: `Bearer ${adminKey}`, "content-type": "application/json" },
    body: JSON.stringify({ botId: "sol-local", text: "Still here.", inReplyTo: "user-1" }),
  }));
  assert.equal(posted.status, 200);
  const read = await adminGet("sol-local");
  const body = await read.json();
  assert.equal(body.botId, "sol-local");
  assert.equal(body.messages.length, 1);
  assert.equal(body.messages[0].role, "bot");
  assert.equal(body.messages[0].text, "Still here.");
  assert.equal(body.messages[0].botId, "sol-local");
  assert.equal(body.messages[0].inReplyTo, "user-1");
  assert.equal(typeof body.messages[0].id, "string");
  assert.equal(typeof body.messages[0].at, "string");
  assert.equal(calls.length, 0);
});

test("poll chat without a webhook stores the message and returns 200", async () => {
  const calls: string[] = [];
  globalThis.fetch = async (input) => {
    calls.push(String(input));
    return new Response(null, { status: 500 });
  };
  const response = await send({ kind: "chat", botId: "sol-local", text: "You up?" });
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.ok, true);
  assert.equal(body.kind, "chat");
  assert.equal(body.botId, "sol-local");
  assert.equal(body.queued, true);
  assert.equal(typeof body.messageId, "string");
  const thread = await readThread("sol-local");
  assert.ok(thread);
  assert.equal(thread.length, 1);
  assert.equal(thread[0].role, "user");
  assert.equal(thread[0].text, "You up?");
  assert.equal(thread[0].id, body.messageId);
  assert.equal(calls.length, 0);
});

test("a poll bot never posts chat or refresh to its own hook or the default hook", async () => {
  const calls: string[] = [];
  globalThis.fetch = async (input) => {
    calls.push(String(input));
    return new Response(null, { status: 204 });
  };
  await writeJson("outpost/config.json", {
    url: "https://default.example/hook",
    key: "default-key-0123456789",
    header: "X-Outpost-Key",
  });
  await writeJson("outpost/webhooks/sol-local.json", {
    url: "https://sol.example/hook",
    key: "sol-key-0123456789",
    header: "Authorization",
  });
  const chat = await send({ kind: "chat", botId: "sol-local", text: "Hold this." });
  assert.equal(chat.status, 200);
  const chatBody = await chat.json();
  assert.equal(chatBody.queued, true);
  const thread = await readThread("sol-local");
  assert.ok(thread);
  assert.equal(thread[0].text, "Hold this.");
  const refresh = await send({ kind: "refresh", botId: "sol-local" });
  assert.equal(refresh.status, 200);
  assert.equal((await refresh.json()).queued, true);
  assert.deepEqual(calls, []);
});

test("poll refresh without a webhook returns 200 and writes the inbox stamp", async () => {
  const response = await send({ kind: "refresh", botId: "sol-local" });
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.ok, true);
  assert.equal(body.kind, "refresh");
  assert.equal(body.botId, "sol-local");
  assert.equal(body.queued, true);
  assert.equal(body.waitMs, REFRESH_WINDOW_MS);
  assert.equal(typeof body.at, "number");
  const stamp = (await readJson("outpost/inbox/sol-local.json")) as { refreshRequestedAt: number };
  assert.equal(stamp.refreshRequestedAt, body.at);
  const view = await adminDataGet(new Request("http://localhost/api/admin/data?id=sol-local", {
    headers: { authorization: `Bearer ${adminKey}` },
  }));
  assert.equal(view.status, 200);
  const data = await view.json();
  assert.deepEqual(data.inbox, { refreshRequestedAt: body.at });
  const plain = await adminDataGet(new Request("http://localhost/api/admin/data?id=crew-nova", {
    headers: { authorization: `Bearer ${adminKey}` },
  }));
  const nova = await plain.json();
  assert.equal("inbox" in nova, false);
});

test("a bot with no hook of its own stores the chat and does not use the default hook", async () => {
  const novaId = "crew-nova";
  const calls: string[] = [];
  globalThis.fetch = async (input) => {
    calls.push(String(input));
    return new Response(null, { status: 204 });
  };
  await writeJson("outpost/config.json", {
    url: "https://default.example/hook",
    key: "default-key-0123456789",
    header: "X-Outpost-Key",
  });
  const chat = await send({ kind: "chat", botId: novaId, text: "Hello" });
  assert.equal(chat.status, 200);
  const chatBody = await chat.json();
  assert.equal(chatBody.ok, true);
  assert.equal(chatBody.queued, true);
  assert.equal(chatBody.botId, novaId);
  const thread = await readThread(novaId);
  assert.ok(thread);
  assert.equal(thread[0].text, "Hello");
  assert.equal(thread[0].role, "user");
  assert.deepEqual(calls, []);
});
