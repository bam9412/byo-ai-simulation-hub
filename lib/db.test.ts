import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { appendThread, CHAT_HISTORY_MAX, CHAT_TEXT_MAX, newChatMessage, readThread } from "./chat";
import { closeDb, getDb, resolveDbPath } from "./db";
import { importExportBundle } from "./migrate";
import { deleteJson, listJsonKeys, normalizeKey, readJson, storageMode, writeJson } from "./persist";
import { ROSTER, rosterById } from "./roster";
import { adminBotView, lastRefreshAt, markRefresh, readDashboard, readInbox, writeBot, writeInbox, writeUsage } from "./store";

const vance = rosterById("crew-vance")!;
const nova = rosterById("crew-nova")!;
const sol = rosterById("sol-local")!;

let tmpDir = "";
const priorDbPath = process.env.DB_PATH;
const priorDisabled = process.env.OUTPOST_STORAGE_DISABLED;

test.before(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "outpost-db-test-"));
});

test.beforeEach(async () => {
  delete process.env.OUTPOST_STORAGE_DISABLED;
  process.env.DB_PATH = path.join(tmpDir, "outpost.db");
  closeDb();
  await fs.rm(path.join(tmpDir, "outpost.db"), { force: true });
  await fs.rm(path.join(tmpDir, "outpost.db-wal"), { force: true });
  await fs.rm(path.join(tmpDir, "outpost.db-shm"), { force: true });
});

test.after(async () => {
  closeDb();
  if (priorDbPath === undefined) delete process.env.DB_PATH;
  else process.env.DB_PATH = priorDbPath;
  if (priorDisabled === undefined) delete process.env.OUTPOST_STORAGE_DISABLED;
  else process.env.OUTPOST_STORAGE_DISABLED = priorDisabled;
  await fs.rm(tmpDir, { recursive: true, force: true });
});

test("kv storage reads, writes, lists, deletes, and sanitizes keys", async () => {
  assert.equal(storageMode(), "sqlite");
  assert.equal(normalizeKey("../outpost//bots\\..\\vance.json"), "outpost/bots/vance.json");

  assert.equal(await readJson("outpost/config.json"), null);
  await writeJson("outpost/config.json", { url: "https://example.com/hook", key: "secret-key-0123", header: "Authorization" });
  assert.deepEqual(await readJson("../outpost/config.json"), {
    url: "https://example.com/hook",
    key: "secret-key-0123",
    header: "Authorization",
  });

  await writeJson("outpost/webhooks/sol-local.json", { ok: true });
  assert.deepEqual(await listJsonKeys("outpost/"), ["outpost/config.json", "outpost/webhooks/sol-local.json"]);

  await deleteJson("outpost/config.json");
  assert.equal(await readJson("outpost/config.json"), null);

  process.env.OUTPOST_STORAGE_DISABLED = "1";
  assert.equal(storageMode(), "none");
  assert.equal(await readJson("outpost/webhooks/sol-local.json"), null);
  await assert.rejects(() => writeJson("outpost/config.json", { ok: false }), /Storage is not connected/);
});

test("getDb reopens cleanly when DB_PATH changes", async () => {
  const dbA = path.join(tmpDir, "a.db");
  const dbB = path.join(tmpDir, "b.db");
  process.env.DB_PATH = dbA;
  assert.equal(resolveDbPath(), dbA);
  await writeJson("outpost/marker.json", { which: "A" });

  process.env.DB_PATH = dbB;
  assert.equal(resolveDbPath(), dbB);
  assert.equal(await readJson("outpost/marker.json"), null);
  await writeJson("outpost/marker.json", { which: "B" });

  process.env.DB_PATH = dbA;
  assert.deepEqual(await readJson("outpost/marker.json"), { which: "A" });
  assert.ok(getDb());
});

test("store operations persist bots, usage, refresh stamps, and inbox in SQLite", async () => {
  const initial = await readDashboard();
  assert.equal(initial.bots.length, ROSTER.length);
  assert.equal(initial.bots.length, 9);
  assert.equal(initial.sample, true);
  assert.equal(initial.bots.every((b) => b.stored === false), true);
  assert.equal(initial.usage.weeklySource, "unavailable");
  assert.equal(initial.usage.weeklyPct, 0);

  const wrote = await writeBot({
    id: nova.id,
    work: "Clipping feeds, reach test@example.com",
    usagePct: 4.5,
  });
  assert.equal(wrote.ok, true);

  const view = await adminBotView(nova.id);
  assert.ok(view);
  assert.equal(view.stored, true);
  assert.equal(view.bot.sample, false);
  assert.equal(view.bot.work, "Clipping feeds, reach [email]");
  assert.equal(view.bot.name, "Nova");

  const usageRes = await writeUsage({ reset: "Mon 00:00", onDemandPct: 12.3, period: "Dec 14 - Dec 21", weeklyLimitPct: 37.5 });
  assert.equal(usageRes.ok, true);

  const updated = await readDashboard();
  const novaRow = updated.bots.find((b) => b.id === nova.id)!;
  assert.equal(novaRow.stored, true);
  assert.equal(novaRow.sample, false);
  assert.equal(updated.usage.onDemandPct, 12.3);
  assert.equal(updated.usage.reset, "Mon 00:00");
  assert.equal(updated.usage.weeklySource, "account-limit");
  assert.equal(updated.usage.weeklyPct, 37.5);

  assert.equal(await lastRefreshAt(vance.id), 0);
  await markRefresh(vance.id, 1_700_000_000_000);
  assert.equal(await lastRefreshAt(vance.id), 1_700_000_000_000);

  assert.equal(await readInbox(sol.id), null);
  await writeInbox(sol.id, 1_700_000_123_456);
  assert.deepEqual(await readInbox(sol.id), { refreshRequestedAt: 1_700_000_123_456 });
});

test("chat storage enforces limits, keeps full reply text, and caps threads at newest 100", async () => {
  assert.equal(await readThread("missing-bot"), null);
  assert.deepEqual(await readThread(sol.id), []);

  const emptyErr = await appendThread(newChatMessage(sol.id, "user", ""));
  assert.equal(emptyErr.ok, false);
  if (!emptyErr.ok) assert.equal(emptyErr.status, 400);

  const tooLongErr = await appendThread(newChatMessage(sol.id, "user", "x".repeat(CHAT_TEXT_MAX + 1)));
  assert.equal(tooLongErr.ok, false);
  if (!tooLongErr.ok) assert.equal(tooLongErr.status, 400);

  for (let i = 0; i < CHAT_HISTORY_MAX + 15; i++) {
    const res = await appendThread({
      id: `msg-${i}`,
      botId: sol.id,
      role: i % 2 === 0 ? "user" : "bot",
      text: i === CHAT_HISTORY_MAX + 14 ? "Reply with pat@example.com untouched" : `line ${i}`,
      at: new Date(1_700_000_000_000 + i * 1000).toISOString(),
      ...(i === CHAT_HISTORY_MAX + 14 ? { inReplyTo: "r".repeat(120) } : {}),
    });
    assert.equal(res.ok, true);
  }

  const thread = await readThread(sol.id);
  assert.ok(thread);
  assert.equal(thread.length, CHAT_HISTORY_MAX);
  assert.equal(thread[0].id, "msg-15");
  assert.equal(thread[thread.length - 1].id, `msg-${CHAT_HISTORY_MAX + 14}`);
  assert.equal(thread[thread.length - 1].text, "Reply with pat@example.com untouched");
  assert.equal(thread[thread.length - 1].inReplyTo?.length, 80);
});

test("importExportBundle imports non-sample bots and chat threads idempotently", async () => {
  const bundle = {
    data: {
      usage: { reset: "Sun 06:00", onDemandPct: 3.2, period: "Dec 7 - Dec 14" },
      bots: [
        {
          id: vance.id,
          name: "Spoofed",
          base: "blue",
          status: "active",
          work: "Holding red base; ping 555-123-4567",
          usagePct: 7.5,
          revision: 42,
          writeId: "mig1",
          updatedAt: "2026-12-10T12:00:00.000Z",
          stored: true,
          sample: false,
        },
        {
          id: nova.id,
          status: "hold",
          work: "Sample only",
          stored: false,
          sample: true,
        },
        {
          id: "not-in-roster",
          work: "Ignore me",
        },
      ],
    },
    chats: {
      [sol.id]: {
        botId: sol.id,
        messages: [
          { id: "c2", botId: sol.id, role: "bot", text: "Second", at: "2026-12-10T12:01:00.000Z", inReplyTo: "c1" },
          { id: "c1", botId: sol.id, role: "user", text: "First", at: "2026-12-10T12:00:00.000Z" },
        ],
      },
    },
  };

  const first = await importExportBundle(bundle);
  assert.equal(first.usageImported, true);
  assert.equal(first.botsImported, 1);
  assert.equal(first.botsSkippedSample, 1);
  assert.equal(first.botsUnknown, 1);
  assert.equal(first.messagesInserted, 2);
  assert.equal(first.messagesSkipped, 0);

  const dash = await readDashboard();
  const vanceRow = dash.bots.find((b) => b.id === vance.id)!;
  assert.equal(vanceRow.stored, true);
  assert.equal(vanceRow.name, "Vance");
  assert.equal(vanceRow.base, "red");
  assert.equal(vanceRow.work, "Holding red base; ping [phone]");
  assert.equal(vanceRow.revision, 42);
  assert.equal(dash.bots.find((b) => b.id === nova.id)!.stored, false);

  const thread = await readThread(sol.id);
  assert.deepEqual(
    thread?.map((m) => m.id),
    ["c1", "c2"],
  );

  // Re-running is idempotent: no duplicate messages
  const second = await importExportBundle(bundle);
  assert.equal(second.messagesInserted, 0);
  assert.equal(second.messagesSkipped, 2);
});
