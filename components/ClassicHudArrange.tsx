"use client";

import { useEffect, useRef, useState, type RefObject } from "react";
import { applyHudLayout, applyHudPosition, clampHudPosition, clearHudLayout, clearHudPositions, collectHudPositions, reanchorHudPositions, recordHudPosition, detectDisplayMode, hudBounds, hudLayoutKey, loadHudLayout, orientationOf, saveHudLayout, visibleViewport, HUD_EDIT_CLASS, type HudLayout } from "../lib/hudLayout";

const BASE = "classicApp.hudLayout.v2";
const SELECTOR = "[data-classic-layout]";
const ATTR = "data-classic-layout";

// Arrange HUD for the 2D Classic / Doom board (and the older WebGL classic board): every tagged
// HUD item can be dragged on touch or mouse, stays clamped inside the visible viewport, and is
// saved separately for the regular browser vs the installed app and for portrait vs landscape.
export default function ClassicHudArrange({ rootRef }: { rootRef: RefObject<HTMLElement | null> }) {
  const [editing, setEditing] = useState(false);
  const saved = useRef<HudLayout>({});
  const slot = useRef("");
  const applySaved = () => {
    const root = rootRef.current; if (!root) return;
    root.querySelectorAll<HTMLElement>("[data-testid=hub-joystick]:not([data-classic-layout])").forEach((j) => j.setAttribute(ATTR, "joystick"));
    const mode = detectDisplayMode(window); const vp = visibleViewport(window); const orient = orientationOf(vp.width, vp.height);
    const key = hudLayoutKey(BASE, mode, orient);
    let store: Storage | null = null; try { store = localStorage; } catch {}
    if (key !== slot.current) { slot.current = key; saved.current = loadHudLayout(store, BASE, null, mode, orient, vp); }
    clearHudPositions(root, SELECTOR);
    saved.current = applyHudLayout(root, SELECTOR, ATTR, saved.current, window);
    reanchorHudPositions(root, SELECTOR, ATTR, saved.current);
  };
  const applyRef = useRef(applySaved); applyRef.current = applySaved;

  useEffect(() => {
    applyRef.current();
    let raf = 0;
    const onResize = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => applyRef.current()); };
    window.addEventListener("resize", onResize); window.addEventListener("orientationchange", onResize); window.visualViewport?.addEventListener("resize", onResize);
    // Items that mount later (Doom/Map toggle, driving buttons) get their saved position too.
    const root = rootRef.current;
    const mo = root ? new MutationObserver(() => { if (!root.querySelector(".hud-drag-active")) onResize(); }) : null;
    mo?.observe(root!, { childList: true, subtree: true });
    return () => { cancelAnimationFrame(raf); mo?.disconnect(); window.removeEventListener("resize", onResize); window.removeEventListener("orientationchange", onResize); window.visualViewport?.removeEventListener("resize", onResize); };
  }, [rootRef]);

  useEffect(() => {
    const root = rootRef.current; if (!root) return;
    root.classList.toggle(HUD_EDIT_CLASS, editing);
    if (!editing) return;
    let drag: { el: HTMLElement; dx: number; dy: number; pointerId: number } | null = null;
    const persist = () => {
      const mode = detectDisplayMode(window); const vp = visibleViewport(window); const orient = orientationOf(vp.width, vp.height);
      if (drag && drag.el.isConnected) { const id = drag.el.getAttribute(ATTR); if (id) saved.current = recordHudPosition(root, drag.el, id, saved.current, window); }
      reanchorHudPositions(root, SELECTOR, ATTR, saved.current);
      let store: Storage | null = null; try { store = localStorage; } catch {}
      saveHudLayout(store, BASE, mode, orient, saved.current, vp);
    };
    const down = (e: PointerEvent) => {
      const t = e.target as Element | null;
      if (t?.closest("[data-testid=classic-arrange-bar]") || t?.closest("[role=dialog]")) return;
      const el = t?.closest<HTMLElement>(SELECTOR);
      if (!el || !root.contains(el)) return;
      e.preventDefault(); e.stopPropagation();
      const r = el.getBoundingClientRect();
      drag = { el, dx: e.clientX - r.left, dy: e.clientY - r.top, pointerId: e.pointerId };
      try { el.setPointerCapture?.(e.pointerId); } catch {}
    };
    const move = (e: PointerEvent) => {
      const d = drag; if (!d || e.pointerId !== d.pointerId || !d.el.isConnected) return;
      e.preventDefault();
      const b = root.getBoundingClientRect(), bounds = hudBounds(root, window), r = d.el.getBoundingClientRect();
      const want = clampHudPosition(e.clientX - b.left - root.clientLeft - d.dx, e.clientY - b.top - root.clientTop - d.dy, r.width, r.height, bounds.width, bounds.height);
      applyHudPosition(d.el, root, want.x, want.y);
      persist();
    };
    const up = (e: PointerEvent) => { if (drag && e.pointerId === drag.pointerId) { persist(); drag = null; } };
    const click = (e: MouseEvent) => { const t = e.target as Element | null; if (t?.closest("[data-testid=classic-arrange-bar]")) return; if (t?.closest(SELECTOR)) { e.preventDefault(); e.stopPropagation(); } };
    root.addEventListener("pointerdown", down, true);
    window.addEventListener("pointermove", move, { passive: false });
    window.addEventListener("pointerup", up); window.addEventListener("pointercancel", up);
    root.addEventListener("click", click, true);
    return () => {
      root.classList.remove(HUD_EDIT_CLASS);
      root.removeEventListener("pointerdown", down, true);
      window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); window.removeEventListener("pointercancel", up);
      root.removeEventListener("click", click, true);
    };
  }, [editing, rootRef]);

  const reset = () => {
    const mode = detectDisplayMode(window); const vp = visibleViewport(window);
    let store: Storage | null = null; try { store = localStorage; } catch {}
    clearHudLayout(store, BASE, null, mode, orientationOf(vp.width, vp.height));
    saved.current = {};
    clearHudPositions(rootRef.current, SELECTOR);
    setEditing(false);
  };

  const btn: React.CSSProperties = { pointerEvents: "auto", font: "inherit", fontSize: 12, fontWeight: 800, borderRadius: 999, border: "1px solid rgba(255,255,255,0.45)", padding: "6px 10px", minHeight: 36, cursor: "pointer", background: "rgba(20,20,20,0.88)", color: "#fff" };
  return (
    <>
      {!editing && (
        <button type="button" data-testid="classic-arrange-hud" onClick={() => setEditing(true)} style={{ ...btn, position: "absolute", right: 10, bottom: "calc(50% - 18px)", zIndex: 26, opacity: 0.85 }}>Arrange HUD</button>
      )}
      {editing && (
        <div role="toolbar" aria-label="Arrange HUD" data-testid="classic-arrange-bar" style={{ position: "absolute", left: "50%", top: "50%", transform: "translate(-50%, -50%)", zIndex: 40, display: "flex", gap: 8, alignItems: "center", padding: "6px 10px", borderRadius: 12, background: "rgba(20,14,10,0.94)", border: "1px solid rgba(255,224,130,0.7)", color: "#fff6ea", fontSize: 12, fontWeight: 700 }}>
          <span>Drag any HUD item</span>
          <button type="button" onClick={() => setEditing(false)} style={btn}>Done</button>
          <button type="button" data-testid="classic-reset-hud" onClick={reset} style={btn}>Reset HUD</button>
        </div>
      )}
    </>
  );
}
