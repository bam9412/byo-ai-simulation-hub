/**
 * Shared client-side combat health & respawn helpers for the 2D Classic board
 * and the 3D Canyon Hub. Pure TypeScript with no DOM or Three.js dependencies.
 */

export const MAX_HP = 100;
export const BOT_HIT_DAMAGE = 25;
export const PLAYER_HIT_DAMAGE = 15;
export const RESPAWN_MS = 3500;
export const HIT_FLASH_MS = 160;
export const DAMAGE_FLASH_MS = 260;
export const SPAWN_PROTECT_MS = 1000;

export type HealthState = {
  hp: number;
  maxHp: number;
  knockedDown: boolean;
  respawnAt: number;
  hitFlashUntil: number;
};

export function createHealthState(maxHp: number = MAX_HP): HealthState {
  const safeMax = Math.max(1, Math.round(maxHp));
  return {
    hp: safeMax,
    maxHp: safeMax,
    knockedDown: false,
    respawnAt: 0,
    hitFlashUntil: 0,
  };
}

export function applyDamage(
  state: HealthState,
  damage: number,
  nowMs: number,
  options: { respawnMs?: number; flashMs?: number } = {},
): { state: HealthState; applied: number; downed: boolean } {
  if (state.knockedDown || !Number.isFinite(damage) || damage <= 0) {
    return { state, applied: 0, downed: false };
  }
  const respawnMs = options.respawnMs ?? RESPAWN_MS;
  const flashMs = options.flashMs ?? HIT_FLASH_MS;
  const nextHp = Math.max(0, Math.min(state.maxHp, state.hp - damage));
  const applied = state.hp - nextHp;
  const downed = nextHp === 0;
  return {
    state: {
      hp: nextHp,
      maxHp: state.maxHp,
      knockedDown: downed,
      respawnAt: downed ? nowMs + Math.max(0, respawnMs) : 0,
      hitFlashUntil: nowMs + Math.max(0, flashMs),
    },
    applied,
    downed,
  };
}

export function isHitFlashing(state: HealthState, nowMs: number): boolean {
  return nowMs < state.hitFlashUntil;
}

export function shouldRespawn(state: HealthState, nowMs: number): boolean {
  return state.knockedDown && nowMs >= state.respawnAt;
}

export function respawnHealth(state: HealthState): HealthState {
  return createHealthState(state.maxHp);
}

export function tickRespawn(
  state: HealthState,
  nowMs: number,
): { state: HealthState; respawned: boolean } {
  if (!shouldRespawn(state, nowMs)) {
    return { state, respawned: false };
  }
  return { state: respawnHealth(state), respawned: true };
}

export function remainingRespawnMs(state: HealthState, nowMs: number): number {
  if (!state.knockedDown) return 0;
  return Math.max(0, state.respawnAt - nowMs);
}

/** Whole seconds remaining rounded up (0 when alive or ready to respawn). */
export function remainingRespawnSeconds(state: HealthState, nowMs: number): number {
  const ms = remainingRespawnMs(state, nowMs);
  return ms <= 0 ? 0 : Math.ceil(ms / 1000);
}

export function hpFraction(state: Pick<HealthState, "hp" | "maxHp">): number {
  if (state.maxHp <= 0) return 0;
  return Math.max(0, Math.min(1, state.hp / state.maxHp));
}

export function hpBarColor(hp: number, maxHp: number = MAX_HP): string {
  const frac = hpFraction({ hp, maxHp });
  if (frac > 0.5) return "#4ade80";
  if (frac > 0.25) return "#facc15";
  return "#f87171";
}
