import test from "node:test";
import assert from "node:assert/strict";
import { createVoiceStore, joinVoice, leaveVoice, pollVoice, pruneVoice, signalVoice, VOICE_QUEUE_LIMIT, VOICE_TTL_MS, VOICE_PEER_LIMIT } from "./voiceStore";
const a = "peer_0001", b = "peer_0002", c = "peer_0003";
test("voice join and leave manage peers and queued messages", () => {
  const s = createVoiceStore(); assert.deepEqual(joinVoice(s, a, 1), { ok: true, peers: [] }); assert.deepEqual(joinVoice(s, b, 2), { ok: true, peers: [a] });
  signalVoice(s, a, b, "offer", { sdp: "x" }, 3); leaveVoice(s, a); assert.deepEqual(pollVoice(s, b, 4), { messages: [], peers: [] }); assert.equal(s.peers.has(a), false);
});
test("signals are delivered only to recipient and poll drains", () => {
  const s = createVoiceStore(); joinVoice(s, a, 1); joinVoice(s, b, 1); joinVoice(s, c, 1);
  assert.equal(signalVoice(s, a, b, "offer", "sdp", 2), "ok"); assert.deepEqual(pollVoice(s, c, 3).messages, []);
  assert.deepEqual(pollVoice(s, b, 4).messages, [{ from: a, kind: "offer", data: "sdp" }]); assert.deepEqual(pollVoice(s, b, 5).messages, []);
});
test("TTL pruning removes peers and their addressed queues", () => {
  const s = createVoiceStore(); joinVoice(s, a, 100); joinVoice(s, b, 100); signalVoice(s, a, b, "answer", "x", 101);
  pruneVoice(s, 101 + VOICE_TTL_MS + 1); assert.equal(s.peers.size, 0); assert.equal(s.queues.size, 0);
});
test("id and kind validation rejects malformed values", () => {
  const s = createVoiceStore(); assert.throws(() => joinVoice(s, "bad", 1)); joinVoice(s, a, 1); joinVoice(s, b, 1);
  assert.throws(() => signalVoice(s, a, b, "candidate", {}, 2)); assert.throws(() => signalVoice(s, a, a, "offer", {}, 2));
});
test("queues drop oldest at cap and ICE bursts cap at 32", () => {
  const s = createVoiceStore(); joinVoice(s, a, 1); joinVoice(s, b, 1);
  for (let i = 0; i < VOICE_QUEUE_LIMIT + 4; i++) signalVoice(s, a, b, "offer", String(i), 2 + i);
  const messages = pollVoice(s, b, 100); assert.equal(messages.messages.length, VOICE_QUEUE_LIMIT); assert.equal(messages.messages[0].data, "4");
  for (let i = 0; i < 40; i++) signalVoice(s, a, b, "ice", { candidate: String(i) }, 101 + i);
  assert.equal(pollVoice(s, b, 200).messages.length, 32);
});
test("peer limit is enforced", () => {
  const s = createVoiceStore(); for (let i = 0; i < VOICE_PEER_LIMIT; i++) assert.equal(joinVoice(s, `peer_${String(i).padStart(4, "0")}`, 1).ok, true);
  assert.equal(joinVoice(s, "peer_9999", 1).ok, false);
});
