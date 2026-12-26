import test from "node:test";
import assert from "node:assert/strict";
import { isPlayStationBrowser, ps5Action, ps5KeyCode, isPs5ControlCode, Ps5HoldTracker, ps5HintText, PS5_KEYS } from "./ps5Controls";

const PS5_UA = "Mozilla/5.0 (PlayStation 5 3.20) AppleWebKit/605.1.15 (KHTML, like Gecko)";
const DESKTOP_UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Safari/537.36";

test("PS5 UA gating: PlayStation UA on, desktop off, ?ps5=1 override only when exact", () => {
  assert.equal(isPlayStationBrowser(PS5_UA), true);
  assert.equal(isPlayStationBrowser("playstation vita"), true);
  assert.equal(isPlayStationBrowser(DESKTOP_UA), false);
  assert.equal(isPlayStationBrowser(DESKTOP_UA, ""), false);
  assert.equal(isPlayStationBrowser(DESKTOP_UA, "?foo=1"), false);
  assert.equal(isPlayStationBrowser(DESKTOP_UA, "?ps5=10"), false);
  assert.equal(isPlayStationBrowser(DESKTOP_UA, "?x=1&ps5=1"), true);
  assert.equal(isPlayStationBrowser(null), false);
});

test("Doom mapping: D-pad move/turn, L1/R1 strafe, L2 toggle, R2 fire", () => {
  assert.equal(ps5Action(38, "doom"), "walkForward");
  assert.equal(ps5Action(40, "doom"), "walkBack");
  assert.equal(ps5Action(37, "doom"), "turnLeft");
  assert.equal(ps5Action(39, "doom"), "turnRight");
  assert.equal(ps5Action(116, "doom"), "strafeLeft");
  assert.equal(ps5Action(117, "doom"), "strafeRight");
  assert.equal(ps5Action(118, "doom"), "toggleMode");
  assert.equal(ps5Action(119, "doom"), "fire");
  assert.equal(ps5Action(13, "doom"), null);
});

test("Top-down mapping: D-pad pan, L1/R1 cycle bots, L2 toggle, R2 fire", () => {
  assert.equal(ps5Action(37, "map"), "panLeft");
  assert.equal(ps5Action(38, "map"), "panUp");
  assert.equal(ps5Action(39, "map"), "panRight");
  assert.equal(ps5Action(40, "map"), "panDown");
  assert.equal(ps5Action(116, "map"), "prevBot");
  assert.equal(ps5Action(117, "map"), "nextBot");
  assert.equal(ps5Action(118, "map"), "toggleMode");
  assert.equal(ps5Action(119, "map"), "fire");
});

test("control codes are exactly 37-40 and 116-119; keyCode falls back to which", () => {
  for (const c of [37, 38, 39, 40, 116, 117, 118, 119]) assert.equal(isPs5ControlCode(c), true);
  for (const c of [0, 13, 32, 36, 41, 115, 120]) assert.equal(isPs5ControlCode(c), false);
  assert.equal(ps5KeyCode({ keyCode: 117 }), 117);
  assert.equal(ps5KeyCode({ which: 118 }), 118);
  assert.equal(PS5_KEYS.R2, 119);
});

test("hold tracker: keydown holds, keyup releases", () => {
  const t = new Ps5HoldTracker(420);
  t.keyDown(38, false, 0);
  assert.equal(t.isHeld(38, 5000), true); // no repeats: stays until keyup
  t.keyUp(38);
  assert.equal(t.isHeld(38, 5001), false);
});

test("hold tracker: repeats keep it alive, missing keyup releases after silence", () => {
  const t = new Ps5HoldTracker(420);
  t.keyDown(38, false, 0);
  for (let now = 500; now <= 2000; now += 50) {
    t.keyDown(38, true, now);
    assert.equal(t.isHeld(38, now), true);
  }
  assert.equal(t.isHeld(38, 2300), true);
  assert.equal(t.isHeld(38, 2500), false); // repeats stopped, no keyup -> released
});

test("hold tracker: clear releases everything (blur)", () => {
  const t = new Ps5HoldTracker();
  t.keyDown(37, false, 0);
  t.keyDown(116, false, 0);
  t.clear();
  assert.equal(t.isHeld(37, 1), false);
  assert.equal(t.isHeld(116, 1), false);
});

test("hint text switches between top-down and Doom", () => {
  assert.match(ps5HintText("map"), /R2 Shoot/);
  assert.match(ps5HintText("doom"), /R2 Shoot/);
});
