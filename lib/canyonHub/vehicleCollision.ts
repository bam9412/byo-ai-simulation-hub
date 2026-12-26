// Vehicle collision & ground sampling for the drivable Rover and Hover Ghost (Outpost Hub 3D).
//
// On foot, the player collides with the world's mesh triangles (base walls, door frames, roof ramps,
// mountain GLBs, climb meshes). Vehicles only ran the analytic base/bounds checks with a 2.2 circle,
// and the Rover was pinned to terrainHeight, so vehicles drove straight through the roof ramps and
// the canyon mountains. This module gives vehicles the same mesh collision, using an oriented
// footprint (small circles along the hull) so the narrow Ghost fits through the base doors, plus
// support-height sampling so both vehicles ride up the base ramps onto the roof decks.
import type { MeshCollider } from "./meshCollider";
import { resolveWalkableHeight } from "./movement";
import { BASES, BASE_ROOF_DECK, BASE_ROOF_Y, baseLocal, baseRoofRampAt, getWalkableHeight } from "./terrain";

export interface VehicleFootprint {
  /** Half the hull width (local X). */
  halfWidth: number;
  /** Half the hull length (local Z, +Z forward). */
  halfLength: number;
  /** Radius of each collision circle along the hull (>= halfWidth). */
  radius: number;
}

/** Ghost hull is ~2.37 wide x ~3.98 long. */
export const GHOST_FOOTPRINT: VehicleFootprint = { halfWidth: 1.2, halfLength: 1.95, radius: 1.22 };
/** Rover hull is ~3.02 wide x ~5.80 long. */
export const ROVER_FOOTPRINT: VehicleFootprint = { halfWidth: 1.5, halfLength: 2.85, radius: 1.52 };

/** Tallest ledge a vehicle can ride up in one step (ramps are continuous; cliff lips are not). */
export const VEHICLE_MAX_STEP_UP = 0.9;
/** Ramp underside this close to the ground counts as the low end a vehicle can drive onto. */
export const VEHICLE_RAMP_LOW_END = 1.3;
/** A vehicle this far below the roof deck while its nose reaches the deck is still counted as on it. */
export const VEHICLE_ROOF_REACH = 1.9;

type XZ = { x: number; z: number };

/**
 * Collision circles covering the hull: small circles around the footprint edge (corners, side
 * middles, front/rear middles) plus a centre circle. Small radii keep the forward probes short, so a
 * ramp rising ahead is not seen as a wall (the player's small radius behaves the same way).
 */
type Circle = XZ & { r: number };
const FOOTPRINT_CIRCLE_COUNT = 13;

/** Fill `out` (13 reusable circles) with the hull circles; allocation-free for the per-frame path. */
function fillFootprintCircles(out: Circle[], x: number, z: number, yaw: number, fp: VehicleFootprint): Circle[] {
  const r = Math.min(0.42, fp.halfWidth * 0.5);
  const ex = Math.max(0, fp.halfWidth - r), ez = Math.max(0, fp.halfLength - r);
  const fx = Math.sin(yaw), fz = Math.cos(yaw);
  const rx = -Math.cos(yaw), rz = Math.sin(yaw);
  const put = (i: number, lx: number, lz: number) => {
    const c = out[i];
    c.x = x + rx * lx + fx * lz; c.z = z + rz * lx + fz * lz; c.r = r;
  };
  put(0, 0, 0);
  put(1, -ex, ez); put(2, ex, ez); put(3, -ex, -ez); put(4, ex, -ez);
  put(5, 0, ez); put(6, 0, -ez);
  put(7, -ex, 0); put(8, ex, 0);
  put(9, -ex, ez / 2); put(10, ex, ez / 2); put(11, -ex, -ez / 2); put(12, ex, -ez / 2);
  return out;
}

const makeCircleScratch = (): Circle[] => Array.from({ length: FOOTPRINT_CIRCLE_COUNT }, () => ({ x: 0, z: 0, r: 0 }));
const scratchBefore = makeCircleScratch();
const scratchAfter = makeCircleScratch();

export function footprintCircles(x: number, z: number, yaw: number, fp: VehicleFootprint): Circle[] {
  return fillFootprintCircles(makeCircleScratch(), x, z, yaw, fp);
}

/**
 * Move a vehicle footprint from "from" toward "to" (heading yaw), sliding along mesh walls.
 * Each hull circle is resolved with the same triangle collider the player uses, at the height of the
 * surface the vehicle is riding, so a vehicle up on a ramp passes over walls below the deck.
 */
export function resolveVehicleMeshMove(
  collider: MeshCollider | null | undefined,
  from: XZ,
  to: XZ,
  yaw: number,
  supportY: number,
  fp: VehicleFootprint,
  supportAt?: (x: number, z: number, prevY: number) => number,
): { x: number; z: number; blocked: boolean } {
  if (!collider || collider.triangleCount === 0) return { x: to.x, z: to.z, blocked: false };
  const dx = to.x - from.x, dz = to.z - from.z;
  if (Math.abs(dx) < 1e-7 && Math.abs(dz) < 1e-7) return { x: to.x, z: to.z, blocked: false };
  const before = fillFootprintCircles(scratchBefore, from.x, from.z, yaw, fp);
  let cx = to.x, cz = to.z;
  let blocked = false;
  for (let iter = 0; iter < 3; iter++) {
    const after = fillFootprintCircles(scratchAfter, cx, cz, yaw, fp);
    let pushX = 0, pushZ = 0, worst = 0;
    for (let i = 0; i < after.length; i++) {
      const sx = before[i].x + (cx - to.x), sz = before[i].z + (cz - to.z);
      // Probe from the surface under this part of the hull, so the raised lip of a doorway floor or the
      // low end of a ramp (which the hull is riding up) is not mistaken for a wall.
      const sy = supportAt ? Math.max(supportY, supportAt(after[i].x, after[i].z, supportY)) : supportY;
      const r = collider.resolveMove(sx, sz, after[i].x, after[i].z, sy, before[i].r);
      const px = r.x - after[i].x, pz = r.z - after[i].z;
      const m = Math.hypot(px, pz);
      if (m > 1e-6) blocked = true;
      if (m > worst) { worst = m; pushX = px; pushZ = pz; }
    }
    if (worst <= 1e-6) break;
    cx += pushX;
    cz += pushZ;
  }
  return { x: cx, z: cz, blocked };
}

/** True when (x, z) is on one of the base roof decks. */
export function onBaseRoofDeck(x: number, z: number): boolean {
  for (const b of BASES) {
    const { lx, lz } = baseLocal(b, x, z);
    const d = BASE_ROOF_DECK;
    if (lx >= d.minLX && lx <= d.maxLX && lz >= d.backLZ && lz <= d.frontLZ) return true;
  }
  return false;
}

/**
 * Height of the surface supporting a vehicle at (x, z) coming from height prevY.
 * - Base roof ramps: ride the ramp when driving up from its low end (continuous surface); stay on the
 *   ground when passing beneath the raised part.
 * - Roof deck: stay on it while at roof height (getWalkableHeight handles that via prevY).
 * - Base floors, doorway ramps, ridge trails: the same surfaces the player walks on.
 * - Mesh floors (mountain feet / ledges): follow gentle rises only.
 */
export function vehicleSupportHeight(x: number, z: number, prevY: number, collider?: MeshCollider | null): number {
  const ramp = baseRoofRampAt(x, z);
  if (ramp) {
    if (ramp.top <= prevY + VEHICLE_MAX_STEP_UP) return ramp.top;
    // Low end of the ramp: the deck underside is still at/below the ground, so a vehicle driving in
    // from the low end rides onto it (its nose reaches here before its centre climbs).
    if (ramp.underside <= Math.max(ramp.ground, prevY) + VEHICLE_RAMP_LOW_END) return ramp.top;
    return ramp.ground;
  }
  // Roof deck: a vehicle whose centre is still climbing the top of the ramp can have its nose over the
  // deck while prevY is a little under the player threshold; accept it from ramp-top height.
  if (onBaseRoofDeck(x, z) && prevY > BASE_ROOF_Y - VEHICLE_ROOF_REACH) return BASE_ROOF_Y;
  let y = getWalkableHeight(x, z, prevY);
  if (collider && collider.triangleCount > 0) {
    const s = collider.sampleFloor(x, z, prevY);
    if (s.y !== null && s.walkable && !s.steepBlocked && s.y > y && s.y - prevY <= VEHICLE_MAX_STEP_UP) y = s.y;
    if (!onBaseRoofDeck(x, z)) {
      const w = resolveWalkableHeight(x, z, prevY, collider);
      if (w < y) y = w;
    }
  }
  return y;
}

export interface VehiclePose {
  y: number;
  pitch: number;
  roll: number;
}

/**
 * Support height plus pitch/roll tilt for a vehicle at (x, z, yaw), from its footprint ends/sides.
 * pitch > 0 means the nose is up; roll > 0 means the right side is up.
 */
export function vehicleGroundPose(
  x: number, z: number, yaw: number, prevY: number, fp: VehicleFootprint, collider?: MeshCollider | null,
): VehiclePose {
  const fx = Math.sin(yaw), fz = Math.cos(yaw);
  const rx = -Math.cos(yaw), rz = Math.sin(yaw);
  const L = fp.halfLength * 0.8, W = fp.halfWidth * 0.8;
  const center = vehicleSupportHeight(x, z, prevY, collider);
  const sample = (ax: number, az: number) => {
    const h = vehicleSupportHeight(x + ax, z + az, center, collider);
    // A wheel hanging past a ramp edge shouldn't tip the body wildly.
    return Math.abs(h - center) > 1.6 ? center : h;
  };
  const front = sample(fx * L, fz * L), rear = sample(-fx * L, -fz * L);
  const right = sample(rx * W, rz * W), left = sample(-rx * W, -rz * W);
  const avg = (front + rear + right + left) / 4;
  return {
    y: (center + avg) / 2,
    pitch: Math.atan2(front - rear, 2 * L),
    roll: Math.atan2(right - left, 2 * W),
  };
}
