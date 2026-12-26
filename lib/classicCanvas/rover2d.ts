// 2D Rover cruise for the 2D Classic / Doom canvas board (pure 2D, blocky style).
// Drafted by Sol (qwen2.5-coder:14b), then hardened: reverse actually reverses,
// exit spots are relative to the hog's heading, proper blocky top-down jeep drawing,
// removed an untyped stub that broke the TypeScript build.

export type Rover = { x: number; z: number; yaw: number; occupied: boolean };

export const ROVER_SPEED = 8.5;
export const ROVER_REVERSE_SPEED = 4;
export const ROVER_TURN = 2.0;
export const ROVER_RADIUS = 0.7;

type Blocked = (x: number, z: number, r: number) => boolean;

/** Drive the hog. Returns true if it moved. */
export function stepRover(
  hog: Rover,
  input: { forward: boolean; back: boolean; left: boolean; right: boolean },
  dt: number,
  blocked: Blocked,
): boolean {
  const sx = hog.x, sz = hog.z;
  const dir = (input.forward ? 1 : 0) - (input.back ? 1 : 0);
  // Steering flips when reversing, like a car.
  const steer = (input.right ? 1 : 0) - (input.left ? 1 : 0);
  if (steer !== 0) hog.yaw += steer * ROVER_TURN * dt * (dir < 0 ? -1 : 1);
  if (dir !== 0) {
    const speed = dir > 0 ? ROVER_SPEED : -ROVER_REVERSE_SPEED;
    const dx = speed * dt * Math.cos(hog.yaw);
    const dz = speed * dt * Math.sin(hog.yaw);
    if (!blocked(hog.x + dx, hog.z, ROVER_RADIUS)) {
      hog.x += dx;
    }
    if (!blocked(hog.x, hog.z + dz, ROVER_RADIUS)) {
      hog.z += dz;
    }
  }
  return Math.abs(hog.x - sx) + Math.abs(hog.z - sz) > 1e-9;
}

export function nearRover(hog: Rover, px: number, pz: number, dist = 2.2): boolean {
  return Math.hypot(hog.x - px, hog.z - pz) <= dist;
}

/** Free spot beside the hog to step out to (left, right, behind, front), relative to heading. */
export function exitSpot(hog: Rover, blocked: Blocked): { x: number; z: number } | null {
  const fx = Math.cos(hog.yaw), fz = Math.sin(hog.yaw);
  const lx = fz, lz = -fx; // left of heading
  const d = 1.6;
  const candidates = [
    { x: hog.x + lx * d, z: hog.z + lz * d },
    { x: hog.x - lx * d, z: hog.z - lz * d },
    { x: hog.x - fx * d, z: hog.z - fz * d },
    { x: hog.x + fx * d, z: hog.z + fz * d },
  ];
  for (const c of candidates) if (!blocked(c.x, c.z, 0.3)) return c;
  return null;
}

/** Blocky top-down jeep centred at (sx, sy); size is one grid cell in pixels. */
export function drawRoverTop(ctx: CanvasRenderingContext2D, hog: Rover, sx: number, sy: number, size: number): void {
  const L = size * 1.9, W = size * 1.05;
  ctx.save();
  ctx.translate(sx, sy);
  ctx.rotate(hog.yaw);
  // shadow
  ctx.fillStyle = "rgba(0,0,0,0.25)";
  ctx.fillRect(-L / 2 + 2, -W / 2 + 3, L, W);
  // wheels
  ctx.fillStyle = "#1b1b1d";
  const wl = L * 0.26, ww = W * 0.22;
  for (const wx of [-L * 0.32, L * 0.3]) {
    ctx.fillRect(wx - wl / 2, -W / 2 - ww * 0.55, wl, ww);
    ctx.fillRect(wx - wl / 2, W / 2 - ww * 0.45, wl, ww);
  }
  // hull
  ctx.fillStyle = "#4b5d2a";
  ctx.fillRect(-L / 2, -W / 2, L, W);
  ctx.fillStyle = "#5f7436";
  ctx.fillRect(-L / 2, -W / 2, L, W * 0.18);
  // hood (front)
  ctx.fillStyle = "#566a30";
  ctx.fillRect(L * 0.18, -W * 0.38, L * 0.28, W * 0.76);
  // headlights
  ctx.fillStyle = "#fff2a8";
  ctx.fillRect(L / 2 - L * 0.05, -W * 0.36, L * 0.05, W * 0.16);
  ctx.fillRect(L / 2 - L * 0.05, W * 0.2, L * 0.05, W * 0.16);
  // windscreen
  ctx.fillStyle = "#9fc3d6";
  ctx.fillRect(L * 0.08, -W * 0.4, L * 0.06, W * 0.8);
  // seats
  ctx.fillStyle = "#2c2624";
  ctx.fillRect(-L * 0.12, -W * 0.36, L * 0.16, W * 0.3);
  ctx.fillRect(-L * 0.12, W * 0.06, L * 0.16, W * 0.3);
  // rear bed + spare
  ctx.fillStyle = "#3c4b22";
  ctx.fillRect(-L * 0.46, -W * 0.36, L * 0.28, W * 0.72);
  ctx.fillStyle = "#1b1b1d";
  ctx.fillRect(-L / 2 - L * 0.04, -W * 0.14, L * 0.06, W * 0.28);
  // outline
  ctx.strokeStyle = "#14110d";
  ctx.lineWidth = Math.max(1, size * 0.07);
  ctx.strokeRect(-L / 2, -W / 2, L, W);
  if (hog.occupied) {
    ctx.fillStyle = "#3f9f3a";
    ctx.fillRect(-L * 0.1, -W * 0.12, L * 0.12, W * 0.24);
  }
  ctx.restore();
}
