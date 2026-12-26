import assert from "node:assert/strict";
import test from "node:test";
import {
  BOARD_POLL_MS,
  BOARD_WAITING_POLL_MS,
  CHAT_AWAIT_POLL_MS,
  CHAT_POLL_MS,
  awaitingChatReply,
  boardPollMs,
  chatPollMs,
} from "./poll";

test("the board poll is about four times slower, and a waiting refresh is the faster of the two", () => {
  assert.equal(BOARD_POLL_MS, 80_000);
  assert.equal(BOARD_WAITING_POLL_MS, 20_000);
  assert.equal(boardPollMs(false), 80_000);
  assert.equal(boardPollMs(true), 20_000);
  assert.ok(BOARD_POLL_MS >= 20_000 * 4);
  assert.ok(BOARD_WAITING_POLL_MS >= 5_000 * 4);
});

test("chat stays on a 10 second loop only while the latest message is unanswered", () => {
  assert.equal(CHAT_POLL_MS, 40_000);
  assert.equal(CHAT_AWAIT_POLL_MS, 10_000);
  assert.equal(awaitingChatReply([]), false);
  assert.equal(awaitingChatReply([{ role: "bot" }]), false);
  assert.equal(awaitingChatReply([{ role: "user" }]), true);
  assert.equal(awaitingChatReply([{ role: "user" }, { role: "bot" }]), false);
  assert.equal(awaitingChatReply([{ role: "bot" }, { role: "user" }]), true);
  assert.equal(chatPollMs(false), 40_000);
  assert.equal(chatPollMs(true), 10_000);
});
