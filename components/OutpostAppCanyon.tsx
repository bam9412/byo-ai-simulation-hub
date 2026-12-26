"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import CanyonScene from "./CanyonScene";
import { applyHudLayout, applyHudPosition, clampHudPosition, clearHudLayout, clearHudPositions, collectHudPositions, reanchorHudPositions, recordHudPosition, detectDisplayMode, hudBounds, hudLayoutKey, loadHudLayout, orientationOf, saveHudLayout, visibleViewport, HUD_EDIT_CLASS, type HudLayout } from "../lib/hudLayout";
const OUTER_BASE = "canyonApp.hudLayout.v2";
const OUTER_LEGACY = "canyonApp.hudLayout.v1";

// Phase 2 three.js hub is client-only; its component falls back to the 2.5D starter.
const CanyonHub = dynamic(() => import("./canyonHub/CanyonHub3D"), { ssr: false });
import SpotPanel, { type PanelTab, type RefreshUi } from "./SpotPanelCanyon";
import { useGamepadClose } from "../lib/useGamepadClose";
import { useRadio } from "./useRadioCanyon";
import { onBotRespawn } from "../lib/canyonHub/respawnVoice";
import { botSig, formatWhen } from "../lib/format";
import { boardPollMs } from "../lib/poll";
import { ROSTER, rosterById, type SpotDef } from "../lib/roster";
import { FIGHT_CLOCK, openerLine, resolveShot, type SkirmishCue } from "../lib/skirmish";
import { PALETTE } from "../lib/themeCanyon";
import type { Dashboard } from "../lib/types";

const SOUND_KEY = "outposthub:sound";
const FIGHT_KEY = "outposthub:idle-fights";

type TrayItem = { key: string; line: string; label: string };
type Layout = "pending" | "phone" | "desk";

export default function OutpostApp({
  initial,
  backupMode = false,
  hub = false,
  onSwitchToClassic,
}: {
  initial: Dashboard;
  backupMode?: boolean;
  /** CANYON=1 and CANYON_HUB=1: show the walkable CanyonHub instead of CanyonScene. */
  hub?: boolean;
  onSwitchToClassic?: () => void;
}) {
  const [data, setData] = useState(initial);
  const [layout, setLayout] = useState<Layout>("pending");
  const [selected, setSelected] = useState<string | null>(null);
  const [tab, setTab] = useState<PanelTab>("chat");
  const [filter, setFilter] = useState<"all" | "red" | "blue">("all");
  const [help, setHelp] = useState(false);
  const [trayOpen, setTrayOpen] = useState(false);
  const [tray, setTray] = useState<TrayItem[]>([]);
  const [queued, setQueued] = useState<Record<string, boolean>>({});
  const [sent, setSent] = useState<Record<string, boolean>>({});
  const [sending, setSending] = useState(false);
  const [toast, setToast] = useState("");
  const [pollError, setPollError] = useState("");
  const [refresh, setRefresh] = useState<Record<string, RefreshUi>>({});
  const [now, setNow] = useState(() => Date.now());
  const [soundOn, setSoundOn] = useState(true);
  const [idleOn, setIdleOn] = useState(true);
  const [aiming, setAiming] = useState(false);
  const [aimShooter, setAimShooter] = useState<string | null>(null);
  const [skirmish, setSkirmish] = useState<SkirmishCue | null>(null);
  const [fightLabel, setFightLabel] = useState("");
  const outerLayoutRoot = useRef<HTMLElement>(null);
  const [outerLayoutEdit,setOuterLayoutEdit]=useState(false);
  const { play, caption } = useRadio(soundOn);
  const refreshRef = useRef(refresh);
  refreshRef.current = refresh;
  const playRef = useRef(play);
  playRef.current = play;
  // Knocked-down bots announce their respawn with a "respawn" voice line.
  useEffect(() => onBotRespawn((slug) => playRef.current(slug, "respawn")), []);
  const busyRef = useRef(false);
  const tokenRef = useRef(0);
  const beginRef = useRef<(attacker: SpotDef, target: SpotDef, idle?: boolean) => void>(() => {});
  beginRef.current = (attacker, target, idle = false) => {
    if (busyRef.current || attacker.id === target.id) return;
    const same = attacker.base === target.base;
    const kind = same ? "teamkill" : "exchange";
    busyRef.current = true;
    const ms = kind === "exchange" ? FIGHT_CLOCK.exchangeMs : FIGHT_CLOCK.teamMs;
    window.setTimeout(() => {
      busyRef.current = false;
    }, ms);
    tokenRef.current += 1;
    const token = tokenRef.current;
    setSkirmish({ token, attackerId: attacker.id, targetId: target.id, kind });
    window.setTimeout(() => {
      setSkirmish((current) => (current?.token === token ? null : current));
    }, ms);
    const label =
      kind === "exchange"
        ? `${attacker.name} and ${target.name} trade shots`
        : `${attacker.name} shoots ${target.name}`;
    setFightLabel(label);
    window.setTimeout(() => setFightLabel((current) => (current === label ? "" : current)), ms);
    const shot = resolveShot(attacker.slug, target.slug, same);
    const attack = openerLine(shot, idle);
    const still = () => tokenRef.current === token;
    const later = (delay: number, run: () => void) => {
      window.setTimeout(() => {
        if (still()) run();
      }, delay);
    };
    if (attack !== "teamkill") play(attacker.slug, attack);
    later(FIGHT_CLOCK.impactMs, () => {
      if (attack === "teamkill") play(attacker.slug, attack);
      play(target.slug, shot.target.line);
      if (shot.follow) play(shot.follow.slug, shot.follow.line);
    });
    if (kind === "exchange") {
      const back = resolveShot(target.slug, attacker.slug, false);
      later(FIGHT_CLOCK.returnFireMs, () => {
        if (back.shooter.line !== "teamkill") play(target.slug, back.shooter.line);
      });
      later(FIGHT_CLOCK.returnImpactMs, () => {
        if (back.shooter.line === "teamkill") play(target.slug, back.shooter.line);
        play(attacker.slug, back.target.line);
        if (back.follow) play(back.follow.slug, back.follow.line);
      });
    }
  };

  const phone = layout === "phone";
  const bot = data.bots.find((item) => item.id === selected) || null;
  const sampleCount = data.bots.filter((item) => item.sample || !item.stored).length;

  useEffect(() => {
    const read = () => {
      // Landscape phones are wider than 640px but short; treat a touch device whose shorter side is under 640 as a phone.
      const touch = (navigator.maxTouchPoints || 0) > 0 || window.matchMedia?.("(pointer: coarse)").matches;
      const landscapePhone = Boolean(touch) && window.innerHeight < 640 && window.innerWidth < 1180 && window.innerWidth > window.innerHeight;
      setLayout(window.innerWidth < 640 || landscapePhone ? "phone" : "desk");
    };
    read();
    window.addEventListener("resize", read);
    window.addEventListener("orientationchange", read);
    window.visualViewport?.addEventListener("resize", read);
    return () => { window.removeEventListener("resize", read); window.removeEventListener("orientationchange", read); window.visualViewport?.removeEventListener("resize", read); };
  }, []);

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    try {
      if (localStorage.getItem(SOUND_KEY) === "off") setSoundOn(false);
      if (localStorage.getItem(FIGHT_KEY) === "off") setIdleOn(false);
    } catch {
      // Private mode can block storage. The toggles still work for this visit.
    }
  }, []);

  const pullBoard = useCallback(async () => {
    try {
      const response = await fetch("/api/data", { cache: "no-store" });
      if (!response.ok) throw new Error(String(response.status));
      const next = (await response.json()) as Dashboard;
      setData(next);
      setPollError("");
      setRefresh((prev) => {
        let changed = false;
        const copy = { ...prev };
        for (const item of next.bots) {
          const ui = copy[item.id];
          if (ui?.phase === "waiting" && botSig(item) !== ui.sig) {
            copy[item.id] = { ...ui, phase: "done" };
            changed = true;
          }
        }
        return changed ? copy : prev;
      });
    } catch {
      setPollError("Couldn't reload the saved board. Showing the last snapshot.");
    }
  }, []);

  const hot = Object.values(refresh).some((item) => item.phase === "waiting");
  useEffect(() => {
    let cancel = false;
    let timer = 0;
    const pull = async () => {
      if (cancel || document.visibilityState === "hidden") return;
      await pullBoard();
    };
    const arm = () => {
      window.clearTimeout(timer);
      timer = 0;
      if (cancel || document.visibilityState === "hidden") return;
      timer = window.setTimeout(() => {
        void pull().finally(() => {
          if (!cancel) arm();
        });
      }, boardPollMs(hot));
    };
    const onVis = () => {
      if (document.visibilityState === "hidden") {
        window.clearTimeout(timer);
        timer = 0;
        return;
      }
      void pull().finally(() => {
        if (!cancel) arm();
      });
    };
    document.addEventListener("visibilitychange", onVis);
    arm();
    return () => {
      cancel = true;
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [hot, pullBoard]);

  const phaseRef = useRef<Record<string, string>>({});
  useEffect(() => {
    const prev = phaseRef.current;
    for (const [id, ui] of Object.entries(refresh)) {
      if (prev[id] === "waiting" && ui.phase === "done") {
        const spot = rosterById(id);
        if (spot) playRef.current(spot.slug, "done");
      }
    }
    const next: Record<string, string> = {};
    for (const [id, ui] of Object.entries(refresh)) next[id] = ui.phase;
    phaseRef.current = next;
  }, [refresh]);

  useEffect(() => {
    if (!idleOn) return;
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    if (media.matches) return;
    let timer = 0;
    let cancel = false;
    const arm = () => {
      const wait = 150000 + Math.random() * 90000;
      timer = window.setTimeout(() => {
        if (cancel) return;
        if (document.visibilityState === "visible" && !media.matches) {
          if (Math.random() < 0.06) {
            const base = Math.random() < 0.5 ? "red" : "blue";
            const pool = ROSTER.filter((spot) => spot.base === base && spot.fights !== false);
            const i = Math.floor(Math.random() * pool.length);
            let j = Math.floor(Math.random() * (pool.length - 1));
            if (j >= i) j += 1;
            beginRef.current(pool[i], pool[j], true);
          } else {
            const [a, b] = pickExchange();
            beginRef.current(a, b, true);
          }
        }
        arm();
      }, wait);
    };
    arm();
    return () => {
      cancel = true;
      window.clearTimeout(timer);
    };
  }, [idleOn]);

  const onSpotTap = useCallback(
    (id: string) => {
      if (aiming) {
        const tapped = rosterById(id);
        if (!aimShooter) {
          if (tapped?.fights === false) {
            setAiming(false);
          } else {
            setAimShooter(id);
            return;
          }
        } else if (aimShooter !== id) {
          const attacker = rosterById(aimShooter);
          setAiming(false);
          setAimShooter(null);
          if (attacker && tapped && attacker.fights !== false && tapped.fights !== false) {
            beginRef.current(attacker, tapped, false);
            return;
          }
        } else {
          return;
        }
      }
      setSelected(id);
      setTab("chat");
      const spot = rosterById(id);
      if (spot) play(spot.slug, "greeting");
    },
    [aimShooter, aiming, play],
  );

  const showToast = useCallback((message: string) => {
    setToast(message);
    window.setTimeout(() => setToast((current) => (current === message ? "" : current)), 4200);
  }, []);

  const clearTask = useCallback(async (botId: string, index?: number, all = false) => {
    try {
      const response = await fetch("/api/tasks/clear", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ botId, index, all }) });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || `Request failed (${response.status})`);
      setData((current) => ({ ...current, bots: current.bots.map((item) => item.id === botId ? { ...item, tasks: result.tasks, revision: result.revision, stored: true, sample: false } : item) }));
      showToast(all ? "All tasks cleared." : "Task cleared.");
    } catch (error) { showToast(error instanceof Error ? error.message : "Couldn't clear task."); }
  }, [showToast]);

  const requestRefresh = useCallback(
    async (id: string) => {
      if (backupMode) {
        showToast("Backup mode is read-only.");
        return;
      }
      const current = data.bots.find((item) => item.id === id);
      const spot = rosterById(id);
      if (!current || !spot) return;
      const existing = refreshRef.current[id];
      if (
        existing &&
        existing.until > Date.now() &&
        (existing.phase === "waiting" || existing.phase === "limited" || existing.phase === "sending")
      )
        return;
      const sig = botSig(current);
      setRefresh((prev) => ({ ...prev, [id]: { phase: "sending", sig, until: 0 } }));
      playRef.current(spot.slug, "working");
      try {
        const response = await fetch("/api/send", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ kind: "refresh", botId: id }),
        });
        const body = await response.json().catch(() => ({}));
        if (response.status === 429) {
          setRefresh((prev) => ({
            ...prev,
            [id]: { phase: "limited", sig, until: Date.now() + (Number(body.waitMs) || 0), error: body.error },
          }));
          showToast(body.error || `${spot.name} was already requested.`);
          return;
        }
        if (!response.ok) {
          setRefresh((prev) => ({
            ...prev,
            [id]: { phase: "error", sig, until: 0, error: body.error || `Error ${response.status}` },
          }));
          showToast(body.error || "The refresh request was not sent.");
          return;
        }
        setRefresh((prev) => ({
          ...prev,
          [id]: { phase: "waiting", sig, until: Date.now() + (Number(body.waitMs) || 300000) },
        }));
        showToast(`Refresh request sent for ${spot.name}. Only that spot was asked.`);
      } catch {
        setRefresh((prev) => ({ ...prev, [id]: { phase: "error", sig, until: 0, error: "Could not reach the server" } }));
        showToast("Could not reach the server. No bot was asked.");
      }
    },
    [backupMode, data.bots, showToast],
  );

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable)) return;
      if (event.key === "Escape") {
        setSelected(null);
        setHelp(false);
        setTrayOpen(false);
        setAiming(false);
        setAimShooter(null);
        return;
      }
      if (event.key === "?") {
        setHelp((open) => !open);
        return;
      }
      const spot = ROSTER.find((item) => item.key === event.key);
      if (spot) {
        onSpotTap(spot.id);
        return;
      }
      if ((event.key === "r" || event.key === "R") && selected) {
        event.preventDefault();
        void requestRefresh(selected);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);

  }, [onSpotTap, requestRefresh, selected]);
  // Controller: B / Circle (or Back / Select) closes the open chat panel, tray, or help, like Escape.
  const closeFromPad = useCallback(() => {
    setSelected(null);
    setHelp(false);
    setTrayOpen(false);
    setAiming(false);
    setAimShooter(null);
    window.dispatchEvent(new Event("outpost:controller-cancel"));
  }, []);
  const padConnected = useGamepadClose({ anyOpen: true, onClose: closeFromPad });


  function queueItem(line: string, key: string, label: string) {
    if (backupMode) {
      showToast("Backup mode is read-only.");
      return;
    }
    setTray((items) => (items.some((item) => item.key === key) ? items : [...items, { key, line, label }]));
    setQueued((prev) => ({ ...prev, [key]: true }));
    setTrayOpen(true);
    showToast(`Added to the tray: ${label}`);
  }

  async function sendTray() {
    if (!tray.length || sending || backupMode) return;
    setSending(true);
    try {
      const response = await fetch("/api/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ items: tray.map((item) => item.line) }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) {
        showToast(body.error || "The webhook did not take the request.");
        return;
      }
      const keys = tray.map((item) => item.key);
      setSent((prev) => {
        const next = { ...prev };
        keys.forEach((key) => {
          next[key] = true;
        });
        return next;
      });
      const preview = tray[0]?.line || "Request sent.";
      setTray([]);
      setTrayOpen(false);
      showToast(`Sent to the bot. ${preview}`);
    } catch {
      showToast("Could not reach the server. Nothing was sent.");
    } finally {
      setSending(false);
    }
  }

  const latest = data.bots
    .flatMap((item) => item.activity.map((entry) => ({ ...entry, name: item.name, base: item.base })))
    .sort((a, b) => (a.time < b.time ? 1 : -1))[0];

  const outerSaved = useRef<HudLayout>({});
  const outerSlot = useRef<string>("");
  const outerApply = () => {
    const root = outerLayoutRoot.current; if (!root) return;
    const mode = detectDisplayMode(window); const vp = visibleViewport(window); const orient = orientationOf(vp.width, vp.height);
    const slot = hudLayoutKey(OUTER_BASE, mode, orient);
    let store: Storage | null = null; try { store = localStorage; } catch {}
    if (slot !== outerSlot.current) { outerSlot.current = slot; outerSaved.current = loadHudLayout(store, OUTER_BASE, OUTER_LEGACY, mode, orient, vp); }
    clearHudPositions(root, "[data-parent-layout]");
    outerSaved.current = applyHudLayout(root, "[data-parent-layout]", "data-parent-layout", outerSaved.current, window);
    reanchorHudPositions(root, "[data-parent-layout]", "data-parent-layout", outerSaved.current);
  };
  const outerApplyRef = useRef(outerApply); outerApplyRef.current = outerApply;
  useEffect(() => {
    outerApplyRef.current();
    let raf = 0;
    const onResize = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => outerApplyRef.current()); };
    window.addEventListener("resize", onResize); window.addEventListener("orientationchange", onResize); window.visualViewport?.addEventListener("resize", onResize);
    return () => { cancelAnimationFrame(raf); window.removeEventListener("resize", onResize); window.removeEventListener("orientationchange", onResize); window.visualViewport?.removeEventListener("resize", onResize); };
  }, []);
  useEffect(() => {
    const root = outerLayoutRoot.current; if (!root) return;
    root.classList.toggle(HUD_EDIT_CLASS, outerLayoutEdit);
    if (!outerLayoutEdit) return;
    let drag: { el: HTMLElement; dx: number; dy: number; pointerId: number } | null = null;
    const persist = () => {
      const mode = detectDisplayMode(window); const vp = visibleViewport(window); const orient = orientationOf(vp.width, vp.height);
      if (drag && drag.el.isConnected) { const id = drag.el.getAttribute("data-parent-layout"); if (id) outerSaved.current = recordHudPosition(root, drag.el, id, outerSaved.current, window); }
      reanchorHudPositions(root, "[data-parent-layout]", "data-parent-layout", outerSaved.current);
      let store: Storage | null = null; try { store = localStorage; } catch {}
      saveHudLayout(store, OUTER_BASE, mode, orient, outerSaved.current, vp);
    };
    const down = (e: PointerEvent) => {
      const el = (e.target as Element | null)?.closest<HTMLElement>("[data-parent-layout]");
      if (!el || !root.contains(el) || el.closest("[data-testid='canyon-hub-3d']")) return;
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
    const click = (e: MouseEvent) => { const t = e.target as Element | null; if (t?.closest("[data-parent-layout]") && !t.closest("[data-testid='canyon-hub-3d']")) { e.preventDefault(); e.stopPropagation(); } };
    root.addEventListener("pointerdown", down, true);
    window.addEventListener("pointermove", move, { passive: false });
    window.addEventListener("pointerup", up); window.addEventListener("pointercancel", up);
    root.addEventListener("click", click, true);
    return () => { root.removeEventListener("pointerdown", down, true); window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); window.removeEventListener("pointercancel", up); root.removeEventListener("click", click, true); };
  }, [outerLayoutEdit]);
  useEffect(()=>{const toggle=(e:Event)=>setOuterLayoutEdit(Boolean((e as CustomEvent).detail));const reset=()=>{setOuterLayoutEdit(true);requestAnimationFrame(()=>setOuterLayoutEdit(false));try{let store: Storage | null = null; try { store = localStorage; } catch {} const vp = visibleViewport(window); clearHudLayout(store, OUTER_BASE, OUTER_LEGACY, detectDisplayMode(window), orientationOf(vp.width, vp.height)); outerSaved.current = {}; outerLayoutRoot.current?.querySelectorAll<HTMLElement>("[data-parent-layout]").forEach(n=>{n.classList.remove("hud-dragged");n.style.removeProperty("--hud-x");n.style.removeProperty("--hud-y");});outerLayoutRoot.current?.querySelectorAll<HTMLElement>("[data-parent-layout]").forEach(n=>{n.style.removeProperty("position");n.style.removeProperty("left");n.style.removeProperty("top");n.style.removeProperty("right");n.style.removeProperty("bottom");n.style.removeProperty("transform");});}catch{}};window.addEventListener("outposthub-hud-layout",toggle);window.addEventListener("outposthub-hud-layout-reset",reset);return()=>{window.removeEventListener("outposthub-hud-layout",toggle);window.removeEventListener("outposthub-hud-layout-reset",reset);};},[]);

  return (
    <main
      ref={outerLayoutRoot}
      data-layout={layout}
      data-testid={selected ? "outpost-spot" : "outpost-overview"}
      style={{
        height: "100dvh",
        maxHeight: "100dvh",
        position: "relative",
        overflow: "hidden",
        background: PALETTE.page,
        fontFamily: PALETTE.font,
      }}
    >
      {hub ? (
        <CanyonHub bots={data.bots} phone={phone} onOpenBot={onSpotTap} onSwitchToClassic={onSwitchToClassic} skirmish={skirmish} onShootout={() => { const [a, b] = pickExchange(); beginRef.current(a, b, false); }} aiming={aiming} onToggleAiming={() => { setAiming(v => !v); setAimShooter(null); }} soundOn={soundOn} onToggleSound={() => { const next = !soundOn; setSoundOn(next); try { localStorage.setItem(SOUND_KEY, next ? "on" : "off"); } catch {} }} fightsOn={idleOn} onToggleFights={() => { const next = !idleOn; setIdleOn(next); try { localStorage.setItem(FIGHT_KEY, next ? "on" : "off"); } catch {} }} onOpenTray={() => { setTrayOpen(true); }} onOpenHelp={() => setHelp(true)} worldStatus={backupMode ? "Backup mode (read-only snapshot). Bots post here only while the home box is unreachable." : sampleCount === data.bots.length ? "Sample data. Opening this page does not wake a bot. Refresh asks for that bot only." : sampleCount ? `${sampleCount} spots are still sample data. Refresh writes only the spot you press.` : "Live sections. Opening this page does not wake a bot. Refresh asks for that bot only."} worldUpdated={`${formatWhen(data.updatedAt)} · ${data.timezone}`} />
      ) : (
      <CanyonScene
        bots={data.bots}
        selectedId={selected}
        aimId={aimShooter}
        speakingSlug={caption?.slug || null}
        skirmish={skirmish}
        filter={filter}
        phone={phone}
        onPick={onSpotTap}
        onRefresh={(id) => void requestRefresh(id)}
      />
      )}

      {/* Top HUD */}
      <div
        style={{
          position: "absolute",
          top: 0,
          left: 0,
          right: 0,
          zIndex: 12,
          padding: phone
            ? "calc(6px + env(safe-area-inset-top)) 8px 0"
            : "calc(10px + env(safe-area-inset-top)) 16px 0",
          display: "grid",
          gap: 6,
          pointerEvents: "none",
        }}
      >
        {!hub && <>
        <div style={{ display: "flex", gap: 6, alignItems: "center", pointerEvents: "auto", flexWrap: "wrap" }}>
          <div data-parent-layout="board-chip"
            style={{
              background: PALETTE.chip,
              color: "#efe9df",
              borderRadius: "var(--radius-pill)",
              padding: phone ? "6px 10px" : "8px 14px",
              display: "flex",
              gap: 8,
              alignItems: "baseline",
              border: `1px solid ${PALETTE.divider}`,
              minHeight: 36,
            }}
          >
            <strong style={{ letterSpacing: "0.08em", fontSize: phone ? 12 : 14 }}>OUTPOST HUB</strong>
            {!phone && <span style={{ color: "#a89d90", fontSize: 12 }}>Red outpost faces blue</span>}
          </div>

          {(["all", "red", "blue"] as const).map((base) => {
            const active = filter === base;
            return (
              <button
                data-parent-layout={`filter-${base}`}
                key={base}
                type="button"
                aria-pressed={active}
                onClick={() => setFilter(base)}
                style={{
                  pointerEvents: "auto",
                  font: "inherit",
                  fontSize: phone ? 12 : 13,
                  fontWeight: 700,
                  borderRadius: "var(--radius-pill)",
                  border: `1px solid ${PALETTE.divider}`,
                  padding: phone ? "6px 12px" : "8px 12px",
                  minHeight: 44,
                  cursor: "pointer",
                  background: active ? PALETTE.primaryBg : PALETTE.chip,
                  color: active ? PALETTE.primaryInk : "#efe9df",
                }}
              >
                {base === "all" ? "All" : base === "red" ? "Red" : "Blue"}
              </button>
            );
          })}

          <div style={{ marginLeft: "auto", display: "flex", gap: 6, pointerEvents: "auto", alignItems: "center" }}>
            <div data-parent-layout="usage"
              className="tabular"
              style={{
                background: PALETTE.chip,
                color: "#efe9df",
                borderRadius: "var(--radius-pill)",
                padding: phone ? "6px 10px" : "8px 12px",
                fontSize: phone ? 12 : 13,
                border: `1px solid ${PALETTE.divider}`,
              }}
            >
              {data.usage.weeklySource === "account-limit" ? `${data.usage.weeklyPct}%${phone ? "" : " account week"}` : "--"}
            </div>
            <button data-parent-layout="tray" type="button" aria-label="Command tray" onClick={() => setTrayOpen((open) => !open)} style={hudButton(phone)}>
              Tray <span className="tabular">{tray.length}</span>
            </button>
            <button data-parent-layout="help" type="button" aria-label="Help" onClick={() => setHelp(true)} style={{ ...hudButton(phone), minWidth: 38 }}>
              ?
            </button>
          </div>
        </div>

        <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center", pointerEvents: "auto" }}>
          <button
            type="button"
            data-parent-layout="shootout"
            data-testid="shootout"
            aria-label="Random shootout"
            onClick={() => {
              const [a, b] = pickExchange();
              beginRef.current(a, b, false);
            }}
            style={hudButton(phone)}
          >
            Shootout
          </button>
          <button
            type="button"
            data-parent-layout="aim"
            data-testid="aim"
            aria-pressed={aiming}
            onClick={() => {
              setAiming((on) => !on);
              setAimShooter(null);
            }}
            style={{
              ...hudButton(phone),
              background: aiming ? PALETTE.primaryBg : undefined,
              color: aiming ? PALETTE.primaryInk : "#efe9df",
            }}
          >
            Aim
          </button>
          <button
            type="button"
            data-parent-layout="sound"
            data-testid="sound-toggle"
            aria-pressed={soundOn}
            onClick={() => {
              const next = !soundOn;
              setSoundOn(next);
              try {
                localStorage.setItem(SOUND_KEY, next ? "on" : "off");
              } catch {
                /* keep toggle for visit */
              }
            }}
            style={hudButton(phone)}
          >
            {soundOn ? "Sound" : "Muted"}
          </button>
          <button
            type="button"
            data-parent-layout="fights"
            data-testid="idle-fights"
            aria-pressed={idleOn}
            onClick={() => {
              const next = !idleOn;
              setIdleOn(next);
              try {
                localStorage.setItem(FIGHT_KEY, next ? "on" : "off");
              } catch {
                /* keep toggle for visit */
              }
            }}
            style={hudButton(phone)}
          >
            {idleOn ? "Fights" : "Fights off"}
          </button>
          {aiming && (
            <span style={{ color: "#efe9df", background: PALETTE.chip, padding: "4px 10px", borderRadius: "var(--radius-pill)", fontSize: 12, fontWeight: 650 }}>
              {aimShooter
                ? `Tap target for ${rosterById(aimShooter)?.name || "shooter"}`
                : "Tap shooter, then target"}
            </span>
          )}
        </div>

        </>}
        {!hub && <div
          className="tabular"
          style={{
            pointerEvents: "none",
            background: backupMode
              ? "var(--bg-banner-err)"
              : sampleCount
                ? "var(--bg-banner-warn)"
                : PALETTE.chip,
            color: backupMode
              ? "var(--ink-banner-err)"
              : sampleCount
                ? "var(--ink-banner-warn)"
                : "#efe9df",
            borderRadius: "var(--radius-md)",
            padding: phone ? "5px 10px" : "7px 12px",
            fontSize: phone ? 11 : 13,
            lineHeight: 1.35,
            fontWeight: 650,
            border: `1px solid ${PALETTE.divider}`,
          }}
        >
          {backupMode
            ? "Backup mode (read-only snapshot). Bots post here only while the home box is unreachable."
            : sampleCount === data.bots.length
              ? "Sample data. Opening this page does not wake a bot. Refresh asks for that bot only."
              : sampleCount
                ? `${sampleCount} spots are still sample data. Refresh writes only the spot you press.`
                : "Live sections. Opening this page does not wake a bot. Refresh asks for that bot only."}
          {!phone && <span> · Updated {formatWhen(data.updatedAt)} · {data.timezone}</span>}
        </div>}

        {pollError && (
          <div
            role="alert"
            style={{
              pointerEvents: "auto",
              background: "var(--bg-banner-err)",
              color: "var(--ink-banner-err)",
              borderRadius: "var(--radius-md)",
              padding: "6px 10px",
              fontSize: 12,
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 8,
            }}
          >
            <span>{pollError}</span>
            <button
              type="button"
              onClick={() => void pullBoard()}
              style={{ ...hudButton(true), minHeight: 34, background: "rgba(0,0,0,0.28)" }}
            >
              Retry
            </button>
          </div>
        )}
      </div>

      {bot && (
        <SpotPanel
          bot={bot}
          phone={phone}
          tab={tab}
          now={now}
          speaking={caption?.slug === rosterById(bot.id)?.slug}
          readOnly={backupMode}
          refresh={refresh[bot.id]}
          sent={sent}
          queued={queued}
          onTab={setTab}
          onClose={() => setSelected(null)}
          onRefresh={() => void requestRefresh(bot.id)}
          onQueue={queueItem}
          onClearTask={(id, index, all) => void clearTask(id, index, all)}
          talkEnabled
        />
      )}

      {/* Bottom Activity Ticker (fixed height, zero layout shift); hidden in the hub so it does not cover the joystick */}
      {!hub && (
      <div
        style={{
          position: "absolute",
          left: phone ? 8 : 16,
          right: phone ? 8 : bot && !phone ? 446 : 16,
          bottom: phone ? "calc(10px + env(safe-area-inset-bottom))" : 14,
          zIndex: 11,
          height: phone ? 56 : 52,
          borderRadius: "var(--radius-lg)",
          background: PALETTE.chip,
          color: "#efe9df",
          border: `1px solid ${PALETTE.divider}`,
          display: "flex",
          alignItems: "center",
          gap: 10,
          padding: "0 14px",
          pointerEvents: "none",
        }}
      >
        <span style={{ width: 8, height: 8, borderRadius: 99, background: "#ff4d5e", boxShadow: "0 0 0 4px rgba(255,77,94,0.2)", flex: "0 0 auto" }} />
        <span className="tabular" style={{ fontSize: phone ? 12 : 13, lineHeight: 1.3, display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden" }}>
          {latest ? `${latest.name} · ${latest.time} · ${latest.text}` : "No activity stored yet."}
        </span>
      </div>
      )}

      {trayOpen && (
        <section data-parent-layout="tray-panel" role="dialog" className="outpost-sheet-enter" style={sheet(phone)} aria-label="Command tray">
          <header style={{ display: "flex", justifyContent: "space-between", gap: 8, alignItems: "center" }}>
            <strong className="tabular">Tray · {tray.length}</strong>
            <button type="button" onClick={() => setTrayOpen(false)} style={hudButton(phone)}>
              Close
            </button>
          </header>
          {tray.length === 0 && (
            <p style={{ color: PALETTE.text2, fontSize: "var(--text-sm)" }}>
              Nothing queued. Spot buttons add requests. Send is what reaches the webhook.
            </p>
          )}
          <ol style={{ margin: "8px 0", paddingLeft: 18, display: "grid", gap: 8 }}>
            {tray.map((item, index) => (
              <li key={item.key}>
                <div style={{ fontWeight: 700, fontSize: "var(--text-sm)" }}>{item.label}</div>
                <div style={{ color: PALETTE.text2, fontSize: "var(--text-xs)" }}>
                  {index + 1}. {item.line}
                </div>
              </li>
            ))}
          </ol>
          <div style={{ display: "flex", gap: 8 }}>
            <button
              type="button"
              disabled={!tray.length || sending || backupMode}
              onClick={sendTray}
              style={{ ...hudButton(phone), background: PALETTE.primaryBg, color: PALETTE.primaryInk, opacity: !tray.length || sending ? 0.55 : 1 }}
            >
              {sending ? "Sending…" : `Send to bot (${tray.length})`}
            </button>
            <button
              type="button"
              onClick={() => {
                setTray([]);
                setQueued({});
              }}
              style={hudButton(phone)}
            >
              Clear
            </button>
          </div>
        </section>
      )}

      {help && (
        <section data-parent-layout="help-panel" role="dialog" className="outpost-sheet-enter" style={sheet(phone)} aria-label="Help">
          <header style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <strong>How this board works</strong>
            <button type="button" onClick={() => setHelp(false)} style={hudButton(phone)}>
              Close
            </button>
          </header>
          <ul style={{ lineHeight: 1.45, color: PALETTE.text2, paddingLeft: 18, fontSize: "var(--text-sm)", display: "grid", gap: 6 }}>
            <li>Each figure is one bot across the canyon levels. Red outpost: Vance, Jax, Mira, Orin, Nova, and Echo. Blue outpost: Rhee, Kael, and Sol.</li>
            <li>The refresh button on a spot asks for that bot only, at most once every five minutes.</li>
            <li>Opening the page and automatic polling only read saved data in SQLite.</li>
            <li>Approve, reject, ask, pause, run, and cancel go into the tray. Send posts them to the webhook.</li>
            <li>Keys 1–9 open a spot on the Chat tab. R refreshes the open spot. Esc closes. ? toggles this note.</li>
            <li>Shootout plays a red-versus-blue gunfight. Aim lets you pick a shooter and a target.</li>
            <li>Fights and Sound toggles persist on this device. Voice clips unlock after your first tap.</li>
          </ul>
        </section>
      )}

      {(fightLabel || caption) && (
        <div
          role="status"
          style={{
            position: "absolute",
            left: "50%",
            bottom: phone ? 118 : 114,
            transform: "translateX(-50%)",
            zIndex: 18,
            maxWidth: "min(560px, calc(100% - 24px))",
            display: "grid",
            gap: 6,
            justifyItems: "center",
            pointerEvents: "none",
          }}
        >
          {fightLabel && (
            <div style={{ background: PALETTE.chip, color: "#efe9df", borderRadius: "var(--radius-pill)", padding: "6px 12px", fontSize: 13, fontWeight: 700, border: `1px solid ${PALETTE.divider}` }}>
              {fightLabel}
            </div>
          )}
          {caption && (
            <div style={{ background: "#1b2430", color: "#eef2f7", borderRadius: "var(--radius-md)", padding: "8px 12px", fontSize: 13, lineHeight: 1.4, boxShadow: "var(--shadow-chip)" }}>
              <strong>{caption.name}.</strong> {caption.text}
            </div>
          )}
        </div>
      )}

      {toast && (
        <div
          role="status"
          style={{
            position: "absolute",
            left: "50%",
            bottom: phone ? 76 : 78,
            transform: "translateX(-50%)",
            zIndex: 40,
            maxWidth: "min(560px, calc(100% - 24px))",
            background: "var(--bg-banner-ok)",
            color: "var(--ink-banner-ok)",
            borderRadius: "var(--radius-md)",
            padding: "10px 14px",
            fontSize: 13,
            lineHeight: 1.4,
            boxShadow: "var(--shadow-chip)",
          }}
        >
          {toast}
        </div>
      )}
          {padConnected && (selected || help || trayOpen) && (
        <div data-testid="pad-close-hint" style={{ position: "absolute", left: "50%", bottom: "calc(10px + env(safe-area-inset-bottom))", transform: "translateX(-50%)", zIndex: 60, pointerEvents: "none", padding: "4px 12px", borderRadius: 999, background: "#120c08cc", border: "1px solid #ffffff55", color: "#fff6ea", fontSize: 13, fontWeight: 700 }}>B to close</div>
      )}
    </main>
  );
}

function pickExchange(): [SpotDef, SpotDef] {
  const reds = ROSTER.filter((spot) => spot.base === "red" && spot.fights !== false);
  const blues = ROSTER.filter((spot) => spot.base === "blue" && spot.fights !== false);
  const red = reds[Math.floor(Math.random() * reds.length)];
  const blue = blues[Math.floor(Math.random() * blues.length)];
  return Math.random() < 0.5 ? [red, blue] : [blue, red];
}

function hudButton(phone: boolean): React.CSSProperties {
  return {
    font: "inherit",
    fontSize: phone ? 12 : 13,
    fontWeight: 700,
    border: `1px solid ${PALETTE.divider}`,
    borderRadius: "var(--radius-pill)",
    padding: phone ? "6px 12px" : "8px 12px",
    background: PALETTE.chip,
    color: "#efe9df",
    cursor: "pointer",
    minHeight: 44,
  };
}

function sheet(phone: boolean): React.CSSProperties {
  return {
    position: "absolute",
    zIndex: 30,
    left: phone ? 8 : "auto",
    right: phone ? 8 : 16,
    top: phone ? "auto" : 112,
    bottom: phone ? "calc(12px + env(safe-area-inset-bottom))" : "auto",
    width: phone ? "auto" : 390,
    maxHeight: "72dvh",
    overflow: "auto",
    background: PALETTE.panel,
    color: PALETTE.text,
    border: `1px solid ${PALETTE.divider}`,
    borderRadius: "var(--radius-lg)",
    padding: 16,
    boxShadow: "var(--shadow-panel)",
    backdropFilter: "blur(16px)",
  };
}
