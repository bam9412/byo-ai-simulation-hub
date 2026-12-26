import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test, { mock } from "node:test";
import { closeDb, getDb } from "../../../lib/db";
import { filterSyncMessages, lastCleanThreadMessages } from "../../../lib/context-sync";
let makeToken: () => string;
const session = { token: "" };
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

let GET: (req: Request) => Promise<Response>;
let POST: (req: Request) => Promise<Response>;

const vance = "crew-vance";
const jax = "crew-jax";
const sol = "sol-local";

let tmpDir = "";
const prior: Record<string, string | undefined> = {};
let originalFetch: typeof fetch;
const calls: { url: string; body: any }[] = [];

test.before(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "outpost-context-sync-"));
  for (const k of ["DB_PATH", "SESSION_SECRET", "CONTROL_ACCESS_TOKEN", "BACKUP_MODE"]) prior[k] = process.env[k];
  process.env.DB_PATH = path.join(tmpDir, "outpost.db");
  process.env.SESSION_SECRET = "test-session-secret-0123456789abcdef";
  process.env.CONTROL_ACCESS_TOKEN = "test-access-token-0123456789abcdef";
  delete process.env.BACKUP_MODE;
  ({ GET, POST } = await import("./route"));
  ({ makeToken } = await import("../../../lib/auth"));
  originalFetch = globalThis.fetch;
  globalThis.fetch = (async (url: any, init: any) => {
    calls.push({ url: String(url), body: JSON.parse(String(init?.body || "{}")) });
    return new Response("{}", { status: 200 });
  }) as typeof fetch;
});

test.beforeEach(async () => {
  closeDb();
  calls.length = 0;
  for (const suffix of ["", "-wal", "-shm"]) await fs.rm(path.join(tmpDir, "outpost.db" + suffix), { force: true });
  const db = getDb();
  const put = (key: string, value: unknown) =>
    db.prepare("INSERT INTO kv (key, value, updated_at) VALUES (?, ?, ?)").run(key, JSON.stringify(value), new Date().toISOString());
  put("outpost/config.json", { url: "https://example.invalid/vance", key: "vance-test-key", header: "Authorization" });
  put("outpost/webhooks/" + jax + ".json", { url: "https://example.invalid/jax", key: "jax-test-key", header: "Authorization" });
  const ins = db.prepare("INSERT INTO messages (id, bot_id, role, text, at) VALUES (?, ?, ?, ?, ?)");
  for (let i = 1; i <= 12; i++) {
    ins.run("s" + i, vance, i % 2 ? "user" : "bot", "vance board line " + i, "2026-12-20T10:" + String(i).padStart(2, "0") + ":00Z");
  }
  ins.run("s13", vance, "user", "my password is hunter2", "2026-12-20T10:13:00Z");
  ins.run("s14", vance, "bot", "call me at 402-555-0134", "2026-12-20T10:14:00Z");
  ins.run("s15", vance, "user", "the pin is 4321", "2026-12-20T10:15:00Z");
  ins.run("g1", jax, "user", "jax only line", "2026-12-20T11:00:00Z");
});

test.after(async () => {
  globalThis.fetch = originalFetch;
  closeDb();
  for (const [k, v] of Object.entries(prior)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  await fs.rm(tmpDir, { recursive: true, force: true });
});

function signIn() {
  session.token = makeToken();
}

function post(body: unknown, authed = true) {
  session.token = authed ? makeToken() : "";
  return POST(new Request("http://localhost/api/context-sync", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  }));
}

test("filter drops secrets, pins, money words and masks contacts", () => {
  const { clean, dropped, masked } = filterSyncMessages([
    { role: "user", text: "my password is x", at: "" },
    { role: "user", text: "pin 1234", at: "" },
    { role: "user", text: "deposit 300 today", at: "" },
    { role: "user", text: "email a.b@example.com", at: "" },
    { role: "bot", text: "plain update on milestone 2", at: "" },
  ]);
  assert.equal(dropped, 3);
  assert.equal(masked, 1);
  assert.deepEqual(clean.map((m) => m.text), ["email [redacted]", "plain update on milestone 2"]);
});

test("last clean thread messages are filtered and limited to 10", () => {
  const last = lastCleanThreadMessages(vance);
  assert.equal(last.messages.length, 10);
  assert.equal(last.dropped, 2);
  assert.equal(last.masked, 1);
  const joined = JSON.stringify(last.messages);
  assert.ok(!joined.includes("hunter2"));
  assert.ok(!joined.includes("4321"));
  assert.ok(!joined.includes("555-0134"));
  assert.ok(!joined.includes("jax only line"));
  assert.equal(last.messages[last.messages.length - 1].text, "call me at [redacted]");
});

test("unauthenticated requests are 404 and fire nothing", async () => {
  const res = await post({ botId: vance, action: "pull_from_chat" }, false);
  assert.equal(res.status, 404);
  const g = await GET(new Request("http://localhost/api/context-sync?botId=" + vance));
  assert.equal(g.status, 404);
  assert.equal(calls.length, 0);
});

test("GET reports configured bots; Sol (poll) is not configured", async () => {
  signIn();
  const a = await (await GET(new Request("http://localhost/api/context-sync?botId=" + vance))).json();
  assert.equal(a.configured, true);
  const b = await (await GET(new Request("http://localhost/api/context-sync?botId=" + jax))).json();
  assert.equal(b.configured, true);
  const c = await (await GET(new Request("http://localhost/api/context-sync?botId=" + sol))).json();
  assert.equal(c.configured, false);
  assert.equal(calls.length, 0);
});

test("pull_from_chat wakes only that bot with the structured payload", async () => {
  const res = await post({ botId: jax, action: "pull_from_chat" });
  assert.equal(res.status, 200);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "https://example.invalid/jax");
  assert.equal(calls[0].body.sync_request, "pull_from_chat");
  assert.equal(calls[0].body.command, "context_sync");
  assert.equal(calls[0].body.targetBotId, jax);
  assert.equal(calls[0].body.botSlug, "jax");
  assert.equal(calls[0].body.limit, 10);
});

test("send_to_chat sends filtered last messages to Vance via the default webhook", async () => {
  const res = await post({ botId: vance, action: "send_to_chat" });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.count, 10);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "https://example.invalid/vance");
  assert.equal(calls[0].body.sync_request, "send_to_chat");
  assert.equal(calls[0].body.messages.length, 10);
  const sent = JSON.stringify(calls[0].body);
  assert.ok(!sent.includes("hunter2") && !sent.includes("4321") && !sent.includes("555-0134"));
});

test("repeat press within cooldown is rejected; bad action and Sol are rejected", async () => {
  const again = await post({ botId: jax, action: "pull_from_chat" });
  assert.equal(again.status, 429);
  assert.equal((await post({ botId: jax, action: "nope" })).status, 400);
  assert.equal((await post({ botId: sol, action: "pull_from_chat" })).status, 409);
  assert.equal((await post({ botId: "unknown", action: "pull_from_chat" })).status, 400);
  assert.equal(calls.length, 0);
});

test("dryRun returns payload without firing", async () => {
  const res = await post({ botId: jax, action: "send_to_chat", dryRun: true });
  const body = await res.json();
  assert.equal(body.dryRun, true);
  assert.equal(body.payload.sync_request, "send_to_chat");
  assert.equal(calls.length, 0);
});
