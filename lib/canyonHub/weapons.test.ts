import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  canFireWeapon,
  computeSplashDamage,
  consumeGrenade,
  consumeWeaponAmmo,
  createInitialInventory,
  cycleWeapon,
  GRENADES,
  PICKUP_PADS,
  pickupGrenade,
  pickupWeapon,
  selectWeapon,
  toggleGrenadeType,
  WEAPONS,
} from "./weapons";

describe("weapons & grenades", () => {
  it("starts with AR infinite ammo and 2 frag + 2 plasma grenades", () => {
    const inv = createInitialInventory();
    assert.equal(inv.active, "ar");
    assert.equal(inv.unlocked.ar, true);
    assert.equal(inv.unlocked.rocket, false);
    assert.equal(canFireWeapon(inv), true);
    assert.equal(inv.grenades.frag, 2);
    assert.equal(inv.grenades.plasma, 2);
  });

  it("picking up a weapon unlocks, equips, and caps ammo", () => {
    const inv = createInitialInventory();
    const first = pickupWeapon(inv, "rocket");
    assert.equal(first.inv.active, "rocket");
    assert.equal(first.inv.unlocked.rocket, true);
    assert.equal(first.inv.ammo.rocket, WEAPONS.rocket.pickupAmmo);
    assert.ok(first.toast.includes("Rocket Launcher"));

    const second = pickupWeapon(first.inv, "rocket");
    const third = pickupWeapon(second.inv, "rocket");
    assert.equal(third.inv.ammo.rocket, WEAPONS.rocket.ammoCap);
  });

  it("auto-switches back to AR when a special weapon runs out of ammo", () => {
    let inv = pickupWeapon(createInitialInventory(), "rocket").inv;
    inv = { ...inv, ammo: { ...inv.ammo, rocket: 1 } };
    const after = consumeWeaponAmmo(inv);
    assert.equal(after.ammo.rocket, 0);
    assert.equal(after.active, "ar");
  });

  it("cycles only unlocked weapons with ammo and respects selectWeapon", () => {
    let inv = createInitialInventory();
    assert.equal(cycleWeapon(inv, 1).active, "ar");
    inv = pickupWeapon(inv, "pistol").inv;
    inv = pickupWeapon(inv, "sniper").inv;
    assert.equal(inv.active, "sniper");
    assert.equal(cycleWeapon(inv, 1).active, "ar");
    assert.equal(cycleWeapon(inv, -1).active, "pistol");
    assert.equal(selectWeapon(inv, "rocket").active, "sniper");
    assert.equal(selectWeapon(inv, "pistol").active, "pistol");
  });

  it("throws active grenade, falls back to other type when empty, and caps pickups", () => {
    let inv = createInitialInventory();
    inv = toggleGrenadeType(inv);
    assert.equal(inv.grenadeType, "plasma");

    const t1 = consumeGrenade(inv);
    assert.equal(t1.thrown, "plasma");
    assert.equal(t1.inv.grenades.plasma, 1);

    const t2 = consumeGrenade(t1.inv);
    assert.equal(t2.thrown, "plasma");
    assert.equal(t2.inv.grenades.plasma, 0);

    const t3 = consumeGrenade(t2.inv);
    assert.equal(t3.thrown, "frag");
    assert.equal(t3.inv.grenadeType, "frag");

    const p1 = pickupGrenade(t3.inv, "plasma", 2);
    assert.equal(p1.picked, true);
    assert.equal(p1.inv.grenades.plasma, 2);

    const full = { ...inv, grenades: { frag: GRENADES.frag.maxCarry, plasma: 0 } };
    assert.equal(pickupGrenade(full, "frag", 2).picked, false);
  });

  it("computes splash damage with clean falloff and zero outside radius", () => {
    assert.equal(computeSplashDamage(0, 100, 5.5), 100);
    assert.equal(computeSplashDamage(5.5, 100, 5.5), 25);
    assert.equal(computeSplashDamage(5.6, 100, 5.5), 0);
    assert.equal(computeSplashDamage(3.0, 90, 6.0), 56);
  });

  it("defines pickup pads for all special weapons and both grenade types", () => {
    const items = new Set(PICKUP_PADS.map(p => p.item));
    assert.equal(items.has("pistol"), true);
    assert.equal(items.has("sniper"), true);
    assert.equal(items.has("rocket"), true);
    assert.equal(items.has("frag"), true);
    assert.equal(items.has("plasma"), true);
  });
});
