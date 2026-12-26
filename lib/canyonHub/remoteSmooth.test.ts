import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { createTrack, pushSample, sampleTrack } from "./remoteSmooth";
import { PVP_MAX_HP, rayDistance, registerHits, selfState, tickPvp, upsertPresence, type PresenceMap } from "./presence";

describe("remoteSmooth", () => {
  it("interpolates between snapshots in the past", () => {
    const tr = createTrack();
    pushSample(tr, { t: 0, x: 0, y: 0, z: 0, yaw: 0 });
    pushSample(tr, { t: 200, x: 2, y: 0, z: 0, yaw: 0 });
    pushSample(tr, { t: 400, x: 4, y: 0, z: 0, yaw: 0 });
    const p = sampleTrack(tr, 500, 200)!; // render time 300
    assert.ok(Math.abs(p.x - 3) < 1e-9);
  });
  it("holds the newest snapshot when packets are late and snaps on teleport", () => {
    const tr = createTrack();
    pushSample(tr, { t: 0, x: 0, y: 0, z: 0, yaw: 0 });
    pushSample(tr, { t: 200, x: 1, y: 0, z: 0, yaw: 0 });
    assert.equal(sampleTrack(tr, 5000, 200)!.x, 1);
    pushSample(tr, { t: 400, x: 40, y: 0, z: 0, yaw: 0 });
    assert.equal(tr.buf.length, 1);
    assert.equal(sampleTrack(tr, 450, 200)!.x, 40);
  });
  it("interpolates yaw across the +/-PI wrap", () => {
    const tr = createTrack();
    pushSample(tr, { t: 0, x: 0, y: 0, z: 0, yaw: Math.PI - 0.1 });
    pushSample(tr, { t: 200, x: 0, y: 0, z: 0, yaw: -Math.PI + 0.1 });
    const y = sampleTrack(tr, 300, 200)!.yaw;
    assert.ok(Math.abs(Math.abs(y) - Math.PI) < 1e-6, String(y));
  });
});

describe("pvp hits", () => {
  const base = { name: "Pilot", color: "#4ade80", y: 0, yaw: 0, moving: false };
  function setup(now: number): PresenceMap {
    const map: PresenceMap = new Map();
    upsertPresence(map, { ...base, clientId: "shooter_1", x: 0, z: 0, shots: [{ id: "shot_a", ox: 0, oy: 1.2, oz: 0.5, dx: 0, dy: 0, dz: 1, t: now }] }, now);
    upsertPresence(map, { ...base, clientId: "target_22", x: 0.3, z: 12 }, now);
    return map;
  }
  it("ray distance works", () => {
    assert.ok(rayDistance({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 1 }, { x: 1, y: 0, z: 5 }) === 1);
    assert.equal(rayDistance({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 1 }, { x: 0, y: 0, z: -5 }), Infinity);
  });
  it("applies 25 damage per validated hit, once per shot, and respawns after down", () => {
    let now = 1_000_000;
    const map = setup(now);
    assert.equal(registerHits(map, "shooter_1", [{ shot: "shot_a", target: "target_22" }], now), 1);
    assert.equal(map.get("target_22")!.hp, PVP_MAX_HP - 25);
    assert.equal(registerHits(map, "shooter_1", [{ shot: "shot_a", target: "target_22" }], now), 0);
    for (let i = 0; i < 3; i++) {
      now += 300;
      const id = "shot_b" + i;
      upsertPresence(map, { ...base, clientId: "shooter_1", x: 0, z: 0, shots: [{ id, ox: 0, oy: 1.2, oz: 0.5, dx: 0, dy: 0, dz: 1, t: now }] }, now);
      registerHits(map, "shooter_1", [{ shot: id, target: "target_22" }], now);
    }
    const t = map.get("target_22")!;
    assert.equal(t.hp, 0); assert.equal(t.down, true);
    tickPvp(map, now + 3600);
    assert.equal(map.get("target_22")!.hp, PVP_MAX_HP);
    assert.equal(map.get("target_22")!.respawns, 1);
  });
  it("rejects hits when the target is not on the shot ray or the shot is not theirs", () => {
    const now = 2_000_000;
    const map = setup(now);
    map.get("target_22")!.x = 6;
    assert.equal(registerHits(map, "shooter_1", [{ shot: "shot_a", target: "target_22" }], now), 0);
    assert.equal(registerHits(map, "target_22", [{ shot: "shot_a", target: "shooter_1" }], now), 0);
    assert.equal(selfState(map, "target_22", now).hp, PVP_MAX_HP);
  });
  it("keeps hp across presence updates", () => {
    const now = 3_000_000;
    const map = setup(now);
    registerHits(map, "shooter_1", [{ shot: "shot_a", target: "target_22" }], now);
    upsertPresence(map, { ...base, clientId: "target_22", x: 0.3, z: 12.5 }, now + 100);
    assert.equal(map.get("target_22")!.hp, PVP_MAX_HP - 25);
  });
});
