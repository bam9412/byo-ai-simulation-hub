import test from "node:test";
import assert from "node:assert/strict";
import { fireWeapon, createCombatBots, topDownFacing, tracerDistance, WEAPONS } from "./combat2d";
import { buildClassicMap } from "./raycast";

const openMap = () => ({ w: 20, h: 20, cells: new Uint8Array(400) });

test("top-down facing right is exactly yaw 0 (the old '|| yaw' falsy bug)", () => {
  assert.equal(topDownFacing(0.3, 0, Math.PI), 0);
  assert.equal(topDownFacing(1, 0, -Math.PI / 2), 0);
  assert.ok(Object.is(topDownFacing(0.2, 0, 1.5) || 1.5, 1.5), "0 is falsy, so callers must not use ||");
});

test("top-down facing other directions", () => {
  assert.equal(topDownFacing(-0.3, 0, 0), Math.PI);
  assert.ok(Math.abs(topDownFacing(0, -0.3, 0) + Math.PI / 2) < 1e-9);
  assert.ok(Math.abs(topDownFacing(0, 0.3, 0) - Math.PI / 2) < 1e-9);
  assert.equal(topDownFacing(0, 0, 1.23), 1.23);
});

test("top-down pistol hits the bot at its drawn cell centre (b + 0.5) when facing right", () => {
  const map = openMap();
  const bots = createCombatBots([{ label: "Jax", x: 10, z: 5 }]);
  const yaw = topDownFacing(0.2, 0, Math.PI); // moved right
  const res = fireWeapon(map, bots, "pistol", 6.5, 5.5, yaw, 1000, Math.random, 0.5);
  assert.equal(res.anyHit, true);
  assert.equal(bots[0].hp, 100 - WEAPONS.pistol.damage);
});

test("top-down pistol misses when aimed a bot-width off the drawn body", () => {
  const map = openMap();
  const bots = createCombatBots([{ label: "Jax", x: 10, z: 5 }]);
  const res = fireWeapon(map, bots, "pistol", 6.5, 5.5 + 0.45, 0, 1000, Math.random, 0.5);
  assert.equal(res.anyHit, false);
});

test("Doom default (offset 0) is unchanged", () => {
  const map = openMap();
  const bots = createCombatBots([{ label: "Jax", x: 10, z: 5 }]);
  assert.equal(fireWeapon(map, bots, "pistol", 6.5, 5, 0, 1000).anyHit, true);
});

test("top-down rocket splash uses the drawn centre", () => {
  const map = openMap();
  const bots = createCombatBots([{ label: "A", x: 10, z: 5 }, { label: "B", x: 10, z: 6 }]);
  fireWeapon(map, bots, "rocket", 5.5, 5.5, 0, 1000, Math.random, 0.5);
  assert.ok(bots[0].hp < 100);
  assert.ok(bots[1].hp < 100);
});

test("tracer stops at a wall", () => {
  const { map } = buildClassicMap();
  const d = tracerDistance(openMap(), 5, 5, 0, 14);
  assert.equal(d, 14);
  const walled = openMap();
  for (let z = 0; z < 20; z++) walled.cells[9 + z * 20] = 1;
  assert.ok(tracerDistance(walled, 5.5, 5.5, 0, 14) < 4.1);
  assert.ok(map.w > 0);
});
