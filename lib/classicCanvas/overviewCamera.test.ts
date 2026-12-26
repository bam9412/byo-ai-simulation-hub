import test from "node:test";
import assert from "node:assert/strict";
import { isOverheadOverview, overviewAroundPlayer } from "./overviewCamera";

const fallback = { pos: { x: 0, y: 36, z: 31 }, target: { x: 0, y: 0.2, z: -1 } };
const player = { x: -4, y: 0, z: 12 };

test("leaving Doom frames the player, not a stale Blue Base overview", () => {
  // Overview saved before entering Doom was focused on Kael at Blue Base (x ~ 10.8).
  const blueBase = { pos: { x: 9.2, y: 7.06, z: 9.2 }, target: { x: 13, y: 1.81, z: 0.6 } };
  const out = overviewAroundPlayer(player, blueBase, fallback);
  assert.equal(out.usedSaved, true);
  assert.equal(out.target.x, player.x);
  assert.equal(out.target.z, player.z);
  // Same offset as the saved view, so angle/zoom are kept.
  assert.ok(Math.abs(out.pos.x - out.target.x - (blueBase.pos.x - blueBase.target.x)) < 1e-9);
  assert.ok(Math.abs(out.pos.z - out.target.z - (blueBase.pos.z - blueBase.target.z)) < 1e-9);
});

test("a saved eye-level (first-person) camera is rejected so the view cannot stay first person", () => {
  const eyeLevel = { pos: { x: 13, y: 2.1, z: 0 }, target: { x: 12, y: 1.9, z: -3 } };
  assert.equal(isOverheadOverview(eyeLevel), false);
  const out = overviewAroundPlayer(player, eyeLevel, fallback);
  assert.equal(out.usedSaved, false);
  assert.ok(out.pos.y - out.target.y >= 30);
  assert.equal(out.target.x, player.x);
});

test("no saved overview falls back to the default overview around the player on a roof", () => {
  const roof = { x: 13, y: 2.65, z: 0 };
  const out = overviewAroundPlayer(roof, null, fallback);
  assert.equal(out.usedSaved, false);
  assert.equal(out.target.y, roof.y + 1);
  assert.ok(Math.abs(out.pos.y - (roof.y + 1 + 36 - 0.2)) < 1e-9);
});

test("default overview and bot-focus poses count as overhead overviews", () => {
  assert.equal(isOverheadOverview(fallback), true);
  assert.equal(isOverheadOverview({ pos: { x: 0, y: 58, z: 20 }, target: { x: 0, y: 0, z: 0 } }), true);
  assert.equal(isOverheadOverview({ pos: { x: NaN, y: 20, z: 0 }, target: { x: 0, y: 0, z: 0 } }), false);
});
