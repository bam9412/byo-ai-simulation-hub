import assert from "node:assert/strict";
import test from "node:test";
import { ROSTER, rosterById } from "./roster";
import { sampleBot } from "./sample";
import { clipThread, type ChatMessage } from "./chat";
import {
  REFRESH_WINDOW_MS,
  commandItemOk,
  emptySection,
  groupItemsByBot,
  mergeBot,
  mergeUsage,
  refreshWaitMs,
} from "./rules";

const vance = rosterById("crew-vance")!;
const jax = rosterById("crew-jax")!;

test("refresh wait is per timestamp", () => {
  assert.equal(refreshWaitMs(0, 10_000), 0);
  assert.equal(refreshWaitMs(1_000, 1_000 + 60_000), REFRESH_WINDOW_MS - 60_000);
  assert.equal(refreshWaitMs(1_000, 1_000 + REFRESH_WINDOW_MS), 0);
  assert.equal(REFRESH_WINDOW_MS, 5 * 60 * 1000);
});

test("partial write keeps the other fields and locks the roster", () => {
  const base = emptySection(vance);
  base.status = "hold";
  base.tasks = [{ text: "keep me", state: "todo", owner: "Vance" }];
  const merged = mergeBot(base, { id: vance.id, work: "Updated line", name: "Not Vance", base: "blue" }, "2026-11-06T00:00:00.000Z", 50, "abcd");
  assert.equal(merged.ok, true);
  if (!merged.ok) return;
  assert.equal(merged.bot.work, "Updated line");
  assert.equal(merged.bot.tasks.length, 1);
  assert.equal(merged.bot.tasks[0].text, "keep me");
  assert.equal(merged.bot.name, "Vance");
  assert.equal(merged.bot.base, "red");
  assert.equal(merged.bot.role, "Commander");
  assert.equal(merged.bot.status, "hold");
  assert.equal(merged.bot.sample, false);
  assert.equal(merged.bot.revision, 50);
  assert.equal(merged.bot.writeId, "abcd");
});

test("unknown bot and bad status are rejected or ignored", () => {
  const base = emptySection(vance);
  const unknown = mergeBot(base, { id: "not-a-bot", work: "nope" }, "2026-11-06T00:00:00.000Z", 1, "z");
  assert.equal(unknown.ok, false);
  const bad = mergeBot(base, { id: vance.id, status: "sleeping" }, "2026-11-06T00:00:00.000Z", 2, "z");
  assert.equal(bad.ok, true);
  if (!bad.ok) return;
  assert.equal(bad.bot.status, "active");
});

test("explicit empty task list clears, omitted list does not", () => {
  const base = emptySection(jax);
  base.tasks = [{ text: "Loop A", state: "done" }];
  const cleared = mergeBot(base, { id: jax.id, tasks: [] }, "2026-11-06T00:00:00.000Z", 3, "c");
  assert.equal(cleared.ok, true);
  if (!cleared.ok) return;
  assert.equal(cleared.bot.tasks.length, 0);
  const kept = mergeBot(base, { id: jax.id, usagePct: 2 }, "2026-11-06T00:00:00.000Z", 4, "d");
  assert.equal(kept.ok, true);
  if (!kept.ok) return;
  assert.equal(kept.bot.tasks.length, 1);
  assert.equal(kept.bot.usagePct, 2);
  assert.equal(kept.bot.sample, true);
});

test("emails and phone numbers are scrubbed", () => {
  const base = emptySection(vance);
  const merged = mergeBot(
    base,
    { id: vance.id, work: "Reply to pat@example.com or call 415-555-0134 about the brief." },
    "2026-11-06T00:00:00.000Z",
    5,
    "e",
  );
  assert.equal(merged.ok, true);
  if (!merged.ok) return;
  assert.equal(merged.bot.work.includes("@"), false);
  assert.match(merged.bot.work, /\[email\]/);
  assert.match(merged.bot.work, /\[phone\]/);
  assert.equal(merged.bot.work.includes("415"), false);
});

test("request lines group by bot and keep roster order", () => {
  const grouped = groupItemsByBot([
    `Question — Jax [${jax.id}]: Loop B [jax-reorder]`,
    `Approved — Vance [${vance.id}]: Send the Monday brief [vance-brief]`,
    `Note — Vance [${vance.id}]: File it after the yes`,
    "Approved — someone: hello",
  ]);
  assert.deepEqual(grouped.map((group) => group.id), [vance.id, jax.id]);
  assert.equal(grouped[0].items.length, 2);
  assert.equal(grouped[1].items.length, 1);
});

test("a command line must name exactly one allowlisted bot", () => {
  const line = `Approved — Vance [${vance.id}]: Send the Monday brief [vance-brief]`;
  assert.equal(commandItemOk(line), true);
  assert.equal(commandItemOk("Approved — someone: hello"), false);
  assert.equal(commandItemOk(`both ${vance.id} and ${jax.id}`), false);
  assert.equal(ROSTER.length, 9);
});

test("echo is the eighth allowlisted spot and keeps her roster fields", () => {
  const echo = rosterById("crew-echo");
  assert.ok(echo);
  assert.equal(echo.key, "8");
  assert.equal(echo.slug, "echo");
  assert.equal(echo.name, "Echo");
  assert.equal(echo.base, "red");
  assert.equal(echo.role, "AI Core");
  assert.equal(echo.vehicle, "tank");
  assert.notEqual(echo.fights, false);
  const section = emptySection(echo);
  assert.equal(section.id, echo.id);
  assert.equal(section.name, "Echo");
  assert.equal(section.base, "red");
  assert.equal(section.role, "AI Core");
  assert.equal(section.sample, true);
  const sol = rosterById("sol-local");
  assert.ok(sol);
  assert.equal(sol.key, "9");
  assert.equal(sol.name, "Sol");
  assert.equal(sol.base, "blue");
  assert.equal(sol.role, "Analyst");
  assert.equal(sol.inbox, "poll");
  assert.equal(sol.lead, true);
  assert.equal(sampleBot("sol-local")?.usagePct, 0);
});

test("chat history keeps the newest 100 and the full text", () => {
  const prior: ChatMessage[] = Array.from({ length: 100 }, (_, index) => ({
    id: `m${index}`,
    botId: vance.id,
    role: "user",
    text: `line ${index}`,
    at: "2026-11-06T00:00:00.000Z",
  }));
  const reply: ChatMessage = {
    id: "reply",
    botId: vance.id,
    role: "bot",
    text: "Full reply with pat@example.com and no scrubbing.",
    at: "2026-11-06T00:01:00.000Z",
    inReplyTo: "m99",
  };
  const next = clipThread(prior, reply);
  assert.equal(next.length, 100);
  assert.equal(next[0].id, "m1");
  assert.equal(next[99].text, reply.text);
  assert.equal(next[99].text.includes("pat@example.com"), true);
});

test("usage merge does not invent a weekly total", () => {
  const next = mergeUsage({ reset: "Mon 00:00", onDemandPct: 0, period: "2.11–8.11" }, { onDemandPct: 4 });
  assert.equal("error" in next, false);
  if ("error" in next) return;
  assert.equal(next.onDemandPct, 4);
  assert.equal(next.reset, "Mon 00:00");
  assert.equal(next.period, "2.11–8.11");
});
