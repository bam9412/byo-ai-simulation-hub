"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import CanyonFallback from "./CanyonFallback";
import ClassicCanvasBoard from "./ClassicCanvasBoard";
import ClassicHudArrange from "./ClassicHudArrange";
import { isPlayStationBrowser } from "../lib/classicCanvas/ps5Controls";
import ClassicRadioVoice from "./ClassicRadioVoice";
import type { CanyonAnchor, CanyonMeta } from "./Canyon";
import SpotPanel, { type PanelTab, type RefreshUi } from "./SpotPanel";
import { useGamepadClose } from "../lib/useGamepadClose";
import { useRadio } from "./useRadio";
import { onBotRespawn } from "../lib/canyonHub/respawnVoice";
import { botSig, formatWhen } from "../lib/format";
import { boardPollMs } from "../lib/poll";
import { ROSTER, rosterById, type SpotDef } from "../lib/roster";
import { FIGHT_CLOCK, openerLine, resolveShot, type SkirmishCue } from "../lib/skirmish";
import { PALETTE } from "../lib/theme";
import type { Dashboard } from "../lib/types";

const Canyon = dynamic(() => import("./Canyon"), { ssr: false });

const SOUND_KEY = "outposthub:sound";
const FIGHT_KEY = "outposthub:idle-fights";

type TrayItem = { key: string; line: string; label: string };
type Layout = "pending" | "phone" | "desk";

export default function OutpostApp({ initial, onSwitchToHub }: { initial: Dashboard; onSwitchToHub?: () => void }) {
  const [data, setData] = useState(initial);
  const [layout, setLayout] = useState<Layout>("pending");
  const classicHudRoot = useRef<HTMLElement>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [tab, setTab] = useState<PanelTab>("chat");
  const [filter, setFilter] = useState<"all" | "red" | "blue">("all");
  const [webgl, setWebgl] = useState(true);
  // PS5 browser: always use the lightweight pure-2D canvas Classic board (no WebGL), even if WebGL exists.
  const [ps5Board, setPs5Board] = useState(false);
  // 2D canvas board: auto-hide the sample-data / live-sections banner after ~7 s.
  const [bannerVisible, setBannerVisible] = useState(true);
  useEffect(() => {
    const t = window.setTimeout(() => setBannerVisible(false), 7000);
    return () => window.clearTimeout(t);
  }, []);
  useEffect(() => {
    try {
      setPs5Board(isPlayStationBrowser(navigator.userAgent, window.location.search));
    } catch {
      setPs5Board(false);
    }
  }, []);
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
  const { play, caption } = useRadio(soundOn);
  const plateRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const anchors = useRef<Record<string, CanyonAnchor>>({});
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
    const label = kind === "exchange"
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
    const read = () => setLayout(window.innerWidth < 640 ? "phone" : "desk");
    read();
    window.addEventListener("resize", read);
    return () => window.removeEventListener("resize", read);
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

  const hot = Object.values(refresh).some((item) => item.phase === "waiting");
  useEffect(() => {
    let cancel = false;
    let timer = 0;
    async function pull() {
      if (cancel || document.visibilityState === "hidden") return;
      try {
        const response = await fetch("/api/data", { cache: "no-store" });
        if (!response.ok) throw new Error(String(response.status));
        const next = (await response.json()) as Dashboard;
        if (cancel) return;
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
        if (!cancel) setPollError("Couldn't reload the saved board. The last snapshot is still showing. This check does not wake a bot.");
      }
    }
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
  }, [hot]);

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

  const onSpotTap = useCallback((id: string) => {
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
  }, [aimShooter, aiming, play]);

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

  const requestRefresh = useCallback(async (id: string) => {
    const current = data.bots.find((item) => item.id === id);
    const spot = rosterById(id);
    if (!current || !spot) return;
    const existing = refreshRef.current[id];
    if (existing && existing.until > Date.now() && (existing.phase === "waiting" || existing.phase === "limited" || existing.phase === "sending")) return;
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
        setRefresh((prev) => ({ ...prev, [id]: { phase: "limited", sig, until: Date.now() + (Number(body.waitMs) || 0), error: body.error } }));
        showToast(body.error || `${spot.name} was already requested.`);
        return;
      }
      if (!response.ok) {
        setRefresh((prev) => ({ ...prev, [id]: { phase: "error", sig, until: 0, error: body.error || `Error ${response.status}` } }));
        showToast(body.error || "The refresh request was not sent.");
        return;
      }
      setRefresh((prev) => ({ ...prev, [id]: { phase: "waiting", sig, until: Date.now() + (Number(body.waitMs) || 300000) } }));
      showToast(`Refresh request sent for ${spot.name}. Only that spot was asked.`);
    } catch {
      setRefresh((prev) => ({ ...prev, [id]: { phase: "error", sig, until: 0, error: "Could not reach the server" } }));
      showToast("Could not reach the server. No bot was asked.");
    }
  }, [data.bots, showToast]);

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
      if (spot) onSpotTap(spot.id);
      if (spot) return;
      if ((event.key === "r" || event.key === "R") && selected) {
        event.preventDefault();
        requestRefresh(selected);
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
  }, []);
  const padConnected = useGamepadClose({ anyOpen: true, onClose: closeFromPad });


  const applyAnchors = useCallback(() => {
    for (const spot of ROSTER) {
      const node = plateRefs.current[spot.id];
      const anchor = anchors.current[spot.id];
      if (!node || !anchor) continue;
      node.style.left = `${anchor.x}px`;
      node.style.top = `${anchor.y}px`;
      node.style.opacity = anchor.visible ? "1" : "0";
    }
  }, []);

  useLayoutEffect(() => {
    applyAnchors();
  });

  const onAnchors = useCallback((list: CanyonAnchor[]) => {
    for (const anchor of list) anchors.current[anchor.id] = anchor;
    applyAnchors();
  }, [applyAnchors]);

  const meta = useMemo(() => {
    const out: Record<string, CanyonMeta> = {};
    for (const item of data.bots) {
      out[item.id] = {
        status: item.status,
        pending: item.pending.length,
        selected: item.id === selected,
        dim: filter !== "all" && item.base !== filter,
      };
    }
    return out;
  }, [data.bots, filter, selected]);

  function queueItem(line: string, key: string, label: string) {
    setTray((items) => items.some((item) => item.key === key) ? items : [...items, { key, line, label }]);
    setQueued((prev) => ({ ...prev, [key]: true }));
    setTrayOpen(true);
    showToast(`Added to the tray: ${label}`);
  }

  async function sendTray() {
    if (!tray.length || sending) return;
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

  return (
    <main
      ref={classicHudRoot}
      data-layout={layout}
      data-testid={selected ? "outpost-spot" : "outpost-overview"}
      style={{
        height: "100vh",
        maxHeight: "100vh",
        position: "relative",
        overflow: "hidden",
        background: `linear-gradient(${PALETTE.skyTop}, ${PALETTE.skyHorizon} 46%, ${PALETTE.sand})`,
        fontFamily: PALETTE.font,
      }}
    >
      <style>{".bg-canvas2d [data-outpost-3donly]{display:none !important}\n.bg-ps5 [data-outpost-top]{padding:24px 24px 0 !important}"}</style>
      <ClassicRadioVoice top={(!webgl || ps5Board) ? (phone ? 196 : 152) : phone ? 150 : 118} />
      {webgl && !ps5Board ? (
        <Canyon focusId={selected} aimId={aimShooter} skirmish={skirmish} meta={meta} paused={Boolean(selected || help || trayOpen)} phone={phone} onPick={onSpotTap} onAnchors={onAnchors} onReady={() => setWebgl(true)} onFail={() => setWebgl(false)} />
      ) : (
        <ClassicCanvasBoard bots={data.bots} onOpenBot={onSpotTap} radioVoice={false} />
      )}

      <div data-outpost-top="" style={{ position: "absolute", top: 0, left: 0, right: 0, zIndex: 12, padding: phone ? "8px 8px 0" : "12px 16px 0", display: "grid", gap: 8, pointerEvents: "none" }}>
        <div style={{ display: "flex", gap: 8, alignItems: "center", pointerEvents: "auto", flexWrap: "wrap" }}>
          <div data-classic-layout="board-chip" style={{ background: "rgba(20,20,20,0.9)", color: "#fff", borderRadius: 999, padding: phone ? "8px 12px" : "8px 14px", display: "flex", gap: 8, alignItems: "baseline" }}>
            <strong style={{ letterSpacing: "0.08em", fontSize: phone ? 13 : 14 }}>OUTPOST HUB</strong>
            {!phone && <span style={{ color: PALETTE.text3, fontSize: 12 }}>Red outpost faces blue</span>}
          </div>
          {(["all", "red", "blue"] as const).map((base) => (
            <button
              key={base}
              data-classic-layout={"filter-" + base}
              onClick={() => setFilter(base)}
              style={{
                pointerEvents: "auto",
                font: "inherit",
                fontSize: 13,
                fontWeight: 700,
                borderRadius: 999,
                border: "1px solid transparent",
                padding: "8px 12px",
                cursor: "pointer",
                background: filter === base ? "#fff" : "rgba(20,20,20,0.88)",
                color: filter === base ? "#14110e" : "#fff",
              }}
            >
              {base === "all" ? "All" : base === "red" ? "Red" : "Blue"}
            </button>
          ))}
          <div style={{ marginLeft: "auto", display: "flex", gap: 8, pointerEvents: "auto" }}>
            <div data-classic-layout="usage" style={{ background: "rgba(20,20,20,0.9)", color: "#fff", borderRadius: 999, padding: "8px 12px", fontSize: 13 }}>
              {data.usage.weeklySource === "account-limit" ? `${data.usage.weeklyPct}% account week` : "Weekly usage unavailable"}
            </div>
            <button data-classic-layout="tray" aria-label="Command tray" onClick={() => setTrayOpen((open) => !open)} style={hudButton()}>Tray {tray.length}</button>
            <button data-classic-layout="help" aria-label="Help" onClick={() => setHelp(true)} style={hudButton()}>?</button>
            {onSwitchToHub && (
              <button
                type="button"
                data-classic-layout="switch-3d" data-testid="switch-to-3d-hub"
                onClick={onSwitchToHub}
                style={{
                  ...hudButton(),
                  border: "1px solid rgba(255,255,255,0.45)",
                  background: "rgba(32, 22, 13, 0.92)",
                  color: "#fff6ea",
                  fontWeight: 800,
                }}
              >
                3D Hub
              </button>
            )}
          </div>
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", pointerEvents: "auto" }}>
          <button data-classic-layout="shootout" data-outpost-3donly="" data-testid="shootout" aria-label="Random shootout" onClick={() => { const [a, b] = pickExchange(); beginRef.current(a, b, false); }} style={hudButton()}>Shootout</button>
          <button data-classic-layout="aim" data-outpost-3donly="" data-testid="aim" aria-pressed={aiming} onClick={() => { setAiming((on) => !on); setAimShooter(null); }} style={{ ...hudButton(), background: aiming ? "#fff" : "rgba(44,44,46,0.95)", color: aiming ? "#14110e" : "#fff" }}>Aim</button>
          <button
            data-classic-layout="sound" data-testid="sound-toggle"
            aria-pressed={soundOn}
            onClick={() => {
              const next = !soundOn;
              setSoundOn(next);
              try { localStorage.setItem(SOUND_KEY, next ? "on" : "off"); } catch { /* keep the toggle for this visit */ }
            }}
            style={hudButton()}
          >{soundOn ? "Sound" : "Muted"}</button>
          <button data-outpost-3donly=""
            data-classic-layout="fights" data-testid="idle-fights"
            aria-pressed={idleOn}
            onClick={() => {
              const next = !idleOn;
              setIdleOn(next);
              try { localStorage.setItem(FIGHT_KEY, next ? "on" : "off"); } catch { /* keep the toggle for this visit */ }
            }}
            style={hudButton()}
          >{idleOn ? "Fights" : "Fights off"}</button>
          {aiming && (
            <span style={{ color: "#fff", fontSize: 13, fontWeight: 650 }}>
              {aimShooter
                ? `Now tap who ${rosterById(aimShooter)?.name || "they"} shoots. Same team counts.`
                : "Tap a shooter, then a target. Same team counts."}
            </span>
          )}
        </div>
        <div data-outpost-banner="" aria-hidden={(!webgl || ps5Board) && !bannerVisible} style={{ transition: "opacity 0.8s ease", opacity: (!webgl || ps5Board) && !bannerVisible ? 0 : 1, pointerEvents: "none", background: sampleCount ? "rgba(245,166,35,0.95)" : "rgba(20,20,20,0.88)", color: sampleCount ? "#1a1208" : "#fff", borderRadius: 12, padding: "7px 12px", fontSize: phone ? 12 : 13, lineHeight: 1.35, fontWeight: 650 }}>
          {sampleCount === data.bots.length
            ? "Sample data. Opening this page does not wake a bot. Refresh on a spot asks for that bot only."
            : sampleCount
              ? `${sampleCount} spots are still sample data. A refresh writes only the spot you press.`
              : "Live sections. Opening this page does not wake a bot. Refresh on a spot asks for that bot only."}
          {!phone && <span> · Updated {formatWhen(data.updatedAt)} · {data.timezone}</span>}
        </div>
        {pollError && <div style={{ background: "#3a1a1d", color: "#ffd0d4", borderRadius: 12, padding: "7px 12px", fontSize: 13 }}>{pollError}</div>}
      </div>

      <div style={{ position: "absolute", inset: 0, pointerEvents: "none", zIndex: 5 }} hidden={!webgl || ps5Board}>
        {data.bots.map((item) => {
          const spot = rosterById(item.id);
          if (!spot) return null;
          const dim = filter !== "all" && item.base !== filter;
          const aimed = aimShooter === item.id;
          return (
            <div
              key={item.id}
              ref={(node) => { plateRefs.current[item.id] = node; }}
              style={{
                position: "absolute",
                left: `${spot.fx}%`,
                top: `${spot.fy}%`,
                transform: "translate(-50%, -120%)",
                display: "flex",
                alignItems: "stretch",
                gap: 4,
                maxWidth: phone ? 132 : 230,
                padding: "4px 4px 4px 8px",
                borderRadius: 14,
                background: "rgba(20,20,20,0.92)",
                color: "#fff",
                borderTop: `1px solid ${aimed ? "#e6c56a" : item.id === selected ? (item.base === "red" ? PALETTE.red : PALETTE.blue) : "#3b3b3d"}`,
                borderRight: `1px solid ${aimed ? "#e6c56a" : item.id === selected ? (item.base === "red" ? PALETTE.red : PALETTE.blue) : "#3b3b3d"}`,
                borderBottom: `1px solid ${aimed ? "#e6c56a" : item.id === selected ? (item.base === "red" ? PALETTE.red : PALETTE.blue) : "#3b3b3d"}`,
                borderLeft: `4px solid ${item.base === "red" ? PALETTE.red : PALETTE.blue}`,
                boxShadow: "0 10px 24px rgba(0,0,0,0.28)",
                pointerEvents: "auto",
                opacity: dim ? 0.45 : 1,
              }}
            >
              <button
                data-testid={`spot-${spot.slug}`}
                onClick={() => onSpotTap(item.id)}
                style={{ font: "inherit", color: "inherit", background: "transparent", border: 0, textAlign: "left", cursor: "pointer", minWidth: 0, padding: "4px 2px" }}
              >
                <span style={{ display: "flex", gap: 6, alignItems: "center" }}>
                  <i style={{ width: 8, height: 8, borderRadius: 99, background: item.base === "red" ? PALETTE.red : PALETTE.blue, display: "inline-block" }} />
                  <strong style={{ fontSize: phone ? 13 : 14 }}>{item.name}</strong>
                  {aimed && <span style={{ fontSize: 10, fontWeight: 800, background: "#e6c56a", color: "#1a1208", borderRadius: 999, padding: "1px 5px" }}>AIM</span>}
                  {(item.sample || !item.stored) && <span style={{ fontSize: 10, fontWeight: 800, background: "#f5a623", color: "#1a1208", borderRadius: 999, padding: "1px 5px" }}>SAMPLE</span>}
                  {item.pending.length > 0 && <span style={{ fontSize: 10, fontWeight: 800, background: PALETTE.accent, borderRadius: 999, padding: "1px 5px" }}>{item.pending.length}</span>}
                </span>
                {!phone && <span style={{ display: "block", color: PALETTE.text3, fontSize: 11, marginTop: 1 }}>{item.role}</span>}
              </button>
              <button
                data-testid={`refresh-${spot.slug}`}
                aria-label={`Refresh ${item.name} only`}
                onClick={() => requestRefresh(item.id)}
                style={{ width: phone ? 44 : 36, minHeight: 44, borderRadius: 12, border: 0, background: PALETTE.control, color: "#fff", font: "inherit", fontSize: 18, cursor: "pointer" }}
              >
                ⟳
              </button>
            </div>
          );
        })}
      </div>

      {bot && (
        <SpotPanel
          bot={bot}
          phone={phone}
          tab={tab}
          now={now}
          refresh={refresh[bot.id]}
          sent={sent}
          queued={queued}
          onTab={setTab}
          onClose={() => setSelected(null)}
          onRefresh={() => requestRefresh(bot.id)}
          onQueue={queueItem}
          onClearTask={(id, index, all) => void clearTask(id, index, all)}
          talkEnabled={webgl && !(typeof navigator !== "undefined" && /PlayStation/i.test(navigator.userAgent))}
        />
      )}

      <div
        hidden={!webgl || ps5Board}
        style={{
          position: "absolute",
          left: phone ? 8 : 16,
          right: phone ? 8 : bot && !phone ? 436 : 16,
          bottom: phone ? "calc(10px + env(safe-area-inset-bottom))" : 14,
          zIndex: 11,
          height: phone ? 64 : 54,
          borderRadius: 18,
          background: "rgba(20,20,20,0.9)",
          color: "#fff",
          display: !webgl || ps5Board ? "none" : "flex",
          alignItems: "center",
          gap: 10,
          padding: "0 14px",
          pointerEvents: "none",
        }}
      >
        <span style={{ width: 8, height: 8, borderRadius: 99, background: "#ff4d5e", boxShadow: "0 0 0 4px rgba(255,77,94,0.2)", flex: "0 0 auto" }} />
        <span style={{ fontSize: 13, lineHeight: 1.3, display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden" }}>
          {latest ? `${latest.name} · ${latest.time} · ${latest.text}` : "No activity stored yet."}
        </span>
      </div>

      {trayOpen && (
        <section style={sheet(phone)} aria-label="Command tray">
          <header style={{ display: "flex", justifyContent: "space-between", gap: 8, alignItems: "center" }}>
            <strong>Tray · {tray.length}</strong>
            <button onClick={() => setTrayOpen(false)} style={hudButton()}>Close</button>
          </header>
          {tray.length === 0 && <p style={{ color: PALETTE.text2 }}>Nothing queued. Spot buttons add requests. Send is what reaches the webhook.</p>}
          <ol style={{ margin: "8px 0", paddingLeft: 18, display: "grid", gap: 8 }}>
            {tray.map((item, index) => (
              <li key={item.key}>
                <div style={{ fontWeight: 700 }}>{item.label}</div>
                <div style={{ color: PALETTE.text2, fontSize: 13 }}>{index + 1}. {item.line}</div>
              </li>
            ))}
          </ol>
          <div style={{ display: "flex", gap: 8 }}>
            <button disabled={!tray.length || sending} onClick={sendTray} style={{ ...hudButton(), background: "#fff", color: "#14110e" }}>{sending ? "Sending…" : `Send to bot (${tray.length})`}</button>
            <button onClick={() => { setTray([]); setQueued({}); }} style={hudButton()}>Clear</button>
          </div>
        </section>
      )}

      {help && (
        <section style={sheet(phone)} aria-label="Help">
          <header style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <strong>How this board works</strong>
            <button onClick={() => setHelp(false)} style={hudButton()}>Close</button>
          </header>
          <ul style={{ lineHeight: 1.45, color: PALETTE.text2, paddingLeft: 18 }}>
            <li>Each figure is one bot. Red outpost: Vance, Jax, Mira, Orin, Nova, and Echo in the tank. Blue outpost: Rhee, Kael, and Sol.</li>
            <li>The refresh button on a spot asks for that bot only, at most once every five minutes.</li>
            <li>Opening the page and the automatic check only read the saved JSON.</li>
            <li>Approve, reject, ask, pause, run, and cancel go into the tray. Send posts them to the webhook.</li>
            <li>Keys 1–9 open a spot on the Chat tab. R refreshes the open spot. Esc closes. ? toggles this note.</li>
            <li>Shootout plays a short red-versus-blue gunfight on this screen. Aim, then tap one figure and another, including a teammate or Echo in her tank.</li>
            <li>Fights turns the rare idle skirmish on or off. Sound turns the radio on or off. Both choices stay on this device. Lines wait for the first tap.</li>
          </ul>
        </section>
      )}

      {(fightLabel || caption) && (
        <div role="status" style={{ position: "absolute", left: "50%", bottom: phone ? 132 : 118, transform: "translateX(-50%)", zIndex: 18, maxWidth: "min(560px, calc(100% - 24px))", display: "grid", gap: 6, justifyItems: "center", pointerEvents: "none" }}>
          {fightLabel && <div style={{ background: "rgba(20,20,20,0.9)", color: "#fff", borderRadius: 999, padding: "6px 12px", fontSize: 13, fontWeight: 700 }}>{fightLabel}</div>}
          {caption && <div style={{ background: "#1c2430", color: "#f4f7fb", borderRadius: 14, padding: "8px 12px", fontSize: 13, lineHeight: 1.4 }}><strong>{caption.name}.</strong> {caption.text}</div>}
        </div>
      )}

      {toast && (
        <div role="status" style={{ position: "absolute", left: "50%", bottom: phone ? 88 : 84, transform: "translateX(-50%)", zIndex: 40, maxWidth: "min(560px, calc(100% - 24px))", background: "#17301f", color: "#fff", borderRadius: 14, padding: "10px 12px", fontSize: 13, lineHeight: 1.4 }}>
          {toast}
        </div>
      )}
          {padConnected && (selected || help || trayOpen) && (
        <div data-testid="pad-close-hint" style={{ position: "absolute", left: "50%", bottom: "calc(10px + env(safe-area-inset-bottom))", transform: "translateX(-50%)", zIndex: 60, pointerEvents: "none", padding: "4px 12px", borderRadius: 999, background: "#120c08cc", border: "1px solid #ffffff55", color: "#fff6ea", fontSize: 13, fontWeight: 700 }}>B to close</div>
      )}
          <ClassicHudArrange rootRef={classicHudRoot} />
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

function hudButton(): React.CSSProperties {
  return {
    font: "inherit",
    fontSize: 13,
    fontWeight: 700,
    border: 0,
    borderRadius: 999,
    padding: "8px 12px",
    background: "rgba(44,44,46,0.95)",
    color: "#fff",
    cursor: "pointer",
    minHeight: 36,
  };
}

function sheet(phone: boolean): React.CSSProperties {
  return {
    position: "absolute",
    zIndex: 30,
    left: phone ? 8 : "auto",
    right: phone ? 8 : 16,
    top: phone ? "auto" : 108,
    bottom: phone ? "calc(12px + env(safe-area-inset-bottom))" : "auto",
    width: phone ? "auto" : 380,
    maxHeight: phone ? "70%" : "70%",
    overflow: "auto",
    background: "rgba(20,20,20,0.96)",
    color: "#fff",
    borderRadius: 16,
    padding: 14,
    boxShadow: "0 16px 40px rgba(0,0,0,0.35)",
  };
}
