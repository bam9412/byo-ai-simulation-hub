import { DEFAULT_BOUNDS } from "./movement";

export type PlayerShot = { id: string; ox: number; oy: number; oz: number; dx: number; dy: number; dz: number; t: number; holstered?: boolean };
export type PresenceEntry = { clientId: string; name: string; color: string; x: number; y: number; z: number; yaw: number; moving: boolean; holstered: boolean; shots: PlayerShot[]; updatedAt: number; hp: number; maxHp: number; down: boolean; respawns: number; hits: number; protUntil?: number; downUntil?: number; usedShots?: Set<string> };
/** Hit reported by a shooter: which shot hit which player. Server validates it against stored positions. */
export type HitClaim = { shot: string; target: string };
export type SelfState = { hp: number; maxHp: number; down: boolean; respawns: number; hits: number };
export type PresenceInput = Omit<PresenceEntry, "updatedAt" | "shots" | "holstered" | "hp" | "maxHp" | "down" | "respawns" | "hits" | "protUntil" | "downUntil" | "usedShots"> & { shots?: unknown; holstered?: boolean };
export const PRESENCE_TTL_MS = 15_000;
export const PRESENCE_LIMIT = 32;
export const PVP_MAX_HP = 100;
export const PVP_HIT_DAMAGE = 25;
export const PVP_RESPAWN_MS = 3500;
export const PVP_PROTECT_MS = 1500;
export const PVP_HIT_RADIUS = 1.15;
export const PVP_HIT_RANGE = 90;
export const ARMOR_COLORS = ["#4ade80", "#f59e0b", "#ef4444", "#3b82f6", "#a855f7", "#e5e7eb", "#111827", "#14b8a6"] as const;
export function validateShot(value: unknown, now = Date.now()): PlayerShot | null {
  if (!value || typeof value !== "object") return null;
  const s = value as Record<string, unknown>;
  if (typeof s.id !== "string" || !/^[A-Za-z0-9_-]{1,40}$/.test(s.id)) return null;
  const nums = [s.ox, s.oy, s.oz, s.dx, s.dy, s.dz, s.t];
  if (!nums.every(v => typeof v === "number" && Number.isFinite(v))) return null;
  let [ox, oy, oz, dx, dy, dz, t] = nums as number[];
  const len = Math.hypot(dx, dy, dz); if (!Number.isFinite(len) || len < 1e-6 || Math.abs(t - now) > 10_000) return null;
  dx /= len; dy /= len; dz /= len;
  return { id: s.id, ox: Math.max(DEFAULT_BOUNDS.minX, Math.min(DEFAULT_BOUNDS.maxX, ox)), oy: Math.max(-5, Math.min(30, oy)), oz: Math.max(DEFAULT_BOUNDS.minZ, Math.min(DEFAULT_BOUNDS.maxZ, oz)), dx, dy, dz, t, ...(s.holstered === true ? { holstered: true } : {}) };
}
export function trimShots(shots: PlayerShot[], now = Date.now()): PlayerShot[] { return shots.filter(s => now - s.t <= 2000 && now >= s.t - 100).slice(-8); }
export function dedupeShots(shots: PlayerShot[], seen: Set<string>): PlayerShot[] { return shots.filter(s => { if (seen.has(s.id)) return false; seen.add(s.id); return true; }); }
export type PresenceMap = Map<string, PresenceEntry>;

export function presenceStore(): PresenceMap {
  const root = globalThis as typeof globalThis & { __outpostPresence?: PresenceMap };
  return (root.__outpostPresence ??= new Map());
}
export function sanitizeName(value: unknown): string {
  if (typeof value !== "string") return "Pilot";
  const clean = value.replace(/[\u0000-\u001f\u007f-\u009f<>]/g, "").replace(/\s+/g, " ").trim();
  return Array.from(clean).slice(0, 20).join("") || "Pilot";
}
export function sanitizeColor(value: unknown): string { return typeof value === "string" && (ARMOR_COLORS as readonly string[]).includes(value) ? value : ARMOR_COLORS[0]; }
function finite(value: unknown): number { return typeof value === "number" && Number.isFinite(value) ? value : 0; }
export function prunePresence(map: PresenceMap, now = Date.now()): void { for (const [id, entry] of map) if (now - entry.updatedAt > PRESENCE_TTL_MS) map.delete(id); }
export function upsertPresence(map: PresenceMap, input: PresenceInput, now = Date.now()): { accepted: boolean; entry?: PresenceEntry } {
  prunePresence(map, now);
  if (!map.has(input.clientId) && map.size >= PRESENCE_LIMIT) return { accepted: false };
  const yaw = finite(input.yaw);
  const prior = map.get(input.clientId)?.shots ?? [];
  const known = new Set(prior.map(s => s.id));
  const incoming = Array.isArray(input.shots) ? input.shots.slice(0, 12).map(s => validateShot(s, now)).filter((s): s is PlayerShot => !!s && !known.has(s.id)) : [];
  const shots = trimShots([...prior, ...incoming], now);
  const keep = map.get(input.clientId);
  const entry: PresenceEntry = { clientId: input.clientId, name: sanitizeName(input.name), color: sanitizeColor(input.color), x: Math.max(DEFAULT_BOUNDS.minX, Math.min(DEFAULT_BOUNDS.maxX, finite(input.x))), y: Math.max(-5, Math.min(30, finite(input.y))), z: Math.max(DEFAULT_BOUNDS.minZ, Math.min(DEFAULT_BOUNDS.maxZ, finite(input.z))), yaw: Math.atan2(Math.sin(yaw), Math.cos(yaw)), moving: Boolean(input.moving), holstered: Boolean(input.holstered), shots, updatedAt: now, hp: keep?.hp ?? PVP_MAX_HP, maxHp: PVP_MAX_HP, down: keep?.down ?? false, respawns: keep?.respawns ?? 0, hits: keep?.hits ?? 0, protUntil: keep?.protUntil ?? 0, downUntil: keep?.downUntil ?? 0, usedShots: keep?.usedShots } as PresenceEntry;
  map.set(entry.clientId, entry); return { accepted: true, entry };
}
export function listOthers(map: PresenceMap, clientId: string, now = Date.now()): PresenceEntry[] { prunePresence(map, now); return [...map.values()].filter(p => p.clientId !== clientId).map(publicEntry); }
export function publicEntry(p: PresenceEntry): PresenceEntry { const { protUntil, downUntil, usedShots, ...rest } = p; void protUntil; void downUntil; void usedShots; return rest; }
export function removePresence(map: PresenceMap, clientId: string): boolean { return map.delete(clientId); }

/** Respawn downed players whose timer elapsed. */
export function tickPvp(map: PresenceMap, now = Date.now()): void {
  for (const p of map.values()) {
    if (p.down && now >= (p.downUntil ?? 0)) {
      p.down = false; p.hp = PVP_MAX_HP; p.downUntil = 0; p.protUntil = now + PVP_PROTECT_MS; p.respawns += 1;
    }
  }
}

function applyPvpDamage(t: PresenceEntry, now: number): boolean {
  if (t.down || now < (t.protUntil ?? 0)) return false;
  t.hp = Math.max(0, t.hp - PVP_HIT_DAMAGE);
  t.hits += 1;
  if (t.hp === 0) { t.down = true; t.downUntil = now + PVP_RESPAWN_MS; }
  return true;
}

/** Distance from point C to ray O + t*D (D unit), or Infinity if behind the origin / beyond range. */
export function rayDistance(o: { x: number; y: number; z: number }, d: { x: number; y: number; z: number }, c: { x: number; y: number; z: number }, range = PVP_HIT_RANGE): number {
  const wx = c.x - o.x, wy = c.y - o.y, wz = c.z - o.z;
  const t = wx * d.x + wy * d.y + wz * d.z;
  if (t < -0.5 || t > range) return Infinity;
  const tt = Math.max(0, t);
  return Math.hypot(wx - d.x * tt, wy - d.y * tt, wz - d.z * tt);
}

/**
 * Shooter-reported hits. A claim counts only if the shot belongs to the shooter, the target exists,
 * and the target is within PVP_HIT_RADIUS of the shot ray (checked at chest height and, for 2D
 * shooters whose shots are flat, against a generous vertical band). Each shot can damage once.
 */
export function registerHits(map: PresenceMap, shooterId: string, claims: unknown, now = Date.now()): number {
  tickPvp(map, now);
  const shooter = map.get(shooterId);
  if (!shooter || !Array.isArray(claims)) return 0;
  let applied = 0;
  const used = ((shooter as PresenceEntry & { usedShots?: Set<string> }).usedShots ??= new Set<string>());
  for (const c of claims.slice(0, 8)) {
    if (!c || typeof c !== "object") continue;
    const shotId = (c as HitClaim).shot, targetId = (c as HitClaim).target;
    if (typeof shotId !== "string" || typeof targetId !== "string" || targetId === shooterId || used.has(shotId)) continue;
    const shot = shooter.shots.find(x => x.id === shotId);
    const target = map.get(targetId);
    if (!shot || !target) continue;
    const o = { x: shot.ox, y: shot.oy, z: shot.oz }, d = { x: shot.dx, y: shot.dy, z: shot.dz };
    let dist = rayDistance(o, d, { x: target.x, y: target.y + 1.0, z: target.z });
    if (!Number.isFinite(dist) || dist >= PVP_HIT_RADIUS) {
      // Flat 2D shots: ignore vertical mismatch (3D players stand on roofs / terrain).
      if (Math.abs(shot.dy) < 0.2) dist = rayDistance({ ...o, y: 0 }, { x: d.x, y: 0, z: d.z }, { x: target.x, y: 0, z: target.z });
    }
    if (!Number.isFinite(dist) || dist >= PVP_HIT_RADIUS) continue;
    used.add(shotId);
    if (applyPvpDamage(target, now)) applied++;
  }
  if (used.size > 200) used.clear();
  return applied;
}

export function selfState(map: PresenceMap, clientId: string, now = Date.now()): SelfState {
  tickPvp(map, now);
  const p = map.get(clientId);
  return { hp: p?.hp ?? PVP_MAX_HP, maxHp: PVP_MAX_HP, down: p?.down ?? false, respawns: p?.respawns ?? 0, hits: p?.hits ?? 0 };
}

/** Client-side check: does a hub-space shot ray pass within hit radius of a hub-space player position? */
export function shotHitsPlayer(shot: { ox: number; oy: number; oz: number; dx: number; dy: number; dz: number }, target: { x: number; y: number; z: number }, radius = PVP_HIT_RADIUS): boolean {
  const len = Math.hypot(shot.dx, shot.dy, shot.dz) || 1;
  const d = { x: shot.dx / len, y: shot.dy / len, z: shot.dz / len };
  const o = { x: shot.ox, y: shot.oy, z: shot.oz };
  const chest = rayDistance(o, d, { x: target.x, y: target.y + 1.0, z: target.z });
  if (chest < radius) return true;
  if (Math.abs(d.y) < 0.2) return rayDistance({ ...o, y: 0 }, { x: d.x, y: 0, z: d.z }, { x: target.x, y: 0, z: target.z }) < radius;
  return false;
}

/** Pick the closest remote player hit by a hub-space shot (skips downed players). */
export function findShotTarget<T extends { clientId: string; x: number; y: number; z: number; down?: boolean }>(shot: { ox: number; oy: number; oz: number; dx: number; dy: number; dz: number }, players: T[]): T | null {
  let best: T | null = null, bestD = Infinity;
  for (const p of players) {
    if (!p || p.down) continue;
    if (!shotHitsPlayer(shot, p)) continue;
    const dd = Math.hypot(p.x - shot.ox, p.z - shot.oz);
    if (dd < bestD) { bestD = dd; best = p; }
  }
  return best;
}
