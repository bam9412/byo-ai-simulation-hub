// Pure gameplay state for the Hover HX-2 Ghost hover vehicle (Outpost Hub 3D).
// Kept free of Three.js so the hover/boost/strafe physics and enter/exit rules are unit-testable.

export const GHOST_SPAWN = { x: -10, z: -22, yaw: Math.PI * 0.15 } as const;
export const ROVER_SPAWN = { x: 10, z: 14 } as const;

/** Height of the Ghost's belly above the terrain it hovers over (within the 0.45-0.65 brief). */
export const GHOST_HOVER_HEIGHT = 0.55;
export const GHOST_HOVER_BOB = 0.05;
export const GHOST_MAX_SPEED = 15.5;
export const GHOST_BOOST_SPEED = 24.5;
export const GHOST_REVERSE_SPEED = 6.5;
export const GHOST_MAX_STRAFE = 8.5;
/** Seat position in Ghost-local space (model belly at y=0, +Z forward). */
export const GHOST_SEAT = { x: 0, y: 0.5, z: -0.62 } as const;
export const GHOST_ENTER_RADIUS = 4.5;
export const GHOST_BODY_RADIUS = 2.2;

export interface GhostState {
  x: number;
  z: number;
  yaw: number;
  /** Forward speed (negative = reverse). */
  speed: number;
  /** Lateral speed (positive = Ghost's right). */
  strafe: number;
  steer: number;
  /** Smoothed 0..1 boost amount (drives speed cap and thruster flare). */
  boost: number;
  /** Smoothed hover height of the belly above y=0 world. */
  hoverY: number;
  bank: number;
  pitchTilt: number;
  time: number;
}

export interface GhostInput {
  /** +1 forward, -1 reverse. */
  throttle: number;
  /** +1 turn left, -1 turn right. */
  steer: number;
  /** +1 strafe right, -1 strafe left. */
  strafe: number;
  boost: boolean;
}

export function createGhostState(x: number = GHOST_SPAWN.x, z: number = GHOST_SPAWN.z, yaw: number = GHOST_SPAWN.yaw, groundY = 0): GhostState {
  return { x, z, yaw, speed: 0, strafe: 0, steer: 0, boost: 0, hoverY: groundY + GHOST_HOVER_HEIGHT, bank: 0, pitchTilt: 0, time: 0 };
}

const approach = (v: number, target: number, rate: number, dt: number) => v + (target - v) * Math.min(1, rate * dt);

/** Advances Ghost physics by dt. `groundAt` samples the surface the Ghost hovers over. */
export function stepGhost(s: GhostState, input: GhostInput, dt: number, groundAt: (x: number, z: number) => number): GhostState {
  const n: GhostState = { ...s };
  dt = Math.max(0, Math.min(0.1, dt));
  n.time += dt;
  const boosting = input.boost && input.throttle > 0.05;
  n.boost = approach(n.boost, boosting ? 1 : 0, boosting ? 5 : 3, dt);
  const maxFwd = GHOST_MAX_SPEED + (GHOST_BOOST_SPEED - GHOST_MAX_SPEED) * n.boost;

  if (Math.abs(input.throttle) > 0.05) {
    const accel = input.throttle > 0 ? 20 + 16 * n.boost : 16;
    n.speed += input.throttle * accel * dt;
  } else {
    n.speed *= Math.max(0, 1 - dt * 2.6); // hover glide: coasts longer than a wheeled vehicle
  }
  n.speed = Math.max(-GHOST_REVERSE_SPEED, Math.min(maxFwd, n.speed));
  if (!boosting && n.speed > maxFwd) n.speed = approach(n.speed, maxFwd, 2.2, dt);
  if (Math.abs(n.speed) < 0.05 && Math.abs(input.throttle) <= 0.05) n.speed = 0;

  // Strafe / drift: lateral slide that stays lively while boosting.
  // Hover drift: hard turns at speed slide the Ghost sideways toward the outside of the turn.
  const driftTarget = n.steer * Math.min(1, Math.abs(n.speed) / GHOST_MAX_SPEED) * 3.2 * Math.sign(n.speed || 1);
  const strafeIn = Math.abs(input.strafe) > 0.05 ? input.strafe : 0;
  if (strafeIn !== 0) n.strafe = approach(n.strafe, strafeIn * GHOST_MAX_STRAFE * (1 + 0.25 * n.boost), 6, dt);
  else if (Math.abs(driftTarget) > 0.05) n.strafe = approach(n.strafe, driftTarget, 3, dt);
  else n.strafe *= Math.max(0, 1 - dt * 5);
  if (Math.abs(n.strafe) < 0.03 && Math.abs(input.strafe) <= 0.05) n.strafe = 0;

  // Nimble turning: snappy even at low speed, a touch calmer at boost speed.
  n.steer = approach(n.steer, input.steer, 12, dt);
  const speedFactor = 0.55 + 0.45 * Math.min(1, (Math.abs(n.speed) + Math.abs(n.strafe)) / 5);
  n.yaw += n.steer * 2.9 * speedFactor * (1 - 0.15 * n.boost) * dt;

  const fx = Math.sin(n.yaw), fz = Math.cos(n.yaw); // forward (+Z at yaw 0, same convention as the Rover)
  const rx = -Math.cos(n.yaw), rz = Math.sin(n.yaw); // Ghost's right
  n.x += (fx * n.speed + rx * n.strafe) * dt;
  n.z += (fz * n.speed + rz * n.strafe) * dt;

  // Hover: smooth follow of terrain height, gentle bob, nose lift under throttle, bank into turns/strafes.
  const targetHover = groundAt(n.x, n.z) + GHOST_HOVER_HEIGHT;
  n.hoverY = approach(n.hoverY, targetHover, 7, dt);
  const drift = Math.max(-1, Math.min(1, n.strafe / GHOST_MAX_STRAFE));
  n.bank = approach(n.bank, n.steer * 0.34 * speedFactor + drift * 0.16, 6, dt);
  n.pitchTilt = approach(n.pitchTilt, -input.throttle * 0.07 - n.boost * 0.05 + (input.throttle < -0.05 ? -0.03 : 0), 5, dt);
  return n;
}

/** Vertical bob offset applied on top of hoverY when rendering. */
export function ghostBob(time: number, boost = 0): number {
  return Math.sin(time * 2.3) * GHOST_HOVER_BOB * (1 - 0.4 * boost) + Math.sin(time * 5.1) * 0.012;
}

export type VehicleId = "rover" | "ghost";

/** Which parked vehicle the interact key should enter: the closest one in range, ties go to the Rover. */
export function pickEnterVehicle(
  player: { x: number; z: number },
  rover: { x: number; z: number },
  ghost: { x: number; z: number },
  roverRadius = 4.5,
  ghostRadius = GHOST_ENTER_RADIUS,
): VehicleId | null {
  const dw = Math.hypot(player.x - rover.x, player.z - rover.z);
  const dg = Math.hypot(player.x - ghost.x, player.z - ghost.z);
  const nearW = dw < roverRadius, nearG = dg < ghostRadius;
  if (nearW && nearG) return dg < dw ? "ghost" : "rover";
  if (nearW) return "rover";
  if (nearG) return "ghost";
  return null;
}

/** Exit spot beside a vehicle (its left side), clamped inside the canyon bounds. */
export function vehicleExitSpot(
  pos: { x: number; z: number },
  yaw: number,
  side = 2.5,
  bounds = { minX: -66, maxX: 66, minZ: -52, maxZ: 52 },
): { x: number; z: number } {
  const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
  return {
    x: clamp(pos.x - Math.cos(yaw) * side, bounds.minX + 2, bounds.maxX - 2),
    z: clamp(pos.z + Math.sin(yaw) * side, bounds.minZ + 2, bounds.maxZ - 2),
  };
}

/** Alternating twin-cannon plasma fire: returns the cannon index (0 left, 1 right) for shot number n. */
export function ghostCannonForShot(n: number): 0 | 1 {
  return (Math.abs(Math.floor(n)) % 2) as 0 | 1;
}
