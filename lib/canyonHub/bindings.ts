export type Action = "move" | "moveBack" | "moveLeft" | "moveRight" | "look" | "shoot" | "aim" | "jump" | "interact" | "grenade" | "grenadeType" | "nextWeapon" | "holster" | "weapon1" | "weapon2" | "weapon3" | "weapon4" | "camera" | "cancel" | "sprint";
export type Bindings = Record<Action, string>;
export type ButtonBindings = Record<Action, number>;
export type InputBindings = { keyboard: Bindings; gamepad: ButtonBindings; mouse: ButtonBindings };
export const ACTIONS: Action[] = ["move", "moveBack", "moveLeft", "moveRight", "look", "shoot", "aim", "jump", "interact", "grenade", "grenadeType", "nextWeapon", "holster", "weapon1", "weapon2", "weapon3", "weapon4", "camera", "cancel", "sprint"];
export const ACTION_LABELS: Record<Action, string> = {
  move: "Move forward", moveBack: "Move back", moveLeft: "Move left", moveRight: "Move right",
  look: "Look", shoot: "Fire / shoot", aim: "Aim / zoom", jump: "Jump",
  interact: "Interact / enter / exit vehicle", grenade: "Throw grenade", grenadeType: "Switch grenade type",
  nextWeapon: "Next weapon", holster: "Holster / equip weapon",
  weapon1: "Weapon 1 (AR)", weapon2: "Weapon 2 (Pistol)", weapon3: "Weapon 3 (Sniper)", weapon4: "Weapon 4 (Rocket)",
  camera: "1st / 3rd person view", cancel: "Cancel / close menus", sprint: "Sprint / Ghost boost",
};
/** Actions that are edge-triggered or menu keys: sharing an input with these breaks movement or aiming outright. */
export const CRITICAL_ACTIONS: ReadonlySet<Action> = new Set<Action>(["move", "moveBack", "moveLeft", "moveRight", "look", "aim", "jump", "interact", "grenade", "grenadeType", "nextWeapon", "holster", "weapon1", "weapon2", "weapon3", "weapon4", "camera", "cancel"]);
export const DEFAULT_BINDINGS: Bindings = { jump: "Space", move: "KeyW", moveBack: "KeyS", moveLeft: "KeyA", moveRight: "KeyD", look: "MouseDrag", shoot: "Mouse0", aim: "KeyZ", interact: "KeyE", grenade: "KeyG", grenadeType: "KeyF", nextWeapon: "KeyQ", holster: "KeyH", weapon1: "Digit1", weapon2: "Digit2", weapon3: "Digit3", weapon4: "Digit4", camera: "KeyV", cancel: "Escape", sprint: "ShiftLeft" };
export const DEFAULT_GAMEPAD: ButtonBindings = { move: -1, moveBack: -1, moveLeft: -1, moveRight: -1, look: -1, jump: 0, shoot: 7, aim: 6, interact: 4, grenade: 4, grenadeType: 5, nextWeapon: 3, holster: -1, weapon1: -1, weapon2: -1, weapon3: -1, weapon4: -1, camera: 11, cancel: 1, sprint: 10 };
export const DEFAULT_MOUSE: ButtonBindings = { move: -1, moveBack: -1, moveLeft: -1, moveRight: -1, look: -2, shoot: 0, aim: 2, jump: -1, interact: 2, grenade: -1, grenadeType: -1, nextWeapon: -1, holster: -1, weapon1: -1, weapon2: -1, weapon3: -1, weapon4: -1, camera: 1, cancel: -1, sprint: -1 };
/** Legacy default: POV used to be Triangle (3), which is also weapon cycle. Saved copies of that default migrate to R3 (11). */
const LEGACY_GAMEPAD_CAMERA_BUTTON = 3;
/** v3: older saved controls (v2) are ignored so a broken Move/Aim binding reverts to defaults on reload. */
export const BINDING_KEY = "canyonHub.bindings.v3";
export const LEGACY_BINDING_KEYS = ["canyonHub.bindings.v2", "canyonHub.bindings.v1"];

export function defaultInputBindings(): InputBindings {
  return { keyboard: { ...DEFAULT_BINDINGS }, gamepad: { ...DEFAULT_GAMEPAD }, mouse: { ...DEFAULT_MOUSE } };
}

export function loadBindings(raw: string | null): Bindings {
  return loadInputBindings(raw).keyboard;
}

function pickStrings(saved: unknown, defaults: Bindings): Bindings {
  const out = { ...defaults };
  if (!saved || typeof saved !== "object") return out;
  for (const k of ACTIONS) { const v = (saved as Record<string, unknown>)[k]; if (typeof v === "string" && v) out[k] = v; }
  return out;
}
function pickNumbers(saved: unknown, defaults: ButtonBindings): ButtonBindings {
  const out = { ...defaults };
  if (!saved || typeof saved !== "object") return out;
  for (const k of ACTIONS) { const v = (saved as Record<string, unknown>)[k]; if (typeof v === "number" && Number.isFinite(v)) out[k] = v; }
  return out;
}

/** True when two actions share one input and at least one of them is critical (and the pair isn't a default shared pair). */
export function findConflict<T extends string | number>(map: Record<Action, T>, defaults: Record<Action, T>, unassigned: (v: T) => boolean): [Action, Action] | null {
  for (let i = 0; i < ACTIONS.length; i++) for (let j = i + 1; j < ACTIONS.length; j++) {
    const a = ACTIONS[i], b = ACTIONS[j];
    if (unassigned(map[a]) || map[a] !== map[b]) continue;
    if (!CRITICAL_ACTIONS.has(a) && !CRITICAL_ACTIONS.has(b)) continue;
    if (defaults[a] === defaults[b]) continue;
    return [a, b];
  }
  return null;
}
const keyUnassigned = (v: string) => !v || v === "MouseDrag" || v === "Mouse0";
const buttonUnassigned = (v: number) => v < 0;

export type LoadResult = { bindings: InputBindings; reset: boolean };
/** Loads saved v3 controls; any device map with a critical conflict (e.g. Move = Aim) is reverted to defaults. */
export function loadInputBindingsSafe(raw: string | null): LoadResult {
  const out = defaultInputBindings();
  if (!raw) return { bindings: out, reset: false };
  let reset = false;
  try {
    const v = JSON.parse(raw) as Partial<Record<keyof InputBindings, unknown>>;
    const flat = v && typeof v === "object" && !("keyboard" in v) && !("gamepad" in v) && !("mouse" in v);
    out.keyboard = pickStrings(flat ? v : v?.keyboard, DEFAULT_BINDINGS);
    out.gamepad = migrateGamepad(pickNumbers(v?.gamepad, DEFAULT_GAMEPAD));
    out.mouse = pickNumbers(v?.mouse, DEFAULT_MOUSE);
  } catch { return { bindings: defaultInputBindings(), reset: false }; }
  if (findConflict(out.keyboard, DEFAULT_BINDINGS, keyUnassigned)) { out.keyboard = { ...DEFAULT_BINDINGS }; reset = true; }
  if (findConflict(out.gamepad, DEFAULT_GAMEPAD, buttonUnassigned)) { out.gamepad = { ...DEFAULT_GAMEPAD }; reset = true; }
  if (findConflict(out.mouse, DEFAULT_MOUSE, buttonUnassigned)) { out.mouse = { ...DEFAULT_MOUSE }; reset = true; }
  return { bindings: out, reset };
}
export function loadInputBindings(raw: string | null): InputBindings {
  return loadInputBindingsSafe(raw).bindings;
}

export type RebindResult<T> = { bindings: Record<Action, T>; swapped: Action | null };
/** Rebinds an action; if another action already uses that input the two swap, so no two actions silently collide. */
function swapRebind<T>(current: Record<Action, T>, action: Action, value: T, unassigned: (v: T) => boolean): RebindResult<T> {
  const other = unassigned(value) ? undefined : ACTIONS.find(k => k !== action && current[k] === value);
  const next = { ...current, [action]: value };
  if (other) next[other] = current[action];
  return { bindings: next, swapped: other ?? null };
}
export function rebind(current: Bindings, action: Action, code: string): RebindResult<string> & { conflict: Action | null } {
  const r = swapRebind(current, action, code, keyUnassigned);
  return { ...r, bindings: r.bindings as Bindings, conflict: null };
}
export function rebindButton(current: ButtonBindings, action: Action, button: number): RebindResult<number> & { conflict: Action | null } {
  const r = swapRebind(current, action, button, buttonUnassigned);
  return { ...r, conflict: null };
}

function migrateGamepad(gamepad: ButtonBindings): ButtonBindings {
  // Triangle is reserved for weapon cycling; a saved POV binding on Triangle moves to R3 unless R3 is taken.
  if (gamepad.camera === LEGACY_GAMEPAD_CAMERA_BUTTON) {
    const r3Taken = ACTIONS.some(k => k !== "camera" && gamepad[k] === DEFAULT_GAMEPAD.camera);
    if (!r3Taken) return { ...gamepad, camera: DEFAULT_GAMEPAD.camera };
  }
  return gamepad;
}

const KEY_NAMES: Record<string, string> = { Space: "Space", Escape: "Esc", ShiftLeft: "Left Shift", ShiftRight: "Right Shift", ControlLeft: "Left Ctrl", ControlRight: "Right Ctrl", MouseDrag: "Drag", Mouse0: "Mouse 1", ArrowUp: "↑", ArrowDown: "↓", ArrowLeft: "←", ArrowRight: "→" };
export function keyLabel(code: string | undefined): string {
  if (!code) return "—";
  if (KEY_NAMES[code]) return KEY_NAMES[code];
  if (code.startsWith("Key")) return code.slice(3);
  if (code.startsWith("Digit")) return code.slice(5);
  return code;
}
const PAD_NAMES = ["Cross / A", "Circle / B", "Square / X", "Triangle / Y", "L1 / LB", "R1 / RB", "L2 / LT", "R2 / RT", "Share / Back", "Options / Start", "L3", "R3", "D-pad ↑", "D-pad ↓", "D-pad ←", "D-pad →", "PS / Guide"];
export function padLabel(button: number | undefined): string {
  if (button === undefined || button < 0) return "—";
  return PAD_NAMES[button] ?? `Button ${button + 1}`;
}
const MOUSE_NAMES = ["Left click", "Middle click", "Right click"];
export function mouseLabel(button: number | undefined): string {
  if (button === undefined) return "—";
  if (button === -2) return "Drag";
  if (button < 0) return "—";
  return MOUSE_NAMES[button] ?? `Mouse ${button + 1}`;
}
