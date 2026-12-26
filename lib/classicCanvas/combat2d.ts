// 2D Classic / Doom (PS5 canvas board) combat: weapons, bot health, KO + respawn.
// Drafted by Sol (qwen2.5-coder:14b), then hardened: bot hitbox uses the bot centre
// (sprite position itself: castRays draws each bot centred on (sprite.x, sprite.z)), millisecond timers, rocket splash, hit results,
// respawn tick, deterministic spread via injectable random.
// Pure TypeScript: no DOM.

export type GridMap = { w: number; h: number; cells: Uint8Array | number[] };

export type WeaponId = "pistol" | "shotgun" | "rocket";
export type WeaponSpec = {
  name: string;
  damage: number; // per pellet
  cooldown: number; // seconds between shots
  pellets: number;
  spread: number; // radians, total cone
  splash: number; // grid units, 0 = none
  range: number; // grid units
};

export const WEAPONS: Record<WeaponId, WeaponSpec> = {
  pistol: { name: "Pistol", damage: 20, cooldown: 0.22, pellets: 1, spread: 0, splash: 0, range: 40 },
  shotgun: { name: "Shotgun", damage: 12, cooldown: 0.8, pellets: 6, spread: 0.16, splash: 0, range: 14 },
  rocket: { name: "Rocket", damage: 70, cooldown: 1.2, pellets: 1, spread: 0, splash: 2.2, range: 40 },
};
export const WEAPON_ORDER: WeaponId[] = ["pistol", "shotgun", "rocket"];

export const BOT_MAX_HP = 100;
export const BOT_RESPAWN_MS = 4000;
export const BOT_HURT_MS = 220;
/**
 * Bot hit radius (grid units), a tight circle around the rendered sprite centre.
 * A bot billboard is spriteHeight * 0.55 wide and ~0.8 grid units tall, so the full
 * sprite is ~0.44 wide; the torso/head body is ~0.76 of that (~0.33 wide, half ~0.17).
 * 0.22 keeps shots honest to the visible body with a little slack.
 */
export const BOT_HIT_RADIUS = 0.22;
/** @deprecated old square half-width; kept for compatibility. */
export const BOT_HIT_HALF = BOT_HIT_RADIUS;

/** Rendered centre of a bot sprite in Doom mode: castRays projects (sprite.x, sprite.z) directly. */
export function botCenter(b: { x: number; z: number }): { x: number; z: number } {
  return { x: b.x, z: b.z };
}

export type CombatBot = {
  label: string;
  x: number; // rendered sprite centre (castRays draws centred on sprite.x)
  z: number;
  hp: number;
  downUntil: number; // ms timestamp; > now means knocked out
  hurtUntil: number; // ms timestamp
};

export type HitResult = { label: string; damage: number; downed: boolean };
export type FireResult = { hits: HitResult[]; anyHit: boolean; kills: string[]; impact: { x: number; z: number } | null };

export function nextWeapon(current: WeaponId, dir: 1 | -1 = 1): WeaponId {
  const i = WEAPON_ORDER.indexOf(current);
  const n = WEAPON_ORDER.length;
  return WEAPON_ORDER[(((i < 0 ? 0 : i) + dir) % n + n) % n];
}

export function createCombatBots(list: { label: string; x: number; z: number }[]): CombatBot[] {
  return list.map((b) => ({ label: b.label, x: b.x, z: b.z, hp: BOT_MAX_HP, downUntil: 0, hurtUntil: 0 }));
}

export function isDown(bot: CombatBot, now: number): boolean {
  return bot.downUntil > now;
}

function wallAt(map: GridMap, x: number, z: number): boolean {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  if (ix < 0 || ix >= map.w || iz < 0 || iz >= map.h) return true;
  return map.cells[ix + iz * map.w] > 0;
}

/** Distance along the ray to the first wall (or maxDist). */
export function rayWallDistance(map: GridMap, x0: number, z0: number, dx: number, dz: number, maxDist: number): number {
  const step = 0.05;
  for (let d = step; d <= maxDist + 1e-9; d += step) {
    if (wallAt(map, x0 + dx * d, z0 + dz * d)) return d;
  }
  return maxDist;
}

type Trace = { bot: CombatBot | null; dist: number };

/** Nearest alive bot hit by the ray before a wall, plus distance to whatever stopped the ray. */
export function traceRay(map: GridMap, bots: CombatBot[], x0: number, z0: number, angle: number, range: number, now: number, centerOffset = 0): Trace {
  const dx = Math.cos(angle);
  const dz = Math.sin(angle);
  const step = 0.05;
  for (let d = 0.1; d <= range + 1e-9; d += step) {
    const x = x0 + dx * d;
    const z = z0 + dz * d;
    if (wallAt(map, x, z)) return { bot: null, dist: d };
    let best: CombatBot | null = null;
    let bestD = Infinity;
    for (const b of bots) {
      if (isDown(b, now)) continue;
      const cx = b.x + centerOffset;
      const cz = b.z + centerOffset;
      // perpendicular distance from the bot centre to the ray, only for points at/after the bot
      const along = (cx - x0) * dx + (cz - z0) * dz;
      const perp = Math.abs((cx - x0) * dz - (cz - z0) * dx);
      if (along > 0 && perp < BOT_HIT_RADIUS && Math.hypot(cx - x, cz - z) < BOT_HIT_RADIUS + 0.1) {
        const bd = Math.hypot(cx - x0, cz - z0);
        if (bd < bestD) {
          bestD = bd;
          best = b;
        }
      }
    }
    if (best) return { bot: best, dist: d };
  }
  return { bot: null, dist: range };
}

export function tracePellet(map: GridMap, bots: CombatBot[], x0: number, z0: number, angle: number, range: number, now: number, centerOffset = 0): CombatBot | null {
  return traceRay(map, bots, x0, z0, angle, range, now, centerOffset).bot;
}

function damageBot(bot: CombatBot, dmg: number, now: number, out: FireResult): void {
  if (isDown(bot, now) || dmg <= 0) return;
  const before = bot.hp;
  bot.hp = Math.max(0, bot.hp - dmg);
  bot.hurtUntil = now + BOT_HURT_MS;
  aggroBot(bot, now);
  const downed = bot.hp === 0;
  if (downed) bot.downUntil = now + BOT_RESPAWN_MS;
  const prev = out.hits.find((h) => h.label === bot.label);
  if (prev) {
    prev.damage += before - bot.hp;
    prev.downed = prev.downed || downed;
  } else {
    out.hits.push({ label: bot.label, damage: before - bot.hp, downed });
  }
  if (downed) out.kills.push(bot.label);
}

export function fireWeapon(
  map: GridMap,
  bots: CombatBot[],
  weapon: WeaponId,
  x0: number,
  z0: number,
  yaw: number,
  now: number,
  random: () => number = Math.random,
  /** 0 = Doom (sprite centred on b.x, b.z); 0.5 = top-down map (bot drawn at cell centre b + 0.5). */
  centerOffset = 0,
): FireResult {
  const spec = WEAPONS[weapon];
  const out: FireResult = { hits: [], anyHit: false, kills: [], impact: null };
  if (spec.splash > 0) {
    const t = traceRay(map, bots, x0, z0, yaw, spec.range, now, centerOffset);
    const ix = x0 + Math.cos(yaw) * t.dist;
    const iz = z0 + Math.sin(yaw) * t.dist;
    out.impact = { x: ix, z: iz };
    if (t.bot) damageBot(t.bot, spec.damage, now, out);
    for (const b of bots) {
      if (b === t.bot || isDown(b, now)) continue;
      if (Math.hypot(b.x + centerOffset - ix, b.z + centerOffset - iz) <= spec.splash) damageBot(b, spec.damage, now, out);
    }
  } else {
    for (let i = 0; i < spec.pellets; i++) {
      const off = spec.pellets === 1 ? 0 : (i / (spec.pellets - 1) - 0.5) * spec.spread + (random() - 0.5) * (spec.spread / spec.pellets);
      const hit = tracePellet(map, bots, x0, z0, yaw + off, spec.range, now, centerOffset);
      if (hit) damageBot(hit, spec.damage, now, out);
    }
  }
  out.anyHit = out.hits.length > 0;
  return out;
}

/** Respawn knocked-out bots whose timer elapsed. Returns labels that respawned. */
export function tickCombat(bots: CombatBot[], now: number): string[] {
  const back: string[] = [];
  for (const b of bots) {
    if (b.downUntil > 0 && now >= b.downUntil) {
      b.hp = BOT_MAX_HP;
      b.downUntil = 0;
      b.hurtUntil = 0;
      back.push(b.label);
    }
  }
  return back;
}

/** Seconds left before a knocked-out bot respawns (0 if alive). */
export function respawnIn(bot: CombatBot, now: number): number {
  return bot.downUntil > now ? (bot.downUntil - now) / 1000 : 0;
}


/**
 * Top-down facing from an intended movement delta.
 * Returns the previous yaw when there is no movement. Facing right gives exactly 0,
 * so callers must assign the result directly and never fall back with "||".
 */
export function topDownFacing(dx: number, dz: number, prevYaw: number): number {
  if (dx === 0 && dz === 0) return prevYaw;
  return Math.atan2(dz, dx);
}

/** Distance along a ray to the first wall (or range), ignoring bots. For drawing tracers. */
export function tracerDistance(map: GridMap, x0: number, z0: number, angle: number, range: number): number {
  const dx = Math.cos(angle), dz = Math.sin(angle);
  for (let d = 0.1; d <= range + 1e-9; d += 0.1) {
    if (wallAt(map, x0 + dx * d, z0 + dz * d)) return d;
  }
  return range;
}

// ---- Bot return fire, player main server / regen / KO + respawn (2D Classic + Doom board) ----

export const BOT_AGGRO_MS = 12000;
export const BOT_FIRE_MIN_MS = 1400;
export const BOT_FIRE_MAX_MS = 2200;
export const BOT_SHOT_DAMAGE_MIN = 8;
export const BOT_SHOT_DAMAGE_MAX = 12;
export const BOT_SHOT_RANGE = 14;
export const BOT_SHOT_SPREAD = 0.07; // radians, max aim error each side
export const BOT_SHOT_FX_MS = 260;
export const PLAYER_MAX_HP = 100;
export const PLAYER_RESPAWN_MS = 2500;
export const PLAYER_REGEN_DELAY_MS = 5000;
export const PLAYER_REGEN_PER_SEC = 5;
export const ROVER_ARMOR = 0.5;
export const PLAYER_HIT_RADIUS = 0.34;

export type BotShotEvent = {
  label: string;
  fromX: number; // bot centre in the active view (Doom: b.x; top-down: b.x + 0.5)
  fromZ: number;
  toX: number;
  toZ: number;
  hitPlayer: boolean;
  until: number;
};

export type PlayerCombat = {
  hp: number;
  downUntil: number; // > now means KO'd, waiting to respawn
  lastHitAt: number;
  respawns: number;
};

export function createPlayerCombat(): PlayerCombat {
  return { hp: PLAYER_MAX_HP, downUntil: 0, lastHitAt: -1e9, respawns: 0 };
}

export function isPlayerDown(p: PlayerCombat, now: number): boolean {
  return p.downUntil > now;
}

type AggroState = { aggroUntil: number; nextShotAt: number };
const aggro = new WeakMap<CombatBot, AggroState>();
function aggroOf(b: CombatBot): AggroState {
  let a = aggro.get(b);
  if (!a) { a = { aggroUntil: 0, nextShotAt: 0 }; aggro.set(b, a); }
  return a;
}

/** Mark a bot as angry after it takes damage (called from damageBot). */
export function aggroBot(bot: CombatBot, now: number, random: () => number = Math.random): void {
  const a = aggroOf(bot);
  const wasAggro = a.aggroUntil > now;
  a.aggroUntil = now + BOT_AGGRO_MS;
  // first shot comes after a short reaction delay
  if (!wasAggro) a.nextShotAt = Math.max(a.nextShotAt, now + 500 + random() * 500);
}

export function isAggro(bot: CombatBot, now: number): boolean {
  return aggroOf(bot).aggroUntil > now;
}

/** True if no wall lies between the two points. */
export function hasLineOfSight(map: GridMap, x0: number, z0: number, x1: number, z1: number): boolean {
  const dx = x1 - x0, dz = z1 - z0;
  const dist = Math.hypot(dx, dz);
  if (dist < 1e-6) return true;
  const ux = dx / dist, uz = dz / dist;
  for (let d = 0.05; d < dist - 0.02; d += 0.05) {
    if (wallAt(map, x0 + ux * d, z0 + uz * d)) return false;
  }
  return true;
}

export type ReturnFireOpts = {
  driving?: boolean; // in the Rover: armor halves damage
  centerOffset?: number; // 0 Doom, 0.5 top-down (bot drawn at cell centre)
  random?: () => number;
};

/**
 * Each aggro'd, alive bot with line of sight shoots at the player on its own cooldown.
 * Applies damage to the player and returns the shot events for rendering.
 */
export function tickBotReturnFire(
  map: GridMap,
  bots: CombatBot[],
  player: PlayerCombat,
  px: number,
  pz: number,
  now: number,
  opts: ReturnFireOpts = {},
): BotShotEvent[] {
  const random = opts.random ?? Math.random;
  const off = opts.centerOffset ?? 0;
  const shots: BotShotEvent[] = [];
  if (isPlayerDown(player, now)) return shots;
  for (const b of bots) {
    const a = aggroOf(b);
    if (a.aggroUntil <= now || isDown(b, now)) continue;
    if (now < a.nextShotAt) continue;
    const bx = b.x + off, bz = b.z + off;
    const dist = Math.hypot(px - bx, pz - bz);
    if (dist > BOT_SHOT_RANGE || dist < 0.05) continue;
    if (!hasLineOfSight(map, bx, bz, px, pz)) continue;
    a.nextShotAt = now + BOT_FIRE_MIN_MS + random() * (BOT_FIRE_MAX_MS - BOT_FIRE_MIN_MS);
    const aim = Math.atan2(pz - bz, px - bx);
    const err = (random() * 2 - 1) * BOT_SHOT_SPREAD;
    const ang = aim + err;
    const dx = Math.cos(ang), dz = Math.sin(ang);
    const wallD = rayWallDistance(map, bx, bz, dx, dz, BOT_SHOT_RANGE);
    // perpendicular miss distance at the player's depth
    const along = (px - bx) * dx + (pz - bz) * dz;
    const perp = Math.abs((px - bx) * dz - (pz - bz) * dx);
    const hit = along > 0 && perp < PLAYER_HIT_RADIUS && wallD >= along - PLAYER_HIT_RADIUS;
    let toX: number, toZ: number;
    if (hit) {
      toX = px; toZ = pz;
    } else {
      const len = Math.min(wallD, Math.max(along, 0) + 1.5, BOT_SHOT_RANGE);
      toX = bx + dx * len; toZ = bz + dz * len;
    }
    if (hit) {
      let dmg = BOT_SHOT_DAMAGE_MIN + Math.floor(random() * (BOT_SHOT_DAMAGE_MAX - BOT_SHOT_DAMAGE_MIN + 1));
      if (opts.driving) dmg = Math.max(1, Math.round(dmg * ROVER_ARMOR));
      damagePlayer(player, dmg, now);
    }
    shots.push({ label: b.label, fromX: bx, fromZ: bz, toX, toZ, hitPlayer: hit, until: now + BOT_SHOT_FX_MS });
  }
  return shots;
}

export function damagePlayer(player: PlayerCombat, dmg: number, now: number): void {
  if (isPlayerDown(player, now) || dmg <= 0) return;
  player.hp = Math.max(0, player.hp - dmg);
  player.lastHitAt = now;
  if (player.hp === 0) player.downUntil = now + PLAYER_RESPAWN_MS;
}

/**
 * Regen and respawn. dt in seconds. Returns "respawned" when the KO timer ends
 * (caller moves the player back to spawn), otherwise null.
 */
export function tickPlayerCombat(player: PlayerCombat, now: number, dt: number): "respawned" | null {
  if (player.downUntil > 0 && player.downUntil <= now) {
    player.downUntil = 0;
    player.hp = PLAYER_MAX_HP;
    player.lastHitAt = now;
    player.respawns++;
    return "respawned";
  }
  if (player.downUntil > now) return null;
  if (player.hp < PLAYER_MAX_HP && now - player.lastHitAt >= PLAYER_REGEN_DELAY_MS) {
    player.hp = Math.min(PLAYER_MAX_HP, player.hp + PLAYER_REGEN_PER_SEC * dt);
  }
  return null;
}
