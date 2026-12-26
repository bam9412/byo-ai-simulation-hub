import test from "node:test";
import assert from "node:assert/strict";
import { BASE_FLOOR_Y, BASE_ROOF_Y, BASE_ROOM, BASE_ROOF_RAMP, BASE_ROOF_DECK, BASE_DOOR_RAMPS, CLIFF_RIDGE, baseWorld, baseLocal, BASES, getWalkableHeight, ROOF_Y, terrainHeight, resolveBaseCollisions, resolveCanyonWallCollision, RIDGE_PATH, RIDGE_RAMP_PROFILE, GROUND_CAVE } from "./terrain";
import { nearestStationAtHeight } from "./movement";
import { hubStations, PLAYER_SPAWN } from "./stations";
import { stepPlayer, stepVertical, DEFAULT_BOUNDS } from "./movement";

test("terrain matches the rendered height function", () => {
  assert.equal(terrainHeight(0, 0), 0.05);
  assert.ok(Math.abs(terrainHeight(3, -4) - (-0.05 + Math.sin(.54) * .12 + Math.cos(-.84) * .1 + Math.sin(-.07) * .08)) < 1e-12);
});

test("GLB base rooms stand on their raised interior floor, and the roof only holds troopers at roof height", () => {
 for (const b of BASES) {
  assert.equal(getWalkableHeight(b.x, b.z, 0), BASE_FLOOR_Y);
  assert.equal(getWalkableHeight(b.x, b.z, ROOF_Y), BASE_FLOOR_Y);
  assert.equal(getWalkableHeight(b.x, b.z, BASE_ROOF_Y), BASE_ROOF_Y);
 }
});

test("jump rises, falls under gravity, and lands on elevated terrain", () => {
 let s = { y: 0, velocity: 0, grounded: true };
 s = stepVertical(s, .05, 0, true); assert.ok(s.y > 0 && !s.grounded);
 for (let i = 0; i < 80; i++) s = stepVertical(s, .05, 0, false);
 assert.equal(s.y, 0); assert.equal(s.grounded, true);
 s = stepVertical({ y: 0, velocity: 0, grounded: true }, .05, 0, true);
 for (let i = 0; i < 80; i++) s = stepVertical(s, .05, ROOF_Y, false);
 assert.equal(s.y, ROOF_Y); assert.equal(s.grounded, true);
});

test("spawn starts grounded at the walkable floor height", () => {
 const floorY = getWalkableHeight(PLAYER_SPAWN.x, PLAYER_SPAWN.z, terrainHeight(PLAYER_SPAWN.x, PLAYER_SPAWN.z));
 const s = stepVertical({ y: terrainHeight(PLAYER_SPAWN.x, PLAYER_SPAWN.z), velocity: 0, grounded: true }, 1 / 60, floorY, false);
 assert.equal(s.y, floorY);
 assert.equal(s.grounded, true);
});

test("grounded player snaps down small slopes and steps", () => {
 const s = stepVertical({ y: 1.2, velocity: 0, grounded: true }, .016, 1, false);
 assert.deepEqual(s, { y: 1, velocity: 0, grounded: true });
});

test("stepping off a roof enters a gravity fall", () => {
 const s = stepVertical({ y: ROOF_Y, velocity: 0, grounded: true }, .05, 0, false);
 assert.equal(s.grounded, false);
 assert.ok(s.velocity < 0);
 assert.ok(s.y < ROOF_Y);
});

test("base walls block ground movement except at the doorway", () => {
  const b = BASES[0];
  assert.equal(getWalkableHeight(b.x, b.z, 0), BASE_FLOOR_Y);
  const blocked = resolveBaseCollisions({ x: b.x - 10, z: b.z }, { x: b.x - 7, z: b.z }, 0);
  assert.notDeepEqual(blocked, { x: b.x, z: b.z });
  assert.deepEqual(resolveBaseCollisions({ x: b.x, z: b.z + b.bodyHalfZ + 1 }, { x: b.x, z: b.z }, 0), { x: b.x, z: b.z });
});

test("ground floor doorway leads to the settings workstation inside red base", () => {
  const b = BASES[0];
  const stations = hubStations();
  const settings = stations.find(s => s.id === "settings");
  assert.ok(settings);
  assert.equal(settings.level, "ground");
  assert.deepEqual(resolveBaseCollisions({ x: b.x, z: b.z + b.bodyHalfZ + 1 }, { x: settings.x, z: settings.z + b.bodyHalfZ - .2 }, settings.y), { x: settings.x, z: settings.z + b.bodyHalfZ - .2 });
  assert.deepEqual(resolveBaseCollisions({ x: settings.x, z: settings.z + b.bodyHalfZ - .2 }, { x: settings.x, z: settings.z }, settings.y), { x: settings.x, z: settings.z });
  assert.equal(nearestStationAtHeight({ x: settings.x, z: settings.z }, settings.y, stations)?.id, "settings");
});

test("mountain rim collision blocks exits while preserving the valley floor", () => {
  assert.equal(resolveCanyonWallCollision({ x: 65, z: 0 }, { x: 69, z: 0 }).x, 65.4);
  assert.equal(resolveCanyonWallCollision({ x: 0, z: 51 }, { x: 0, z: 56 }).z, 51.4);
  assert.deepEqual(resolveCanyonWallCollision({ x: 0, z: 0 }, { x: 8, z: 8 }), { x: 8, z: 8 });
  assert.equal(resolveCanyonWallCollision({ x: -65, z: 0 }, { x: -69, z: 0 }).x, -65.4);
  assert.equal(resolveCanyonWallCollision({ x: 0, z: -51 }, { x: 0, z: -56 }).z, -51.4);
});

test("blue base doorway follows the rotated visible front", () => {
  const b = BASES[1];
  const outside = { x: b.x, z: b.z - b.bodyHalfZ - .8 };
  const inside = { x: b.x, z: b.z };
  assert.deepEqual(resolveBaseCollisions(outside, inside, terrainHeight(b.x,b.z)), inside);
});

test("indoor bot interactions remain available at ground height", () => {
  const stations = hubStations();
  const sol = stations.find(s => s.slug === "sol")!;
  assert.equal(sol.level, "ground");
  assert.equal(nearestStationAtHeight({ x: sol.x, z: sol.z }, sol.y, stations)?.slug, "sol");
});



test("mountain ring closes the old ridge end gaps", () => {
  assert.equal(resolveCanyonWallCollision({ x: 0, z: 51 }, { x: 0, z: 56 }).z, 51.4);
});

test("widened bounds, ridge ramp, cave nook, and creek crossing stay traversable", () => {
  assert.deepEqual(DEFAULT_BOUNDS, { minX: -66, maxX: 66, minZ: -52, maxZ: 52 });
  assert.ok(getWalkableHeight(RIDGE_PATH.startX + 0.5, RIDGE_PATH.centerZ, 0) < getWalkableHeight(RIDGE_PATH.startX + 5, RIDGE_PATH.centerZ, 0));
  assert.ok(getWalkableHeight(RIDGE_PATH.mouthX, RIDGE_PATH.centerZ, 0) > 3.6);
  assert.ok(getWalkableHeight(RIDGE_PATH.mouthX + 4, RIDGE_PATH.centerZ, 3.7) > 3.6);
  assert.ok(getWalkableHeight(RIDGE_PATH.startX + 0.5, RIDGE_PATH.centerZ, 0) < 1); // return path starts at ground level
  const acrossCreek = stepPlayer({ x: -3, z: -9 }, { x: 1, z: 0 }, .05, { ...DEFAULT_BOUNDS, obstacles: [] });
  assert.ok(acrossCreek.x > -3);
});

test("ridge ramp climbs smoothly from the valley floor to ridge-cave-1's upper cave mouth", () => {
  const r = RIDGE_PATH;
  assert.ok(Math.abs(getWalkableHeight(r.startX, r.centerZ, 0) - terrainHeight(r.startX, r.centerZ)) < 0.05);
  let prev = -Infinity;
  for (let x = r.startX; x <= r.mouthX; x += 0.25) {
    const y = getWalkableHeight(x, r.centerZ, Math.max(0, prev));
    assert.ok(y >= prev - 0.02, "ramp never dips on the way up");
    assert.ok(y - prev < 0.12 || prev === -Infinity, "no steps on the ramp");
    prev = y;
  }
  assert.ok(Math.abs(prev - r.caveY) < 1e-9);
  assert.equal(RIDGE_RAMP_PROFILE.length, Math.round(r.mouthX - r.startX) + 1);
  assert.equal(RIDGE_RAMP_PROFILE[RIDGE_RAMP_PROFILE.length - 1], r.caveY);
  assert.ok(getWalkableHeight(r.startX - 1, r.centerZ, 0.2) < 0.3);
});

test("upper cave floor is only reachable at cave height and ends at the back wall", () => {
  const r = RIDGE_PATH;
  for (let x = r.mouthX + 0.2; x <= r.backX; x += 0.5) assert.equal(getWalkableHeight(x, r.centerZ, r.caveY), r.caveY);
  assert.equal(getWalkableHeight(r.backX + 0.5, r.centerZ, r.caveY), terrainHeight(r.backX + 0.5, r.centerZ));
  assert.ok(r.backX < DEFAULT_BOUNDS.maxX - 0.6, "perimeter bounds do not block the upper cave");
  assert.equal(getWalkableHeight(r.mouthX + 4, r.centerZ + r.caveHalfWidth + 1, 0), terrainHeight(r.mouthX + 4, r.centerZ + r.caveHalfWidth + 1));
  assert.equal(getWalkableHeight(r.startX + 5, r.centerZ + r.halfWidth + 0.5, 0), terrainHeight(r.startX + 5, r.centerZ + r.halfWidth + 0.5));
});

test("ridge ramp side walls keep troopers on the ramp", () => {
  const r = RIDGE_PATH;
  const side = resolveCanyonWallCollision({ x: r.startX + 5, z: r.centerZ }, { x: r.startX + 5, z: r.centerZ + r.halfWidth + 0.6 });
  assert.equal(side.z, r.centerZ + r.halfWidth);
  const into = resolveCanyonWallCollision({ x: r.startX + 5, z: r.centerZ - r.halfWidth - 1.2 }, { x: r.startX + 5, z: r.centerZ - r.halfWidth - 0.2 });
  assert.equal(into.z, r.centerZ - r.halfWidth - 0.6);
  assert.deepEqual(resolveCanyonWallCollision({ x: r.startX - 1.5, z: r.centerZ }, { x: r.startX - 1, z: r.centerZ }), { x: r.startX - 1, z: r.centerZ });
  assert.deepEqual(resolveCanyonWallCollision({ x: r.startX + 5, z: r.centerZ }, { x: r.startX + 5.3, z: r.centerZ + 0.4 }), { x: r.startX + 5.3, z: r.centerZ + 0.4 });
});

test("ground cave floor meets the valley floor and its rock stops the player", () => {
  const g = GROUND_CAVE;
  assert.equal(getWalkableHeight(g.mouthX + 1, g.centerZ, 0), terrainHeight(g.mouthX + 1, g.centerZ));
  assert.equal(getWalkableHeight(g.mouthX - 0.8, g.centerZ, 0), terrainHeight(g.mouthX - 0.8, g.centerZ));
  const entered = resolveCanyonWallCollision({ x: g.mouthX + 1.2, z: g.centerZ }, { x: g.mouthX + 0.2, z: g.centerZ });
  assert.deepEqual(entered, { x: g.mouthX + 0.2, z: g.centerZ });
  const back = resolveCanyonWallCollision({ x: g.mouthX, z: g.centerZ }, { x: g.backX - 0.5, z: g.centerZ });
  assert.equal(back.x, g.backX + 0.6);
  const sideHit = resolveCanyonWallCollision({ x: g.mouthX - 0.5, z: g.centerZ }, { x: g.mouthX - 0.5, z: g.centerZ + g.halfWidth + 0.5 });
  assert.equal(sideHit.z, g.centerZ + g.halfWidth);
  assert.deepEqual(resolveCanyonWallCollision({ x: g.mouthX - 0.2, z: g.centerZ }, { x: g.mouthX + 1, z: g.centerZ }), { x: g.mouthX + 1, z: g.centerZ });
});

test("roof ramps climb smoothly from the valley floor onto both base roofs", () => {
  const rr = BASE_ROOF_RAMP;
  for (const b of BASES) {
    const foot = baseWorld(b, rr.centerLX, rr.bottomLZ);
    assert.ok(Math.abs(getWalkableHeight(foot.x, foot.z, 0) - terrainHeight(foot.x, foot.z)) < 0.08, b.team + " ramp foot at ground");
    let prev = -Infinity, y = 0, lz: number = rr.bottomLZ;
    for (; ; lz = Math.min(rr.topLZ, lz + 0.25)) {
      const w = baseWorld(b, rr.centerLX, lz);
      y = getWalkableHeight(w.x, w.z, Math.max(0, prev));
      assert.ok(y >= prev - 0.02, b.team + " ramp never dips");
      prev = y;
      if (lz >= rr.topLZ) break;
    }
    assert.ok(Math.abs(prev - BASE_ROOF_Y) < 1e-6, b.team + " ramp reaches the roof");
    const deck = baseWorld(b, rr.centerLX, -2.5);
    assert.equal(getWalkableHeight(deck.x, deck.z, BASE_ROOF_Y), BASE_ROOF_Y);
    assert.equal(getWalkableHeight(deck.x, deck.z, 0), Math.abs(rr.centerLX) <= BASE_ROOM.halfX ? BASE_FLOOR_Y : terrainHeight(deck.x, deck.z));
    // Beside the ramp on the ground stays at terrain height.
    const side = baseWorld(b, rr.centerLX - rr.halfWidth - 1.2, -8);
    assert.equal(getWalkableHeight(side.x, side.z, 0), terrainHeight(side.x, side.z));
  }
});

test("roof ramp bodies are solid from the ground and roof edges are open to walk or jump off", () => {
  const rr = BASE_ROOF_RAMP;
  for (const b of BASES) {
    const from = baseWorld(b, rr.centerLX - rr.halfWidth - 1.4, -8), to = baseWorld(b, rr.centerLX - rr.halfWidth + 0.2, -8);
    const hit = resolveBaseCollisions(from, to, 0);
    const hl = baseLocal(b, hit.x, hit.z);
    assert.ok(Math.abs(hl.lx - rr.centerLX) >= rr.halfWidth + 0.5, b.team + " side of ramp blocks");
    // Walking onto the ramp from its low end is allowed.
    const a = baseWorld(b, rr.centerLX, rr.bottomLZ - 1), c = baseWorld(b, rr.centerLX, rr.bottomLZ + 0.3);
    assert.deepEqual(resolveBaseCollisions(a, c, 0), c);
    // On the roof, walking off the back edge away from the ramp is allowed (no invisible perimeter wall).
    const d0 = baseWorld(b, 3, -3), d1 = baseWorld(b, 3, BASE_ROOF_DECK.backLZ - 1);
    const dRes = resolveBaseCollisions(d0, d1, BASE_ROOF_Y);
    assert.ok(Math.hypot(dRes.x - d1.x, dRes.z - d1.z) < 1e-9, b.team + " roof back edge is open");
    const s0 = baseWorld(b, BASE_ROOF_DECK.maxLX - 0.5, -2), s1 = baseWorld(b, BASE_ROOF_DECK.maxLX + 1, -2);
    const sRes = resolveBaseCollisions(s0, s1, BASE_ROOF_Y);
    assert.ok(Math.hypot(sRes.x - s1.x, sRes.z - s1.z) < 1e-9, b.team + " roof side edge is open");
    // ...but down the ramp mouth is allowed.
    const m0 = baseWorld(b, rr.centerLX, -3.95), m1 = baseWorld(b, rr.centerLX, -4.6);
    const mRes = resolveBaseCollisions(m0, m1, BASE_ROOF_Y);
    assert.ok(Math.hypot(mRes.x - m1.x, mRes.z - m1.z) < 1e-9);
  }
});

test("GLB doorway side ramps lead up to the raised room floor", () => {
  for (const b of BASES) {
    for (const c of BASE_DOOR_RAMPS.centers) {
      const foot = baseWorld(b, c, BASE_DOOR_RAMPS.bottomLZ);
      assert.ok(getWalkableHeight(foot.x, foot.z, 0) < 0.4);
      const top = baseWorld(b, c, BASE_DOOR_RAMPS.topLZ + 0.05);
      assert.ok(Math.abs(getWalkableHeight(top.x, top.z, 2) - BASE_FLOOR_Y) < 0.05);
      const mid = baseWorld(b, c, (BASE_DOOR_RAMPS.topLZ + BASE_DOOR_RAMPS.bottomLZ) / 2);
      assert.deepEqual(resolveBaseCollisions(foot, mid, 0.5), mid, b.team + " side ramp is walkable");
    }
    const room = baseWorld(b, 0, 0);
    assert.equal(getWalkableHeight(room.x, room.z, BASE_FLOOR_Y), BASE_FLOOR_Y);
  }
});

test("west cliff ridge trail is walkable from its south climb and walled elsewhere", () => {
  const c = CLIFF_RIDGE, cx = (c.outerX + c.innerX) / 2;
  assert.ok(Math.abs(getWalkableHeight(cx, c.rampEndZ, 0) - terrainHeight(cx, c.rampEndZ)) < 0.08);
  let prev = -Infinity;
  for (let z = c.rampEndZ; z >= c.southZ; z -= 0.25) {
    const y = getWalkableHeight(cx, z, Math.max(0, prev));
    assert.ok(y >= prev - 0.02); prev = y;
  }
  assert.ok(Math.abs(prev - c.y) < 1e-6);
  for (let z = c.southZ; z >= c.northZ; z -= 1) assert.equal(getWalkableHeight(cx, z, c.y), c.y);
  // From the ground beside the deck, the shelf is not a step-up.
  assert.equal(getWalkableHeight(cx, 0, 0), terrainHeight(cx, 0));
  // Side entry from the valley is blocked at ground level.
  const side = resolveCanyonWallCollision({ x: c.innerX + 1.2, z: 0 }, { x: c.innerX - 0.3, z: 0 });
  assert.ok(side.x >= c.innerX + 0.6 - 1e-9);
  // North end is closed.
  const north = resolveCanyonWallCollision({ x: cx, z: c.northZ - 1.2 }, { x: cx, z: c.northZ + 0.2 });
  assert.ok(north.z <= c.northZ - 0.6 + 1e-9);
  // South climb foot is open.
  assert.deepEqual(resolveCanyonWallCollision({ x: cx, z: c.rampEndZ + 1 }, { x: cx, z: c.rampEndZ - 0.2 }), { x: cx, z: c.rampEndZ - 0.2 });
  // On the deck, walking off the valley side is stopped.
  const off = resolveCanyonWallCollision({ x: cx, z: 0 }, { x: c.innerX + 0.4, z: 0 });
  assert.equal(off.x, c.innerX);
});
