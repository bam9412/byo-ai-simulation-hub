// generic-style weapon & grenade definitions, inventory logic, splash math, and canyon pickup pads.

export type WeaponId = "ar" | "pistol" | "sniper" | "rocket";
export type GrenadeType = "frag" | "plasma";

export const WEAPON_ORDER: readonly WeaponId[] = ["ar", "pistol", "sniper", "rocket"];

export interface WeaponSpec {
  id: WeaponId;
  name: string;
  shortName: string;
  damage: number;
  cooldownMs: number;
  projectileSpeed: number;
  color: string;
  ammoCap: number | null; // null = infinite
  pickupAmmo: number | null;
  splashRadius: number; // > 0 for explosive weapons
  scopeFov: number | null;
  automatic: boolean;
}

export const WEAPONS: Record<WeaponId, WeaponSpec> = {
  ar: {
    id: "ar",
    name: "Assault Rifle",
    shortName: "AR",
    damage: 25,
    cooldownMs: 130,
    projectileSpeed: 28,
    color: "#ffd966",
    ammoCap: null,
    pickupAmmo: null,
    splashRadius: 0,
    scopeFov: 34,
    automatic: true,
  },
  pistol: {
    id: "pistol",
    name: "Magnum Pistol",
    shortName: "Magnum",
    damage: 40,
    cooldownMs: 280,
    projectileSpeed: 46,
    color: "#ffe89e",
    ammoCap: 36,
    pickupAmmo: 16,
    splashRadius: 0,
    scopeFov: 33,
    automatic: false,
  },
  sniper: {
    id: "sniper",
    name: "Sniper Rifle",
    shortName: "Sniper",
    damage: 100,
    cooldownMs: 1050,
    projectileSpeed: 105,
    color: "#a8f0ff",
    ammoCap: 16,
    pickupAmmo: 8,
    splashRadius: 0,
    scopeFov: 22,
    automatic: false,
  },
  rocket: {
    id: "rocket",
    name: "Rocket Launcher",
    shortName: "Rocket",
    damage: 100,
    cooldownMs: 1400,
    projectileSpeed: 24,
    color: "#ff7a29",
    ammoCap: 8,
    pickupAmmo: 4,
    splashRadius: 5.5,
    scopeFov: 35,
    automatic: false,
  },
};

export interface GrenadeSpec {
  id: GrenadeType;
  name: string;
  fuseMs: number;
  damage: number;
  radius: number;
  sticky: boolean;
  color: string;
  blastColor: string;
  maxCarry: number;
}

export const GRENADES: Record<GrenadeType, GrenadeSpec> = {
  frag: {
    id: "frag",
    name: "Frag",
    fuseMs: 1300,
    damage: 90,
    radius: 6.0,
    sticky: false,
    color: "#6b8e4e",
    blastColor: "#ff7b24",
    maxCarry: 4,
  },
  plasma: {
    id: "plasma",
    name: "Plasma",
    fuseMs: 1200,
    damage: 100,
    radius: 5.5,
    sticky: true,
    color: "#22d3ee",
    blastColor: "#38bdf8",
    maxCarry: 4,
  },
};

export interface WeaponInventory {
  active: WeaponId;
  unlocked: Record<WeaponId, boolean>;
  ammo: Record<WeaponId, number>;
  grenadeType: GrenadeType;
  grenades: Record<GrenadeType, number>;
}

export function createInitialInventory(): WeaponInventory {
  return {
    active: "ar",
    unlocked: { ar: true, pistol: false, sniper: false, rocket: false },
    ammo: { ar: Infinity, pistol: 0, sniper: 0, rocket: 0 },
    grenadeType: "frag",
    grenades: { frag: 2, plasma: 2 },
  };
}

export function canFireWeapon(inv: WeaponInventory): boolean {
  const spec = WEAPONS[inv.active];
  if (spec.ammoCap === null) return true;
  return inv.ammo[inv.active] > 0;
}

export function consumeWeaponAmmo(inv: WeaponInventory): WeaponInventory {
  const spec = WEAPONS[inv.active];
  if (spec.ammoCap === null) return inv;
  const nextCount = Math.max(0, inv.ammo[inv.active] - 1);
  const nextAmmo = { ...inv.ammo, [inv.active]: nextCount };
  const nextActive: WeaponId = nextCount <= 0 ? "ar" : inv.active;
  return { ...inv, ammo: nextAmmo, active: nextActive };
}

export function pickupWeapon(inv: WeaponInventory, weapon: WeaponId): { inv: WeaponInventory; toast: string } {
  const spec = WEAPONS[weapon];
  const wasUnlocked = inv.unlocked[weapon];
  const cap = spec.ammoCap ?? Infinity;
  const add = spec.pickupAmmo ?? 0;
  const nextAmmoVal = spec.ammoCap === null ? Infinity : Math.min(cap, inv.ammo[weapon] + add);
  const next: WeaponInventory = {
    ...inv,
    active: weapon,
    unlocked: { ...inv.unlocked, [weapon]: true },
    ammo: { ...inv.ammo, [weapon]: nextAmmoVal },
  };
  const toast = wasUnlocked
    ? `${spec.name} ammo refilled (${nextAmmoVal})`
    : `Picked up ${spec.name}`;
  return { inv: next, toast };
}

export function pickupGrenade(
  inv: WeaponInventory,
  type: GrenadeType,
  amount = 2,
): { inv: WeaponInventory; picked: boolean; toast: string } {
  const spec = GRENADES[type];
  const current = inv.grenades[type];
  if (current >= spec.maxCarry) {
    return { inv, picked: false, toast: "" };
  }
  const nextCount = Math.min(spec.maxCarry, current + amount);
  const added = nextCount - current;
  return {
    inv: {
      ...inv,
      grenades: { ...inv.grenades, [type]: nextCount },
    },
    picked: true,
    toast: `+${added} ${spec.name} Grenade${added === 1 ? "" : "s"}`,
  };
}

export function consumeGrenade(inv: WeaponInventory): { inv: WeaponInventory; thrown: GrenadeType | null } {
  const activeType = inv.grenadeType;
  if (inv.grenades[activeType] > 0) {
    return {
      inv: {
        ...inv,
        grenades: { ...inv.grenades, [activeType]: inv.grenades[activeType] - 1 },
      },
      thrown: activeType,
    };
  }
  // If active type is empty, fall back to the other grenade type if available
  const other: GrenadeType = activeType === "frag" ? "plasma" : "frag";
  if (inv.grenades[other] > 0) {
    return {
      inv: {
        ...inv,
        grenadeType: other,
        grenades: { ...inv.grenades, [other]: inv.grenades[other] - 1 },
      },
      thrown: other,
    };
  }
  return { inv, thrown: null };
}

export function toggleGrenadeType(inv: WeaponInventory): WeaponInventory {
  return { ...inv, grenadeType: inv.grenadeType === "frag" ? "plasma" : "frag" };
}

export function selectWeapon(inv: WeaponInventory, weapon: WeaponId): WeaponInventory {
  if (!inv.unlocked[weapon]) return inv;
  const spec = WEAPONS[weapon];
  if (spec.ammoCap !== null && inv.ammo[weapon] <= 0) return inv;
  return { ...inv, active: weapon };
}

export function cycleWeapon(inv: WeaponInventory, dir: 1 | -1 = 1): WeaponInventory {
  const available = WEAPON_ORDER.filter(w => {
    if (!inv.unlocked[w]) return false;
    const spec = WEAPONS[w];
    return spec.ammoCap === null || inv.ammo[w] > 0;
  });
  if (available.length <= 1) return inv;
  const idx = available.indexOf(inv.active);
  const nextIdx = (idx + dir + available.length) % available.length;
  return { ...inv, active: available[nextIdx] };
}

export function computeSplashDamage(distance: number, maxDamage: number, radius: number): number {
  if (radius <= 0 || distance < 0 || distance > radius) return 0;
  const t = 1 - distance / radius;
  return Math.round(maxDamage * (0.25 + 0.75 * t));
}

export interface PickupPadDef {
  id: string;
  kind: "weapon" | "grenade";
  item: WeaponId | GrenadeType;
  x: number;
  z: number;
  label: string;
}

export const PICKUP_RESPAWN_MS = 15_000;

export const PICKUP_PADS: readonly PickupPadDef[] = [
  // Heavy & precision weapons
  { id: "rocket-center", kind: "weapon", item: "rocket", x: 0, z: 0, label: "Rocket Launcher" },
  { id: "sniper-ridge", kind: "weapon", item: "sniper", x: -24, z: -20, label: "Sniper Rifle" },
  { id: "sniper-east", kind: "weapon", item: "sniper", x: 24, z: 20, label: "Sniper Rifle" },
  { id: "pistol-red", kind: "weapon", item: "pistol", x: -16, z: -12, label: "Magnum Pistol" },
  { id: "pistol-blue", kind: "weapon", item: "pistol", x: 16, z: 12, label: "Magnum Pistol" },
  // Grenade pads
  { id: "frag-red", kind: "grenade", item: "frag", x: -22, z: -8, label: "Frag Grenades" },
  { id: "plasma-blue", kind: "grenade", item: "plasma", x: 22, z: 8, label: "Plasma Grenades" },
  { id: "plasma-center", kind: "grenade", item: "plasma", x: -6, z: 6, label: "Plasma Grenades" },
  { id: "frag-center", kind: "grenade", item: "frag", x: 6, z: -6, label: "Frag Grenades" },
];

/**
 * Zoomed FOV for a weapon. The sniper keeps its fixed high-power 22 deg scope. The other guns use a
 * lighter tactical zoom (~1.8x magnification relative to the current base FOV, which is 58 or 66).
 */
export function scopeFovFor(weapon: WeaponId, baseFov: number): number {
  if (weapon === "sniper") return WEAPONS.sniper.scopeFov ?? 22;
  const magnification = weapon === "rocket" ? 1.7 : weapon === "ar" ? 1.8 : 1.9;
  const half = (baseFov * Math.PI) / 360;
  return (2 * Math.atan(Math.tan(half) / magnification) * 180) / Math.PI;
}

/** Vertical magnification of a zoomed FOV relative to the base FOV. */
export function zoomMagnification(baseFov: number, zoomFov: number): number {
  return Math.tan((baseFov * Math.PI) / 360) / Math.tan((zoomFov * Math.PI) / 360);
}
