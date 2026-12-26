import test from "node:test";
import assert from "node:assert/strict";
import { scopeFovFor, zoomMagnification, WEAPONS } from "./weapons";
import { DEFAULT_GAMEPAD, loadInputBindings } from "./bindings";

test("sniper keeps its high-power scope; other guns get a lighter ~1.7-1.9x zoom", () => {
  for (const base of [58, 66]) {
    assert.equal(scopeFovFor("sniper", base), 22);
    for (const w of ["ar", "pistol", "rocket"] as const) {
      const m = zoomMagnification(base, scopeFovFor(w, base));
      assert.ok(m > 1.6 && m < 2.0, w + " magnification " + m);
      assert.ok(m < zoomMagnification(base, 22), w + " should zoom less than sniper");
    }
  }
  assert.equal(WEAPONS.sniper.scopeFov, 22);
});

test("gamepad POV default is R3 (11), not Triangle (3), and saved Triangle POV migrates", () => {
  assert.equal(DEFAULT_GAMEPAD.camera, 11);
  assert.equal(loadInputBindings(null).gamepad.camera, 11);
  const saved = JSON.stringify({ gamepad: { move: -1, look: -1, jump: 0, shoot: 7, interact: 4, camera: 3, cancel: 1, sprint: 10 } });
  assert.equal(loadInputBindings(saved).gamepad.camera, 11);
  const custom = JSON.stringify({ gamepad: { camera: 9 } });
  assert.equal(loadInputBindings(custom).gamepad.camera, 9);
});
