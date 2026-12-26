// Pure movement math for the canyon hub player. No DOM, so it is unit-testable with node:test.
import type { Station } from "./stations";
import { baseRoofRampAt, getWalkableHeight, isOrbitalDeckOpen, resolveBaseCollisions, resolveCanyonWallCollision, ROOF_RAMP_STEP_UP } from "./terrain";
import { DEFAULT_PLAYER_RADIUS, type MeshCollider } from "./meshCollider";
import { climbRouteCoords, climbSlopeAt } from "./mountainClimb";

export type VerticalState = { y: number; velocity: number; grounded: boolean };
const STEP_DOWN_THRESHOLD = 0.35;
export function stepVertical(state: VerticalState, dtSec: number, groundY: number, jumpPressed: boolean): VerticalState {
  const dt = Math.min(Math.max(dtSec, 0), 0.05);
  let { y, velocity, grounded } = state;
  if (jumpPressed && grounded) { velocity = 8; grounded = false; }
  if (grounded && y > groundY) {
    if (y - groundY <= STEP_DOWN_THRESHOLD) return { y: groundY, velocity: 0, grounded: true };
    grounded = false;
  }
  if (!grounded) { velocity -= 22 * dt; y += velocity * dt; }
  if (y <= groundY) return { y: groundY, velocity: 0, grounded: true };
  return { y, velocity, grounded };
}

export type Vec2 = { x: number; z: number };
export type Circle = { x: number; z: number; r: number };

export type WorldBounds = {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  /** Solid circles: bot stations, rocks, outpost walls. */
  obstacles: Circle[];
};

export const PLAYER_RADIUS = 0.6;
export const WALK_SPEED = 6; // world units per second
export const RUN_SPEED = 9.5;

/** Three.js camera yaw convention: +yaw turns the view toward world -X from -Z. */
export function cameraRelativeMove(input: Vec2, yaw: number): Vec2 {
  const forwardX = -Math.sin(yaw), forwardZ = -Math.cos(yaw);
  const rightX = Math.cos(yaw), rightZ = -Math.sin(yaw);
  const x = rightX * input.x + forwardX * input.z, z = rightZ * input.x + forwardZ * input.z;
  return { x: x || 0, z: z || 0 };
}

/** Yaw for a model whose local forward axis is -Z. */
export function facingYaw(direction: Vec2): number {
  return Math.atan2(-direction.x, -direction.z);
}

/** Canyon floor the player may walk on (roster coords span about x -16..11, z -17..18). */
export const DEFAULT_BOUNDS: Omit<WorldBounds, "obstacles"> = { minX: -66, maxX: 66, minZ: -52, maxZ: 52 };

export function obstaclesFromStations(stations: Station[]): Circle[] {
  return stations.filter((s) => s.kind === "bot" && s.level === "ground").map((s) => ({ x: s.x, z: s.z, r: s.slug === "echo" ? 1.9 : 0.9 }));
}

export function clampLength(v: Vec2, max = 1): Vec2 {
  const len = Math.hypot(v.x, v.z);
  if (len <= max || len === 0) return { x: v.x, z: v.z };
  return { x: (v.x / len) * max, z: (v.z / len) * max };
}

function resolveCollisions(p: Vec2, bounds: WorldBounds): Vec2 {
  let { x, z } = p;
  x = Math.min(bounds.maxX - PLAYER_RADIUS, Math.max(bounds.minX + PLAYER_RADIUS, x));
  z = Math.min(bounds.maxZ - PLAYER_RADIUS, Math.max(bounds.minZ + PLAYER_RADIUS, z));
  for (const o of bounds.obstacles) {
    const dx = x - o.x;
    const dz = z - o.z;
    const minDist = o.r + PLAYER_RADIUS;
    const dist = Math.hypot(dx, dz);
    if (dist < minDist) {
      if (dist < 1e-6) {
        x = o.x + minDist;
      } else {
        x = o.x + (dx / dist) * minDist;
        z = o.z + (dz / dist) * minDist;
      }
    }
  }
  return { x, z };
}

/** Move by input (-1..1 each axis) over dt seconds. Diagonal input is not faster. */
export function resolveWalkableHeight(x: number, z: number, currentY: number, collider?: MeshCollider | null): number {
  const fallback = getWalkableHeight(x, z, currentY);
  if (!collider || collider.triangleCount === 0) return fallback;
  const sample = collider.sampleFloor(x, z, currentY);
  const roofRamp = baseRoofRampAt(x, z);
  if (roofRamp && roofRamp.top > currentY + ROOF_RAMP_STEP_UP) {
    // Standing on the ground beneath a raised base roof ramp. The canyon floor is not a collider mesh,
    // so the downward probe either misses (null) or lands on the buried bottom of a support pillar.
    // Neither is a floor to stand on: stay on the ground underneath. Low headroom further down the ramp
    // is handled by resolveMove's ceiling check, which stops the actor before the deck gets too low.
    if (sample.y !== null && Math.abs(sample.y - roofRamp.ground) < 0.2) return sample.y;
    return roofRamp.ground;
  }
  if (sample.y === null) return fallback;
  if (fallback <= currentY + 0.7 && Math.abs(fallback - sample.y) < 0.35) {
    return Math.max(sample.y, fallback);
  }
  return sample.y;
}

export function stepPlayer(
  pos: Vec2,
  input: Vec2,
  dtSec: number,
  bounds: WorldBounds,
  options: { run?: boolean; playerY?: number; collider?: MeshCollider | null } = {},
): Vec2 {
  const dt = Math.min(Math.max(dtSec, 0), 0.05); // clamp long frames (tab switches)
  const dir = clampLength(input, 1);
  const speed = options.run ? RUN_SPEED : WALK_SPEED;
  const curY = options.playerY ?? 0;
  const next = { x: pos.x + dir.x * speed * dt, z: pos.z + dir.z * speed * dt };
  if (options.collider && options.collider.triangleCount > 0) {
    const pre = resolveCollisions(next, bounds);
    const resolved = options.collider.resolveMove(pos.x, pos.z, pre.x, pre.z, curY, DEFAULT_PLAYER_RADIUS, getWalkableHeight);
    const clamped = resolveCollisions({ x: resolved.x, z: resolved.z }, bounds);
    return curY < 2.5 ? resolveCanyonWallCollision(pos, clamped) : clamped;
  }
  const constrained = resolveBaseCollisions(pos, resolveCollisions(next, bounds), curY);
  return curY < 2.5 ? resolveCanyonWallCollision(pos, constrained) : constrained;
}

export function distance(a: Vec2, b: Vec2): number {
  return Math.hypot(a.x - b.x, a.z - b.z);
}

/** Closest station whose interaction radius contains the player, or null. */
export function nearestStation(pos: Vec2, stations: Station[]): Station | null {
  let best: Station | null = null;
  let bestD = Infinity;
  for (const s of stations) {
    const d = distance(pos, s);
    if (d <= s.radius && d < bestD) { best = s; bestD = d; }
  }
  return best;
}

export function nearestStationAtHeight(pos: Vec2, y: number, stations: Station[]): Station | null {
  let best: Station | null = null;
  let bestD = Infinity;
  for (const s of stations) {
    const d = distance(pos, s);
    if (d <= s.radius && (s.level !== "roof" || Math.abs(y - s.y) <= 1.2) && d < bestD) {
      best = s;
      bestD = d;
    }
  }
  return best;
}

export type Facing = "up" | "down" | "left" | "right";

export function facingFromInput(input: Vec2, previous: Facing): Facing {
  if (Math.abs(input.x) < 0.05 && Math.abs(input.z) < 0.05) return previous;
  if (Math.abs(input.x) >= Math.abs(input.z)) return input.x > 0 ? "right" : "left";
  return input.z > 0 ? "down" : "up";
}

/** Camera follow with smoothing; returns the new camera center. */
export function followCamera(camera: Vec2, target: Vec2, dtSec: number, stiffness = 8): Vec2 {
  const k = 1 - Math.exp(-stiffness * Math.min(Math.max(dtSec, 0), 0.1));
  return { x: camera.x + (target.x - camera.x) * k, z: camera.z + (target.z - camera.z) * k };
}

/** Grades (rise/run) on climbable mountain slopes: above LOOSE the climb slows, above STEEP standing still slides back. */
export const CLIMB_LOOSE_GRADE = 0.7;
export const CLIMB_STEEP_GRADE = 1.25;
const CLIMB_SLIDE_SPEED = 2.4;
/**
 * Natural slope resistance on the climbable mountain slopes and benches.
 * - Steep scramble sections slow uphill walking.
 * - Standing still (or not pushing uphill) on a very steep face slides gently back down.
 * Returns the adjusted position; unchanged anywhere off the climb routes.
 */
export function applyClimbSlope(prev: Vec2, next: Vec2, input: Vec2, dtSec: number, playerY: number, grounded: boolean): Vec2 {
  if (isOrbitalDeckOpen()) return next;
  const slope = climbSlopeAt(next.x, next.z);
  if (!slope) return next;
  const dt = Math.min(Math.max(dtSec, 0), 0.05);
  const grade = Math.abs(slope.grade);
  const r = slope.route;
  // Uphill direction in world XZ (toward +u).
  const up = r.axis === "z" ? { x: 0, z: r.sign * Math.sign(slope.grade || 1) } : { x: r.sign * Math.sign(slope.grade || 1), z: 0 };
  const movingUp = input.x * up.x + input.z * up.z;
  let { x, z } = next;
  if (grade > CLIMB_LOOSE_GRADE && movingUp > 0.05) {
    const slow = Math.max(0.55, 1 - (grade - CLIMB_LOOSE_GRADE) * 0.35);
    x = prev.x + (x - prev.x) * slow; z = prev.z + (z - prev.z) * slow;
  }
  if (grounded && grade > CLIMB_STEEP_GRADE && movingUp <= 0.05) {
    const push = CLIMB_SLIDE_SPEED * Math.min(1, (grade - CLIMB_STEEP_GRADE) / 1.5 + 0.35) * dt;
    x -= up.x * push; z -= up.z * push;
  }
  void playerY; void climbRouteCoords;
  return { x, z };
}
