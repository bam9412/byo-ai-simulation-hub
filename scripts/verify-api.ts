#!/usr/bin/env node
/**
 * End-to-end API verification against a local Next.js server on port 43217.
 * Exercises every route, auth/404 behavior, caps/sanitization, 5-minute refresh dedupe,
 * Sol poll inbox, and webhook/notify delivery using throwaway test secrets and a temp SQLite DB.
 *
 * Usage:
 *   npx tsx scripts/verify-api.ts [--base http://127.0.0.1:43217]
 */
import assert from "node:assert/strict";
import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs/promises";
import https from "node:https";
import os from "node:os";
import path from "node:path";
import { ROSTER, rosterById } from "../lib/roster";

const PORT = 43217;
const HOOK_PORT = 43218;
const BASE = `http://127.0.0.1:${PORT}`;

const ACCESS_TOKEN = "test-access-token-verify-0123456789abcdef";
const SESSION_SECRET = "test-session-secret-verify-0123456789abcdef";
const ADMIN_KEY = "test-admin-key-verify-0123456789abcdef";
const DEFAULT_HOOK_KEY = "default-hook-key-0123456789";
const NOVA_HOOK_KEY = "nova-hook-key-0123456789";

const nova = rosterById("crew-nova")!;
const sol = rosterById("sol-local")!;

type RecordedHook = {
  method: string;
  url: string;
  headers: Record<string, string | string[] | undefined>;
  body: unknown;
};

async function startMockHttpsHook(
  tmpDir: string,
): Promise<{ server: https.Server; calls: RecordedHook[]; close: () => Promise<void> }> {
  const keyPath = path.join(tmpDir, "hook.key");
  const certPath = path.join(tmpDir, "hook.crt");
  execFileSync("openssl", [
    "req",
    "-x509",
    "-newkey",
    "rsa:2048",
    "-nodes",
    "-keyout",
    keyPath,
    "-out",
    certPath,
    "-days",
    "1",
    "-subj",
    "/CN=127.0.0.1",
  ]);
  const [key, cert] = await Promise.all([fs.readFile(keyPath), fs.readFile(certPath)]);
  const calls: RecordedHook[] = [];

  const server = https.createServer({ key, cert }, (req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      const raw = Buffer.concat(chunks).toString("utf8");
      let body: unknown = raw;
      try {
        body = raw ? JSON.parse(raw) : null;
      } catch {
        /* keep raw string */
      }
      calls.push({
        method: req.method || "GET",
        url: req.url || "/",
        headers: req.headers,
        body,
      });
      res.statusCode = 204;
      res.end();
    });
  });

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(HOOK_PORT, "127.0.0.1", () => resolve());
  });

  return {
    server,
    calls,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

async function waitForServer(url: string, proc: ChildProcess): Promise<void> {
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    if (proc.exitCode !== null) {
      throw new Error(`Test server exited prematurely with code ${proc.exitCode}`);
    }
    try {
      const res = await fetch(`${url}/robots.txt`);
      if (res.status === 200) return;
    } catch {
      /* retry */
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error("Timed out waiting for local server on port 43217");
}

function stopChild(proc: ChildProcess): Promise<void> {
  return new Promise((resolve) => {
    if (proc.exitCode !== null) return resolve();
    proc.once("exit", () => resolve());
    proc.kill("SIGTERM");
    setTimeout(() => {
      if (proc.exitCode === null) proc.kill("SIGKILL");
      resolve();
    }, 5000).unref();
  });
}

async function main() {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "outpost-api-verify-"));
  const dbPath = path.join(tmpDir, "outpost.db");
  const hook = await startMockHttpsHook(tmpDir);
  let child: ChildProcess | null = null;
  let serverLogs = "";

  try {
    const nextBin = path.join(process.cwd(), "node_modules", ".bin", "next");
    child = spawn(nextBin, ["start", "-p", String(PORT), "-H", "127.0.0.1"], {
      cwd: process.cwd(),
      env: {
        ...process.env,
        NODE_ENV: "production",
        SESSION_SECRET,
        CONTROL_ACCESS_TOKEN: ACCESS_TOKEN,
        ADMIN_KEY,
        DB_PATH: dbPath,
        NOTIFY_WEBHOOK_URL: `https://127.0.0.1:${HOOK_PORT}/notify`,
        NODE_TLS_REJECT_UNAUTHORIZED: "0",
      },
      stdio: ["ignore", "pipe", "pipe"],
    });
    child.stdout?.on("data", (d) => {
      serverLogs += String(d);
    });
    child.stderr?.on("data", (d) => {
      serverLogs += String(d);
    });

    await waitForServer(BASE, child);

    // 1. /robots.txt
    const robots = await fetch(`${BASE}/robots.txt`);
    assert.equal(robots.status, 200);
    const robotsText = await robots.text();
    assert.match(robotsText, /Disallow:\s*\//i);

    // 2. Unauthenticated routes return 404 + noindex
    for (const [method, route] of [
      ["GET", "/"],
      ["GET", "/setup"],
      ["GET", "/wrong-token-value-0123456789012345"],
      ["GET", "/api/data"],
      ["GET", `/api/chat?botId=${nova.id}`],
      ["GET", "/api/setup"],
      ["POST", "/api/setup"],
      ["POST", "/api/send"],
    ] as const) {
      const res = await fetch(`${BASE}${route}`, { method, redirect: "manual" });
      assert.equal(res.status, 404, `${method} ${route} should be 404 without auth`);
      assert.match(res.headers.get("x-robots-tag") || "", /noindex/);
    }

    // 3. Private link entrance sets httpOnly cookie and redirects
    const setupEnter = await fetch(`${BASE}/${ACCESS_TOKEN}?next=setup`, { redirect: "manual" });
    assert.equal(setupEnter.status, 303);
    assert.equal(setupEnter.headers.get("location"), "/setup");

    const enter = await fetch(`${BASE}/${ACCESS_TOKEN}`, { redirect: "manual" });
    assert.equal(enter.status, 303);
    assert.equal(enter.headers.get("location"), "/");
    const setCookie = enter.headers.get("set-cookie") || "";
    assert.match(setCookie, /outpost_session=/);
    assert.match(setCookie, /HttpOnly/i);
    const cookie = setCookie.split(";")[0];

    // 4. Pages render 200 with cookie
    const home = await fetch(`${BASE}/`, { headers: { cookie } });
    assert.equal(home.status, 200);
    const setupPage = await fetch(`${BASE}/setup`, { headers: { cookie } });
    assert.equal(setupPage.status, 200);

    // 5. GET /api/data returns all 9 roster spots
    const dataRes = await fetch(`${BASE}/api/data`, { headers: { cookie } });
    assert.equal(dataRes.status, 200);
    const dashboard = (await dataRes.json()) as { sample: boolean; bots: { id: string; name: string }[] };
    assert.equal(dashboard.sample, true);
    assert.equal(dashboard.bots.length, ROSTER.length);
    assert.equal(dashboard.bots.length, 9);

    // 6. Admin endpoints reject missing/wrong key with 404
    const badAdminGet = await fetch(`${BASE}/api/admin/data`, { headers: { authorization: "Bearer wrong" } });
    assert.equal(badAdminGet.status, 404);
    const badAdminPost = await fetch(`${BASE}/api/admin/data`, {
      method: "POST",
      headers: { authorization: "Bearer wrong", "content-type": "application/json" },
      body: JSON.stringify({ bot: { id: nova.id, work: "nope" } }),
    });
    assert.equal(badAdminPost.status, 404);
    const unknownAdminGet = await fetch(`${BASE}/api/admin/data?id=unknown-bot`, {
      headers: { authorization: `Bearer ${ADMIN_KEY}` },
    });
    assert.equal(unknownAdminGet.status, 400);

    // 7. Admin data POST enforces sanitization, caps, and roster locks
    const longWork = `Contact user@example.com or 415-555-0199 with sk_test_1234567890abcdef ${"w".repeat(500)}`;
    const pushBot = await fetch(`${BASE}/api/admin/data`, {
      method: "POST",
      headers: { authorization: `Bearer ${ADMIN_KEY}`, "content-type": "application/json" },
      body: JSON.stringify({
        bot: {
          id: nova.id,
          name: "Spoofed",
          base: "blue",
          role: "Hacker",
          status: "partial",
          work: longWork,
          lines: Array.from({ length: 10 }, (_, i) => `line ${i} ${"x".repeat(200)}`),
          usagePct: 3.4,
        },
      }),
    });
    assert.equal(pushBot.status, 200);
    const pushed = (await pushBot.json()) as { ok: boolean; sample: boolean };
    assert.equal(pushed.ok, true);
    assert.equal(pushed.sample, false);

    const novaViewRes = await fetch(`${BASE}/api/admin/data?id=${nova.id}`, {
      headers: { authorization: `Bearer ${ADMIN_KEY}` },
    });
    assert.equal(novaViewRes.status, 200);
    const novaView = (await novaViewRes.json()) as {
      stored: boolean;
      bot: { name: string; base: string; role: string; status: string; work: string; lines: string[] };
    };
    assert.equal(novaView.stored, true);
    assert.equal(novaView.bot.name, "Nova");
    assert.equal(novaView.bot.base, "red");
    assert.equal(novaView.bot.role, "X clipping");
    assert.equal(novaView.bot.status, "partial");
    assert.match(novaView.bot.work, /\[email\]/);
    assert.match(novaView.bot.work, /\[phone\]/);
    assert.match(novaView.bot.work, /\[secret\]/);
    assert.ok(novaView.bot.work.length <= 400);
    assert.equal(novaView.bot.lines.length, 6);
    assert.ok(novaView.bot.lines.every((l) => l.length <= 160));

    // 8. Setup routes validate https:// and never echo secrets
    const badSetup = await fetch(`${BASE}/api/setup`, {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ url: "http://insecure.example/hook", key: "long-enough-key-1234" }),
    });
    assert.equal(badSetup.status, 400);

    const saveDefault = await fetch(`${BASE}/api/setup`, {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({
        url: `https://127.0.0.1:${HOOK_PORT}/default`,
        key: DEFAULT_HOOK_KEY,
        header: "X-Outpost-Key",
      }),
    });
    assert.equal(saveDefault.status, 200);
    const saveDefaultText = await saveDefault.text();
    assert.equal(saveDefaultText.includes(DEFAULT_HOOK_KEY), false);

    const saveNova = await fetch(`${BASE}/api/setup`, {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({
        botId: nova.id,
        url: `https://127.0.0.1:${HOOK_PORT}/nova`,
        key: NOVA_HOOK_KEY,
        header: "Authorization",
      }),
    });
    assert.equal(saveNova.status, 200);

    const setupStatus = await fetch(`${BASE}/api/setup`, { headers: { cookie } });
    assert.equal(setupStatus.status, 200);
    const setupText = await setupStatus.text();
    assert.equal(setupText.includes(DEFAULT_HOOK_KEY), false);
    assert.equal(setupText.includes(NOVA_HOOK_KEY), false);
    const setupJson = JSON.parse(setupText) as { configured: boolean; bots: { id: string; configured: boolean }[] };
    assert.equal(setupJson.configured, true);
    assert.equal(setupJson.bots.find((b) => b.id === nova.id)?.configured, true);

    // 9. Refresh triggers webhook + usage ping, and 5-minute dedupe returns 429
    hook.calls.length = 0;
    const refresh1 = await fetch(`${BASE}/api/send`, {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ kind: "refresh", botId: nova.id }),
    });
    assert.equal(refresh1.status, 200);
    const refresh1Body = (await refresh1.json()) as { ok: boolean; waitMs: number };
    assert.equal(refresh1Body.ok, true);
    assert.equal(refresh1Body.waitMs, 300_000);

    // Wait briefly for Next.js `after()` usage ping to land on mock hook
    await new Promise((r) => setTimeout(r, 300));
    assert.equal(hook.calls.some((c) => c.url === "/nova"), true);
    assert.equal(hook.calls.some((c) => c.url === "/default"), true);

    const refresh2 = await fetch(`${BASE}/api/send`, {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ kind: "refresh", botId: nova.id }),
    });
    assert.equal(refresh2.status, 429);
    const refresh2Body = (await refresh2.json()) as { limited: boolean; waitMs: number };
    assert.equal(refresh2Body.limited, true);
    assert.ok(refresh2Body.waitMs > 0);

    // 10. Sol poll inbox: refresh + chat queue without webhooks
    hook.calls.length = 0;
    const solRefresh = await fetch(`${BASE}/api/send`, {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ kind: "refresh", botId: sol.id }),
    });
    assert.equal(solRefresh.status, 200);
    assert.equal((await solRefresh.json()).queued, true);
    assert.equal(hook.calls.length, 0);

    const solData = await fetch(`${BASE}/api/admin/data?id=${sol.id}`, {
      headers: { authorization: `Bearer ${ADMIN_KEY}` },
    });
    assert.equal(solData.status, 200);
    const solJson = (await solData.json()) as { inbox?: { refreshRequestedAt: number } };
    assert.ok(typeof solJson.inbox?.refreshRequestedAt === "number");

    const solChat = await fetch(`${BASE}/api/send`, {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ kind: "chat", botId: sol.id, text: "Status check, Sol." }),
    });
    assert.equal(solChat.status, 200);
    const solChatBody = (await solChat.json()) as { queued: boolean; messageId: string };
    assert.equal(solChatBody.queued, true);

    // 11. Admin chat GET/POST + browser GET /api/chat + notify webhook
    const badAdminChat = await fetch(`${BASE}/api/admin/chat?id=${sol.id}`, {
      headers: { authorization: "Bearer wrong" },
    });
    assert.equal(badAdminChat.status, 404);

    const adminChatGet = await fetch(`${BASE}/api/admin/chat?id=${sol.id}`, {
      headers: { authorization: `Bearer ${ADMIN_KEY}` },
    });
    assert.equal(adminChatGet.status, 200);
    const adminChatJson = (await adminChatGet.json()) as { messages: { id: string; text: string }[] };
    assert.equal(adminChatJson.messages.length, 1);
    assert.equal(adminChatJson.messages[0].id, solChatBody.messageId);

    const tooLongReply = await fetch(`${BASE}/api/admin/chat`, {
      method: "POST",
      headers: { authorization: `Bearer ${ADMIN_KEY}`, "content-type": "application/json" },
      body: JSON.stringify({ botId: sol.id, text: "x".repeat(4001) }),
    });
    assert.equal(tooLongReply.status, 400);

    const adminReply = await fetch(`${BASE}/api/admin/chat`, {
      method: "POST",
      headers: { authorization: `Bearer ${ADMIN_KEY}`, "content-type": "application/json" },
      body: JSON.stringify({
        botId: sol.id,
        text: "Still here, email me at sol@example.com.",
        inReplyTo: solChatBody.messageId,
      }),
    });
    assert.equal(adminReply.status, 200);

    await new Promise((r) => setTimeout(r, 300));
    assert.equal(hook.calls.some((c) => c.method === "GET" && c.url.startsWith("/notify?bot=Sol")), true);

    const userChatGet = await fetch(`${BASE}/api/chat?botId=${sol.id}`, { headers: { cookie } });
    assert.equal(userChatGet.status, 200);
    const userChatJson = (await userChatGet.json()) as { messages: { role: string; text: string; inReplyTo?: string }[] };
    assert.equal(userChatJson.messages.length, 2);
    assert.equal(userChatJson.messages[1].role, "bot");
    assert.equal(userChatJson.messages[1].text, "Still here, email me at sol@example.com.");
    assert.equal(userChatJson.messages[1].inReplyTo, solChatBody.messageId);

    // 12. Request batch validation & cooldown
    const badBatch = await fetch(`${BASE}/api/send`, {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ items: ["No bot id here"] }),
    });
    assert.equal(badBatch.status, 400);

    const goodBatch = await fetch(`${BASE}/api/send`, {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ items: [`Note — Nova [${nova.id}]: check clip`] }),
    });
    assert.equal(goodBatch.status, 200);

    const fastBatch = await fetch(`${BASE}/api/send`, {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ items: [`Note — Nova [${nova.id}]: too fast`] }),
    });
    assert.equal(fastBatch.status, 429);

    console.log("verify-api: ALL CHECKS PASSED against", BASE);
  } catch (err) {
    console.error("verify-api FAILED:", err);
    if (serverLogs) {
      console.error("--- server logs ---\n" + serverLogs.slice(-2000));
    }
    process.exitCode = 1;
  } finally {
    if (child) await stopChild(child);
    await hook.close();
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
}

main();
