import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { POST } from "../app/api/admin/chat/route";
import { readThread } from "./chat";
import { closeDb } from "./db";
import { rosterById } from "./roster";
import { NOTIFY_TEXT_MAX, appendNotifyQuery, notifyQuery, notifySettled, pingNotifyWebhook, scheduleBotReplyNotify } from "./notify";

const vance = rosterById("crew-vance")!;
const hook = "https://notify.example/hook";

test("notify query is bot then text, URL-encoded, clipped to 100 characters", () => {
  assert.equal(NOTIFY_TEXT_MAX, 100);
  assert.equal(notifyQuery("Vance", "Hello & world?"), "bot=Vance&text=Hello%20%26%20world%3F");
  assert.equal(appendNotifyQuery(`${hook}`, "Vance", "Hello & world?"), `${hook}?bot=Vance&text=Hello%20%26%20world%3F`);
  assert.equal(
    appendNotifyQuery(`${hook}?keep=1`, "Blue Base", "Hello & world?"),
    `${hook}?keep=1&bot=Blue%20Base&text=Hello%20%26%20world%3F`,
  );
  assert.equal(appendNotifyQuery(`${hook}?keep=1#spot`, "Vance", "Hi"), `${hook}?keep=1&bot=Vance&text=Hi#spot`);
  const clipped = `${"a".repeat(99)}&tail`;
  assert.equal(notifyQuery("Jax", clipped), `bot=Jax&text=${"a".repeat(99)}%26`);
  assert.equal(notifyQuery("Jax", clipped).includes("tail"), false);
});

test("a stored bot reply pings NOTIFY_WEBHOOK_URL and a failed ping still stores the reply", async () => {
  const prior = {
    NOTIFY_WEBHOOK_URL: process.env.NOTIFY_WEBHOOK_URL,
    ADMIN_KEY: process.env.ADMIN_KEY,
    DB_PATH: process.env.DB_PATH,
    OUTPOST_STORAGE_DISABLED: process.env.OUTPOST_STORAGE_DISABLED,
  };
  const originalFetch = globalThis.fetch;
  const originalError = console.error;
  const logged: unknown[][] = [];
  console.error = (...args: unknown[]) => {
    logged.push(args);
  };
  const calls: { url: string; method: string | undefined; timeout: boolean }[] = [];
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "outpost-notify-"));
  const dbPath = path.join(tmpDir, "outpost.db");

  const installFetch = (impl: typeof fetch) => {
    globalThis.fetch = impl;
  };

  try {
    delete process.env.OUTPOST_STORAGE_DISABLED;
    process.env.DB_PATH = dbPath;
    process.env.ADMIN_KEY = "test-admin-key-0123456789";
    process.env.NOTIFY_WEBHOOK_URL = hook;
    closeDb();

    installFetch(async () => {
      throw new Error(`connect failed ${hook}`);
    });
    const reply = `Hello & world? ${"x".repeat(120)}`;
    const failed = await postReply(reply);
    assert.equal(failed.status, 200);
    await notifySettled();
    const body = await failed.json();
    assert.equal(body.ok, true);
    assert.equal(body.botId, vance.id);
    assert.equal(logged.length, 0);

    calls.length = 0;
    installFetch(async (input, init) => {
      calls.push({
        url: String(input),
        method: init?.method,
        timeout: init?.signal instanceof AbortSignal,
      });
      return new Response(null, { status: 204 });
    });
    const stored = await postReply(reply);
    assert.equal(stored.status, 200);
    await notifySettled();
    assert.equal(calls.length, 1);
    assert.equal(calls[0].method, "GET");
    assert.equal(calls[0].timeout, true);
    assert.equal(calls[0].url, appendNotifyQuery(hook, vance.name, reply));
    assert.equal(calls[0].url, `${hook}?${notifyQuery(vance.name, reply)}`);
    assert.equal(calls[0].url.includes(reply), false);
    const saved = await readThread(vance.id);
    assert.ok(saved);
    assert.equal(saved.at(-1)?.text, reply);
    assert.equal(saved.at(-1)?.role, "bot");

    calls.length = 0;
    process.env.NOTIFY_WEBHOOK_URL = "  ";
    const skipped = await postReply("No ping for a blank hook.");
    assert.equal(skipped.status, 200);
    await notifySettled();
    assert.equal(calls.length, 0);

    process.env.NOTIFY_WEBHOOK_URL = hook;
    const denied = await postReply("Nope.", "wrong-key");
    assert.equal(denied.status, 404);
    await notifySettled();
    assert.equal(calls.length, 0);

    process.env.OUTPOST_STORAGE_DISABLED = "1";
    const unstored = await postReply("Storage is down.");
    assert.equal(unstored.status, 503);
    await notifySettled();
    assert.equal(calls.length, 0);
    assert.equal(logged.length, 0);
    delete process.env.OUTPOST_STORAGE_DISABLED;

    await pingNotifyWebhook("Mira", "direct & ping");
    await notifySettled();
    assert.equal(calls.at(-1)?.url, `${hook}?bot=Mira&text=direct%20%26%20ping`);
    scheduleBotReplyNotify("Orin", "scheduled");
    await notifySettled();
    assert.equal(calls.at(-1)?.url, `${hook}?bot=Orin&text=scheduled`);
    assert.equal(calls.at(-1)?.method, "GET");
  } finally {
    globalThis.fetch = originalFetch;
    console.error = originalError;
    for (const [key, value] of Object.entries(prior)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    closeDb();
    await fs.rm(tmpDir, { recursive: true, force: true });
    await notifySettled();
  }
});

function postReply(text: string, key = "test-admin-key-0123456789") {
  return POST(
    new Request("http://localhost/api/admin/chat", {
      method: "POST",
      headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
      body: JSON.stringify({ botId: vance.id, text, inReplyTo: "message-1" }),
    }),
  );
}
