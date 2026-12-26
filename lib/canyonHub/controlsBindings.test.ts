import test from "node:test";
import assert from "node:assert/strict";
import { ACTIONS, DEFAULT_BINDINGS, DEFAULT_GAMEPAD, DEFAULT_MOUSE, BINDING_KEY, loadInputBindingsSafe, rebind, rebindButton } from "./bindings";
import { keyboardVector } from "./input";

test("controls use the v3 storage key and every action has a default on each device", () => {
  assert.equal(BINDING_KEY, "canyonHub.bindings.v3");
  for (const a of ACTIONS) {
    assert.equal(typeof DEFAULT_BINDINGS[a], "string", a);
    assert.equal(typeof DEFAULT_GAMEPAD[a], "number", a);
    assert.equal(typeof DEFAULT_MOUSE[a], "number", a);
  }
  assert.deepEqual(loadInputBindingsSafe(null), { bindings: { keyboard: DEFAULT_BINDINGS, gamepad: DEFAULT_GAMEPAD, mouse: DEFAULT_MOUSE }, reset: false });
});

test("a saved Move = Aim conflict is reverted to defaults on load", () => {
  const kb = JSON.stringify({ keyboard: { ...DEFAULT_BINDINGS, move: "KeyZ" } });
  const r1 = loadInputBindingsSafe(kb);
  assert.equal(r1.reset, true);
  assert.deepEqual(r1.bindings.keyboard, DEFAULT_BINDINGS);
  const mouse = JSON.stringify({ keyboard: DEFAULT_BINDINGS, mouse: { ...DEFAULT_MOUSE, move: 2 } });
  const r2 = loadInputBindingsSafe(mouse);
  assert.equal(r2.reset, true);
  assert.deepEqual(r2.bindings.mouse, DEFAULT_MOUSE);
  const pad = JSON.stringify({ gamepad: { ...DEFAULT_GAMEPAD, move: 6 } });
  assert.equal(loadInputBindingsSafe(pad).reset, true);
});

test("clean custom bindings survive load, default shared pairs (L1 grenade+interact, right-click aim+interact) are kept", () => {
  const saved = JSON.stringify({ keyboard: { ...DEFAULT_BINDINGS, jump: "KeyJ" }, gamepad: DEFAULT_GAMEPAD, mouse: DEFAULT_MOUSE });
  const r = loadInputBindingsSafe(saved);
  assert.equal(r.reset, false);
  assert.equal(r.bindings.keyboard.jump, "KeyJ");
  assert.equal(r.bindings.gamepad.grenade, 4);
  assert.equal(r.bindings.mouse.aim, 2);
  // old v2-style flat saves still parse
  assert.equal(loadInputBindingsSafe(JSON.stringify({ jump: "KeyJ" })).bindings.keyboard.jump, "KeyJ");
  assert.equal(loadInputBindingsSafe("{bad").reset, false);
});

test("rebinding onto a used input swaps the two actions", () => {
  const r = rebind(DEFAULT_BINDINGS, "move", "KeyZ");
  assert.equal(r.bindings.move, "KeyZ");
  assert.equal(r.bindings.aim, "KeyW");
  assert.equal(r.swapped, "aim");
  const g = rebindButton(DEFAULT_GAMEPAD, "jump", 7);
  assert.equal(g.bindings.jump, 7);
  assert.equal(g.bindings.shoot, 0);
  const free = rebind(DEFAULT_BINDINGS, "grenade", "KeyT");
  assert.equal(free.swapped, null);
  assert.equal(free.bindings.grenadeType, "KeyF");
});

test("movement keys: all four directions are rebindable and arrows always work", () => {
  const d = keyboardVector(new Set(["KeyW", "KeyD"]), DEFAULT_BINDINGS);
  assert.ok(d.z > 0 && d.x > 0);
  const back = keyboardVector(new Set(["KeyS"]), DEFAULT_BINDINGS);
  assert.ok(back.z < 0);
  const custom = { ...DEFAULT_BINDINGS, move: "KeyI", moveLeft: "KeyJ" };
  assert.ok(keyboardVector(new Set(["KeyI"]), custom).z > 0);
  assert.equal(keyboardVector(new Set(["KeyW"]), custom).z, 0);
  assert.ok(keyboardVector(new Set(["KeyJ"]), custom).x < 0);
  assert.ok(keyboardVector(new Set(["ArrowUp"]), custom).z > 0);
  // legacy single-key call keeps WASD
  assert.ok(keyboardVector(new Set(["KeyS"]), "KeyW").z < 0);
});
