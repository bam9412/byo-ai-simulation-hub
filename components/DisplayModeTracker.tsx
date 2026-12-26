"use client";
import { useEffect } from "react";
import { detectDisplayMode, orientationOf, visibleViewport } from "../lib/hudLayout";

// Marks <html> with data-bg-display="browser" | "standalone" and data-bg-orientation so CSS can
// compact the HUD in the regular mobile browser (address bar + bottom bar shrink the viewport)
// while leaving the installed app's layout alone. Also exposes the live visible height.
export function applyDisplayModeAttributes(win: Window = window): void {
  const root = win.document.documentElement;
  const mode = detectDisplayMode(win);
  const vp = visibleViewport(win);
  root.setAttribute("data-bg-display", mode);
  root.setAttribute("data-bg-orientation", orientationOf(vp.width, vp.height));
  root.style.setProperty("--bg-vvh", vp.height + "px");
  root.style.setProperty("--bg-vvw", vp.width + "px");
  const compact = mode === "browser" && Math.min(vp.width, vp.height) <= 900;
  root.setAttribute("data-bg-compact", compact ? "1" : "0");
}

export default function DisplayModeTracker() {
  useEffect(() => {
    const update = () => applyDisplayModeAttributes(window);
    update();
    const queries = ["(display-mode: standalone)", "(display-mode: fullscreen)", "(display-mode: minimal-ui)"].map((q) => { try { return window.matchMedia(q); } catch { return null; } });
    window.addEventListener("resize", update);
    window.addEventListener("orientationchange", update);
    window.visualViewport?.addEventListener("resize", update);
    queries.forEach((q) => q?.addEventListener?.("change", update));
    return () => {
      window.removeEventListener("resize", update);
      window.removeEventListener("orientationchange", update);
      window.visualViewport?.removeEventListener("resize", update);
      queries.forEach((q) => q?.removeEventListener?.("change", update));
    };
  }, []);
  return null;
}

