// Cross-platform canyon coordinate mapping between the 3D hub ("hub"), the regular
// 2D Classic board ("classic", components/Canyon.tsx) and the PS5 2D canvas / Doom grid
// ("grid", components/ClassicCanvasBoard.tsx). Presence (/api/canyon/presence) always
// stores HUB coordinates, so 2D boards convert to/from hub space.
// Drafted with Sol (qwen2.5-coder:14b), then corrected and extended.
// Pure math, no DOM / three.js, ES2017-safe.

export type CoordSpace = "hub" | "classic" | "grid";
export type XZ = { x: number; z: number };
type Affine = { a: number; b: number; c: number; d: number; tx: number; tz: number };

// Landmarks: Red Base, canyon center, Blue Base in each space.
export const LANDMARKS: Record<CoordSpace, [XZ, XZ, XZ]> = {
  hub: [{ x: -32, z: 7 }, { x: 0, z: 0 }, { x: 32, z: -8 }],
  classic: [{ x: -13, z: 2.5 }, { x: 0, z: 0 }, { x: 13, z: 0 }],
  grid: [{ x: 11, z: 8.5 }, { x: 24.5, z: 16.5 }, { x: 37, z: 22.5 }],
};

function solve(A: number[][], rhs: number[]): number[] {
  const n = rhs.length;
  const M = A.map((row, i) => row.concat([rhs[i]]));
  for (let i = 0; i < n; i++) {
    let piv = i;
    for (let j = i + 1; j < n; j++) if (Math.abs(M[j][i]) > Math.abs(M[piv][i])) piv = j;
    const t = M[i]; M[i] = M[piv]; M[piv] = t;
    for (let j = i + 1; j < n; j++) {
      const f = M[j][i] / M[i][i];
      for (let k = i; k <= n; k++) M[j][k] -= f * M[i][k];
    }
  }
  const out = new Array<number>(n).fill(0);
  for (let i = n - 1; i >= 0; i--) {
    let s = M[i][n];
    for (let j = i + 1; j < n; j++) s -= M[i][j] * out[j];
    out[i] = s / M[i][i];
  }
  return out;
}

/** Affine map sending the three landmarks of `from` onto those of `to`. */
export function affineBetween(from: CoordSpace, to: CoordSpace): Affine {
  const src = LANDMARKS[from], dst = LANDMARKS[to];
  const A: number[][] = [], rhs: number[] = [];
  for (let i = 0; i < 3; i++) {
    A.push([src[i].x, src[i].z, 1, 0, 0, 0]); rhs.push(dst[i].x);
    A.push([0, 0, 0, src[i].x, src[i].z, 1]); rhs.push(dst[i].z);
  }
  const s = solve(A, rhs);
  return { a: s[0], b: s[1], tx: s[2], c: s[3], d: s[4], tz: s[5] };
}

const cache: Partial<Record<string, Affine>> = {};
function aff(from: CoordSpace, to: CoordSpace): Affine {
  const key = from + ">" + to;
  return (cache[key] ??= affineBetween(from, to));
}

export function mapPoint(x: number, z: number, from: CoordSpace, to: CoordSpace): XZ {
  if (from === to) return { x, z };
  const m = aff(from, to);
  return { x: m.a * x + m.b * z + m.tx, z: m.c * x + m.d * z + m.tz };
}
export const hubToClassic = (x: number, z: number) => mapPoint(x, z, "hub", "classic");
export const classicToHub = (x: number, z: number) => mapPoint(x, z, "classic", "hub");
export const hubToGrid = (x: number, z: number) => mapPoint(x, z, "hub", "grid");
export const gridToHub = (x: number, z: number) => mapPoint(x, z, "grid", "hub");
export const classicToGrid = (x: number, z: number) => mapPoint(x, z, "classic", "grid");
export const gridToClassic = (x: number, z: number) => mapPoint(x, z, "grid", "classic");

/** Unit facing direction for a yaw in the given space's convention. */
export function dirFromYaw(yaw: number, space: CoordSpace): { dx: number; dz: number } {
  if (space === "hub") return { dx: -Math.sin(yaw), dz: -Math.cos(yaw) };
  if (space === "classic") return { dx: Math.sin(yaw), dz: Math.cos(yaw) };
  return { dx: Math.cos(yaw), dz: Math.sin(yaw) };
}
/** Yaw (in (-PI, PI]) whose facing direction in `space` is (dx, dz). */
export function yawFromDir(dx: number, dz: number, space: CoordSpace): number {
  if (space === "hub") return Math.atan2(-dx, -dz);
  if (space === "classic") return Math.atan2(dx, dz);
  return Math.atan2(dz, dx);
}

export function mapDir(dx: number, dz: number, from: CoordSpace, to: CoordSpace): { dx: number; dz: number } {
  if (from === to) return { dx, dz };
  const m = aff(from, to);
  return { dx: m.a * dx + m.b * dz, dz: m.c * dx + m.d * dz };
}

export function mapYaw(yaw: number, from: CoordSpace, to: CoordSpace): number {
  if (from === to) return Math.atan2(Math.sin(yaw), Math.cos(yaw));
  const f = dirFromYaw(yaw, from);
  const d = mapDir(f.dx, f.dz, from, to);
  return yawFromDir(d.dx, d.dz, to);
}
export const yawFromHub = (yaw: number, space: CoordSpace) => mapYaw(yaw, "hub", space);
export const yawToHub = (yaw: number, space: CoordSpace) => mapYaw(yaw, space, "hub");

export type ShotVec = { ox: number; oy: number; oz: number; dx: number; dy: number; dz: number };

/** Convert a shot's origin and direction between spaces (direction renormalized to unit length). */
export function mapShot<T extends ShotVec>(shot: T, from: CoordSpace, to: CoordSpace): T {
  if (from === to) return { ...shot };
  const o = mapPoint(shot.ox, shot.oz, from, to);
  const d = mapDir(shot.dx, shot.dz, from, to);
  let dx = d.dx, dy = shot.dy, dz = d.dz;
  const len = Math.sqrt(dx * dx + dy * dy + dz * dz);
  if (len > 1e-9) { dx /= len; dy /= len; dz /= len; } else { dx = 0; dy = 0; dz = 1; }
  return { ...shot, ox: o.x, oz: o.z, dx, dy, dz };
}
export const shotFromHub = <T extends ShotVec>(shot: T, space: CoordSpace) => mapShot(shot, "hub", space);
export const shotToHub = <T extends ShotVec>(shot: T, space: CoordSpace) => mapShot(shot, space, "hub");

export type CellMap = { w: number; h: number; cells: ArrayLike<number> };

/** True if a circle of radius r at (x, z) overlaps no wall cell on the PS5 grid. */
export function gridWalkable(map: CellMap, x: number, z: number, r = 0.3): boolean {
  const x0 = Math.floor(x - r), x1 = Math.floor(x + r), z0 = Math.floor(z - r), z1 = Math.floor(z + r);
  if (x0 < 0 || z0 < 0 || x1 >= map.w || z1 >= map.h) return false;
  for (let cx = x0; cx <= x1; cx++) for (let cz = z0; cz <= z1; cz++) if (map.cells[cx + cz * map.w] > 0) return false;
  return true;
}

/**
 * If (x, z) is on walkable grid floor keep it; otherwise snap to the nearest walkable
 * spot (used when a 3D player stands on a roof / inside a 3D-only nook like the cave).
 */
export function clampGridToFloor(map: CellMap, x: number, z: number, r = 0.3): XZ {
  if (!Number.isFinite(x) || !Number.isFinite(z)) { x = map.w / 2; z = map.h / 2; }
  x = Math.max(0.5, Math.min(map.w - 0.5, x));
  z = Math.max(0.5, Math.min(map.h - 0.5, z));
  if (gridWalkable(map, x, z, r)) return { x, z };
  let best: XZ | null = null, bestD = Infinity;
  for (let cx = 1; cx < map.w - 1; cx++) {
    for (let cz = 1; cz < map.h - 1; cz++) {
      if (map.cells[cx + cz * map.w] !== 0) continue;
      // candidate: the point inside this open cell closest to (x, z), inset by r
      const px = Math.max(cx + r + 0.01, Math.min(cx + 1 - r - 0.01, x));
      const pz = Math.max(cz + r + 0.01, Math.min(cz + 1 - r - 0.01, z));
      if (!gridWalkable(map, px, pz, r)) continue;
      const dd = (px - x) * (px - x) + (pz - z) * (pz - z);
      if (dd < bestD) { bestD = dd; best = { x: px, z: pz }; }
    }
  }
  return best ?? { x: map.w / 2, z: map.h / 2 };
}

// Regular 2D Classic board obstacles (mirrors components/Canyon.tsx BUNKERS / JEEP_POS / bounds).
const CLASSIC_BUNKERS = [
  { minX: -16.3, maxX: -12.8, minZ: -2.95, maxZ: 2.65 },
  { minX: 12.8, maxX: 16.3, minZ: -2.95, maxZ: 2.65 },
];
const CLASSIC_JEEP = { x: 1.6, z: 5.4, r: 1.8 };

export function classicWalkable(x: number, z: number, r = 0.6): boolean {
  if (x < -35.8 || x > 35.8) return false;
  const maxZ = x < -6 ? 24.6 : 15.8;
  if (z < -17.4 || z > maxZ) return false;
  for (const b of CLASSIC_BUNKERS) if (x > b.minX - r && x < b.maxX + r && z > b.minZ - r && z < b.maxZ + r) return false;
  if (Math.hypot(x - CLASSIC_JEEP.x, z - CLASSIC_JEEP.z) < CLASSIC_JEEP.r + r) return false;
  return true;
}

/** Keep (x, z); if blocked on the Classic board, search outward for the nearest walkable spot. */
export function clampClassicToFloor(x: number, z: number, r = 0.6): XZ {
  if (!Number.isFinite(x) || !Number.isFinite(z)) return { x: 0, z: 0 };
  x = Math.max(-35.8, Math.min(35.8, x));
  z = Math.max(-17.4, Math.min(24.6, z));
  if (classicWalkable(x, z, r)) return { x, z };
  for (let rad = 0.25; rad <= 12; rad += 0.25) {
    const steps = Math.max(12, Math.round(rad * 16));
    let best: XZ | null = null, bestD = Infinity;
    for (let i = 0; i < steps; i++) {
      const a = (i / steps) * Math.PI * 2;
      const px = x + Math.cos(a) * rad, pz = z + Math.sin(a) * rad;
      if (!classicWalkable(px, pz, r)) continue;
      const dd = (px - x) * (px - x) + (pz - z) * (pz - z);
      if (dd < bestD) { bestD = dd; best = { x: px, z: pz }; }
    }
    if (best) return best;
  }
  return { x: 0, z: 0 };
}
