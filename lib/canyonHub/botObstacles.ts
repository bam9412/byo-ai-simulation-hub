// NPC bot locomotion with obstacle collision, sliding, and detour steering.
// Pure math (no DOM), so it is unit-testable with node:test.
import { DEFAULT_BOUNDS } from "./movement";
import { BASES, BASE_ROOF_RAMP, baseLocal, baseWorld, resolveBaseCollisions, resolveCanyonWallCollision } from "./terrain";
import type { MeshCollider } from "./meshCollider";

export type Vec2 = { x: number; z: number };
export type Circle = { x: number; z: number; r: number };

/** Trooper body radius used for bot obstacle checks. */
export const BOT_RADIUS = 0.45;
/** Seconds of being blocked before a bot commits to a detour. */
export const BOT_STUCK_SECONDS = 0.5;
/** How long a committed detour lasts (long enough to round a base wall or big boulder). */
export const DETOUR_SECONDS = 7;

export type BotNav = {
  /** Seconds spent making little progress toward the target. */
  stuck: number;
  /** Remaining detour time (s). */
  detourTimer: number;
  /** Side the detour steers toward (+1 / -1, perpendicular to the target direction). */
  detourSide: 1 | -1;
  /** Preferred slide side, kept stable so bots don't jitter between sides. */
  slideSide: 1 | -1;
  /** World heading the bot committed to while detouring (fixed until the detour ends). */
  detourDir: Vec2 | null;
  /** Consecutive detours that made no progress along the committed heading. */
  detourStalls: number;
  detourStuck: number;
  /** Current base-avoidance waypoint, if routing around a base. */
  waypoint: Vec2 | null;
  waypointAge: number;
  /** Heading used to pick the slide side; keeps the side stable while sliding along a wall. */
  slideDir: Vec2 | null;
};

export function createBotNav(seed = 0): BotNav {
  return { stuck: 0, detourTimer: 0, detourSide: seed % 2 === 0 ? 1 : -1, slideSide: seed % 2 === 0 ? 1 : -1, detourDir: null, slideDir: null, detourStalls: 0, detourStuck: 0, waypoint: null, waypointAge: 0 };
}

export type BotMoveWorld = {
  obstacles: readonly Circle[];
  collider?: MeshCollider | null;
  /** Feet height. */
  y: number;
  radius?: number;
  /** Other characters to avoid (soft). */
  others?: readonly Vec2[];
  /** Keep bots outside both bases (walls, rooms, doorways, roof ramps). Default true. */
  avoidBases?: boolean;
};

/** Bot keep-out margin outside base footprints. */
export const BASE_KEEPOUT = 0.35;


type LocalRect = { minLX: number; maxLX: number; minLZ: number; maxLZ: number };

function baseLocalRects(b: (typeof BASES)[number], m: number): LocalRect[] {
  const rr = BASE_ROOF_RAMP;
  return [
    { minLX: -b.bodyHalfX - m, maxLX: b.bodyHalfX + m, minLZ: -b.bodyHalfZ - m, maxLZ: b.bodyHalfZ + m },
    ...rr.centers.map(c => ({ minLX: c - rr.halfWidth - m, maxLX: c + rr.halfWidth + m, minLZ: rr.bottomLZ - 0.1, maxLZ: -b.bodyHalfZ + 0.1 })),
  ];
}

const insideLocal = (l: { lx: number; lz: number }, rc: LocalRect) =>
  l.lx > rc.minLX && l.lx < rc.maxLX && l.lz > rc.minLZ && l.lz < rc.maxLZ;

/** Push a bot out of the solid footprints of both bases (including doorways and the back roof ramps). */
export function pushOutOfBases(p: Vec2, radius: number): { p: Vec2; hit: boolean } {
  let cur = { x: p.x, z: p.z };
  let hit = false;
  const m = radius + BASE_KEEPOUT;
  for (const b of BASES) {
    const rects = baseLocalRects(b, m);
    const l = baseLocal(b, cur.x, cur.z);
    if (!rects.some(rc => insideLocal(l, rc))) continue;
    hit = true;
    // Exit candidates: push out through each face of each rect, then walk outward through any
    // overlapping rect (body + roof ramps overlap behind the bases) until clear of all of them.
    let bestP: { lx: number; lz: number } | null = null;
    let bestD = Infinity;
    for (const rc of rects) {
      if (!insideLocal(l, rc)) continue;
      const exits = [
        { lx: rc.minLX, lz: l.lz, dx: -1, dz: 0 },
        { lx: rc.maxLX, lz: l.lz, dx: 1, dz: 0 },
        { lx: l.lx, lz: rc.minLZ, dx: 0, dz: -1 },
        { lx: l.lx, lz: rc.maxLZ, dx: 0, dz: 1 },
      ];
      for (const ex of exits) {
        const q = { lx: ex.lx, lz: ex.lz };
        for (let guard = 0; guard < 8; guard++) {
          const o = rects.find(r2 => insideLocal(q, r2));
          if (!o) break;
          if (ex.dx < 0) q.lx = o.minLX; else if (ex.dx > 0) q.lx = o.maxLX;
          else if (ex.dz < 0) q.lz = o.minLZ; else q.lz = o.maxLZ;
        }
        if (rects.some(r2 => insideLocal(q, r2))) continue;
        const d = Math.hypot(q.lx - l.lx, q.lz - l.lz);
        if (d < bestD) { bestD = d; bestP = q; }
      }
    }
    if (bestP) cur = baseWorld(b, bestP.lx, bestP.lz);
  }
  return { p: cur, hit };
}

/** True if a point is inside a bot base keep-out zone. */
export function insideBaseKeepOut(p: Vec2, radius: number, slack = 0.03): boolean {
  const out = pushOutOfBases(p, radius - slack);
  return out.hit;
}

export type BotMoveResult = { x: number; z: number; moved: number; blocked: boolean; detouring: boolean };

function clampBounds(p: Vec2, r: number): Vec2 {
  return {
    x: Math.min(DEFAULT_BOUNDS.maxX - r, Math.max(DEFAULT_BOUNDS.minX + r, p.x)),
    z: Math.min(DEFAULT_BOUNDS.maxZ - r, Math.max(DEFAULT_BOUNDS.minZ + r, p.z)),
  };
}

/** Push a point out of every obstacle circle (plus radius). */
export function pushOutOfCircles(p: Vec2, obstacles: readonly Circle[], radius: number, ignore?: Circle): { p: Vec2; hit: boolean } {
  let { x, z } = p;
  let hit = false;
  for (let iter = 0; iter < 3; iter++) {
    let moved = false;
    for (const o of obstacles) {
      if (o === ignore) continue;
      const dx = x - o.x, dz = z - o.z, minD = o.r + radius;
      const d = Math.hypot(dx, dz);
      if (d < minD - 1e-4) {
        hit = true; moved = true;
        if (d < 1e-6) { x = o.x + minD; z = o.z; }
        else { x = o.x + (dx / d) * minD; z = o.z + (dz / d) * minD; }
      }
    }
    if (!moved) break;
  }
  return { p: { x, z }, hit };
}

export function insideAnyCircle(p: Vec2, obstacles: readonly Circle[], radius: number, slack = 0.02): boolean {
  return obstacles.some(o => Math.hypot(p.x - o.x, p.z - o.z) < o.r + radius - slack);
}

type Rect = { minX: number; maxX: number; minZ: number; maxZ: number };

/** Bot base keep-out rectangles in world XZ (bases are rotated 0 or 180 degrees, so still axis-aligned). */
export function baseKeepOutRects(radius: number): Rect[] {
  const m = radius + BASE_KEEPOUT;
  const rr = BASE_ROOF_RAMP;
  const out: Rect[] = [];
  for (const b of BASES) {
    const locals = [
      { minLX: -b.bodyHalfX - m, maxLX: b.bodyHalfX + m, minLZ: -b.bodyHalfZ - m, maxLZ: b.bodyHalfZ + m },
      ...rr.centers.map(c => ({ minLX: c - rr.halfWidth - m, maxLX: c + rr.halfWidth + m, minLZ: rr.bottomLZ - 0.1, maxLZ: -b.bodyHalfZ + 0.1 })),
    ];
    for (const l of locals) {
      const a = baseWorld(b, l.minLX, l.minLZ), c = baseWorld(b, l.maxLX, l.maxLZ);
      out.push({ minX: Math.min(a.x, c.x), maxX: Math.max(a.x, c.x), minZ: Math.min(a.z, c.z), maxZ: Math.max(a.z, c.z) });
    }
  }
  return out;
}

function segHitsRect(a: Vec2, b: Vec2, r: Rect, eps = 0.02): boolean {
  // Liang-Barsky; touching the boundary does not count as crossing.
  const minX = r.minX + eps, maxX = r.maxX - eps, minZ = r.minZ + eps, maxZ = r.maxZ - eps;
  let t0 = 0, t1 = 1;
  const dx = b.x - a.x, dz = b.z - a.z;
  const clip = (p: number, q: number) => {
    if (Math.abs(p) < 1e-12) return q >= 0;
    const t = q / p;
    if (p < 0) { if (t > t1) return false; if (t > t0) t0 = t; }
    else { if (t < t0) return false; if (t < t1) t1 = t; }
    return true;
  };
  return clip(-dx, a.x - minX) && clip(dx, maxX - a.x) && clip(-dz, a.z - minZ) && clip(dz, maxZ - a.z) && t0 <= t1;
}

function inRect(p: Vec2, r: Rect, eps = 0.02): boolean {
  return p.x > r.minX + eps && p.x < r.maxX - eps && p.z > r.minZ + eps && p.z < r.maxZ - eps;
}

/**
 * Next waypoint of the shortest route from \`from\` to \`to\` around the base keep-out rectangles,
 * or null when the straight line is clear of bases (or no route exists).
 */
export function nextBaseWaypoint(from: Vec2, to: Vec2, radius: number): Vec2 | null {
  const rects = baseKeepOutRects(radius);
  const blocked = (a: Vec2, b: Vec2) => rects.some(r => segHitsRect(a, b, r));
  if (!blocked(from, to)) return null;
  const e = 0.12;
  const nodes: Vec2[] = [{ x: from.x, z: from.z }, { x: to.x, z: to.z }];
  for (const r of rects) {
    for (const [x, z] of [[r.minX - e, r.minZ - e], [r.minX - e, r.maxZ + e], [r.maxX + e, r.minZ - e], [r.maxX + e, r.maxZ + e]]) {
      const p = { x, z };
      if (!rects.some(o => inRect(p, o))) nodes.push(p);
    }
  }
  const n = nodes.length;
  const distTo = new Array<number>(n).fill(Infinity);
  const prev = new Array<number>(n).fill(-1);
  const done = new Array<boolean>(n).fill(false);
  distTo[0] = 0;
  for (let k = 0; k < n; k++) {
    let u = -1;
    for (let i = 0; i < n; i++) if (!done[i] && (u < 0 || distTo[i] < distTo[u])) u = i;
    if (u < 0 || distTo[u] === Infinity) break;
    if (u === 1) break;
    done[u] = true;
    for (let v = 0; v < n; v++) {
      if (done[v] || v === u) continue;
      if (blocked(nodes[u], nodes[v])) continue;
      const d = distTo[u] + Math.hypot(nodes[v].x - nodes[u].x, nodes[v].z - nodes[u].z);
      if (d < distTo[v]) { distTo[v] = d; prev[v] = u; }
    }
  }
  if (prev[1] < 0) return null;
  let cur = 1;
  while (prev[cur] !== 0 && prev[cur] >= 0) cur = prev[cur];
  return cur === 1 ? null : nodes[cur];
}

/** Resolve one candidate step from `from` toward `cand` against every solid in the world. */
export function resolveBotStep(from: Vec2, cand: Vec2, world: BotMoveWorld): { p: Vec2; blocked: boolean } {
  const r = world.radius ?? BOT_RADIUS;
  let p = clampBounds(cand, r);
  let blocked = false;
  const c1 = pushOutOfCircles(p, world.obstacles, r);
  p = c1.p; blocked = blocked || c1.hit;
  if (world.collider && world.collider.triangleCount > 0) {
    const res = world.collider.resolveMove(from.x, from.z, p.x, p.z, world.y, r);
    blocked = blocked || res.blocked;
    p = { x: res.x, z: res.z };
  }
  if (world.avoidBases !== false && world.y < 2.5) {
    const kb = pushOutOfBases(p, r);
    if (kb.hit) blocked = true;
    p = kb.p;
  }
  const base = resolveBaseCollisions(from, p, world.y, r);
  if (Math.hypot(base.x - p.x, base.z - p.z) > 1e-4) blocked = true;
  p = base;
  if (world.y < 2.5) {
    const wall = resolveCanyonWallCollision(from, p, r);
    if (Math.hypot(wall.x - p.x, wall.z - p.z) > 1e-4) blocked = true;
    p = wall;
  }
  // Mesh depenetration can nudge into a circle; finish with circles again.
  if (world.avoidBases !== false && world.y < 2.5) p = pushOutOfBases(p, r).p;
  const c2 = pushOutOfCircles(p, world.obstacles, r);
  p = c2.p;
  return { p, blocked };
}

/** Distance from point `p` to segment a->b. */
function segDist(p: Vec2, a: Vec2, b: Vec2): number {
  const vx = b.x - a.x, vz = b.z - a.z;
  const len2 = vx * vx + vz * vz;
  const t = len2 < 1e-9 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * vx + (p.z - a.z) * vz) / len2));
  return Math.hypot(p.x - (a.x + vx * t), p.z - (a.z + vz * t));
}

/** True when moving straight from `from` toward `to` is clear of circles, mesh walls, and analytic base/canyon walls. */
export function pathClear(from: Vec2, to: Vec2, world: BotMoveWorld): boolean {
  const r = world.radius ?? BOT_RADIUS;
  for (const o of world.obstacles) {
    if (segDist(o, from, to) < o.r + r + 0.05) return false;
  }
  if (world.collider && world.collider.triangleCount > 0) {
    const dx = to.x - from.x, dz = to.z - from.z, len = Math.hypot(dx, dz);
    if (len > 1e-4) {
      const ux = dx / len, uz = dz / len;
      for (const h of [0.55, 1.25]) {
        if (world.collider.raycast(from.x, world.y + h, from.z, ux, 0, uz, len + r + 0.1, "wall")) return false;
        for (const s of [-1, 1]) {
          const ox = from.x - uz * s * r, oz = from.z + ux * s * r;
          if (world.collider.raycast(ox, world.y + h, oz, ux, 0, uz, len + r + 0.1, "wall")) return false;
        }
      }
    }
  }
  if (world.avoidBases !== false && world.y < 2.5) {
    const dx0 = to.x - from.x, dz0 = to.z - from.z, len0 = Math.hypot(dx0, dz0);
    const n0 = Math.max(1, Math.ceil(len0 / 0.25));
    for (let i = 0; i <= n0; i++) {
      if (pushOutOfBases({ x: from.x + (dx0 * i) / n0, z: from.z + (dz0 * i) / n0 }, r).hit) return false;
    }
  }
  // Analytic base walls / ramp bodies / canyon features: walk the segment in small steps and see if
  // the resolver ever pushes the walker off the straight line.
  const dx = to.x - from.x, dz = to.z - from.z, len = Math.hypot(dx, dz);
  const n = Math.max(1, Math.ceil(len / 0.25));
  let prev = { x: from.x, z: from.z };
  for (let i = 1; i <= n; i++) {
    const want = { x: from.x + (dx * i) / n, z: from.z + (dz * i) / n };
    let res = resolveBaseCollisions(prev, want, world.y, r);
    if (world.y < 2.5) res = resolveCanyonWallCollision(prev, res, r);
    if (Math.hypot(res.x - want.x, res.z - want.z) > 0.02) return false;
    prev = want;
  }
  return true;
}

function rotate(d: Vec2, a: number): Vec2 {
  const c = Math.cos(a), s = Math.sin(a);
  return { x: d.x * c - d.z * s, z: d.x * s + d.z * c };
}

/**
 * Advance a bot from `pos` toward `target` by up to speed*dt, never entering rocks, trees, or walls.
 * Slides along obstacles and, when blocked for > BOT_STUCK_SECONDS, steers on a detour around them.
 */
export function stepBot(
  pos: Vec2,
  target: Vec2,
  dtSec: number,
  speed: number,
  nav: BotNav,
  world: BotMoveWorld,
): BotMoveResult {
  const dt = Math.min(Math.max(dtSec, 0), 0.05);
  const r = world.radius ?? BOT_RADIUS;
  // Route around bases with corner waypoints (reactive steering alone gets trapped behind the back roof ramps).
  if (world.avoidBases !== false && world.y < 2.5) {
    nav.waypointAge += dtSec;
    if (nav.waypoint && (Math.hypot(nav.waypoint.x - pos.x, nav.waypoint.z - pos.z) < 0.35 || nav.waypointAge > 1.0)) nav.waypoint = null;
    if (!nav.waypoint) {
      const fromOut = pushOutOfBases(pos, r).p;
      nav.waypoint = nextBaseWaypoint(fromOut, target, r);
      nav.waypointAge = 0;
    }
    if (nav.waypoint) target = nav.waypoint;
  }
  const tx = target.x - pos.x, tz = target.z - pos.z;
  const dist = Math.hypot(tx, tz);
  if (dist < 1e-4 || dt === 0) return { x: pos.x, z: pos.z, moved: 0, blocked: false, detouring: nav.detourTimer > 0 };
  const dir = { x: tx / dist, z: tz / dist };
  const step = Math.min(dist, speed * dt);

  // End an active detour early once the straight line to the target is clear again.
  if (nav.detourTimer > 0) {
    nav.detourTimer -= dt;
    const look = { x: pos.x + dir.x * Math.min(dist, 6), z: pos.z + dir.z * Math.min(dist, 6) };
    if (nav.detourTimer < DETOUR_SECONDS - 0.6 && pathClear(pos, look, world)) { nav.detourTimer = 0; nav.detourDir = null; }
    // Still cut off from the target when the timer runs out (long wall / big base): keep going the same way.
    else if (nav.detourTimer <= 0 && !pathClear(pos, look, world) && nav.detourStalls < 2) nav.detourTimer = DETOUR_SECONDS;
  }

  const candidates: Vec2[] = [];
  if (nav.detourTimer > 0) {
    if (!nav.detourDir) nav.detourDir = rotate(dir, nav.detourSide * Math.PI / 2);
    const dd = nav.detourDir;
    // Follow the committed tangent; if it is blocked (corner), fan outward away from the obstacle,
    // then allow turning back toward the target once past it.
    candidates.push(dd);
    for (const deg of [25, -25, 50, -50]) candidates.push(rotate(dd, deg * Math.PI / 180));
    for (const deg of [75, -75, 100]) candidates.push(rotate(dd, deg * Math.PI / 180));
  } else {
    candidates.push(dir);
    // Tangent slides: prefer the remembered side first.
    for (const deg of [35, 60, 90, 120]) {
      candidates.push(rotate(dir, nav.slideSide * deg * Math.PI / 180));
      candidates.push(rotate(dir, -nav.slideSide * deg * Math.PI / 180));
    }
  }

  let best: Vec2 | null = null;
  let bestScore = -Infinity;
  let firstBlocked = false;
  for (let i = 0; i < candidates.length; i++) {
    const d = candidates[i];
    const cand = { x: pos.x + d.x * step, z: pos.z + d.z * step };
    const res = resolveBotStep(pos, cand, world);
    if (i === 0) firstBlocked = res.blocked;
    const mx = res.p.x - pos.x, mz = res.p.z - pos.z;
    const moved = Math.hypot(mx, mz);
    if (moved < step * 0.2) continue;
    // Prefer progress toward the target, then alignment with the candidate heading.
    const progress = (mx * dir.x + mz * dir.z) / step;
    const align = (mx * d.x + mz * d.z) / step;
    const score = nav.detourTimer > 0 && nav.detourDir
      ? ((mx * nav.detourDir.x + mz * nav.detourDir.z) / step) + 0.15 * progress - i * 0.002
      : progress + 0.35 * align - i * 0.002;
    if (score > bestScore) { bestScore = score; best = res.p; }
    if (i === 0 && !res.blocked && moved > step * 0.95 && nav.detourTimer <= 0) break;
  }

  let next = best ?? { x: pos.x, z: pos.z };
  // Soft separation from other characters.
  if (world.others) {
    for (const o of world.others) {
      const dx = next.x - o.x, dz = next.z - o.z, d = Math.hypot(dx, dz);
      if (d < r * 2 && d > 1e-4) {
        const pushed = { x: o.x + (dx / d) * r * 2, z: o.z + (dz / d) * r * 2 };
        const res = resolveBotStep(next, pushed, world);
        if (!insideAnyCircle(res.p, world.obstacles, r)) next = res.p;
      }
    }
  }

  const moved = Math.hypot(next.x - pos.x, next.z - pos.z);
  const progress = (next.x - pos.x) * dir.x + (next.z - pos.z) * dir.z;
  if (nav.detourTimer <= 0) {
    if (moved < step * 0.3 || progress < step * 0.05) nav.stuck += dt;
    else if (progress > step * 0.5) nav.stuck = Math.max(0, nav.stuck - dt * 2);
    if (nav.stuck > BOT_STUCK_SECONDS) {
      // Pick the side whose tangent has more clearance.
      const probe = (side: 1 | -1) => {
        const d = rotate(dir, side * Math.PI / 2);
        const p = { x: pos.x + d.x * 2.5, z: pos.z + d.z * 2.5 };
        const res = resolveBotStep(pos, p, world);
        return Math.hypot(res.p.x - pos.x, res.p.z - pos.z);
      };
      const left = probe(1), right = probe(-1);
      nav.detourSide = Math.abs(left - right) < 0.05 ? nav.detourSide : left > right ? 1 : -1;
      nav.detourDir = rotate(dir, nav.detourSide * Math.PI / 2);
      nav.detourTimer = DETOUR_SECONDS;
      nav.detourStalls = 0;
      nav.detourStuck = 0;
      nav.stuck = 0;
    }
  }
  if (nav.detourTimer > 0 && nav.detourDir) {
    const along = (next.x - pos.x) * nav.detourDir.x + (next.z - pos.z) * nav.detourDir.z;
    if (along < step * 0.2) nav.detourStuck += dt; else nav.detourStuck = Math.max(0, nav.detourStuck - dt);
    if (nav.detourStuck > 0.6) {
      // Committed heading is blocked (corner / pocket): turn to the open heading closest to it,
      // preferring outward turns over reversing straight back.
      const cur = nav.detourDir;
      let pick: Vec2 | null = null;
      for (const deg of [45, -45, 90, -90, 135, -135, 180]) {
        for (const sgn of [nav.detourSide, -nav.detourSide] as const) {
          const d = rotate(cur, sgn * deg * Math.PI / 180);
          const probe = Math.max(step * 4, 0.3);
          const res = resolveBotStep(pos, { x: pos.x + d.x * probe, z: pos.z + d.z * probe }, world);
          const along = (res.p.x - pos.x) * d.x + (res.p.z - pos.z) * d.z;
          if (along > probe * 0.6) { pick = d; break; }
        }
        if (pick) break;
      }
      nav.detourDir = pick ?? { x: -cur.x, z: -cur.z };
      nav.detourStuck = 0;
      nav.detourStalls += 1;
      nav.detourTimer = DETOUR_SECONDS;
    }
  }

  return { x: next.x, z: next.z, moved, blocked: firstBlocked, detouring: nav.detourTimer > 0 };
}

