// Input mapping for the canyon hub: keyboard, Gamepad API, and the on-screen touch joystick
// all collapse into one move vector in -1..1 plus actions.
import { clampLength, type Vec2 } from "./movement";

export type Actions = { interact: boolean; run: boolean; cancel: boolean };

export const MOVE_KEYS: Record<string, Vec2> = {
  KeyW: { x: 0, z: 1 },
  ArrowUp: { x: 0, z: 1 },
  KeyS: { x: 0, z: -1 },
  ArrowDown: { x: 0, z: -1 },
  KeyA: { x: -1, z: 0 },
  ArrowLeft: { x: -1, z: 0 },
  KeyD: { x: 1, z: 0 },
  ArrowRight: { x: 1, z: 0 },
};

export const INTERACT_KEYS = new Set(["KeyE", "Enter"]);
export const CANCEL_KEYS = new Set(["Escape"]);
export const RUN_KEYS = new Set(["ShiftLeft", "ShiftRight"]);

export type MoveKeys = { move?: string; moveBack?: string; moveLeft?: string; moveRight?: string };

export function keyboardVector(pressed: ReadonlySet<string>, forwardKey: string | MoveKeys = "KeyW"): Vec2 {
  const mk: MoveKeys = typeof forwardKey === "string" ? { move: forwardKey } : forwardKey;
  const forwardKeyResolved = mk.move ?? "KeyW";
  let x = 0;
  let z = 0;
  for (const code of pressed) {
    let v: Vec2 | undefined;
    if (code === forwardKeyResolved) v = MOVE_KEYS.KeyW;
    else if (mk.moveBack && code === mk.moveBack) v = MOVE_KEYS.KeyS;
    else if (mk.moveLeft && code === mk.moveLeft) v = MOVE_KEYS.KeyA;
    else if (mk.moveRight && code === mk.moveRight) v = MOVE_KEYS.KeyD;
    else if (code.startsWith("Arrow")) v = MOVE_KEYS[code];
    else if (!mk.moveBack && !mk.moveLeft && !mk.moveRight) v = MOVE_KEYS[code];
    if (v) {
      x += v.x;
      z += v.z;
    }
  }
  return clampLength({ x, z }, 1);
}

export function anyPressed(pressed: ReadonlySet<string>, keys: ReadonlySet<string>): boolean {
  for (const k of keys) if (pressed.has(k)) return true;
  return false;
}

export const GAMEPAD_DEADZONE = 0.18;

export function applyDeadzone(x: number, z: number, deadzone = GAMEPAD_DEADZONE): Vec2 {
  const len = Math.hypot(x, z);
  if (len < deadzone) return { x: 0, z: 0 };
  const scaled = Math.min(1, (len - deadzone) / (1 - deadzone));
  return { x: (x / len) * scaled, z: (z / len) * scaled };
}

export type GamepadLike = { axes: readonly number[]; buttons: readonly { pressed: boolean; value?: number }[] };

/** Smooth radial deadzone rescaling for an analog stick. */
export function radialStick(x: number, y: number, deadzone = GAMEPAD_DEADZONE): Vec2 {
  const len = Math.min(1, Math.hypot(x, y));
  if (len <= deadzone || len === 0) return { x: 0, z: 0 };
  const t = Math.min(1, (len - deadzone) / (1 - deadzone));
  const scaled = t * t * (3 - 2 * t);
  return { x: (x / Math.hypot(x, y)) * scaled, z: (y / Math.hypot(x, y)) * scaled };
}

export function gamepadLook(pad: GamepadLike | null | undefined, dt: number): Vec2 {
  if (!pad) return { x: 0, z: 0 };
  const stick = radialStick(pad.axes[2] ?? 0, pad.axes[3] ?? 0);
  if (dt <= 0 || (stick.x === 0 && stick.z === 0)) return { x: 0, z: 0 };
  return { x: stick.x * 2.4 * dt, z: stick.z * 1.8 * dt };
}

export function pressedEdge(pressed: boolean, previous: boolean): boolean {
  return pressed && !previous;
}

export function firstGamepad(pads: ArrayLike<GamepadLike | null> | null | undefined): GamepadLike | null {
  if (!pads) return null;
  for (let i = 0; i < pads.length; i++) if (pads[i]) return pads[i];
  return null;
}

export function gamepadFire(pad: GamepadLike | null | undefined): boolean {
  return Boolean(pad?.buttons[7]?.pressed || (pad?.buttons[7]?.value ?? 0) > 0.5 || pad?.buttons[5]?.pressed);
}

/** Left stick or d-pad moves; button 0 (A / Cross) interacts; button 1 (B / Circle) cancels. */
export function gamepadVector(pad: GamepadLike | null | undefined): { move: Vec2; actions: Actions } {
  if (!pad) return { move: { x: 0, z: 0 }, actions: { interact: false, run: false, cancel: false } };
  const stick = radialStick(pad.axes[0] ?? 0, pad.axes[1] ?? 0);
  let move = { x: stick.x, z: -stick.z };
  if (move.x === 0 && move.z === 0) {
    const b = pad.buttons;
    const dx = (b[15]?.pressed ? 1 : 0) - (b[14]?.pressed ? 1 : 0);
    const dz = (b[12]?.pressed ? 1 : 0) - (b[13]?.pressed ? 1 : 0);
    move = clampLength({ x: dx, z: dz }, 1);
  }
  return {
    move,
    actions: {
      interact: Boolean(pad.buttons[0]?.pressed),
      run: Boolean(pad.buttons[10]?.pressed || pad.buttons[6]?.pressed),
      cancel: Boolean(pad.buttons[1]?.pressed),
    },
  };
}

/** Touch joystick: offset of the finger from the stick center, in pixels. */
export function joystickVector(dx: number, dy: number, radius: number): Vec2 {
  if (radius <= 0) return { x: 0, z: 0 };
  // Screen coordinates increase downward; up must be positive forward input.
  const v = clampLength({ x: dx / radius, z: -dy / radius }, 1);
  return { x: v.x || 0, z: v.z || 0 };
}

/** Visual knob offset in CSS pixels for the on-screen stick. joystickVector().z is forward (screen UP),
 * but CSS y grows downward, so the vertical offset is negated; movement input itself is unchanged. */
export function joystickKnobOffset(v: Vec2, radius: number): { x: number; y: number } {
  return { x: (v.x || 0) * radius * 0.6, y: -(v.z || 0) * radius * 0.6 };
}

/** Combine sources: the one with the largest magnitude wins (no double-speed stacking). */
export function combineMove(...vectors: Vec2[]): Vec2 {
  let best = { x: 0, z: 0 };
  for (const v of vectors) if (Math.hypot(v.x, v.z) > Math.hypot(best.x, best.z)) best = v;
  return clampLength(best, 1);
}
