import test from "node:test";
import assert from "node:assert/strict";
import { canyonHubEnabled, canyonLookEnabled, secretRoomConfigured } from "./hubToggle";
import { hubStations, SECRET_DOOR_ID, stationBySlug } from "./stations";
import { DEFAULT_BOUNDS, PLAYER_RADIUS, cameraRelativeMove, facingYaw, nearestStation, obstaclesFromStations, stepPlayer, type WorldBounds } from "./movement";
import { combineMove, gamepadVector, joystickVector, keyboardVector } from "./input";
import { hashPin, makeUnlockToken, rateLimitState, recordFailure, recordSuccess, resetRateLimits, validUnlockToken, verifyPin, allowedSecretModels, MAX_FAILURES } from "./secretPin";
import { ROSTER } from "../roster";
import { getWalkableHeight, ridgeHeight, terrainHeight } from "./terrain";

test("hub toggle: on by default, off with CANYON=0 or CANYON_HUB=0", () => {
  assert.equal(canyonHubEnabled({}), true);
  assert.equal(canyonHubEnabled({ CANYON_HUB: "0" }), false);
  assert.equal(canyonHubEnabled({ CANYON: "0" }), false);
  assert.equal(canyonHubEnabled({ CANYON: "1", CANYON_HUB: "1" }), true);
  assert.equal(canyonHubEnabled({ NEXT_PUBLIC_CANYON: "1", CANYON_HUB: "1" }), true);
  assert.equal(canyonLookEnabled({ CANYON: "0" }), false);
  assert.equal(secretRoomConfigured({ CANYON: "1", CANYON_HUB: "1" }), false);
  assert.equal(secretRoomConfigured({ CANYON: "1", CANYON_HUB: "1", CANYON_SECRET_PIN_HASH: "scrypt$a$b" }), true);
});

test("stations: one per roster bot plus secret door and settings", () => {
  const all = hubStations();
  assert.equal(all.length, ROSTER.length + 2); // hidden door and Red Base settings workstation
  // Hub-only ground overrides keep these bots clear of the base ramps and sandbags.
  const hubGround: Record<string, { x: number; z: number }> = { vance: { x: -19, z: 4 }, jax: { x: -14, z: 10 }, mira: { x: -24, z: -10 }, orin: { x: -23, z: 21 }, nova: { x: -27, z: 20 }, echo: { x: -22, z: 26 }, rhee: { x: 21, z: -21 }, kael: { x: 36, z: 6 }, sol: { x: 19, z: -11 } };
  for (const spot of ROSTER.filter((b) => b.slug !== "vance" && b.slug !== "sol")) {
    const s = all.find((x) => x.id === spot.id);
    assert.ok(s, spot.slug);
    const want = hubGround[spot.slug] ?? spot;
    assert.equal(s!.x, want.x);
    assert.equal(s!.z, want.z);
  }
  assert.deepEqual(all.filter((s) => s.level === "roof").map((s) => s.slug).sort(), []);
  assert.equal(all.find((s) => s.slug === "settings")?.level, "ground");
  assert.ok(all.some((s) => s.id === SECRET_DOOR_ID));
  assert.equal(hubStations({ includeSecretDoor: false }).length, ROSTER.length + 1);
});

test("Echo lookup uses slug while bot station id remains the roster UUID", () => {
  const echo = stationBySlug(hubStations(), "echo");
  assert.ok(echo);
  assert.notEqual(echo.id, "echo");
  assert.equal(echo.slug, "echo");
});

test("movement: diagonal is not faster, bounds hold, obstacles block", () => {
  const bounds: WorldBounds = { ...DEFAULT_BOUNDS, obstacles: [] };
  const straight = stepPlayer({ x: 0, z: 0 }, { x: 1, z: 0 }, 0.05, bounds);
  const diag = stepPlayer({ x: 0, z: 0 }, { x: 1, z: 1 }, 0.05, bounds);
  assert.ok(Math.abs(Math.hypot(diag.x, diag.z) - straight.x) < 1e-9);
  let p = { x: 0, z: 0 };
  for (let i = 0; i < 400; i++) p = stepPlayer(p, { x: 1, z: 0 }, 0.05, bounds);
  assert.ok(p.x <= bounds.maxX - PLAYER_RADIUS + 1e-9);
  const stations = hubStations();
  const withObs: WorldBounds = { ...DEFAULT_BOUNDS, obstacles: obstaclesFromStations(stations) };
  const kael = stations.find((s) => s.slug === "kael")!;
  let q = { x: kael.x - 4, z: kael.z };
  for (let i = 0; i < 100; i++) q = stepPlayer(q, { x: 1, z: 0 }, 0.05, withObs);
  assert.ok(q.x < kael.x - 0.9, "player should stop before Kael's station");
});

test("old ridge shelves do not create invisible raised walkable ground", () => {
  // East rim keeps the old check; the west rim (-59, 0) now carries the visible cliff ridge trail deck (y 4.2).
  assert.equal(getWalkableHeight(48, 0, 5), getWalkableHeight(48, 0, 0));
  assert.equal(getWalkableHeight(-59, 0, 4.2), 4.2);
  assert.equal(getWalkableHeight(-59, 0, 0), terrainHeight(-59, 0));
});

test("nearestStation finds a station in range and null far away", () => {
  const stations = hubStations();
  const kael = stations.find((s) => s.slug === "kael")!;
  assert.equal(nearestStation({ x: kael.x - 1, z: kael.z }, stations)?.slug, "kael");
  assert.equal(nearestStation({ x: 0, z: 21 }, hubStations({ includeSecretDoor: false })), null);
});

test("input: keyboard, joystick, gamepad deadzone, combine", () => {
  assert.deepEqual(keyboardVector(new Set(["KeyD", "ArrowRight"])), { x: 1, z: 0 });
  const d = keyboardVector(new Set(["KeyW", "KeyD"]));
  assert.ok(Math.abs(Math.hypot(d.x, d.z) - 1) < 1e-9);
  assert.deepEqual(joystickVector(0, 0, 50), { x: 0, z: 0 });
  const j = joystickVector(500, 0, 50);
  assert.equal(j.x, 1);
  assert.deepEqual(gamepadVector({ axes: [0.05, 0.05], buttons: [] }).move, { x: 0, z: 0 });
  assert.equal(gamepadVector({ axes: [0, 0], buttons: [{ pressed: true }] }).actions.interact, true);
  assert.deepEqual(combineMove({ x: 0.2, z: 0 }, { x: -0.9, z: 0 }), { x: -0.9, z: 0 });
});

test("camera relative movement follows screen directions at cardinal yaws", () => {
  for (const [yaw, forward, right] of [[0, [0, -1], [1, 0]], [Math.PI / 2, [-1, 0], [0, -1]], [Math.PI, [0, 1], [-1, 0]], [-Math.PI / 2, [1, 0], [0, 1]]] as const) {
    assert.ok(Math.hypot(cameraRelativeMove({ x: 0, z: 1 }, yaw).x - forward[0], cameraRelativeMove({ x: 0, z: 1 }, yaw).z - forward[1]) < 1e-9);
    assert.ok(Math.hypot(cameraRelativeMove({ x: 1, z: 0 }, yaw).x - right[0], cameraRelativeMove({ x: 1, z: 0 }, yaw).z - right[1]) < 1e-9);
    const back = cameraRelativeMove({ x: 0, z: -1 }, yaw), left = cameraRelativeMove({ x: -1, z: 0 }, yaw);
    assert.ok(Math.hypot(back.x + forward[0], back.z + forward[1]) < 1e-9);
    assert.ok(Math.hypot(left.x + right[0], left.z + right[1]) < 1e-9);
  }
});

test("touch joystick maps screen up/down/left/right and facing yaw matches -Z model forward", () => {
  assert.deepEqual(joystickVector(0, -50, 50), { x: 0, z: 1 });
  assert.deepEqual(joystickVector(0, 50, 50), { x: 0, z: -1 });
  assert.deepEqual(joystickVector(-50, 0, 50), { x: -1, z: 0 });
  assert.deepEqual(joystickVector(50, 0, 50), { x: 1, z: 0 });
  for (const dir of [{ x: 0, z: -1 }, { x: 1, z: 0 }, { x: 0, z: 1 }, { x: -1, z: 0 }]) {
    const yaw = facingYaw(dir);
    assert.ok(Math.hypot(-Math.sin(yaw) - dir.x, -Math.cos(yaw) - dir.z) < 1e-9);
  }
});

test("secret PIN: hash verifies, wrong pin fails, unlock token expires and is bound to the PIN hash", () => {
  const saved = { s: process.env.SESSION_SECRET, p: process.env.CANYON_SECRET_PIN_HASH };
  try {
    process.env.SESSION_SECRET = "test-session-secret-test-session-secret";
    const stored = hashPin("2468");
    process.env.CANYON_SECRET_PIN_HASH = stored;
    assert.equal(verifyPin("2468", stored), true);
    assert.equal(verifyPin("2469", stored), false);
    assert.equal(verifyPin("1", stored), false);
    assert.notEqual(hashPin("2468"), stored, "salted");
    const tok = makeUnlockToken();
    assert.equal(validUnlockToken(tok), true);
    assert.equal(validUnlockToken(tok, Date.now() + 31 * 60 * 1000), false);
    assert.equal(validUnlockToken(tok.slice(0, -2) + "xx"), false);
    process.env.CANYON_SECRET_PIN_HASH = hashPin("1357");
    assert.equal(validUnlockToken(tok), false, "changing the PIN invalidates old unlocks");
    assert.deepEqual(allowedSecretModels({}), ["huihui_ai/qwen3.5-abliterated:9b", "huihui_ai/qwen3-abliterated:14b"]);
  } finally {
    if (saved.s === undefined) delete process.env.SESSION_SECRET; else process.env.SESSION_SECRET = saved.s;
    if (saved.p === undefined) delete process.env.CANYON_SECRET_PIN_HASH; else process.env.CANYON_SECRET_PIN_HASH = saved.p;
  }
});

test("secret PIN: rate limit locks after repeated failures", () => {
  resetRateLimits();
  const now = 1_000_000;
  for (let i = 0; i < MAX_FAILURES - 1; i++) recordFailure("k", now);
  assert.equal(rateLimitState("k", now).locked, false);
  recordFailure("k", now);
  assert.equal(rateLimitState("k", now).locked, true);
  assert.equal(rateLimitState("k", now + 11 * 60 * 1000).locked, false);
  recordSuccess("k");
  assert.equal(rateLimitState("k", now).locked, false);
});
