import test from "node:test";
import assert from "node:assert/strict";
import { stepRover, nearRover, exitSpot, ROVER_SPEED, ROVER_REVERSE_SPEED, ROVER_TURN, type Rover } from "./rover2d";

const open = () => false;

test("Rover drives forward faster than walking pace", () => {
  const hog: Rover = { x: 0, z: 0, yaw: 0, occupied: true };
  assert.equal(stepRover(hog, { forward: true, back: false, left: false, right: false }, 1, open), true);
  assert.ok(Math.abs(hog.x - ROVER_SPEED) < 1e-6);
  assert.ok(ROVER_SPEED > 4.5);
});

test("Rover reverse moves backward", () => {
  const hog: Rover = { x: 5, z: 5, yaw: 0, occupied: true };
  stepRover(hog, { forward: false, back: true, left: false, right: false }, 0.5, open);
  assert.ok(Math.abs(hog.x - (5 - ROVER_REVERSE_SPEED * 0.5)) < 1e-6);
});

test("Rover turns left / right", () => {
  const hog: Rover = { x: 0, z: 0, yaw: 0, occupied: true };
  stepRover(hog, { forward: false, back: false, left: true, right: false }, 0.5, open);
  assert.ok(Math.abs(hog.yaw + ROVER_TURN * 0.5) < 1e-6);
  stepRover(hog, { forward: false, back: false, left: false, right: true }, 0.5, open);
  assert.ok(Math.abs(hog.yaw) < 1e-6);
});

test("Rover stops at walls", () => {
  const hog: Rover = { x: 0, z: 0, yaw: 0, occupied: true };
  const moved = stepRover(hog, { forward: true, back: false, left: false, right: false }, 1, (x) => x > 0.5);
  assert.equal(moved, false);
  assert.equal(hog.x, 0);
});

test("nearRover and exitSpot pick a free side", () => {
  const hog: Rover = { x: 0, z: 0, yaw: 0, occupied: false };
  assert.equal(nearRover(hog, 1, 0), true);
  assert.equal(nearRover(hog, 5, 0), false);
  const spot = exitSpot(hog, (x) => x > 0.1 && false);
  assert.ok(spot);
  // left side blocked -> right side
  const spot2 = exitSpot(hog, (_x, z) => z < -0.1);
  assert.ok(spot2 && spot2.z > 0.1);
  assert.equal(exitSpot(hog, () => true), null);
});
