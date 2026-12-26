/** Shared ground and base dimensions for both rendering and hub movement. */
import { mountainClimbHeight } from "./mountainClimb";
export const ROOF_Y = 3.7;
export const RIDGE_PEAK_Y = 5.2;
/**
 * ridge-cave-1.glb (placed at (61, 32), scale 12, yaw -PI/2) findings, sampled from the mesh:
 * its valley-facing west face is at x ~56.6 and it has NO built-in ramp. Its upper cave is a
 * tunnel opening on that west face around z 35.6..38.4 (center 37), floor y ~3.72, ceiling ~7.2,
 * running east to the back wall at x ~65.3. A rocky sandstone ramp is built from the valley floor
 * up to that cave mouth (see buildCanyonWorld); the heights below are its top surface.
 */
export const RIDGE_PATH = { startX: 45.5, mouthX: 56.6, backX: 65.3, centerZ: 37, halfWidth: 1.5, caveHalfWidth: 1.25, caveY: 3.72 } as const;
/** Ramp top height sampled every 1 unit of x from startX (mesh top surface of the rocky ramp). */
export const RIDGE_RAMP_PROFILE = [-0.07, 0.27, 0.62, 0.96, 1.31, 1.65, 2.0, 2.34, 2.69, 3.03, 3.38, 3.72] as const;
/** Ground-level cave set into the west mountain face. */
export const GROUND_CAVE = { mouthX: -56.6, backX: -57.75, centerZ: -43, halfWidth: 1.9 } as const;

/**
 * Spacious the canyon-style concrete fortress dimensions (local frame = red base at yaw 0 facing +z;
 * blue base is yaw PI so its local frame is rotated 180 degrees facing -z).
 * - Outer footprint: 18.4 wide (lx -9.2..9.2) x 15.2 deep (lz -7.6..7.6)
 * - Raised concrete interior floor: BASE_FLOOR_Y = 0.55, spacious hall 16.6 x 13.4
 * - Wide front entrance (|lx| <= 2.7) and wide rear entrance (|lx| <= 2.5), each with a smooth entry ramp
 * - Big flat rooftop deck at BASE_ROOF_Y = 5.6 reached by two wide rear concrete ramps at lx = +/-6.8
 */
export const BASE_FLOOR_Y = 0.55;
export const BASE_ROOF_Y = 5.6;
export const BASE_ROOM = {
  halfX: 8.3,
  backLZ: -6.7,
  frontLZ: 6.7,
  frontDoorHalfX: 2.7,
  rearDoorHalfX: 2.5,
} as const;
/** Wide concrete entry ramps outside the front (+lz) and rear (-lz) doorways. */
export const BASE_DOOR_RAMPS = {
  centers: [0],
  halfWidth: 2.7,
  rearHalfWidth: 2.5,
  topLZ: 7.6,
  bottomLZ: 10.2,
  rearTopLZ: -7.6,
  rearBottomLZ: -10.2,
  a: 0.55,
  b: -0.21,
} as const;
/** Walkable rooftop deck of each concrete fortress (top surface BASE_ROOF_Y = 5.6). */
export const BASE_ROOF_DECK = { minLX: -9.2, maxLX: 9.2, backLZ: -7.6, frontLZ: 7.6 } as const;
/** Two wide concrete rooftop ramps along the back (-z local) of each base, rising toward +lz onto the roof deck. */
export const BASE_ROOF_RAMP = {
  centerLX: -6.8,
  centers: [-6.8, 6.8] as readonly number[],
  halfWidth: 1.6,
  bottomLZ: -16.8,
  topLZ: -7.4,
  thickness: 0.35,
} as const;
/**
 * Sandstone cliff ridge trail along the west mountain wall.
 */
export const CLIFF_RIDGE = { outerX: -61.3, innerX: -57.2, northZ: -22, southZ: 14, rampEndZ: 23.5, y: 4.2, thickness: 0.45 } as const;

export type BaseDef = typeof BASES[number];
/** World -> base-local XZ (red: identity; blue: rotated 180 degrees). */
export function baseLocal(b: BaseDef, x: number, z: number): { lx: number; lz: number } {
  const dx = x - b.x, dz = z - b.z;
  return b.team === "red" ? { lx: dx, lz: dz } : { lx: -dx, lz: -dz };
}
/** Base-local -> world XZ. */
export function baseWorld(b: BaseDef, lx: number, lz: number): { x: number; z: number } {
  return b.team === "red" ? { x: b.x + lx, z: b.z + lz } : { x: b.x - lx, z: b.z - lz };
}
const clamp01 = (t: number) => Math.max(0, Math.min(1, t));
const lerp = (a: number, b: number, t: number) => a + (b - a) * clamp01(t);

/** Top surface height of a base roof ramp at local lz (linear from the valley floor to the roof deck). */
export function baseRoofRampTop(b: BaseDef, lz: number, centerLX: number = BASE_ROOF_RAMP.centerLX): number {
  const r = BASE_ROOF_RAMP, w = baseWorld(b, centerLX, r.bottomLZ);
  const bottom = terrainHeight(w.x, w.z);
  return lerp(bottom, BASE_ROOF_Y, (lz - r.bottomLZ) / (r.topLZ - r.bottomLZ));
}
/** Vertical thickness of a base roof ramp deck (deck box thickness measured straight down). */
export function baseRoofRampVerticalThickness(b: BaseDef, centerLX: number = BASE_ROOF_RAMP.centerLX): number {
  const r = BASE_ROOF_RAMP, w = baseWorld(b, centerLX, r.bottomLZ);
  const run = r.topLZ - r.bottomLZ, rise = BASE_ROOF_Y - (terrainHeight(w.x, w.z) - 0.05);
  return r.thickness * Math.hypot(run, rise) / run;
}
/** Tallest rise the feet can step or stand onto from currentY. */
export const ROOF_RAMP_STEP_UP = 0.8;
/**
 * Base roof ramp under (x, z), if any: its top surface and the clearance beneath its deck.
 */
export function baseRoofRampAt(x: number, z: number): { top: number; underside: number; ground: number } | null {
  const rr = BASE_ROOF_RAMP;
  for (const b of BASES) {
    const { lx, lz } = baseLocal(b, x, z);
    for (const c of rr.centers) {
      if (Math.abs(lx - c) <= rr.halfWidth && lz >= rr.bottomLZ - 0.25 && lz <= rr.topLZ) {
        const top = Math.max(terrainHeight(x, z), baseRoofRampTop(b, lz, c));
        return { top, underside: top - baseRoofRampVerticalThickness(b, c), ground: terrainHeight(x, z) };
      }
    }
  }
  return null;
}
/** Top surface of the front or rear doorway concrete entry ramps at local lz, never below terrain. */
export function baseDoorRampTop(x: number, z: number, lz: number): number {
  const d = BASE_DOOR_RAMPS;
  const g = terrainHeight(x, z);
  if (lz >= d.topLZ) {
    const t = clamp01((d.bottomLZ - lz) / (d.bottomLZ - d.topLZ));
    return Math.max(g, lerp(g, BASE_FLOOR_Y, t));
  }
  if (lz <= d.rearTopLZ) {
    const t = clamp01((lz - d.rearBottomLZ) / (d.rearTopLZ - d.rearBottomLZ));
    return Math.max(g, lerp(g, BASE_FLOOR_Y, t));
  }
  return Math.max(g, BASE_FLOOR_Y);
}
/** Top surface of the cliff ridge climb at z (valley floor at rampEndZ up to the deck at southZ). */
export function cliffRidgeRampTop(x: number, z: number): number {
  const c = CLIFF_RIDGE;
  return lerp(terrainHeight(x, z), c.y, (c.rampEndZ - z) / (c.rampEndZ - c.southZ));
}
function onDoorRamp(lx: number, lz: number): boolean {
  const d = BASE_DOOR_RAMPS;
  const onFront = lz >= d.topLZ - 0.15 && lz <= d.bottomLZ + 0.25 && Math.abs(lx) <= d.halfWidth;
  const onRear = lz <= d.rearTopLZ + 0.15 && lz >= d.rearBottomLZ - 0.25 && Math.abs(lx) <= d.rearHalfWidth;
  return onFront || onRear;
}

function ridgeRampTop(x: number): number {
  const p = RIDGE_RAMP_PROFILE, last = p.length - 1;
  const f = Math.max(0, Math.min(last, x - RIDGE_PATH.startX));
  const i = Math.min(last - 1, Math.floor(f));
  return p[i] + (p[i + 1] - p[i]) * (f - i);
}
/** Shared GLB mountain layout; footprints are conservative circles around each visible mesh. */
export const MOUNTAIN_LAYOUT = [
  // North canyon rim
  { id: "mountain-1", x: -54, z: -74, scale: 30, yaw: 0.1 }, { id: "mountain-2", x: -24, z: -76, scale: 30, yaw: 0.3 }, { id: "mountain-3", x: 6, z: -76, scale: 30, yaw: Math.PI / 2 }, { id: "mountain-1", x: 36, z: -75, scale: 30, yaw: 0.5 }, { id: "mountain-2", x: 64, z: -68, scale: 30, yaw: Math.PI / 2 },
  // East canyon rim
  { id: "mountain-1", x: 82, z: -44, scale: 30, yaw: Math.PI / 2 + 0.1 }, { id: "mountain-3", x: 86, z: -14, scale: 30, yaw: 0.1 }, { id: "mountain-2", x: 86, z: 16, scale: 30, yaw: Math.PI / 2 - 0.15 }, { id: "mountain-3", x: 80, z: 46, scale: 30, yaw: Math.PI - 0.2 },
  // South canyon rim
  { id: "mountain-1", x: 56, z: 72, scale: 30, yaw: Math.PI }, { id: "mountain-3", x: 26, z: 76, scale: 30, yaw: Math.PI / 2 }, { id: "mountain-2", x: -4, z: 76, scale: 30, yaw: Math.PI + 0.15 }, { id: "mountain-1", x: -34, z: 75, scale: 30, yaw: Math.PI - 0.2 }, { id: "mountain-3", x: -64, z: 68, scale: 30, yaw: 0.2 },
  // West canyon rim
  { id: "mountain-2", x: -82, z: 44, scale: 30, yaw: -Math.PI / 2 + 0.1 }, { id: "mountain-1", x: -86, z: 14, scale: 30, yaw: -Math.PI / 2 }, { id: "mountain-2", x: -86, z: -16, scale: 30, yaw: -Math.PI / 2 - 0.2 }, { id: "mountain-3", x: -80, z: -48, scale: 30, yaw: 0.15 },
] as const;
export function ridgeHeight(x: number, z: number): number | null {
  // Broad stepped shelves with gentle ramps at the canyon ends.
  const ax = Math.abs(x);
  if (ax < 74 || ax > 90 || z < -62 || z > 62) return null;
  const ramp = Math.min(1, (z + 25) / 7, (25 - z) / 7);
  const across = Math.min(1, Math.max(0, (ax - 28) / 5));
  return terrainHeight(x, z) + Math.max(0, ramp) * across * RIDGE_PEAK_Y;
}
export const BASES = [
  { team: "red", x: -32, z: 7, halfX: 9.4, halfZ: 7.8, bodyHalfX: 9.2, bodyHalfZ: 7.6, rampWidth: 3.2, rampStartZ: -16.8, rampEndZ: -7.4, parapet: 1.05 },
  { team: "blue", x: 32, z: -8, halfX: 9.4, halfZ: 7.8, bodyHalfX: 9.2, bodyHalfZ: 7.6, rampWidth: 3.2, rampStartZ: -16.8, rampEndZ: -7.4, parapet: 1.05 },
] as const;

export function terrainHeight(x: number, z: number): number {
  return -0.05 + Math.sin(x * 0.18) * 0.12 + Math.cos(z * 0.21) * 0.1 + Math.sin((x + z) * 0.07) * 0.08;
}

export function rampHeightAt(x: number, z: number, b: typeof BASES[number]): number {
  const bottom = terrainHeight(x, b.rampStartZ);
  const t = (b.rampStartZ - z) / (b.rampStartZ - b.rampEndZ);
  return bottom + (ROOF_Y - bottom) * Math.max(0, Math.min(1, t));
}

/** Orbital Station theme: the canyon climb slopes and west cliff ridge are not rendered, so their
 * invisible walkable surfaces / side collisions are disabled. Canyon mode leaves this false. */
let orbitalDeckOpen = false;
export function setOrbitalDeckOpen(open: boolean): void { orbitalDeckOpen = open; }
export function isOrbitalDeckOpen(): boolean { return orbitalDeckOpen; }

export function getWalkableHeight(x: number, z: number, currentY: number): number {
  const r = RIDGE_PATH;
  const dz = Math.abs(z - r.centerZ);
  // Rocky ramp from the valley floor up to the upper cave mouth.
  if (dz <= r.halfWidth && x >= r.startX - 0.3 && x <= r.mouthX) return Math.max(terrainHeight(x, z), ridgeRampTop(x));
  // Upper cave floor inside ridge-cave-1: only while standing at cave height (not for anyone on the ground beside the ridge).
  if (dz <= r.caveHalfWidth && x > r.mouthX && x <= r.backX && currentY > r.caveY - 1.2) return r.caveY;
  for (const b of BASES) {
    const { lx, lz } = baseLocal(b, x, z);
    const rr = BASE_ROOF_RAMP;
    // Two wide concrete rooftop ramps up the back of each base.
    for (const c of rr.centers) {
      if (Math.abs(lx - c) <= rr.halfWidth && lz >= rr.bottomLZ - 0.25 && lz <= rr.topLZ) {
        const top = Math.max(terrainHeight(x, z), baseRoofRampTop(b, lz, c));
        // Only stand on the ramp when its surface is reachable from the feet (walking up it, standing on it,
        // or falling/jumping onto it from above). From the ground beneath the raised part, keep going so the
        // actor stays on the ground underneath instead of snapping up onto the ramp.
        if (top <= currentY + ROOF_RAMP_STEP_UP) return top;
        break;
      }
    }
    const deck = BASE_ROOF_DECK;
    // Roof deck: only while up at roof height, so the spacious room underneath stays at BASE_FLOOR_Y.
    if (currentY > BASE_ROOF_Y - 1.3 && lx >= deck.minLX && lx <= deck.maxLX && lz >= deck.backLZ && lz <= deck.frontLZ) {
      return BASE_ROOF_Y;
    }
    if (currentY <= BASE_ROOF_Y - 1.3) {
      const room = BASE_ROOM;
      // Spacious concrete interior hall.
      if (Math.abs(lx) <= room.halfX && lz >= room.backLZ && lz <= room.frontLZ) return BASE_FLOOR_Y;
      // Front and rear doorway thresholds.
      if (Math.abs(lx) <= room.frontDoorHalfX && lz > room.frontLZ && lz <= b.bodyHalfZ) return BASE_FLOOR_Y;
      if (Math.abs(lx) <= room.rearDoorHalfX && lz < room.backLZ && lz >= -b.bodyHalfZ) return BASE_FLOOR_Y;
      // Smooth entry ramps outside front and rear doors.
      if (onDoorRamp(lx, lz)) return baseDoorRampTop(x, z, lz);
    }
  }
  const c = CLIFF_RIDGE;
  if (x >= c.outerX && x <= c.innerX) {
    if (z >= c.northZ && z <= c.southZ && currentY > c.y - 1.3) return c.y;
    if (z > c.southZ && z <= c.rampEndZ + 0.2) return Math.max(terrainHeight(x, z), cliffRidgeRampTop(x, z));
  }
  // Climbable talus slopes and benches up the mountain feet (only when reachable from the feet,
  // so bench lips are scrambled or jumped onto instead of snapping the player up).
  const climb = orbitalDeckOpen ? null : mountainClimbHeight(x, z);
  if (climb !== null && climb > 0.01 && terrainHeight(x, z) + climb <= currentY + CLIMB_STEP_UP) return terrainHeight(x, z) + climb;
  return terrainHeight(x, z);
}
/** Tallest rise the feet can step onto on the climbable mountain slopes without jumping. */
export const CLIMB_STEP_UP = 0.8;

/** Inner face of the first rendered cliff tier (including its rendered wobble). */
export function canyonWallInnerX(z: number): number {
  const tier = 0;
  const center = 34 + Math.sin(z * .55 + tier) * .9;
  return center - 5.1 * 1.25 / 2;
}

/** Keep ground movement inside the visible cliff face; ridge end shelves stay reachable. */
export function resolveCanyonWallCollision(from: { x: number; z: number }, to: { x: number; z: number }, radius = .6) {
  let { x, z } = to;
  // Match the GLB mountain ring, leaving the central valley and cave approach open.
  const xLimit = 66;
  const zLimit = 52;
  if (Math.abs(from.x) < xLimit && Math.abs(x) > xLimit) x = Math.sign(x) * (xLimit - radius);
  if (Math.abs(from.z) < zLimit && Math.abs(z) > zLimit) z = Math.sign(z) * (zLimit - radius);
  const r = RIDGE_PATH;
  const inRampSpan = (px: number) => px >= r.startX - 0.3 && px <= r.mouthX + 0.2;
  const onRamp = (px: number, pz: number) => inRampSpan(px) && Math.abs(pz - r.centerZ) <= r.halfWidth;
  // Side walls of the rocky ramp: walk onto it only from its low end, never through its sides.
  if (onRamp(from.x, from.z)) {
    if (inRampSpan(x) && Math.abs(z - r.centerZ) > r.halfWidth) z = r.centerZ + Math.sign(z - r.centerZ) * r.halfWidth;
  } else if (inRampSpan(x) && Math.abs(z - r.centerZ) <= r.halfWidth + radius && !onRamp(x, z) && from.x > r.startX - 0.3) {
    if (Math.abs(from.z - r.centerZ) > r.halfWidth) z = r.centerZ + Math.sign(from.z - r.centerZ) * (r.halfWidth + radius);
  }
  // Ground cave: step into the recessed entrance from the valley, but not through its back or side rock.
  const g = GROUND_CAVE;
  const inCaveZ = (pz: number) => Math.abs(pz - g.centerZ) <= g.halfWidth;
  const stopX = g.backX + radius;
  const insideCave = from.x <= g.mouthX + radius && from.x >= g.backX && inCaveZ(from.z);
  if (inCaveZ(z) && from.x >= stopX && from.x <= g.mouthX + 4 && x < stopX) x = stopX;
  if (insideCave) {
    if (!inCaveZ(z)) z = g.centerZ + Math.sign(z - g.centerZ) * g.halfWidth;
  } else if (x < g.mouthX + radius && x >= g.backX - radius && Math.abs(z - g.centerZ) < g.halfWidth + radius && from.x > g.mouthX + radius && !inCaveZ(from.z)) {
    if (Math.abs(from.z - g.centerZ) >= g.halfWidth + radius) z = g.centerZ + Math.sign(from.z - g.centerZ) * (g.halfWidth + radius);
  }
  // Cliff ridge trail: solid sides and north end; climb on only from the south ramp's low end.
  if (orbitalDeckOpen) return { x, z };
  const c = CLIFF_RIDGE, m = 0.05, gap = radius;
  const inBand = (px: number) => px >= c.outerX - m && px <= c.innerX + m;
  const onTrail = (px: number, pz: number) => inBand(px) && pz >= c.northZ - m && pz <= c.rampEndZ + m;
  if (onTrail(from.x, from.z)) {
    if (z >= c.northZ - m && z <= c.rampEndZ + m) {
      if (x < c.outerX - m) x = c.outerX;
      if (x > c.innerX + m) x = c.innerX;
    } else if (z < c.northZ - m && inBand(x)) z = c.northZ;
  } else {
    const zNear = z >= c.northZ - gap && z <= c.rampEndZ + gap;
    if (zNear && x > c.outerX - gap && x < c.innerX + gap) {
      if (from.x <= c.outerX - gap) x = c.outerX - gap;
      else if (from.x >= c.innerX + gap) x = c.innerX + gap;
      else if (from.z <= c.northZ - gap) z = c.northZ - gap;
    }
  }
  return { x, z };
}

export function resolveBaseCollisions(from: { x: number; z: number }, to: { x: number; z: number }, currentY: number, radius = 0.6) {
  let { x, z } = to;
  for (const b of BASES) {
    const deck = BASE_ROOF_DECK, rr = BASE_ROOF_RAMP, room = BASE_ROOM;
    const f = baseLocal(b, from.x, from.z);
    const t = baseLocal(b, x, z);

    if (currentY > BASE_ROOF_Y - 1.3) {
      // On the roof or upper ramp: walking/jumping off any deck edge is open; stay inside ramp rails while on a ramp.
      const onDeck = (p: { lx: number; lz: number }) => p.lx >= deck.minLX && p.lx <= deck.maxLX && p.lz >= deck.backLZ && p.lz <= deck.frontLZ;
      for (const c of rr.centers) {
        const onThisRamp = Math.abs(f.lx - c) <= rr.halfWidth + 0.15 && f.lz >= rr.bottomLZ - 0.3 && f.lz <= rr.topLZ + 0.3;
        if (onThisRamp && !onDeck(t) && t.lz >= rr.bottomLZ - 0.3 && Math.abs(t.lx - c) > rr.halfWidth) {
          t.lx = c + Math.sign(t.lx - c) * rr.halfWidth;
        }
      }
      const w = baseWorld(b, t.lx, t.lz);
      x = w.x; z = w.z;
      continue;
    }

    // Both roof ramp bodies are solid from the ground: walk onto either ramp from its low back end.
    let rampChanged = false;
    for (const c of rr.centers) {
      const inRampZ = (p: { lx: number; lz: number }) => p.lz >= rr.bottomLZ && p.lz <= deck.backLZ;
      const rampZone = (p: { lx: number; lz: number }) => inRampZ(p) && Math.abs(p.lx - c) <= rr.halfWidth;
      if (rampZone(f)) {
        if (inRampZ(t) && Math.abs(t.lx - c) > rr.halfWidth) {
          t.lx = c + Math.sign(t.lx - c) * rr.halfWidth;
          rampChanged = true;
        }
        if (t.lz > deck.backLZ && Math.abs(t.lx - c) <= rr.halfWidth) {
          t.lz = deck.backLZ;
          rampChanged = true;
        }
      } else if (t.lz > rr.bottomLZ + 0.5 && t.lz <= deck.backLZ + radius && Math.abs(t.lx - c) < rr.halfWidth + radius) {
        if (f.lz >= deck.backLZ && Math.abs(f.lx - c) < rr.halfWidth) {
          t.lz = deck.backLZ + radius;
          rampChanged = true;
        } else if (Math.abs(f.lx - c) >= rr.halfWidth && f.lz < deck.backLZ + radius) {
          t.lx = c + Math.sign(f.lx - c) * (rr.halfWidth + radius);
          rampChanged = true;
        }
      }
    }
    if (rampChanged) {
      const w = baseWorld(b, t.lx, t.lz);
      x = w.x; z = w.z;
    }

    // Ground floor: spacious interior room with wide front (+lz) and rear (-lz) doorways.
    const tl = baseLocal(b, x, z);
    const fl = baseLocal(b, from.x, from.z);
    const innerX = room.halfX - Math.min(radius, 0.55);
    const innerFrontZ = room.frontLZ - Math.min(radius, 0.55);
    const innerBackZ = room.backLZ + Math.min(radius, 0.55);
    const frontClear = room.frontDoorHalfX - Math.min(radius * 0.7, 0.45);
    const rearClear = room.rearDoorHalfX - Math.min(radius * 0.7, 0.45);

    const inFrontDoor = (p: { lx: number; lz: number }) => Math.abs(p.lx) <= frontClear && p.lz >= innerFrontZ && p.lz <= b.bodyHalfZ + radius + 0.6;
    const inRearDoor = (p: { lx: number; lz: number }) => Math.abs(p.lx) <= rearClear && p.lz <= innerBackZ && p.lz >= -b.bodyHalfZ - radius - 0.6;
    const fromInside = Math.abs(fl.lx) <= room.halfX && fl.lz >= room.backLZ && fl.lz <= room.frontLZ;

    if (fromInside) {
      // Clamp inside the spacious room unless exiting through the wide front or rear doorway.
      if (Math.abs(tl.lx) > innerX) tl.lx = Math.sign(tl.lx) * innerX;
      if (tl.lz > innerFrontZ && Math.abs(tl.lx) > frontClear) tl.lz = innerFrontZ;
      if (tl.lz < innerBackZ && Math.abs(tl.lx) > rearClear) tl.lz = innerBackZ;
      const w = baseWorld(b, tl.lx, tl.lz);
      x = w.x; z = w.z;
      continue;
    }

    if (inFrontDoor(tl) || inRearDoor(tl)) {
      // Passing cleanly through either wide doorway threshold.
      continue;
    }
    if ((inFrontDoor(fl) && Math.abs(tl.lx) <= frontClear && tl.lz >= innerBackZ && tl.lz <= b.bodyHalfZ + radius) ||
        (inRearDoor(fl) && Math.abs(tl.lx) <= rearClear && tl.lz <= innerFrontZ && tl.lz >= -b.bodyHalfZ - radius)) {
      // Stepping from doorway straight into the room.
      continue;
    }

    // Outside the base: solid outer concrete walls.
    const outX = b.bodyHalfX + radius;
    const outZ = b.bodyHalfZ + radius;
    if (Math.abs(tl.lx) < outX && Math.abs(tl.lz) < outZ) {
      const dx = outX - Math.abs(tl.lx);
      const dz = outZ - Math.abs(tl.lz);
      if (dx < dz) tl.lx = (tl.lx < 0 ? -1 : 1) * outX;
      else tl.lz = (tl.lz < 0 ? -1 : 1) * outZ;
      const w = baseWorld(b, tl.lx, tl.lz);
      x = w.x; z = w.z;
    }
  }
  return { x, z };
}
