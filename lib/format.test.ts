import test from "node:test";
import type * as Fmt from "./format";
let formatWhen: typeof Fmt.formatWhen, formatLeft: typeof Fmt.formatLeft, botSig: typeof Fmt.botSig;
import assert from "node:assert/strict";

// Unset NEXT_PUBLIC_TIMEZONE before loading ./format so TZ is "America/Chicago"
delete process.env.NEXT_PUBLIC_TIMEZONE;
test.before(async () => { ({ formatWhen, formatLeft, botSig } = await import("./format")); });

test("formatWhen: empty string returns em dash", () => {
  assert.strictEqual(formatWhen(""), "—");
});

test("formatWhen: invalid string returns unchanged", () => {
  assert.strictEqual(formatWhen("not a date"), "not a date");
});

test("formatWhen: UTC ISO timestamp formats in Chicago time (CST)", () => {
  const iso = "2026-12-23T18:05:00Z";
  const expected = "Dec 23, 12:05 PM";
  assert.strictEqual(formatWhen(iso).replace(/\u202f|\u00a0/g, " "), expected);
});

test("formatWhen: UTC ISO timestamp formats in Chicago time (CDT) in summer", () => {
  const iso = "2026-07-04T17:30:00Z";
  const expected = "Jul 4, 12:30 PM";
  assert.strictEqual(formatWhen(iso).replace(/\u202f|\u00a0/g, " "), expected);
});

test("formatWhen: midnight shows '12:xx AM'", () => {
  const iso = "2026-12-23T06:05:00Z"; // 00:05 CST
  const expected = "Dec 23, 12:05 AM";
  assert.strictEqual(formatWhen(iso).replace(/\u202f|\u00a0/g, " "), expected);
});

test("formatLeft: 0 returns '0:00'", () => {
  assert.strictEqual(formatLeft(0), "0:00");
});

test("formatLeft: negative returns '0:00'", () => {
  assert.strictEqual(formatLeft(-100), "0:00");
});

test("formatLeft: 999 ms rounds up to '0:01'", () => {
  assert.strictEqual(formatLeft(999), "0:01");
});

test("formatLeft: 1000 ms returns '0:01'", () => {
  assert.strictEqual(formatLeft(1000), "0:01");
});

test("formatLeft: 65000 ms returns '1:05'", () => {
  assert.strictEqual(formatLeft(65000), "1:05");
});

test("formatLeft: 600000 ms returns '10:00'", () => {
  assert.strictEqual(formatLeft(600000), "10:00");
});

test("formatLeft: 59999 ms returns '1:00'", () => {
  assert.strictEqual(formatLeft(59999), "1:00");
});

test("botSig: returns revision and writeId", () => {
  const bot = { revision: 3, writeId: "abc" };
  assert.strictEqual(botSig(bot), "3:abc");
});

test("botSig: empty writeId returns revision and colon", () => {
  const bot = { revision: 3, writeId: "" };
  assert.strictEqual(botSig(bot), "3:");
});
