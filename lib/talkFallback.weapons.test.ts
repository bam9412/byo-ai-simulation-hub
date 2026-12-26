import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import { solReply, cleanHistory, TALK_SLUGS } from "./talk";
import { createInitialInventory, cycleWeapon, selectWeapon, pickupWeapon, scopeFovFor, zoomMagnification } from "./canyonHub/weapons";
import { DEFAULT_GAMEPAD, loadInputBindings } from "./canyonHub/bindings";

describe("Talk mode fallback (Sol offline)", () => {
  let saved: string | undefined;
  before(() => {
    saved = process.env.SOL_TALK_OFFLINE;
    process.env.SOL_TALK_OFFLINE = "1";
  });
  after(() => {
    if (saved === undefined) delete process.env.SOL_TALK_OFFLINE;
    else process.env.SOL_TALK_OFFLINE = saved;
  });

  it("solReply falls back to a canned line for every bot without a network call", async () => {
    for (const slug of TALK_SLUGS) {
      const r = await solReply(slug, "hello", []);
      assert.equal(r.engine, "offline", slug);
      assert.equal(typeof r.reply, "string");
      assert.ok(r.reply.trim().length > 0, slug + " fallback reply is empty");
    }
  });

  it("Nova offline reply is a non-empty English line", async () => {
    const r = await solReply("nova", "hola", []);
    assert.equal(r.engine, "offline");
    assert.ok(r.reply.trim().length > 0);
  });

  it("cleanHistory keeps only the last 8 valid turns and rejects non-arrays", () => {
    const turns = Array.from({ length: 10 }, (_, i) => ({ role: i % 2 ? "bot" : "user", text: "turn " + i }));
    const cleaned = cleanHistory(turns);
    assert.equal(cleaned.length, 8);
    assert.equal(cleaned[0].text, "turn 2");
    assert.equal(cleaned[7].text, "turn 9");
    assert.deepEqual(cleanHistory("nope"), []);
    assert.deepEqual(cleanHistory(null), []);
  });
});

describe("Weapon cycling", () => {
  it("does nothing when only the AR is available", () => {
    const inv = createInitialInventory();
    assert.equal(cycleWeapon(inv, 1).active, "ar");
    assert.equal(cycleWeapon(inv, -1).active, "ar");
    assert.equal(selectWeapon(inv, "rocket").active, "ar");
  });

  it("cycles forward and backward through picked-up weapons", () => {
    let inv = pickupWeapon(createInitialInventory(), "pistol").inv;
    inv = pickupWeapon(inv, "sniper").inv;
    assert.equal(inv.active, "sniper");
    assert.equal(cycleWeapon(inv, 1).active, "ar");
    assert.equal(cycleWeapon(inv, -1).active, "pistol");
  });
});

describe("Zoom and POV", () => {
  it("sniper keeps its 22 degree scope; other guns zoom less", () => {
    assert.equal(scopeFovFor("sniper", 66), 22);
    const sniperMag = zoomMagnification(66, 22);
    for (const w of ["ar", "pistol", "rocket"] as const) {
      const fov = scopeFovFor(w, 66);
      assert.ok(fov < 66, w + " should narrow the FOV");
      const m = zoomMagnification(66, fov);
      assert.ok(m > 1.5, w + " magnification " + m);
      assert.ok(m < sniperMag, w + " should zoom less than the sniper");
    }
  });

  it("POV defaults to R3, legacy Triangle saves migrate, custom buttons stay", () => {
    assert.equal(DEFAULT_GAMEPAD.camera, 11);
    assert.equal(loadInputBindings(null).gamepad.camera, 11);
    assert.equal(loadInputBindings(JSON.stringify({ gamepad: { camera: 3 } })).gamepad.camera, 11);
    assert.equal(loadInputBindings(JSON.stringify({ gamepad: { camera: 9 } })).gamepad.camera, 9);
  });
});
