/**
 * 3D hub render budget: background auto-pause + Eco mode.
 *
 * - Hidden tab/window (document.hidden): no GPU renders at all (0 FPS).
 * - Visible but unfocused (window behind another app): render ~2 FPS.
 * - Focused, Standard: full frame rate, pixel ratio capped at 1.5.
 * - Focused, Eco: ~30 FPS, pixel ratio capped at 1, smaller shadow map, shadows refreshed every other frame.
 * Simulation (movement, bots, remote players, HUD) keeps running in every state; only renderer.render is skipped.
 */

export const ECO_STORAGE_KEY = "canyonHub.ecoMode.v1";
export const STANDARD_PIXEL_RATIO_CAP = 1.5;
export const ECO_PIXEL_RATIO_CAP = 1;
export const ECO_FPS = 30;
export const UNFOCUSED_FPS = 2;
/** Background simulation tick while the tab is hidden (RAF does not fire then). */
export const HIDDEN_SIM_INTERVAL_MS = 50;
/** Longest wall-clock gap the simulation will catch up after a throttled/background pause. */
export const MAX_CATCH_UP_MS = 10_000;

export type RenderState = "hidden" | "unfocused" | "active";

export function renderState(hidden: boolean, focused: boolean): RenderState {
  if (hidden) return "hidden";
  return focused ? "active" : "unfocused";
}

/** Pixel ratio to hand to renderer.setPixelRatio. */
export function pixelRatioFor(devicePixelRatio: number | undefined, eco: boolean): number {
  const dpr = devicePixelRatio && devicePixelRatio > 0 ? devicePixelRatio : 1;
  return Math.min(dpr, eco ? ECO_PIXEL_RATIO_CAP : STANDARD_PIXEL_RATIO_CAP);
}

/** Minimum ms between GPU renders for a state. 0 = every animation frame, Infinity = never. */
export function minRenderIntervalMs(state: RenderState, eco: boolean): number {
  if (state === "hidden") return Infinity;
  if (state === "unfocused") return 1000 / UNFOCUSED_FPS;
  return eco ? 1000 / ECO_FPS : 0;
}

/** Whether renderer.render should run now. force = immediate redraw after focus/visibility/pointer/Eco change. */
export function shouldRender(state: RenderState, eco: boolean, now: number, lastRenderAt: number, force = false): boolean {
  if (state === "hidden") return false;
  if (force) return true;
  const interval = minRenderIntervalMs(state, eco);
  if (interval <= 0) return true;
  // Small tolerance so a 30 FPS cap on a 60 Hz display doesn't slip to 20 FPS from jitter.
  return now - lastRenderAt >= interval - 1.5;
}

export function shadowMapSizeFor(phone: boolean, eco: boolean): number {
  if (eco) return phone ? 512 : 1024;
  return phone ? 1024 : 2048;
}

/** Eco refreshes the shadow map every other rendered frame. */
export function shouldUpdateShadows(eco: boolean, renderedFrameIndex: number): boolean {
  return !eco || renderedFrameIndex % 2 === 0;
}

export function parseEcoSetting(raw: string | null | undefined): boolean {
  return raw === "1" || raw === "true" || raw === "on";
}

export function serializeEcoSetting(eco: boolean): string {
  return eco ? "1" : "0";
}

type StorageLike = { getItem(key: string): string | null; setItem(key: string, value: string): void };

export function loadEcoSetting(storage: StorageLike | null | undefined): boolean {
  try { return parseEcoSetting(storage?.getItem(ECO_STORAGE_KEY)); } catch { return false; }
}

export function saveEcoSetting(storage: StorageLike | null | undefined, eco: boolean): void {
  try { storage?.setItem(ECO_STORAGE_KEY, serializeEcoSetting(eco)); } catch { /* private mode etc. */ }
}

/**
 * Split a simulation gap into steps no larger than maxStepMs (the frame loop clamps dt to 50 ms,
 * so a single long step would lose time). Drops anything older than MAX_CATCH_UP_MS.
 */
export function catchUpSteps(gapMs: number, maxStepMs = 50, maxCatchUpMs = MAX_CATCH_UP_MS): number[] {
  if (!(gapMs > maxStepMs)) return [];
  let remaining = Math.min(gapMs, maxCatchUpMs);
  const steps: number[] = [];
  while (remaining > maxStepMs) { steps.push(maxStepMs); remaining -= maxStepMs; }
  return steps;
}
