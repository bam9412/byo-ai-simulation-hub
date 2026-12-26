import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  detectDisplayMode, orientationOf, visibleViewport, hudLayoutKey, clampHudPosition,
  parseHudLayout, loadHudLayout, saveHudLayout, clearHudLayout, rootToOffsetParent, compactHudScale,
} from "./hudLayout";

function memStorage(init: Record<string, string> = {}) {
  const m = new Map(Object.entries(init));
  return {
    m,
    getItem: (k: string) => (m.has(k) ? m.get(k)! : null),
    setItem: (k: string, v: string) => { m.set(k, String(v)); },
    removeItem: (k: string) => { m.delete(k); },
  };
}

const win = (modes: string[], standalone?: boolean) => ({
  navigator: standalone === undefined ? {} : { standalone },
  matchMedia: (q: string) => ({ matches: modes.some((m) => q === `(display-mode: ${m})`) }),
});

test("display mode: regular browser tab is 'browser'", () => {
  assert.equal(detectDisplayMode(win(["browser"])), "browser");
  assert.equal(detectDisplayMode(win([])), "browser");
  assert.equal(detectDisplayMode(null), "browser");
  assert.equal(detectDisplayMode(undefined), "browser");
});

test("display mode: installed app (standalone / fullscreen / minimal-ui / iOS standalone) is 'standalone'", () => {
  assert.equal(detectDisplayMode(win(["standalone"])), "standalone");
  assert.equal(detectDisplayMode(win(["fullscreen"])), "standalone");
  assert.equal(detectDisplayMode(win(["minimal-ui"])), "standalone");
  assert.equal(detectDisplayMode(win(["window-controls-overlay"])), "standalone");
  assert.equal(detectDisplayMode(win([], true)), "standalone");
  assert.equal(detectDisplayMode(win(["browser"], false)), "browser");
});

test("display mode: throwing matchMedia falls back to browser instead of crashing", () => {
  assert.equal(detectDisplayMode({ matchMedia: () => { throw new Error("nope"); } }), "browser");
});

test("browser and installed app get separate layout keys per orientation", () => {
  const keys = new Set([
    hudLayoutKey("hub", "browser", "portrait"),
    hudLayoutKey("hub", "browser", "landscape"),
    hudLayoutKey("hub", "standalone", "portrait"),
    hudLayoutKey("hub", "standalone", "landscape"),
  ]);
  assert.equal(keys.size, 4);
  assert.equal(orientationOf(412, 860), "portrait");
  assert.equal(orientationOf(860, 412), "landscape");
});

test("saving in the browser never changes the installed app layout (and vice versa)", () => {
  const s = memStorage();
  saveHudLayout(s, "hub", "standalone", "portrait", { fire: { x: 300, y: 700 } }, { width: 412, height: 860 });
  saveHudLayout(s, "hub", "browser", "portrait", { fire: { x: 250, y: 600 } }, { width: 412, height: 760 });
  assert.deepEqual(loadHudLayout(s, "hub", null, "standalone", "portrait", { width: 412, height: 860 }), { fire: { x: 300, y: 700 } });
  assert.deepEqual(loadHudLayout(s, "hub", null, "browser", "portrait", { width: 412, height: 760 }), { fire: { x: 250, y: 600 } });
  assert.deepEqual(loadHudLayout(s, "hub", null, "browser", "landscape", { width: 760, height: 412 }), {});
});

test("clamp keeps items fully inside the bounds", () => {
  assert.deepEqual(clampHudPosition(50, 60, 40, 30, 412, 860), { x: 50, y: 60 });
  assert.deepEqual(clampHudPosition(-20, -5, 40, 30, 412, 860), { x: 0, y: 0 });
  assert.deepEqual(clampHudPosition(9999, 9999, 40, 30, 412, 860), { x: 372, y: 830 });
  assert.deepEqual(clampHudPosition(10, 10, 40, 30, 412, 860, 8), { x: 10, y: 10 });
  assert.deepEqual(clampHudPosition(0, 0, 40, 30, 412, 860, 8), { x: 8, y: 8 });
});

test("clamp pulls NaN / Infinity / oversized items back on screen instead of losing them", () => {
  assert.deepEqual(clampHudPosition(NaN, Infinity, 40, 30, 412, 860), { x: 0, y: 0 });
  // Item bigger than the viewport: pinned to the margin, never pushed to a negative spot.
  assert.deepEqual(clampHudPosition(100, 100, 900, 2000, 412, 860), { x: 0, y: 0 });
  const p = clampHudPosition(NaN, NaN, NaN, NaN, 412, 860);
  assert.ok(Number.isFinite(p.x) && Number.isFinite(p.y));
});

test("visible viewport respects mobile browser bars", () => {
  assert.deepEqual(visibleViewport({ innerWidth: 412, innerHeight: 860, visualViewport: { width: 412, height: 760 } }), { width: 412, height: 760 });
  assert.deepEqual(visibleViewport({ innerWidth: 412, innerHeight: 860 }), { width: 412, height: 860 });
  assert.deepEqual(visibleViewport({ innerWidth: 412, innerHeight: 860, visualViewport: null }), { width: 412, height: 860 });
});

test("parse drops corrupt entries but keeps valid ones", () => {
  const r = parseHudLayout(JSON.stringify({ a: { x: 1, y: 2 }, b: { x: "3", y: "4" }, c: { x: "zz", y: 1 }, d: null, __vp: { w: 412, h: 860 }, __junk: { x: 1, y: 1 } }));
  assert.deepEqual(r.items, { a: { x: 1, y: 2 }, b: { x: 3, y: 4 } });
  assert.deepEqual(r.vp, { w: 412, h: 860 });
  assert.deepEqual(parseHudLayout("not json").items, {});
  assert.deepEqual(parseHudLayout(null).items, {});
});

test("legacy layout migrates into the current slot without deleting the legacy key", () => {
  const legacy = JSON.stringify({ fire: { x: 300, y: 700 }, __vp: { w: 412, h: 850 } });
  const s = memStorage({ "hub.v1": legacy });
  const got = loadHudLayout(s, "hub", "hub.v1", "browser", "portrait", { width: 412, height: 760 });
  assert.deepEqual(got, { fire: { x: 300, y: 700 } });
  assert.equal(s.getItem("hub.v1"), legacy, "legacy key must survive migration");
  assert.ok(s.getItem(hudLayoutKey("hub", "browser", "portrait")));
});

test("legacy layout from another orientation/viewport is left alone, not deleted", () => {
  const legacy = JSON.stringify({ fire: { x: 700, y: 300 }, __vp: { w: 860, h: 412 } });
  const s = memStorage({ "hub.v1": legacy });
  assert.deepEqual(loadHudLayout(s, "hub", "hub.v1", "browser", "portrait", { width: 412, height: 760 }), {});
  assert.equal(s.getItem("hub.v1"), legacy);
});

test("root-relative position converts to the item's own containing block", () => {
  const root = { left: 0, top: 0, width: 412, height: 860 };
  // Item inside a group whose padding edge starts at (200, 10): CSS left/top must be reduced by that offset.
  const group = { left: 200, top: 10, width: 200, height: 40 };
  assert.deepEqual(rootToOffsetParent(root, group, 0, 0, 260, 30), { x: 60, y: 20 });
  assert.deepEqual(rootToOffsetParent(root, null, 0, 0, 260, 30), { x: 260, y: 30 });
  assert.deepEqual(rootToOffsetParent(root, group, 1, 1, 260, 30), { x: 59, y: 19 });
});

test("compact HUD scale only applies in the regular mobile browser", () => {
  assert.equal(compactHudScale("standalone", { width: 412, height: 860 }), 1);
  assert.equal(compactHudScale("browser", { width: 1920, height: 1080 }), 1);
  assert.ok(compactHudScale("browser", { width: 412, height: 860 }) < 1);
});

test("reset clears only the current slot", () => {
  const s = memStorage();
  saveHudLayout(s, "hub", "standalone", "portrait", { a: { x: 1, y: 1 } }, { width: 412, height: 860 });
  saveHudLayout(s, "hub", "browser", "portrait", { a: { x: 2, y: 2 } }, { width: 412, height: 760 });
  clearHudLayout(s, "hub", null, "browser", "portrait");
  assert.equal(s.getItem(hudLayoutKey("hub", "browser", "portrait")), null);
  assert.ok(s.getItem(hudLayoutKey("hub", "standalone", "portrait")));
});

test("boards never delete a saved HUD layout on resize/orientation change", () => {
  for (const f of ["../components/canyonHub/CanyonHub3D.tsx", "../components/OutpostAppCanyon.tsx", "../components/ClassicHudArrange.tsx"]) {
    const src = readFileSync(new URL(f, import.meta.url), "utf8");
    // The old 3D hub wiped canyonHub.hudLayout.v1 on any resize > 2px, which made arranged items vanish.
    assert.doesNotMatch(src, /removeItem\(["'](canyonHub|canyonApp|classicApp)\.hudLayout/, f);
    assert.doesNotMatch(src, /resetIfResized/, f);
    assert.match(src, /detectDisplayMode/, f);
    assert.match(src, /clampHudPosition/, f);
  }
});

