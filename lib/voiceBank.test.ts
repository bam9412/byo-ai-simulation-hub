import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { categoryOf, pickVoiceLine, voicePool, voiceCaptionText } from "./voiceBank";
import { cleanHistory, fallbackReply, isTalkSlug, TALK_SLUGS } from "./talk";

describe("voice bank variants", () => {
  it("maps trigger ids to categories", () => {
    assert.equal(categoryOf("greeting"), "greeting");
    assert.equal(categoryOf("greeting-3"), "greeting");
    assert.equal(categoryOf("pair-jax"), "pair-jax");
  });
  it("keeps original clip ids and adds variants", () => {
    for (const slug of TALK_SLUGS) {
      const pool = voicePool(slug, "greeting");
      assert.ok(pool.includes("greeting"), slug);
      assert.ok(pool.length >= 1);
    }
  });
  it("does not repeat the previous pick when alternatives exist", () => {
    const pool = voicePool("vance", "idle");
    if (pool.length < 2) return;
    let last = pickVoiceLine("vance", "idle");
    for (let i = 0; i < 30; i++) {
      const next = pickVoiceLine("vance", "idle");
      assert.notEqual(next, last);
      last = next;
    }
  });
  it("pair lines resolve to their own clip", () => {
    assert.deepEqual(voicePool("vance", "pair-jax"), ["pair-jax"]);
  });
  it("captions return the Nova line text", () => {
    const text = voiceCaptionText("nova", "greeting");
    assert.ok(text.length > 0);
  });
});

describe("free talk helpers", () => {
  it("recognizes the nine bots", () => {
    assert.equal(TALK_SLUGS.length, 9);
    assert.ok(isTalkSlug("nova"));
    assert.ok(!isTalkSlug("nobody"));
  });
  it("sanitizes history", () => {
    const h = cleanHistory([{ role: "user", text: " hi " }, { role: "system", text: "x" }, { role: "bot", text: "yo" }, null, "bad"]);
    assert.deepEqual(h, [{ role: "user", text: "hi" }, { role: "bot", text: "yo" }]);
  });
  it("fallback replies are in character", () => {
    const f = fallbackReply("nova");
    assert.equal(f.engine, "offline");
    assert.ok(f.reply.length > 0);
    assert.equal(fallbackReply("vance").engine, "offline");
  });
});
