import test from "node:test";
import assert from "node:assert/strict";
import { joystickKnobOffset, joystickVector, firstGamepad, gamepadFire, gamepadLook, gamepadVector, pressedEdge, radialStick } from "./input";

test("radial stick deadzone rescales smoothly and caps diagonal input", () => {
  assert.deepEqual(radialStick(0.1, 0), { x: 0, z: 0 });
  const edge = radialStick(0.19, 0);
  assert.ok(edge.x > 0 && edge.x < 0.01);
  assert.equal(radialStick(1, 0).x, 1);
  const diagonal = radialStick(1, 1);
  assert.ok(Math.hypot(diagonal.x, diagonal.z) <= 1);
  assert.deepEqual(gamepadVector({ axes: [0.1, 0], buttons: [] }).move, { x: 0, z: 0 });
});

test("right stick look is dt scaled, trigger and bumper fire, and first connected pad wins", () => {
  const pad = { axes: [0, 0, 1, -1], buttons: [{ pressed: false }, { pressed: false }, { pressed: false }, { pressed: false }, { pressed: false }, { pressed: false }, { pressed: false }, { pressed: false, value: 0.6 }] };
  assert.deepEqual(gamepadLook(pad, 0), { x: 0, z: 0 });
  const look = gamepadLook(pad, 0.1);
  assert.ok(Math.abs(look.x - 0.1697056275) < 1e-8);
  assert.ok(Math.abs(look.z + 0.1272792206) < 1e-8);
  assert.equal(gamepadFire(pad), true);
  assert.equal(gamepadFire({ axes: [], buttons: [{ pressed: false }, { pressed: false }, { pressed: false }, { pressed: false }, { pressed: false }, { pressed: true }] }), true);
  assert.equal(firstGamepad([null, pad]), pad);
});

test("gamepad action edges fire once per press", () => {
  assert.equal(pressedEdge(true, false), true);
  assert.equal(pressedEdge(true, true), false);
  assert.equal(pressedEdge(false, true), false);
});

test("touch joystick knob follows the thumb: up-screen thumb moves the knob up (negative CSS y)", () => {
  const up = joystickVector(0, -30, 60);
  const knobUp = joystickKnobOffset(up, 60);
  assert.ok(up.z > 0, "thumb up is forward input");
  assert.ok(knobUp.y < 0, "knob moves up on screen");
  const down = joystickKnobOffset(joystickVector(0, 30, 60), 60);
  assert.ok(down.y > 0, "knob moves down on screen");
  const right = joystickKnobOffset(joystickVector(30, 0, 60), 60);
  assert.ok(right.x > 0, "knob moves right with the thumb");
  assert.ok(Math.abs(right.y) < 1e-9);
});
