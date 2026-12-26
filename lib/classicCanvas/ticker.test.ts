import test from "node:test";
import assert from "node:assert/strict";
import { buildTickerLines } from "./ticker";

test("ticker orders bots by latest activity time, newest first, with names", () => {
  const lines = buildTickerLines([
    { name: "Bot1", activity: [{ time: "2026-12-23T10:00", text: "Working" }] },
    { name: "Bot2", activity: [{ time: "2026-12-23T09:00", text: "Idle" }, { time: "2026-12-23T08:00", text: "Old" }] },
    { name: "Bot3", activity: [{ time: "2026-12-23T11:00", text: "Sleeping" }] },
  ]);
  assert.deepEqual(lines, ["Bot3: Sleeping", "Bot1: Working", "Bot2: Idle"]);
});

test("ticker falls back to work then status and lists those after active bots", () => {
  const lines = buildTickerLines([
    { name: "Bot1", work: "Patrolling" },
    { name: "Bot2", status: "hold" },
    { name: "Bot3" },
    { name: "Bot4", activity: [{ time: "2026-12-23T01:00", text: "Posted update" }] },
  ]);
  assert.deepEqual(lines, ["Bot4: Posted update", "Bot1: Patrolling", "Bot2: hold"]);
});

test("ticker trims long text and respects max", () => {
  const long = "This is a very long activity text that definitely should be trimmed down to fit the corner feed nicely";
  const lines = buildTickerLines([{ name: "Bot1", activity: [{ time: "1", text: long }] }]);
  assert.equal(lines.length, 1);
  assert.ok(lines[0].endsWith("..."));
  assert.ok(lines[0].length <= "Bot1: ".length + 64);
  const many = buildTickerLines([1, 2, 3, 4, 5].map((i) => ({ name: "B" + i, work: "w" })), 3);
  assert.equal(many.length, 3);
});
