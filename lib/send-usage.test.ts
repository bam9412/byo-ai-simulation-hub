import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test, { mock } from "node:test";
import { closeDb } from "./db";
import { deleteJson, readJson, writeJson } from "./persist";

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

type Call = {
  url: string;
  method: string | undefined;
  cache: RequestCache | undefined;
  headers: Record<string, string>;
  body: Record<string, unknown>;
  timeout: boolean;
};

const calls: Call[] = [];
const logged: unknown[][] = [];
let tmpDir = "";

const defaultHook = {
  url: "https://default.example/hook",
  key: "default-key-0123456789",
  header: "X-Outpost-Key",
};
const novaHook = {
  url: "https://nova.example/hook",
  key: "nova-key-0123456789",
  header: "X-Nova-Key",
};
const vanceHook = {
  url: "https://vance.example/hook",
  key: "vance-key-0123456789",
  header: "Authorization",
};
const orinHook = {
  url: "https://orin.example/hook",
  key: "orin-key-0123456789",
  header: "Authorization",
};

let POST: (req: Request) => Promise<Response>;
let usagePingSettled: () => Promise<void>;
let novaId = "";
let vanceId = "";
let orinId = "";
let originalFetch: typeof fetch;
const originalConsole = {
  error: console.error,
  log: console.log,
  warn: console.warn,
  info: console.info,
};
const priorEnv = {
  DB_PATH: process.env.DB_PATH,
  OUTPOST_STORAGE_DISABLED: process.env.OUTPOST_STORAGE_DISABLED,
  WEBHOOK_URL: process.env.WEBHOOK_URL,
  WEBHOOK_KEY: process.env.WEBHOOK_KEY,
  WEBHOOK_KEY_HEADER: process.env.WEBHOOK_KEY_HEADER,
  SESSION_SECRET: process.env.SESSION_SECRET,
  CONTROL_ACCESS_TOKEN: process.env.CONTROL_ACCESS_TOKEN,
};

function headerRecord(headers: HeadersInit | undefined): Record<string, string> {
  if (!headers) return {};
  if (headers instanceof Headers) {
    const out: Record<string, string> = {};
    headers.forEach((value, key) => {
      out[key] = value;
    });
    return out;
  }
  if (Array.isArray(headers)) return Object.fromEntries(headers);
  return { ...headers };
}

function installFetch(decide?: (body: Record<string, unknown>) => Promise<Response> | Response) {
  globalThis.fetch = async (input, init) => {
    const body = JSON.parse(String(init?.body || "{}")) as Record<string, unknown>;
    const call: Call = {
      url: String(input),
      method: init?.method,
      cache: init?.cache,
      headers: headerRecord(init?.headers),
      body,
      timeout: init?.signal instanceof AbortSignal,
    };
    calls.push(call);
    if (decide) return decide(body);
    return new Response(null, { status: 204 });
  };
}

function send(body: unknown) {
  return POST(
    new Request("http://localhost/api/send", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }),
  );
}

async function writeRel(rel: string, value: unknown) {
  await writeJson(rel, value);
}

async function clearRefresh(id: string) {
  await deleteJson(`outpost/refresh/${id}.json`);
}

function usageCalls() {
  return calls.filter((call) => call.body.command === "usage");
}

const secrets = [defaultHook.url, defaultHook.key, novaHook.url, novaHook.key, vanceHook.url, vanceHook.key, orinHook.url, orinHook.key];

function assertNoSecrets(body: unknown) {
  const text = JSON.stringify(body);
  for (const secret of secrets) assert.equal(text.includes(secret), false);
}

function assertQuiet() {
  const noise = logged.filter((entry) => !String(entry[0] ?? "").includes("ExperimentalWarning"));
  assert.equal(noise.length, 0);
  const text = JSON.stringify(logged);
  for (const secret of secrets) assert.equal(text.includes(secret), false);
}

test.before(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "outpost-send-usage-"));
  process.env.DB_PATH = path.join(tmpDir, "outpost.db");
  delete process.env.OUTPOST_STORAGE_DISABLED;
  delete process.env.WEBHOOK_URL;
  delete process.env.WEBHOOK_KEY;
  delete process.env.WEBHOOK_KEY_HEADER;
  process.env.SESSION_SECRET = "test-session-secret-0123456789";
  process.env.CONTROL_ACCESS_TOKEN = "test-access-token-0123456789abcdef";
  console.error = (...args: unknown[]) => logged.push(args);
  console.log = (...args: unknown[]) => logged.push(args);
  console.warn = (...args: unknown[]) => logged.push(args);
  console.info = (...args: unknown[]) => logged.push(args);
  originalFetch = globalThis.fetch;
  const auth = await import("./auth");
  session.token = auth.makeToken();
  ({ POST } = await import("../app/api/send/route"));
  ({ usagePingSettled } = await import("./usagePing"));
  const roster = await import("./roster");
  novaId = roster.rosterById("crew-nova")!.id;
  vanceId = roster.rosterById("crew-vance")!.id;
  orinId = roster.rosterById("crew-orin")!.id;
  assert.equal(roster.ROSTER.some((spot) => spot.name === "Nova" && spot.id === novaId), true);
});

test.beforeEach(async () => {
  calls.length = 0;
  logged.length = 0;
  closeDb();
  await fs.rm(path.join(tmpDir, "outpost.db"), { force: true });
  await fs.rm(path.join(tmpDir, "outpost.db-wal"), { force: true });
  await fs.rm(path.join(tmpDir, "outpost.db-shm"), { force: true });
  await writeRel("outpost/config.json", defaultHook);
  await writeRel(`outpost/webhooks/${novaId}.json`, novaHook);
  await writeRel(`outpost/webhooks/${vanceId}.json`, vanceHook);
  await writeRel(`outpost/webhooks/${orinId}.json`, orinHook);
  installFetch();
  session.token = (await import("./auth")).makeToken();
});

test.after(async () => {
  globalThis.fetch = originalFetch;
  console.error = originalConsole.error;
  console.log = originalConsole.log;
  console.warn = originalConsole.warn;
  console.info = originalConsole.info;
  closeDb();
  for (const [key, value] of Object.entries(priorEnv)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  await fs.rm(tmpDir, { recursive: true, force: true });
  await usagePingSettled();
});

test("refresh of another bot also posts one usage command to the default webhook", async () => {
  const response = await send({ kind: "refresh", botId: novaId });
  const body = await response.json();
  await usagePingSettled();
  assert.equal(response.status, 200);
  assert.equal(body.ok, true);
  assert.equal(body.kind, "refresh");
  assert.equal(body.botId, novaId);
  assert.equal(body.waitMs, 300000);
  assert.equal(typeof body.at, "number");
  assert.deepEqual(Object.keys(body).sort(), ["at", "botId", "kind", "ok", "waitMs"]);
  assertNoSecrets(body);
  assert.equal(calls.length, 2);
  assert.deepEqual(calls[0].body, {
    source: "outpost-control",
    command: "refresh",
    botId: novaId,
    botName: "Nova",
    targetBotId: novaId,
    text: `Refresh only this bot: Nova (${novaId})`,
  });
  assert.equal(calls[0].url, novaHook.url);
  assert.equal(calls[0].method, "POST");
  assert.equal(calls[0].cache, "no-store");
  assert.equal(calls[0].timeout, true);
  assert.equal(calls[0].headers["Content-Type"], "application/json");
  assert.equal(calls[0].headers["X-Nova-Key"], novaHook.key);
  assert.equal(calls[0].headers.Authorization, undefined);
  assert.equal(usageCalls().length, 1);
  assert.equal(calls[1].url, defaultHook.url);
  assert.deepEqual(calls[1].body, {
    source: "outpost-control",
    command: "usage",
    targetBotId: vanceId,
    botId: vanceId,
  });
  assert.deepEqual(Object.keys(calls[1].body), ["source", "command", "targetBotId", "botId"]);
  assert.equal(calls[1].method, "POST");
  assert.equal(calls[1].cache, "no-store");
  assert.equal(calls[1].timeout, true);
  assert.deepEqual(calls[1].headers, {
    "Content-Type": "application/json",
    "X-Outpost-Key": defaultHook.key,
  });
  assertQuiet();
  const stamp = (await readJson(`outpost/refresh/${novaId}.json`)) as { at: number };
  assert.equal(stamp.at, body.at);

  calls.length = 0;
  const limited = await send({ kind: "refresh", botId: novaId });
  const limitedBody = await limited.json();
  await usagePingSettled();
  assert.equal(limited.status, 429);
  assert.equal(limitedBody.limited, true);
  assert.equal(calls.length, 0);

  await deleteJson(`outpost/webhooks/${novaId}.json`);
  await clearRefresh(novaId);
  calls.length = 0;
  const viaDefault = await send({ kind: "refresh", botId: novaId });
  const viaBody = await viaDefault.json();
  await usagePingSettled();
  assert.equal(viaDefault.status, 200);
  assert.equal(viaBody.kind, "refresh");
  assert.equal(calls.length, 2);
  assert.deepEqual(
    calls.map((call) => call.url),
    [defaultHook.url, defaultHook.url],
  );
  assert.deepEqual(
    calls.map((call) => call.body.command),
    ["refresh", "usage"],
  );
  assert.equal(calls[0].body.targetBotId, novaId);
  assert.deepEqual(calls[1].headers, calls[0].headers);
  assert.deepEqual(calls[1].body, {
    source: "outpost-control",
    command: "usage",
    targetBotId: vanceId,
    botId: vanceId,
  });
  assertQuiet();
});

test("refreshing Vance does not send a second usage ping", async () => {
  const own = await send({ kind: "refresh", botId: vanceId });
  assert.equal(own.status, 200);
  await usagePingSettled();
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, vanceHook.url);
  assert.equal(calls[0].body.command, "refresh");
  assert.equal(calls[0].headers.Authorization, `Bearer ${vanceHook.key}`);
  assert.equal(usageCalls().length, 0);

  await deleteJson(`outpost/webhooks/${vanceId}.json`);
  await clearRefresh(vanceId);
  calls.length = 0;
  const viaDefault = await send({ kind: "refresh", botId: vanceId });
  assert.equal(viaDefault.status, 200);
  await usagePingSettled();
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, defaultHook.url);
  assert.equal(calls[0].body.command, "refresh");
  assert.equal(calls[0].body.targetBotId, vanceId);
  assert.equal(calls[0].headers["X-Outpost-Key"], defaultHook.key);
  assert.equal(usageCalls().length, 0);
});

test("a missing default pair skips the usage ping and a failed refresh does not stamp or ping", async () => {
  await deleteJson("outpost/config.json");
  const refreshed = await send({ kind: "refresh", botId: novaId });
  assert.equal(refreshed.status, 200);
  await usagePingSettled();
  assert.equal(calls.length, 1);
  assert.equal(calls[0].body.command, "refresh");

  await clearRefresh(novaId);
  await deleteJson(`outpost/webhooks/${novaId}.json`);
  calls.length = 0;
  const missing = await send({ kind: "refresh", botId: novaId });
  const missingBody = await missing.json();
  await usagePingSettled();
  assert.equal(missing.status, 503);
  assert.equal(missingBody.error, "Webhook not configured");
  assert.equal(calls.length, 0);

  await writeRel("outpost/config.json", defaultHook);
  await writeRel(`outpost/webhooks/${novaId}.json`, novaHook);
  installFetch(() => new Response("no", { status: 500 }));
  calls.length = 0;
  const failed = await send({ kind: "refresh", botId: novaId });
  const failedBody = await failed.json();
  await usagePingSettled();
  assert.equal(failed.status, 502);
  assert.equal(failedBody.error, "Webhook error 500");
  assert.equal(calls.length, 1);
  assert.equal(calls[0].body.command, "refresh");
  assert.equal(await readJson(`outpost/refresh/${novaId}.json`), null);
});

test("a usage failure or hang does not change the refresh response", async () => {
  installFetch((body) => {
    if (body.command !== "usage") return new Response(null, { status: 204 });
    throw new Error(`connect failed ${defaultHook.url}`);
  });
  const failed = await send({ kind: "refresh", botId: novaId });
  const failedBody = await failed.json();
  await usagePingSettled();
  assert.equal(failed.status, 200);
  assert.equal(failedBody.ok, true);
  assert.equal(failedBody.kind, "refresh");
  assert.equal(failedBody.botId, novaId);
  assertNoSecrets(failedBody);
  assert.equal(logged.length, 0);
  assert.equal(usageCalls().length, 1);

  await clearRefresh(novaId);
  calls.length = 0;
  logged.length = 0;
  installFetch((body) => {
    if (body.command !== "usage") return new Response(null, { status: 204 });
    return new Response("no", { status: 503 });
  });
  const rejected = await send({ kind: "refresh", botId: novaId });
  assert.equal(rejected.status, 200);
  assert.equal((await rejected.json()).kind, "refresh");
  await usagePingSettled();
  assertQuiet();

  await clearRefresh(novaId);
  calls.length = 0;
  installFetch((body) => {
    if (body.command !== "usage") return new Response(null, { status: 204 });
    throw Object.assign(new Error("timed out"), { name: "TimeoutError" });
  });
  const timed = await send({ kind: "refresh", botId: novaId });
  assert.equal(timed.status, 200);
  assert.deepEqual(Object.keys(await timed.json()).sort(), ["at", "botId", "kind", "ok", "waitMs"]);
  await usagePingSettled();

  await clearRefresh(novaId);
  calls.length = 0;
  let releaseUsage: (value: Response) => void = () => {};
  let markUsageStarted: () => void = () => {};
  const usageStarted = new Promise<void>((resolve) => {
    markUsageStarted = resolve;
  });
  const hung = new Promise<Response>((resolve) => {
    releaseUsage = resolve;
  });
  installFetch((body) => {
    if (body.command !== "usage") return new Response(null, { status: 204 });
    markUsageStarted();
    return hung;
  });
  const pending = send({ kind: "refresh", botId: novaId });
  const quick = await Promise.race([
    pending,
    new Promise<Response>((_, reject) => setTimeout(() => reject(new Error("usage ping blocked the refresh response")), 500)),
  ]);
  assert.equal(quick.status, 200);
  const quickBody = await quick.json();
  assert.equal(quickBody.kind, "refresh");
  assert.equal(quickBody.ok, true);
  await Promise.race([
    usageStarted,
    new Promise((_, reject) => setTimeout(() => reject(new Error("usage ping did not start")), 500)),
  ]);
  releaseUsage(new Response(null, { status: 204 }));
  await pending;
  await usagePingSettled();
  assert.equal(usageCalls().length, 1);
  assertQuiet();
});

test("dry run, chat, and request batches do not send a usage ping", async () => {
  session.token = "";
  const hidden = await send({ kind: "refresh", botId: novaId });
  assert.equal(hidden.status, 404);
  await usagePingSettled();
  assert.equal(calls.length, 0);
  session.token = (await import("./auth")).makeToken();

  const dry = await send({ kind: "refresh", botId: novaId, dryRun: true });
  const dryBody = await dry.json();
  await usagePingSettled();
  assert.equal(dry.status, 200);
  assert.equal(dryBody.dryRun, true);
  assert.equal(dryBody.configured, true);
  assert.equal(dryBody.fallback, false);
  assert.equal(calls.length, 0);

  const chat = await send({ kind: "chat", botId: novaId, text: "Status on the canyon?" });
  const chatBody = await chat.json();
  await usagePingSettled();
  assert.equal(chat.status, 200);
  assert.equal(chatBody.kind, "chat");
  assert.equal(calls.length, 1);
  assert.equal(calls[0].body.command, "chat");
  assert.equal(calls[0].url, novaHook.url);
  assert.equal(usageCalls().length, 0);

  calls.length = 0;
  const requests = await send({
    items: [
      `Note — Nova [${novaId}]: clip the reel`,
      `Note — Orin [${orinId}]: hold the draft`,
    ],
  });
  const requestBody = await requests.json();
  await usagePingSettled();
  assert.equal(requests.status, 200);
  assert.deepEqual(requestBody.botIds, [orinId, novaId]);
  assert.equal(calls.length, 2);
  assert.deepEqual(
    calls.map((call) => call.body.command),
    ["requests", "requests"],
  );
  assert.equal(usageCalls().length, 0);
  assertQuiet();
});
