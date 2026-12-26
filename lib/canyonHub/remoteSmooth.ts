// Snapshot interpolation for remote multiplayer players.
// Network presence arrives every ~120-250 ms (slower / jitterier from the PS5 browser), so
// remote players are rendered slightly in the past (default 260 ms) between the two snapshots
// that bracket that time. That turns stepped updates into smooth motion. Large jumps
// (respawn / teleport) snap instead of sliding across the map. Pure math, ES2017-safe.

export type SmoothSample = { t: number; x: number; y: number; z: number; yaw: number };
export type SmoothTrack = { buf: SmoothSample[] };
export type SmoothPose = { x: number; y: number; z: number; yaw: number };

export const SMOOTH_DELAY_MS = 260;
export const SMOOTH_TELEPORT = 14;

export function createTrack(): SmoothTrack { return { buf: [] }; }

export function pushSample(track: SmoothTrack, s: SmoothSample, teleport = SMOOTH_TELEPORT): void {
  const buf = track.buf;
  const last = buf[buf.length - 1];
  if (last && s.t <= last.t) return;
  if (last && Math.hypot(s.x - last.x, s.z - last.z) > teleport) buf.length = 0;
  buf.push(s);
  while (buf.length > 12) buf.shift();
}

function lerpYaw(a: number, b: number, u: number): number {
  const d = Math.atan2(Math.sin(b - a), Math.cos(b - a));
  return a + d * u;
}

export function sampleTrack(track: SmoothTrack, now: number, delay = SMOOTH_DELAY_MS): SmoothPose | null {
  const buf = track.buf;
  if (!buf.length) return null;
  const rt = now - delay;
  if (buf.length === 1 || rt <= buf[0].t) { const f = buf[0]; return { x: f.x, y: f.y, z: f.z, yaw: f.yaw }; }
  for (let i = 1; i < buf.length; i++) {
    const b = buf[i];
    if (b.t >= rt) {
      const a = buf[i - 1];
      const span = b.t - a.t;
      const u = span > 0 ? Math.max(0, Math.min(1, (rt - a.t) / span)) : 1;
      return { x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u, z: a.z + (b.z - a.z) * u, yaw: lerpYaw(a.yaw, b.yaw, u) };
    }
  }
  // Ran out of snapshots (late packet): hold the newest one.
  const l = buf[buf.length - 1];
  return { x: l.x, y: l.y, z: l.z, yaw: l.yaw };
}
