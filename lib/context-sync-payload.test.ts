import test from "node:test";
import assert from "node:assert/strict";
import { isSensitiveLine, maskSensitive, filterSyncMessages, buildPullPayload, buildSendPayload, SYNC_LAST, SYNC_SCAN, type SyncMessage } from "./context-sync";
import { ROSTER } from "./roster";
import { newChatMessage } from "./chat";

const vance = ROSTER.find(s => s.slug === "vance")!;
const jax = ROSTER.find(s => s.slug === "jax")!;

test("isSensitiveLine: true for sensitive lines", () => {
  assert.ok(isSensitiveLine("my password is x"));
  assert.ok(isSensitiveLine("pin 1234"));
  assert.ok(isSensitiveLine("deposit 300 today"));
  assert.ok(isSensitiveLine("300 deposited"));
  assert.ok(isSensitiveLine("a".repeat(32) + "b"));
  assert.ok(isSensitiveLine("nsfw"));
});

test("isSensitiveLine: false for non-sensitive lines", () => {
  assert.ok(!isSensitiveLine("plain update on milestone 2"));
  assert.ok(!isSensitiveLine("call mom tomorrow"));
});

test("isSensitiveLine: repeated calls with same sensitive string stay true", () => {
  const sensitive = "my password is x";
  assert.ok(isSensitiveLine(sensitive));
  assert.ok(isSensitiveLine(sensitive));
});

test("maskSensitive: masks email, phone number, $ amount, and plain text", () => {
  assert.strictEqual(maskSensitive("email@example.com"), "[redacted]");
  assert.strictEqual(maskSensitive("(555) 123-4567"), "[redacted]");
  assert.strictEqual(maskSensitive("555-123-4567"), "[redacted]");
  assert.strictEqual(maskSensitive("$12.50"), "[redacted]");
  assert.strictEqual(maskSensitive("20 dollars"), "[redacted]");
  assert.strictEqual(maskSensitive("plain text"), "plain text");
});

test("filterSyncMessages: counts dropped and masked correctly, preserves role and at, keeps order", () => {
  const messages: SyncMessage[] = [
    { role: "user", text: "my password is x", at: "2023-10-01T00:00:00Z" },
    { role: "bot", text: "call mom tomorrow", at: "2023-10-02T00:00:00Z" },
    { role: "user", text: "deposit 300 today", at: "2023-10-03T00:00:00Z" },
  ];
  const result = filterSyncMessages(messages);
  assert.strictEqual(result.dropped, 2);
  assert.strictEqual(result.masked, 0);
  assert.strictEqual(result.clean.length, 1);
  assert.strictEqual(result.clean[0].role, "bot");
  assert.strictEqual(result.clean[0].text, "call mom tomorrow");
  assert.strictEqual(result.clean[0].at, "2023-10-02T00:00:00Z");
});

test("buildPullPayload: source, command, sync_request, botId, targetBotId, botSlug, botName, limit, reply, text", () => {
  const payload = buildPullPayload(jax);
  assert.strictEqual(payload.source, "outpost-control");
  assert.strictEqual(payload.command, "context_sync");
  assert.strictEqual(payload.sync_request, "pull_from_chat");
  assert.strictEqual(payload.botId, jax.id);
  assert.strictEqual(payload.targetBotId, jax.id);
  assert.strictEqual(payload.botSlug, "jax");
  assert.strictEqual(payload.botName, "Jax");
  assert.strictEqual(payload.limit, 10);
  assert.deepStrictEqual(payload.reply, { method: "POST", path: "/api/admin/chat", botId: jax.id });
  assert.match(payload.text, /Jax/);
});

test("buildSendPayload: messages listed as '1. [you] ...' for role user and '2. [Vance] ...' for role bot; filtered.dropped equals dropped; limit 10; with empty messages the text contains '(The board thread has no recent non-sensitive messages.)'", () => {
  const messages: SyncMessage[] = [
    { role: "user", text: "hello", at: "2023-10-01T00:00:00Z" },
    { role: "bot", text: "world", at: "2023-10-02T00:00:00Z" },
  ];
  const payload = buildSendPayload(vance, messages, 0);
  assert.strictEqual(payload.messages.length, 2);
  assert.strictEqual(payload.messages[0].text, "hello");
  assert.strictEqual(payload.messages[1].text, "world");
  assert.strictEqual(payload.filtered.dropped, 0);
  assert.strictEqual(payload.limit, 10);
  assert.match(payload.text, /1\. \[you\] hello/);
  assert.match(payload.text, /2\. \[Vance\] world/);

  const emptyPayload = buildSendPayload(vance, [], 0);
  assert.match(emptyPayload.text, /\(The board thread has no recent non-sensitive messages\.\)/);
});

test("SYNC_LAST and SYNC_SCAN constants", () => {
  assert.strictEqual(SYNC_LAST, 10);
  assert.strictEqual(SYNC_SCAN, 60);
});

test("newChatMessage: id is 16 hex chars; botId/role/text kept; at is a valid ISO date; inReplyTo is clipped to 80 chars; videoId only kept if it matches /^[a-zA-Z0-9_-]{1,80}$/ (bad videoId like '../x' or 'a b' is omitted); optional fields absent when not given; two calls give different ids", () => {
  const msg1 = newChatMessage("botId", "user", "text", "a".repeat(81), "validVideoId");
  const msg2 = newChatMessage("botId", "bot", "text", "b".repeat(81), "../x");
  assert.match(msg1.id, /^[a-f0-9]{16}$/);
  assert.match(msg2.id, /^[a-f0-9]{16}$/);
  assert.notStrictEqual(msg1.id, msg2.id);
  assert.strictEqual(msg1.botId, "botId");
  assert.strictEqual(msg1.role, "user");
  assert.strictEqual(msg1.text, "text");
  assert.match(msg1.at, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
  assert.strictEqual(msg1.inReplyTo, "a".repeat(80));
  assert.strictEqual(msg1.videoId, "validVideoId");
  assert.strictEqual(msg2.videoId, undefined);
});

test("newChatMessage: omitted optional fields are absent and unsafe video ids are dropped", () => {
  const plain = newChatMessage("botId", "user", "hi");
  assert.strictEqual("inReplyTo" in plain, false);
  assert.strictEqual("videoId" in plain, false);
  assert.strictEqual(newChatMessage("botId", "bot", "hi", undefined, "a b").videoId, undefined);
  assert.strictEqual(newChatMessage("botId", "bot", "hi", undefined, "ok_id-1").videoId, "ok_id-1");
});

test("filterSyncMessages masks contact details in otherwise safe lines", () => {
  const r = filterSyncMessages([{ role: "user", text: "email a.b@example.com", at: "t" }]);
  assert.strictEqual(r.dropped, 0);
  assert.strictEqual(r.masked, 1);
  assert.strictEqual(r.clean[0].text, "email [redacted]");
});
