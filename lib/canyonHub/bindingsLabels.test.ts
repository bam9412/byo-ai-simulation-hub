import test from "node:test";
import assert from "node:assert/strict";
import { defaultInputBindings, keyLabel, padLabel, mouseLabel, findConflict, loadInputBindingsSafe, rebind, rebindButton, loadBindings, DEFAULT_BINDINGS, DEFAULT_GAMEPAD, DEFAULT_MOUSE, LEGACY_BINDING_KEYS, type Action } from "./bindings";

// Local copies of the module-private helpers (not exported).
const keyUnassigned = (v: string) => !v || v === "MouseDrag" || v === "Mouse0";
const buttonUnassigned = (v: number) => v < 0;

test("defaultInputBindings returns fresh copies", () => {
  const bindings1 = defaultInputBindings();
  const bindings2 = defaultInputBindings();
  bindings1.keyboard.jump = "KeyE";
  assert.notEqual(bindings1.keyboard.jump, bindings2.keyboard.jump);
});

test("keyLabel", () => {
  assert.strictEqual(keyLabel(undefined), "—");
  assert.strictEqual(keyLabel(""), "—");
  assert.strictEqual(keyLabel("KeyW"), "W");
  assert.strictEqual(keyLabel("Digit3"), "3");
  assert.strictEqual(keyLabel("Space"), "Space");
  assert.strictEqual(keyLabel("Escape"), "Esc");
  assert.strictEqual(keyLabel("ShiftLeft"), "Left Shift");
  assert.strictEqual(keyLabel("MouseDrag"), "Drag");
  assert.strictEqual(keyLabel("Mouse0"), "Mouse 1");
  assert.strictEqual(keyLabel("ArrowUp"), "↑");
  assert.strictEqual(keyLabel("F5"), "F5");
});

test("padLabel", () => {
  assert.strictEqual(padLabel(undefined), "—");
  assert.strictEqual(padLabel(-1), "—");
  assert.strictEqual(padLabel(0), "Cross / A");
  assert.strictEqual(padLabel(11), "R3");
  assert.strictEqual(padLabel(16), "PS / Guide");
  assert.strictEqual(padLabel(20), "Button 21");
});

test("mouseLabel", () => {
  assert.strictEqual(mouseLabel(undefined), "—");
  assert.strictEqual(mouseLabel(-2), "Drag");
  assert.strictEqual(mouseLabel(-1), "—");
  assert.strictEqual(mouseLabel(0), "Left click");
  assert.strictEqual(mouseLabel(1), "Middle click");
  assert.strictEqual(mouseLabel(2), "Right click");
  assert.strictEqual(mouseLabel(4), "Mouse 5");
});

test("findConflict", () => {
  const bindings = { ...DEFAULT_BINDINGS, move: "KeyZ" };
  assert.deepStrictEqual(findConflict(bindings, DEFAULT_BINDINGS, keyUnassigned), ["move", "aim"]);
  const nonCriticalBindings = { ...DEFAULT_BINDINGS, shoot: "KeyP", sprint: "KeyP" };
  assert.strictEqual(findConflict(nonCriticalBindings, DEFAULT_BINDINGS, keyUnassigned), null);
  const unassignedBindings = { ...DEFAULT_BINDINGS, move: "Mouse0" };
  assert.strictEqual(findConflict(unassignedBindings, DEFAULT_BINDINGS, keyUnassigned), null);
  const sharedDefaultBindings = { ...DEFAULT_GAMEPAD, interact: 4, grenade: 4 };
  assert.strictEqual(findConflict(sharedDefaultBindings, DEFAULT_GAMEPAD, buttonUnassigned), null);
});

test("loadInputBindingsSafe keeps custom values per device and ignores wrong value types", () => {
  const raw = JSON.stringify({ keyboard: { jump: "KeyJ" }, gamepad: { jump: "a", shoot: 2 }, mouse: { jump: 5 } });
  const { bindings, reset } = loadInputBindingsSafe(raw);
  assert.strictEqual(reset, false);
  assert.strictEqual(bindings.keyboard.jump, "KeyJ");
  assert.strictEqual(bindings.gamepad.jump, 0);
  assert.strictEqual(bindings.gamepad.shoot, 2);
  assert.strictEqual(bindings.mouse.jump, 5);
});

test("loadInputBindingsSafe: a critical conflict on one device resets only that device", () => {
  const raw = JSON.stringify({
    keyboard: { ...DEFAULT_BINDINGS, move: "KeyZ" },
    gamepad: { ...DEFAULT_GAMEPAD, jump: 2 },
    mouse: { ...DEFAULT_MOUSE, jump: 5 },
  });
  const { bindings, reset } = loadInputBindingsSafe(raw);
  assert.strictEqual(reset, true);
  assert.deepStrictEqual(bindings.keyboard, DEFAULT_BINDINGS);
  assert.strictEqual(bindings.gamepad.jump, 2);
  assert.strictEqual(bindings.mouse.jump, 5);
});

test("loadInputBindingsSafe: non-object JSON gives defaults without reset", () => {
  for (const raw of ["5", "null", "\"str\""]) {
    assert.deepStrictEqual(loadInputBindingsSafe(raw), { bindings: defaultInputBindings(), reset: false }, raw);
  }
});

test("Legacy gamepad camera migration", () => {
  const saved = { gamepad: { camera: 3 } };
  const { bindings } = loadInputBindingsSafe(JSON.stringify(saved));
  assert.strictEqual(bindings.gamepad.camera, DEFAULT_GAMEPAD.camera);
  const r3Taken = { gamepad: { camera: 3, nextWeapon: 8, weapon1: DEFAULT_GAMEPAD.camera } };
  const { bindings: r3TakenBindings } = loadInputBindingsSafe(JSON.stringify(r3Taken));
  assert.strictEqual(r3TakenBindings.gamepad.camera, 3);
});

test("rebind / rebindButton: own input, unassigned inputs, no mutation", () => {
  const current = { ...DEFAULT_BINDINGS };
  const same = rebind(current, "jump", "Space");
  assert.strictEqual(same.swapped, null);
  assert.strictEqual(same.bindings.jump, "Space");
  const free = rebind(current, "jump", "KeyE");
  assert.strictEqual(free.bindings.jump, "KeyE");
  assert.strictEqual(free.bindings.interact, "Space");
  assert.strictEqual(free.swapped, "interact");
  assert.strictEqual(free.conflict, null);
  // "Mouse0" counts as unassigned for the keyboard, so it never swaps with shoot
  const unassigned = rebind(current, "jump", "Mouse0");
  assert.strictEqual(unassigned.swapped, null);
  assert.strictEqual(unassigned.bindings.shoot, "Mouse0");
  assert.deepStrictEqual(current, DEFAULT_BINDINGS);

  const pad = { ...DEFAULT_GAMEPAD };
  const padSame = rebindButton(pad, "jump", 0);
  assert.strictEqual(padSame.swapped, null);
  const padSwap = rebindButton(pad, "jump", 7);
  assert.strictEqual(padSwap.swapped, "shoot");
  assert.strictEqual(padSwap.bindings.shoot, 0);
  // -1 is unassigned on the gamepad, so clearing a button does not swap with other unbound actions
  const padClear = rebindButton(pad, "jump", -1);
  assert.strictEqual(padClear.swapped, null);
  assert.strictEqual(padClear.bindings.jump, -1);
  assert.strictEqual(padClear.bindings.holster, -1);
  assert.strictEqual(padClear.conflict, null);
  assert.deepStrictEqual(pad, DEFAULT_GAMEPAD);
});

test("loadBindings(raw) returns only the keyboard map", () => {
  const raw = JSON.stringify({ keyboard: { jump: "KeyJ" }, gamepad: { jump: 2 }, mouse: { jump: 5 } });
  const bindings = loadBindings(raw);
  assert.strictEqual(bindings.jump, "KeyJ");
  assert.strictEqual("keyboard" in bindings, false);
  assert.deepStrictEqual(loadBindings(null), DEFAULT_BINDINGS);
});

test("legacy storage keys are v2 and v1", () => {
  assert.deepStrictEqual(LEGACY_BINDING_KEYS, ["canyonHub.bindings.v2", "canyonHub.bindings.v1"]);
});

test("findConflict: defaults on every device have no conflict", () => {
  assert.strictEqual(findConflict(DEFAULT_BINDINGS, DEFAULT_BINDINGS, keyUnassigned), null);
  assert.strictEqual(findConflict(DEFAULT_GAMEPAD, DEFAULT_GAMEPAD, buttonUnassigned), null);
  assert.strictEqual(findConflict(DEFAULT_MOUSE, DEFAULT_MOUSE, buttonUnassigned), null);
  // shared unassigned gamepad buttons (-1) are ignored
  assert.strictEqual(findConflict({ ...DEFAULT_GAMEPAD, weapon1: -1, move: -1 }, DEFAULT_GAMEPAD, buttonUnassigned), null);
});
