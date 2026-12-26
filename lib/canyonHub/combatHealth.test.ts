import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  applyDamage,
  BOT_HIT_DAMAGE,
  createHealthState,
  HIT_FLASH_MS,
  hpBarColor,
  hpFraction,
  isHitFlashing,
  MAX_HP,
  PLAYER_HIT_DAMAGE,
  remainingRespawnMs,
  remainingRespawnSeconds,
  RESPAWN_MS,
  respawnHealth,
  shouldRespawn,
  tickRespawn,
} from "./combatHealth";

describe("combatHealth constants", () => {
  it("defines expected default health, damage, and respawn timings", () => {
    assert.equal(MAX_HP, 100);
    assert.equal(BOT_HIT_DAMAGE, 25);
    assert.ok(PLAYER_HIT_DAMAGE >= 10 && PLAYER_HIT_DAMAGE <= 20);
    assert.equal(RESPAWN_MS, 3500);
  });
});

describe("applyDamage and knockdown", () => {
  it("downs a bot in exactly 4 hits of BOT_HIT_DAMAGE", () => {
    let h = createHealthState();
    assert.equal(h.hp, 100);
    assert.equal(h.knockedDown, false);

    for (let i = 1; i <= 3; i++) {
      const res = applyDamage(h, BOT_HIT_DAMAGE, i * 100);
      h = res.state;
      assert.equal(res.applied, 25);
      assert.equal(res.downed, false);
      assert.equal(h.hp, 100 - i * 25);
      assert.equal(h.knockedDown, false);
      assert.equal(h.hitFlashUntil, i * 100 + HIT_FLASH_MS);
    }

    const fourth = applyDamage(h, BOT_HIT_DAMAGE, 400);
    assert.equal(fourth.applied, 25);
    assert.equal(fourth.downed, true);
    assert.equal(fourth.state.hp, 0);
    assert.equal(fourth.state.knockedDown, true);
    assert.equal(fourth.state.respawnAt, 400 + RESPAWN_MS);
  });

  it("clamps hp at 0 and ignores further damage while knocked down", () => {
    const first = applyDamage(createHealthState(), 999, 1000);
    assert.equal(first.state.hp, 0);
    assert.equal(first.applied, 100);
    assert.equal(first.downed, true);

    const extra = applyDamage(first.state, 25, 1200);
    assert.equal(extra.applied, 0);
    assert.equal(extra.downed, false);
    assert.equal(extra.state, first.state);
  });

  it("ignores zero, negative, or non-finite damage", () => {
    const base = createHealthState();
    assert.equal(applyDamage(base, 0, 10).applied, 0);
    assert.equal(applyDamage(base, -10, 10).applied, 0);
    assert.equal(applyDamage(base, Number.NaN, 10).applied, 0);
  });

  it("tracks hit flash duration", () => {
    const { state } = applyDamage(createHealthState(), 25, 500, { flashMs: 150 });
    assert.equal(isHitFlashing(state, 500), true);
    assert.equal(isHitFlashing(state, 649), true);
    assert.equal(isHitFlashing(state, 650), false);
  });

  it("downs a player after repeated PLAYER_HIT_DAMAGE hits", () => {
    let h = createHealthState();
    let hits = 0;
    while (!h.knockedDown && hits < 20) {
      hits += 1;
      h = applyDamage(h, PLAYER_HIT_DAMAGE, hits * 200).state;
    }
    assert.equal(h.knockedDown, true);
    assert.equal(h.hp, 0);
    assert.equal(hits, Math.ceil(MAX_HP / PLAYER_HIT_DAMAGE));
  });
});

describe("respawn timing and helpers", () => {
  it("reports remaining ms and seconds and respawns at respawnAt", () => {
    const { state: down } = applyDamage(createHealthState(), 100, 1000);
    assert.equal(remainingRespawnMs(down, 1000), 3500);
    assert.equal(remainingRespawnSeconds(down, 1000), 4);
    assert.equal(remainingRespawnSeconds(down, 1500), 3);
    assert.equal(remainingRespawnSeconds(down, 3500), 1);
    assert.equal(shouldRespawn(down, 4499), false);
    assert.equal(tickRespawn(down, 4499).respawned, false);

    assert.equal(remainingRespawnMs(down, 4500), 0);
    assert.equal(remainingRespawnSeconds(down, 4500), 0);
    assert.equal(shouldRespawn(down, 4500), true);

    const ticked = tickRespawn(down, 4500);
    assert.equal(ticked.respawned, true);
    assert.equal(ticked.state.hp, MAX_HP);
    assert.equal(ticked.state.knockedDown, false);
    assert.equal(ticked.state.respawnAt, 0);
    assert.equal(ticked.state.hitFlashUntil, 0);
  });

  it("respawnHealth resets a damaged or downed state cleanly", () => {
    const { state } = applyDamage(createHealthState(80), 40, 200);
    const reset = respawnHealth(state);
    assert.deepEqual(reset, createHealthState(80));
  });

  it("computes clamped hp fraction and bar color thresholds", () => {
    assert.equal(hpFraction({ hp: 100, maxHp: 100 }), 1);
    assert.equal(hpFraction({ hp: 25, maxHp: 100 }), 0.25);
    assert.equal(hpFraction({ hp: -5, maxHp: 100 }), 0);
    assert.equal(hpFraction({ hp: 150, maxHp: 100 }), 1);
    assert.equal(hpFraction({ hp: 10, maxHp: 0 }), 0);

    assert.equal(hpBarColor(75, 100), "#4ade80");
    assert.equal(hpBarColor(50, 100), "#facc15");
    assert.equal(hpBarColor(25, 100), "#f87171");
    assert.equal(hpBarColor(0, 100), "#f87171");
  });
});
