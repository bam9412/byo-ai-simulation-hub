import test from "node:test";
import assert from "node:assert/strict";
import {
  GHOST_BOOST_SPEED, GHOST_HOVER_HEIGHT, GHOST_MAX_SPEED, GHOST_SPAWN, ROVER_SPAWN,
  createGhostState, ghostBob, ghostCannonForShot, pickEnterVehicle, stepGhost, vehicleExitSpot,
} from "./ghostVehicle";
import { terrainHeight } from "./terrain";

type S = ReturnType<typeof createGhostState>;
type I = { throttle: number; steer: number; strafe: number; boost: boolean };
const flat = () => 0;
const run = (s: S, input: I, seconds: number, ground: (x: number, z: number) => number = flat): S => {
  for (let t = 0; t < seconds; t += 1 / 60) s = stepGhost(s, input, 1 / 60, ground);
  return s;
};
const idle: I = { throttle: 0, steer: 0, strafe: 0, boost: false };

test("ghost spawns opposite the Rover, well away from it", () => {
  assert.ok(Math.hypot(GHOST_SPAWN.x - ROVER_SPAWN.x, GHOST_SPAWN.z - ROVER_SPAWN.z) > 30);
  const s = createGhostState();
  assert.equal(s.x, GHOST_SPAWN.x);
  assert.ok(Math.abs(s.hoverY - GHOST_HOVER_HEIGHT) < 1e-9);
});

test("ghost hovers 0.45-0.65 above flat ground and the bob stays gentle", () => {
  const s = run(createGhostState(0, 0, 0), idle, 3);
  assert.ok(s.hoverY >= 0.45 && s.hoverY <= 0.65, `hover ${s.hoverY}`);
  for (let t = 0; t < 10; t += 0.05) assert.ok(Math.abs(ghostBob(t)) < 0.08);
});

test("ghost hover height smoothly follows terrain", () => {
  const hill = (x: number, z: number) => (z > 5 ? 2 : 0);
  let s = createGhostState(0, 0, 0);
  s = run(s, { ...idle, throttle: 1 }, 1.2, hill);
  assert.ok(s.z > 5, `moved to z=${s.z}`);
  const before = s.hoverY;
  const next = stepGhost(s, { ...idle, throttle: 1 }, 1 / 60, hill);
  assert.ok(Math.abs(next.hoverY - before) < 0.1, "no snapping");
  s = run(s, idle, 2, hill);
  assert.ok(Math.abs(s.hoverY - (2 + GHOST_HOVER_HEIGHT)) < 0.02, `settled ${s.hoverY}`);
  let r = createGhostState();
  r = run(r, { ...idle, throttle: 1, steer: 0.2 }, 4, terrainHeight);
  assert.ok(Math.abs(r.hoverY - (terrainHeight(r.x, r.z) + GHOST_HOVER_HEIGHT)) < 0.08);
});

test("boost raises top speed and spins up the boost amount", () => {
  const cruise = run(createGhostState(0, 0, 0), { ...idle, throttle: 1 }, 4);
  const boosted = run(createGhostState(0, 0, 0), { ...idle, throttle: 1, boost: true }, 4);
  assert.ok(cruise.speed <= GHOST_MAX_SPEED + 1e-6);
  assert.ok(cruise.speed > GHOST_MAX_SPEED - 0.5);
  assert.ok(boosted.speed > cruise.speed + 5, `${boosted.speed} vs ${cruise.speed}`);
  assert.ok(boosted.speed <= GHOST_BOOST_SPEED + 1e-6);
  assert.ok(boosted.boost > 0.95);
  const released = run(boosted, { ...idle, throttle: 1 }, 3);
  assert.ok(released.boost < 0.05);
  assert.ok(released.speed <= GHOST_MAX_SPEED + 0.1);
  const reverseBoost = run(createGhostState(0, 0, 0), { ...idle, throttle: -1, boost: true }, 2);
  assert.ok(reverseBoost.boost < 0.05);
});

test("ghost steers left/right, strafes, banks into turns, drifts and glides to a stop", () => {
  const left = run(createGhostState(0, 0, 0), { ...idle, throttle: 1, steer: 1 }, 1.5);
  const right = run(createGhostState(0, 0, 0), { ...idle, throttle: 1, steer: -1 }, 1.5);
  assert.ok(left.yaw > 0.8, `left yaw ${left.yaw}`);
  assert.ok(right.yaw < -0.8, `right yaw ${right.yaw}`);
  assert.ok(left.bank > 0.1 && right.bank < -0.1);
  assert.ok(left.strafe > 0.3, `drifts toward the outside of a left turn (${left.strafe})`);
  const strafeR = run(createGhostState(0, 0, 0), { ...idle, strafe: 1 }, 1);
  assert.ok(strafeR.x < -1, `strafe right moves to -X at yaw 0 (x=${strafeR.x})`);
  let coast = run(createGhostState(0, 0, 0), { ...idle, throttle: 1 }, 3);
  const moving = coast.speed;
  coast = run(coast, idle, 0.5);
  assert.ok(coast.speed > moving * 0.2, "hover glide keeps some speed briefly");
  coast = run(coast, idle, 4);
  assert.equal(coast.speed, 0);
});

test("enter picks the closest vehicle in range; either vehicle can be entered", () => {
  const hog = { x: 10, z: 14 }, ghost = { x: GHOST_SPAWN.x, z: GHOST_SPAWN.z };
  assert.equal(pickEnterVehicle({ x: 11, z: 12 }, hog, ghost), "rover");
  assert.equal(pickEnterVehicle({ x: ghost.x + 2, z: ghost.z + 1 }, hog, ghost), "ghost");
  assert.equal(pickEnterVehicle({ x: 0, z: 0 }, hog, ghost), null);
  assert.equal(pickEnterVehicle({ x: 0, z: 0 }, { x: 1, z: 0 }, { x: -2, z: 0 }), "rover");
  assert.equal(pickEnterVehicle({ x: 0, z: 0 }, { x: 3, z: 0 }, { x: -2, z: 0 }), "ghost");
  // Once the Rover has been driven next to the Ghost, the nearer one wins.
  assert.equal(pickEnterVehicle({ x: ghost.x + 0.5, z: ghost.z + 3 }, { x: ghost.x + 1, z: ghost.z }, ghost), "rover");
});

test("exiting places the player beside the vehicle, inside bounds", () => {
  const spot = vehicleExitSpot({ x: 5, z: 5 }, 0, 2.6);
  assert.ok(Math.abs(spot.x - (5 - 2.6)) < 1e-9 && Math.abs(spot.z - 5) < 1e-9);
  const other = vehicleExitSpot({ x: 5, z: 5 }, 0, -2.6);
  assert.ok(Math.abs(other.x - (5 + 2.6)) < 1e-9);
  const edge = vehicleExitSpot({ x: -65.5, z: 0 }, 0, 2.6);
  assert.ok(edge.x >= -64);
});

test("twin plasma cannons alternate", () => {
  assert.deepEqual([0, 1, 2, 3].map(ghostCannonForShot), [0, 1, 0, 1]);
});
