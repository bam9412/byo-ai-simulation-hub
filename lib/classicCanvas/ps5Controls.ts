// PS5 browser (DualSense) keycode controls for the 2D Classic / Doom canvas board.
// Drafted by Sol (qwen2.5-coder:14b), then hardened: exact ps5=1 override parsing,
// keyup-missing safety release that refreshes on every repeat.
// Everything here is only used when isPlayStationBrowser() is true, so desktop
// keyboards (F5 = 116) and the local machine's Gamepad handling are untouched.

export const PS5_KEYS = {
  L1: 116,
  R1: 117,
  L2: 118,
  R2: 119,
  LEFT: 37,
  UP: 38,
  RIGHT: 39,
  DOWN: 40,
} as const;

export type Ps5Action =
  | "walkForward" | "walkBack" | "turnLeft" | "turnRight" | "strafeLeft" | "strafeRight" | "toggleMode" | "fire"
  | "panLeft" | "panUp" | "panRight" | "panDown" | "prevBot" | "nextBot" | "interact";

/** True for the PlayStation browser UA, or with the ?ps5=1 testing override. */
export function isPlayStationBrowser(ua: string | null | undefined, search?: string | null): boolean {
  if (ua && /PlayStation/i.test(ua)) return true;
  if (search) {
    try {
      const q = search.startsWith("?") ? search.slice(1) : search;
      if (new URLSearchParams(q).get("ps5") === "1") return true;
    } catch {
      /* ignore */
    }
  }
  return false;
}

export function ps5KeyCode(e: { keyCode?: number; which?: number }): number {
  return e.keyCode || e.which || 0;
}

export function isPs5ControlCode(code: number): boolean {
  return (code >= PS5_KEYS.LEFT && code <= PS5_KEYS.DOWN) || (code >= PS5_KEYS.L1 && code <= PS5_KEYS.R2);
}

export function ps5Action(code: number, mode: "map" | "doom"): Ps5Action | null {
  if (mode === "doom") {
    switch (code) {
      case PS5_KEYS.UP: return "walkForward";
      case PS5_KEYS.DOWN: return "walkBack";
      case PS5_KEYS.LEFT: return "turnLeft";
      case PS5_KEYS.RIGHT: return "turnRight";
      case PS5_KEYS.L1: return "strafeLeft";
      case PS5_KEYS.R1: return "strafeRight";
      case PS5_KEYS.L2: return "toggleMode";
      case PS5_KEYS.R2: return "fire";
      default: return null;
    }
  }
  switch (code) {
    case PS5_KEYS.LEFT: return "panLeft";
    case PS5_KEYS.UP: return "panUp";
    case PS5_KEYS.RIGHT: return "panRight";
    case PS5_KEYS.DOWN: return "panDown";
    case PS5_KEYS.L1: return "prevBot";
    case PS5_KEYS.R1: return "nextBot";
    case PS5_KEYS.L2: return "toggleMode";
    case PS5_KEYS.R2: return "fire"; // top-down weapons: R2 shoots (Talk button / Enter / E still talk)
    default: return null;
  }
}

export function ps5HintText(mode: "map" | "doom", driving = false): string {
  if (driving) return mode === "doom"
    ? "Rover · D-Pad Drive/Turn · L2 Top-Down · R2 Horn"
    : "Rover · D-Pad Drive · L1/R1 Bot · L2 Doom · R2 Horn";
  return mode === "doom"
    ? "D-Pad Move/Turn · L1/R1 Strafe · L2 Top-Down · R2 Shoot"
    : "D-Pad Move · L1/R1 Bot · L2 Doom · R2 Shoot";
}

/**
 * Held-key tracking for continuous movement.
 * - Normal: keydown holds, keyup releases.
 * - Repeats: every keydown/repeat refreshes lastSeen. Once a key has produced repeats,
 *   silence longer than releaseMs counts as a release (covers a missing keyup).
 * - No repeats and no keyup: stays held until keyup or blur/clear (cannot tell apart).
 */
export class Ps5HoldTracker {
  private held = new Map<number, { lastSeen: number; repeatsSeen: boolean }>();
  private releaseMs: number;

  constructor(releaseMs = 420) {
    this.releaseMs = releaseMs;
  }

  keyDown(code: number, repeat: boolean, now: number): void {
    const entry = this.held.get(code);
    if (!entry) {
      this.held.set(code, { lastSeen: now, repeatsSeen: repeat });
      return;
    }
    entry.lastSeen = now;
    if (repeat) entry.repeatsSeen = true;
  }

  keyUp(code: number): void {
    this.held.delete(code);
  }

  isHeld(code: number, now: number): boolean {
    const entry = this.held.get(code);
    if (!entry) return false;
    if (entry.repeatsSeen && now - entry.lastSeen > this.releaseMs) {
      this.held.delete(code);
      return false;
    }
    return true;
  }

  clear(): void {
    this.held.clear();
  }
}
