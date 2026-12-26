// Shared mobile HUD layout helpers for every Outpost Hub board (3D Canyon/Orbital hub,
// the canyon app chrome, and the 2D Classic / Doom board).
//
// Positions are stored as ROOT-relative pixels (relative to the board root the HUD lives in),
// never as raw CSS left/top, because several HUD items sit inside positioned groups
// (e.g. .hub-top-right) whose padding edge is not the root. Applying a root-relative value as
// CSS left/top inside such a group shifted items by the group's offset and pushed them off
// screen, which looked like the item "deleted itself" while arranging.
//
// Layouts are saved separately per display mode (installed app "standalone" vs regular
// "browser") and per orientation, so tuning the HUD in the phone browser never changes the
// installed app's HUD and vice versa.

export type HudDisplayMode = "browser" | "standalone";
export type HudOrientation = "portrait" | "landscape";
export type HudPoint = { x: number; y: number };
export type HudRect = { left: number; top: number; width: number; height: number };
export type HudLayout = Record<string, HudPoint>;

export const HUD_DRAG_CLASS = "hud-dragged";
export const HUD_EDIT_CLASS = "hud-layout-edit";

type StorageLike = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export function detectDisplayMode(win: { matchMedia?: (q: string) => { matches: boolean }; navigator?: unknown } | null | undefined): HudDisplayMode {
  if (!win) return "browser";
  try { if (win.navigator && (win.navigator as { standalone?: boolean }).standalone === true) return "standalone"; } catch {}
  for (const mode of ["standalone", "fullscreen", "minimal-ui", "window-controls-overlay"]) {
    try { if (win.matchMedia && win.matchMedia(`(display-mode: ${mode})`).matches) return "standalone"; } catch {}
  }
  return "browser";
}

export function orientationOf(width: number, height: number): HudOrientation {
  return width > height ? "landscape" : "portrait";
}

/** Live visible viewport (visualViewport when available, so mobile browser bars are respected). */
export function visibleViewport(win: { innerWidth: number; innerHeight: number; visualViewport?: { width: number; height: number } | null }): { width: number; height: number } {
  const vv = win.visualViewport;
  const width = vv && Number.isFinite(vv.width) && vv.width > 0 ? Math.min(win.innerWidth || vv.width, vv.width) : win.innerWidth;
  const height = vv && Number.isFinite(vv.height) && vv.height > 0 ? Math.min(win.innerHeight || vv.height, vv.height) : win.innerHeight;
  return { width: Math.max(1, Math.round(width)), height: Math.max(1, Math.round(height)) };
}

export function hudLayoutKey(base: string, mode: HudDisplayMode, orientation: HudOrientation): string {
  return `${base}.${mode}.${orientation}`;
}

export function clampHudPosition(x: number, y: number, itemW: number, itemH: number, boundsW: number, boundsH: number, margin = 0): HudPoint {
  const w = Number.isFinite(itemW) ? Math.max(0, itemW) : 0;
  const h = Number.isFinite(itemH) ? Math.max(0, itemH) : 0;
  const maxX = Math.max(margin, boundsW - w - margin);
  const maxY = Math.max(margin, boundsH - h - margin);
  const cx = Number.isFinite(x) ? Math.min(Math.max(margin, x), maxX) : margin;
  const cy = Number.isFinite(y) ? Math.min(Math.max(margin, y), maxY) : margin;
  return { x: Math.round(cx), y: Math.round(cy) };
}

/** Parse a stored layout, dropping anything that is not a finite {x, y}. */
export function parseHudLayout(raw: string | null | undefined): { items: HudLayout; vp: { w: number; h: number } | null } {
  const items: HudLayout = {};
  let vp: { w: number; h: number } | null = null;
  if (!raw) return { items, vp };
  let parsed: unknown;
  try { parsed = JSON.parse(raw); } catch { return { items, vp }; }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return { items, vp };
  for (const [id, value] of Object.entries(parsed as Record<string, unknown>)) {
    if (!value || typeof value !== "object") continue;
    const v = value as Record<string, unknown>;
    if (id === "__vp") {
      if (typeof v.w === "number" && typeof v.h === "number" && Number.isFinite(v.w) && Number.isFinite(v.h)) vp = { w: v.w, h: v.h };
      continue;
    }
    if (id.startsWith("__")) continue;
    const x = typeof v.x === "number" ? v.x : typeof v.x === "string" ? parseFloat(v.x) : NaN;
    const y = typeof v.y === "number" ? v.y : typeof v.y === "string" ? parseFloat(v.y) : NaN;
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    items[id] = { x, y };
  }
  return { items, vp };
}

/**
 * Load the layout for this display mode + orientation. Falls back to (and migrates) the legacy
 * shared key when it was saved for a compatible viewport, so existing arrangements survive.
 * Legacy entries saved in a different viewport/orientation are left alone (not deleted).
 */
export function loadHudLayout(storage: StorageLike | null, base: string, legacyKey: string | null, mode: HudDisplayMode, orientation: HudOrientation, vp: { width: number; height: number }): HudLayout {
  if (!storage) return {};
  try {
    const own = storage.getItem(hudLayoutKey(base, mode, orientation));
    if (own != null) return parseHudLayout(own).items;
    if (!legacyKey) return {};
    const legacy = parseHudLayout(storage.getItem(legacyKey));
    if (!Object.keys(legacy.items).length) return {};
    if (legacy.vp) {
      if (orientationOf(legacy.vp.w, legacy.vp.h) !== orientation) return {};
      if (Math.abs(legacy.vp.w - vp.width) > 80) return {};
    } else if (orientation !== orientationOf(vp.width, vp.height)) return {};
    storage.setItem(hudLayoutKey(base, mode, orientation), JSON.stringify({ ...legacy.items, __vp: { w: vp.width, h: vp.height } }));
    return legacy.items;
  } catch { return {}; }
}

export function saveHudLayout(storage: StorageLike | null, base: string, mode: HudDisplayMode, orientation: HudOrientation, items: HudLayout, vp: { width: number; height: number }): void {
  if (!storage) return;
  try { storage.setItem(hudLayoutKey(base, mode, orientation), JSON.stringify({ ...items, __vp: { w: vp.width, h: vp.height } })); } catch {}
}

export function clearHudLayout(storage: StorageLike | null, base: string, legacyKey: string | null, mode: HudDisplayMode, orientation: HudOrientation): void {
  if (!storage) return;
  try { storage.removeItem(hudLayoutKey(base, mode, orientation)); if (legacyKey) storage.removeItem(legacyKey); } catch {}
}

/** Root-relative position -> CSS left/top relative to the element's own offset parent. */
export function rootToOffsetParent(rootRect: HudRect, parentRect: HudRect | null, parentClientLeft = 0, parentClientTop = 0, x: number, y: number): HudPoint {
  if (!parentRect) return { x, y };
  return { x: x + rootRect.left - parentRect.left - parentClientLeft, y: y + rootRect.top - parentRect.top - parentClientTop };
}

function offsetParentInfo(el: HTMLElement, root: HTMLElement) {
  const parent = el.offsetParent as HTMLElement | null;
  if (!parent || parent === root || !root.contains(parent)) {
    // offsetParent null (fixed) or outside root: fall back to root if it is positioned.
    if (parent && parent !== root && root.contains(parent)) return null;
    if (!parent) return null;
  }
  if (!parent) return null;
  return { rect: parent.getBoundingClientRect(), cl: parent.clientLeft, ct: parent.clientTop };
}

/** Place el so its top-left is at root-relative (x, y), regardless of which ancestor is its containing block. */
export function applyHudPosition(el: HTMLElement, root: HTMLElement, x: number, y: number): void {
  el.classList.add(HUD_DRAG_CLASS);
  const rootRect = root.getBoundingClientRect();
  // Measure the containing block after the element is absolutely positioned.
  const info = offsetParentInfo(el, root);
  const p = rootToOffsetParent(rootRect, info ? info.rect : null, info ? info.cl : 0, info ? info.ct : 0, x, y);
  el.style.setProperty("--hud-x", p.x + "px");
  el.style.setProperty("--hud-y", p.y + "px");
}

/**
 * Re-pin every overridden item to its saved ROOT-relative position. Pulling an item out of a
 * flex group (e.g. .hub-top-right) reflows that group, which moves the containing block of the
 * other already-moved items; without this they drift and can slide off screen.
 */
export function reanchorHudPositions(root: HTMLElement, selector: string, attr: string, saved: HudLayout): void {
  root.querySelectorAll<HTMLElement>(selector).forEach((n) => {
    if (!n.classList.contains(HUD_DRAG_CLASS)) return;
    const id = n.getAttribute(attr);
    const p = id ? saved[id] : undefined;
    if (!p) return;
    const cur = hudRootPosition(n, root);
    if (Math.abs(cur.x - p.x) > 0.5 || Math.abs(cur.y - p.y) > 0.5) applyHudPosition(n, root, p.x, p.y);
  });
}

/** Current root-relative position of an element. */
export function hudRootPosition(el: HTMLElement, root: HTMLElement): HudPoint {
  const r = el.getBoundingClientRect(), b = root.getBoundingClientRect();
  return { x: r.left - b.left - root.clientLeft, y: r.top - b.top - root.clientTop };
}

export function clearHudPositions(root: HTMLElement | null | undefined, selector: string): void {
  root?.querySelectorAll<HTMLElement>(selector).forEach((n) => {
    n.classList.remove(HUD_DRAG_CLASS);
    n.style.removeProperty("--hud-x");
    n.style.removeProperty("--hud-y");
  });
}

/** Bounds of the root clipped to the live visible viewport. */
export function hudBounds(root: HTMLElement, win: Window): { width: number; height: number } {
  const b = root.getBoundingClientRect();
  const vp = visibleViewport(win);
  return { width: Math.max(1, Math.min(b.width || vp.width, vp.width - Math.max(0, b.left))), height: Math.max(1, Math.min(b.height || vp.height, vp.height - Math.max(0, b.top))) };
}

/**
 * Apply a saved layout to every matching element, clamping each item fully inside the visible
 * bounds. Corrupted / off-screen / NaN entries are pulled back on screen instead of vanishing.
 * Items that are not currently mounted keep their saved position for later.
 */
export function applyHudLayout(root: HTMLElement, selector: string, attr: string, saved: HudLayout, win: Window): HudLayout {
  const bounds = hudBounds(root, win);
  const out: HudLayout = { ...saved };
  for (const [id, p] of Object.entries(saved)) {
    const el = root.querySelector<HTMLElement>(`[${attr}="${CSS.escape(id)}"]`);
    if (!el) continue;
    const r = el.getBoundingClientRect();
    const c = clampHudPosition(p.x, p.y, r.width || el.offsetWidth, r.height || el.offsetHeight, bounds.width, bounds.height);
    applyHudPosition(el, root, c.x, c.y);
    out[id] = c;
  }
  return out;
}

/** Collect root-relative positions of all currently overridden items (merged over previous saves). */
export function collectHudPositions(root: HTMLElement, selector: string, attr: string, previous: HudLayout, win: Window): HudLayout {
  const bounds = hudBounds(root, win);
  const out: HudLayout = { ...previous };
  root.querySelectorAll<HTMLElement>(selector).forEach((n) => {
    if (!n.classList.contains(HUD_DRAG_CLASS)) return;
    const id = n.getAttribute(attr);
    if (!id) return;
    const p = hudRootPosition(n, root);
    const r = n.getBoundingClientRect();
    out[id] = clampHudPosition(p.x, p.y, r.width, r.height, bounds.width, bounds.height);
  });
  return out;
}

/** Scale factor for compact (regular mobile browser) viewports; 1 in the installed app or on large screens. */
export function compactHudScale(mode: HudDisplayMode, vp: { width: number; height: number }): number {
  if (mode !== "browser") return 1;
  const shortSide = Math.min(vp.width, vp.height);
  if (shortSide > 900) return 1;
  return vp.width > vp.height ? 0.92 : 0.9;
}


/** Record one item's current root-relative (clamped) position into the saved layout. */
export function recordHudPosition(root: HTMLElement, el: HTMLElement, id: string, saved: HudLayout, win: Window): HudLayout {
  const bounds = hudBounds(root, win);
  const p = hudRootPosition(el, root);
  const r = el.getBoundingClientRect();
  return { ...saved, [id]: clampHudPosition(p.x, p.y, r.width, r.height, bounds.width, bounds.height) };
}
