"use client";
import { clipExists, speakText } from "../lib/speech";

import { useEffect, useRef, useState } from "react";
import { buildClassicMap, castRays, isBlocked, type RaySprite } from "../lib/classicCanvas/raycast";
import { clampGridToFloor, gridToHub, hubToGrid, mapShot, yawFromHub, yawToHub } from "../lib/canyonHub/coordMap";
import { startPresenceSync, type PresenceSync, type RemotePlayer } from "../lib/canyonHub/presence2d";
import { createTrack, pushSample, sampleTrack, type SmoothTrack } from "../lib/canyonHub/remoteSmooth";
import { findShotTarget } from "../lib/canyonHub/presence";
import {
  createCombatBots, fireWeapon, isDown, nextWeapon, respawnIn, tickCombat, topDownFacing, tracerDistance, tickBotReturnFire, createPlayerCombat, tickPlayerCombat, isPlayerDown, WEAPONS, type BotShotEvent, type CombatBot, type WeaponId,
} from "../lib/classicCanvas/combat2d";
import {
  isPlayStationBrowser, isPs5ControlCode, ps5Action, ps5HintText, ps5KeyCode, Ps5HoldTracker, PS5_KEYS,
} from "../lib/classicCanvas/ps5Controls";
import { drawRoverTop, exitSpot, nearRover, stepRover, type Rover } from "../lib/classicCanvas/rover2d";
import { buildTickerLines, type TickerBot } from "../lib/classicCanvas/ticker";
import { pickVoiceLine, voiceCaptionText } from "../lib/voiceBank";
import ClassicRadioVoice from "./ClassicRadioVoice";

// PS5-browser-friendly 2D Classic board: pure 2D canvas (no WebGL / WASM / Gamepad API).
// Overview "2D Map" + first-person "Doom" raycaster, keyboard + clickable on-screen controls.
//
// Combat: bots have main server (pistol / shotgun / rocket), show main server bars, flash when hit, get knocked
// out and respawn. Previously shotHits() only decided the hit spark, so bot health never changed.
// PS5 DualSense keycodes (116-119, D-pad 37-40), the control-hint pill and TV safe-area insets
// are only active when isPlayStationBrowser() is true.

type Mode = "map" | "doom";
type Btn = "up" | "down" | "left" | "right" | "sl" | "sr";
type BoardBot = { id: string; name: string } & Partial<TickerBot>;

const BTN: React.CSSProperties = {
  minWidth: 58,
  minHeight: 58,
  margin: 3,
  fontSize: 20,
  fontWeight: 800,
  background: "rgba(24,18,12,0.88)",
  color: "#fff6ea",
  border: "2px solid rgba(255,255,255,0.55)",
  borderRadius: 10,
  cursor: "pointer",
  touchAction: "manipulation",
};
const SMALL: React.CSSProperties = { ...BTN, minWidth: 0, minHeight: 44, padding: "6px 14px", fontSize: 16 };
const TINY: React.CSSProperties = { ...SMALL, minHeight: 36, padding: "4px 10px", fontSize: 14, margin: 2 };

const PS5_SAFE_CSS = [
  ".bg-ps5 [data-bg-edge='tl']{left:24px !important}",
  ".bg-ps5 [data-bg-edge='tr']{right:24px !important}",
  ".bg-ps5 [data-bg-edge='tr2']{right:160px !important}",
  ".bg-ps5 [data-bg-edge='hp']{left:248px !important}",
  ".bg-ps5 [data-bg-edge='bl']{left:24px !important;bottom:24px !important}",
  ".bg-ps5 [data-bg-edge='br']{right:24px !important;bottom:24px !important}",
  ".bg-ps5 [data-testid='ps5-hint-pill']{bottom:24px !important}",
  ".bg-ps5 [data-testid='classic-canvas-ticker']{left:24px !important}",
].join("\n");
// Layout for the 2D canvas board under OutpostApp's own top bar (title/filters row + button row,
// about 104px; phones wrap, so start lower). Keeps the board HUD from covering the app bar.
const CANVAS_LAYOUT_CSS = [
  "[data-bg-edge='tl']{top:152px !important;display:flex;align-items:center}",
  "[data-bg-edge='hp']{top:152px !important;left:236px !important}",
  "[data-testid='classic-canvas-ticker']{top:212px !important}",
  "[data-bg-edge='tr']{top:152px !important}",
  "[data-bg-edge='tr2']{top:196px !important;right:150px !important}",
  "[data-bg-edge='hint']{display:none !important}",
  "[data-bg-fade]{transition:opacity 0.8s ease}",
  "@media (max-width: 699px){[data-bg-edge='tl']{top:196px !important}[data-bg-edge='hp']{top:196px !important;left:236px !important}[data-testid='classic-canvas-ticker']{top:256px !important}[data-bg-edge='tr']{top:196px !important}[data-bg-edge='tr2']{top:240px !important}}",
].join("\n");

type Hud = { weapon: WeaponId; kills: number; driving: boolean; nearHog: boolean; selected: string | null; caption: string | null; hitKind: "none" | "hit" | "kill" };

export default function ClassicCanvasBoard(props: { bots: BoardBot[]; onOpenBot: (botId: string) => void; radioVoice?: boolean }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [mode, setModeState] = useState<Mode>("map");
  const [nearName, setNearName] = useState<string | null>(null);
  const modeRef = useRef<Mode>("map");
  const keys = useRef<Set<string>>(new Set());
  const held = useRef<Set<Btn>>(new Set());
  const interactQueued = useRef(false);
  const fireQueued = useRef(false);
  const weaponQueued = useRef<WeaponId | "next" | null>(null);
  const hogQueued = useRef(false);
  const hornQueued = useRef(false);
  const voiceQueued = useRef<"selected" | "banter" | null>(null);
  const [online, setOnline] = useState(1);
  const [myHp, setMyHp] = useState(100);
  const [myDown, setMyDown] = useState(false);
  const [ps5, setPs5] = useState(false);
  const [hud, setHud] = useState<Hud>({ weapon: "pistol", kills: 0, driving: false, nearHog: false, selected: null, caption: null, hitKind: "none" });
  const openRef = useRef(props.onOpenBot);
  const botsRef = useRef(props.bots);
  openRef.current = props.onOpenBot;
  botsRef.current = props.bots;
  const view = useRef({ ox: 0, oy: 0, cell: 1 });

  const setMode = (m: Mode) => {
    modeRef.current = m;
    setModeState(m);
  };
  const toggleMode = () => setMode(modeRef.current === "map" ? "doom" : "map");

  const idFor = (label: string) => {
    const hit = botsRef.current.find((b) => b.name.toLowerCase() === label.toLowerCase());
    return hit ? hit.id : null;
  };

  useEffect(() => {
    let on = false;
    try {
      on = isPlayStationBrowser(navigator.userAgent, window.location.search);
    } catch {
      on = false;
    }
    setPs5(on);
    if (on) document.documentElement.classList.add("bg-ps5");
    document.documentElement.classList.add("bg-canvas2d");
    return () => { document.documentElement.classList.remove("bg-ps5"); document.documentElement.classList.remove("bg-canvas2d"); };
  }, []);
  const ps5Ref = useRef(false);
  ps5Ref.current = ps5;
  // Auto-hide the "PS5 mode" banner and the DualSense hint pill after ~7 s.
  const [hintsVisible, setHintsVisible] = useState(true);
  useEffect(() => {
    const t = window.setTimeout(() => setHintsVisible(false), 7000);
    return () => window.clearTimeout(t);
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const world = buildClassicMap();
    const map = world.map;
    const bots: RaySprite[] = world.bots;
    const combat: CombatBot[] = createCombatBots(bots);
    const combatOf = (label: string) => combat.find((c) => c.label === label) || null;
    let px = world.spawn.x;
    let pz = world.spawn.z;
    let yaw = world.spawn.yaw;
    let raf = 0;
    let bob = 0;
    let moving = false;
    let lastFire = -99;
    let lastHit = false;
    let hitMarkerUntil = 0;
    let killMarkerUntil = 0;
    let clock = 0;
    let weapon: WeaponId = "pistol";
    let kills = 0;
    let selectedIdx = -1;
    const hog: Rover = { x: 26.5, z: 13.5, yaw: Math.PI, occupied: false };
    if (isBlocked(map, hog.x, hog.z, 0.7)) { hog.x = 24.5; hog.z = 19.5; }
    let hogBump = 0;
    // ---- voice lines (existing Kokoro helmet-radio bank under /voices) ----
    let voiceAudio: HTMLAudioElement | null = null;
    let captionTimer = 0;
    let caption: string | null = null;
    const slugFor = (label: string) => {
      const id = idFor(label);
      return (id || label).toLowerCase();
    };
    const say = (label: string, line: string, delayMs = 0) => {
      window.setTimeout(() => {
        try {
          const slug = slugFor(label);
          const pick = pickVoiceLine(slug, line);
          if (!voiceAudio) voiceAudio = new Audio();
          const clipUrl = "/voices/" + slug + "/" + pick + ".mp3";
          void clipExists(clipUrl).then((hasClip) => {
            if (hasClip) {
              if (!voiceAudio) voiceAudio = new Audio();
              voiceAudio.src = clipUrl;
              void voiceAudio.play().catch(() => {});
            } else {
              speakText(voiceCaptionText(slug, pick), slug);
            }
          });
          caption = label + ": " + voiceCaptionText(slug, pick);
          window.clearTimeout(captionTimer);
          captionTimer = window.setTimeout(() => { caption = null; }, 4500);
        } catch {
          /* voice is optional */
        }
      }, delayMs);
    };
    // ---- Cross-platform multiplayer (shares /api/canyon/presence with the 3D hub) ----
    type RemoteDraw = { id: string; name: string; color: string; x: number; z: number; yaw: number; flashUntil: number; hp: number; down: boolean; hitUntil: number; track: SmoothTrack; hx: number; hz: number; hy: number };
    let remotes: RemoteDraw[] = [];
    type RemoteShot = { x: number; z: number; dx: number; dz: number; until: number };
    let remoteShots: RemoteShot[] = [];
    // Local top-down shot effects (tracers, muzzle flash, rocket blast)
    type LocalShotFx = { x: number; z: number; angle: number; len: number; until: number; start: number; weapon: WeaponId; hit: boolean; blast: { x: number; z: number } | null };
    let localShotFx: LocalShotFx[] = [];
    // Bot return fire
    const pc = createPlayerCombat();
    let botShots: BotShotEvent[] = [];
    let serverHp = 100;
    const botFlashUntil = new Map<string, number>();
    let botHitFlashUntil = 0;
    let lastShownHp = 100;
    const seenShots = new Set<string>();
    let sync: PresenceSync | null = null;
    let myHits = 0, myRespawns = 0, hurtUntil = 0, localDown = false;
    let latestRemoteHub: RemotePlayer[] = [];
    // Smooth remote motion: render ~260 ms in the past between received snapshots.
    const smoothRemotes = () => {
      const now = Date.now();
      for (const r of remotes) {
        const pose = sampleTrack(r.track, now);
        if (!pose) continue;
        const g = hubToGrid(pose.x, pose.z);
        const spot = clampGridToFloor(map, g.x, g.z);
        r.x = spot.x; r.z = spot.z; r.yaw = yawFromHub(pose.yaw, "grid");
      }
    };
    const onRemote = (players: RemotePlayer[]) => {
      const now = Date.now();
      latestRemoteHub = players;
      const prevFlash = new Map(remotes.map((r) => [r.id, r.flashUntil]));
      const next: RemoteDraw[] = [];
      for (const p of players) {
        if (!p || typeof p.x !== "number" || typeof p.z !== "number") continue;
        const g = hubToGrid(p.x, p.z);
        const spot = clampGridToFloor(map, g.x, g.z);
        let flashUntil = prevFlash.get(p.clientId) || 0;
        if (Array.isArray(p.shots)) {
          for (const sh of p.shots) {
            if (!sh || typeof sh.id !== "string" || seenShots.has(sh.id)) continue;
            seenShots.add(sh.id);
            if (now - sh.t > 2500) continue;
            flashUntil = now + 220;
            const o = mapShot({ ox: sh.ox, oy: sh.oy, oz: sh.oz, dx: sh.dx, dy: sh.dy, dz: sh.dz }, "hub", "grid");
            const og = hubToGrid(sh.ox, sh.oz);
            const dl = Math.hypot(o.dx, o.dz) || 1;
            remoteShots.push({ x: og.x, z: og.z, dx: o.dx / dl, dz: o.dz / dl, until: now + 450 });
          }
        }
        const prev = remotes.find((r) => r.id === p.clientId);
        const track = prev ? prev.track : createTrack();
        pushSample(track, { t: now, x: p.x, y: p.y || 0, z: p.z, yaw: p.yaw || 0 });
        const hp = typeof p.hp === "number" ? p.hp : 100;
        let hitUntil = prev ? prev.hitUntil : 0;
        if (prev && hp < prev.hp) hitUntil = now + 260;
        next.push({ id: p.clientId, name: p.name || "Pilot", color: p.color || "#4ade80", x: spot.x, z: spot.z, yaw: yawFromHub(p.yaw || 0, "grid"), flashUntil, hp, down: !!p.down, hitUntil, track, hx: p.x, hz: p.z, hy: p.y || 0 });
      }
      remotes = next;
      remoteShots = remoteShots.filter((sh) => sh.until > now).slice(-24);
      if (seenShots.size > 400) seenShots.clear();
    };
    sync = startPresenceSync({
      space: "grid",
      intervalMs: 220,
      getLocal: () => ({ x: px, z: pz, yaw, moving }),
      toHub: gridToHub,
      yawToHub: (y) => yawToHub(y, "grid"),
      onRemote: (players, count, you) => {
        onRemote(players);
        setOnline(count);
        if (you) {
          if (you.hits > myHits) { myHits = you.hits; hurtUntil = Date.now() + 300; }
          if (you.respawns > myRespawns) { myRespawns = you.respawns; px = world.spawn.x; pz = world.spawn.z; yaw = world.spawn.yaw; hog.occupied = false; }
          serverHp = you.hp;
          if (you.down) localDown = true;
          else if (!isPlayerDown(pc, Date.now())) localDown = false;
          setMyHp(Math.min(you.hp, Math.round(pc.hp)));
          setMyDown(!!you.down);
        }
      },
    });

    const hpColor = (hp: number) => (hp > 50 ? "#4ade80" : hp > 25 ? "#facc15" : "#ef4444");

    const drawRemoteMap = () => {
      const v = view.current;
      const now = Date.now();
      const s = v.cell * 0.8;
      for (const sh of remoteShots) {
        if (sh.until < now) continue;
        const X = v.ox + sh.x * v.cell, Y = v.oy + sh.z * v.cell;
        ctx.strokeStyle = "rgba(255,224,102," + Math.max(0.15, (sh.until - now) / 450).toFixed(2) + ")";
        ctx.lineWidth = Math.max(2, v.cell * 0.18);
        ctx.beginPath();
        ctx.moveTo(X, Y);
        ctx.lineTo(X + sh.dx * v.cell * 3, Y + sh.dz * v.cell * 3);
        ctx.stroke();
      }
      for (const r of remotes) {
        const X = v.ox + r.x * v.cell, Y = v.oy + r.z * v.cell;
        ctx.fillStyle = "rgba(0,0,0,0.25)";
        ctx.fillRect(X - s * 0.5, Y + s * 0.4, s, s * 0.22);
        ctx.fillStyle = r.color;
        ctx.fillRect(X - s * 0.42, Y - s * 0.42, s * 0.84, s * 0.84);
        ctx.strokeStyle = "#ffffff";
        ctx.lineWidth = 2;
        ctx.strokeRect(X - s * 0.42, Y - s * 0.42, s * 0.84, s * 0.84);
        ctx.beginPath();
        ctx.moveTo(X, Y);
        ctx.lineTo(X + Math.cos(r.yaw) * s * 1.15, Y + Math.sin(r.yaw) * s * 1.15);
        ctx.stroke();
        if (r.flashUntil > now) {
          const fx = X + Math.cos(r.yaw) * s * 1.3, fy = Y + Math.sin(r.yaw) * s * 1.3;
          ctx.fillStyle = "#fff27a";
          ctx.fillRect(fx - s * 0.25, fy - s * 0.25, s * 0.5, s * 0.5);
        }
        ctx.font = "bold " + Math.max(9, Math.round(v.cell * 0.55)) + "px Arial, sans-serif";
        ctx.textAlign = "center";
        ctx.lineWidth = 3;
        ctx.strokeStyle = "rgba(20,12,8,0.85)";
        ctx.strokeText(r.down ? r.name + " (down)" : r.name, X, Y - s * 0.65);
        ctx.fillStyle = "#ffffff";
        ctx.fillText(r.down ? r.name + " (down)" : r.name, X, Y - s * 0.65);
        const bw = s * 1.3, bh = Math.max(2, s * 0.16), by = Y - s * 1.25;
        ctx.fillStyle = "rgba(0,0,0,0.7)";
        ctx.fillRect(X - bw / 2 - 1, by - 1, bw + 2, bh + 2);
        ctx.fillStyle = hpColor(r.hp);
        ctx.fillRect(X - bw / 2, by, bw * Math.max(0, Math.min(1, r.hp / 100)), bh);
        if (r.hitUntil > now) { ctx.strokeStyle = "#ff3b3b"; ctx.lineWidth = 3; ctx.strokeRect(X - s * 0.55, Y - s * 0.55, s * 1.1, s * 1.1); }
      }
    };
    let last = performance.now();
    let lastNear: string | null = null;

    const resize = () => {
      if (modeRef.current === "doom") {
        canvas.width = 320;
        canvas.height = 180;
      } else {
        const cw = canvas.clientWidth || window.innerWidth || 960;
        const ch = canvas.clientHeight || window.innerHeight || 540;
        const scale = Math.min(1, 960 / cw);
        canvas.width = Math.max(1, Math.round(cw * scale));
        canvas.height = Math.max(1, Math.round(ch * scale));
      }
      ctx.imageSmoothingEnabled = false;
    };
    let lastMode: Mode = modeRef.current;
    resize();

    const selectedLabel = () => (selectedIdx >= 0 && selectedIdx < bots.length ? bots[selectedIdx].label : null);

    const nearest = () => {
      let best: RaySprite | null = null;
      let bd = 3;
      for (const b of bots) {
        const c = combatOf(b.label);
        if (c && isDown(c, Date.now())) continue;
        const d = Math.sqrt((b.x + 0.5 - px) * (b.x + 0.5 - px) + (b.z + 0.5 - pz) * (b.z + 0.5 - pz));
        if (d < bd) {
          bd = d;
          best = b;
        }
      }
      return best;
    };

    const drawMap = () => {
      const w = canvas.width;
      const h = canvas.height;
      const nowMs = Date.now();
      const cell = Math.min(w / map.w, h / map.h);
      const ox = (w - cell * map.w) / 2;
      const oy = (h - cell * map.h) / 2;
      view.current = { ox, oy, cell };
      ctx.fillStyle = "#b98f63";
      ctx.fillRect(0, 0, w, h);
      for (let z = 0; z < map.h; z++) {
        for (let x = 0; x < map.w; x++) {
          const c = map.cells[x + z * map.w];
          const X = ox + x * cell;
          const Y = oy + z * cell;
          if (c === 0) {
            ctx.fillStyle = (x + z) % 2 ? "#d6ae80" : "#dcb68a";
            ctx.fillRect(X, Y, cell + 0.5, cell + 0.5);
          } else {
            ctx.fillStyle = c === 1 ? "#7a4034" : c === 2 ? "#a8372e" : "#2a5fbf";
            ctx.fillRect(X, Y, cell + 0.5, cell + 0.5);
            ctx.fillStyle = "rgba(0,0,0,0.28)";
            ctx.fillRect(X, Y + cell * 0.78, cell + 0.5, cell * 0.22 + 0.5);
            ctx.fillStyle = "rgba(255,255,255,0.14)";
            ctx.fillRect(X, Y, cell + 0.5, Math.max(1, cell * 0.14));
          }
        }
      }
      ctx.fillStyle = "rgba(168,55,46,0.35)";
      ctx.fillRect(ox + 7 * cell, oy + 6 * cell, 9 * cell, 6 * cell);
      ctx.fillStyle = "rgba(42,95,191,0.35)";
      ctx.fillRect(ox + 33 * cell, oy + 20 * cell, 9 * cell, 6 * cell);
      ctx.textAlign = "center";
      ctx.font = "bold " + Math.max(10, Math.round(cell * 0.8)) + "px Arial, sans-serif";
      ctx.fillStyle = "#fff1e6";
      ctx.fillText("RED BASE", ox + 11.5 * cell, oy + 4.4 * cell);
      ctx.fillText("BLUE BASE", ox + 37.5 * cell, oy + 18.4 * cell);
      const s = cell * 0.8;
      drawRoverTop(ctx, hog, ox + hog.x * cell, oy + hog.z * cell, cell);
      const sel = selectedLabel();
      for (const b of bots) {
        const cb = combatOf(b.label);
        const down = !!cb && isDown(cb, nowMs);
        const X = ox + (b.x + 0.5) * cell;
        const Y = oy + (b.z + 0.5) * cell;
        if (sel === b.label) {
          ctx.strokeStyle = "#ffe066";
          ctx.lineWidth = 3;
          ctx.strokeRect(X - s * 0.8, Y - s * 0.95, s * 1.6, s * 1.9);
        }
        if (down) {
          // knocked out: flat blocky body lying on the ground
          ctx.fillStyle = "rgba(0,0,0,0.25)";
          ctx.fillRect(X - s * 0.7, Y + s * 0.1, s * 1.4, s * 0.25);
          ctx.fillStyle = b.color;
          ctx.globalAlpha = 0.6;
          ctx.fillRect(X - s * 0.65, Y - s * 0.12, s * 1.0, s * 0.3);
          ctx.fillRect(X + s * 0.38, Y - s * 0.16, s * 0.32, s * 0.36);
          ctx.globalAlpha = 1;
          ctx.font = "bold " + Math.max(9, Math.round(cell * 0.5)) + "px Arial, sans-serif";
          ctx.fillStyle = "#ffd0c8";
          ctx.fillText("KO " + Math.ceil(respawnIn(cb!, nowMs)) + "s", X, Y + s * 0.75);
          continue;
        }
        ctx.fillStyle = "rgba(0,0,0,0.25)";
        ctx.fillRect(X - s * 0.6, Y + s * 0.45, s * 1.2, s * 0.25);
        ctx.fillStyle = "#2c2624";
        ctx.fillRect(X - s * 0.35, Y + s * 0.2, s * 0.25, s * 0.35);
        ctx.fillRect(X + s * 0.1, Y + s * 0.2, s * 0.25, s * 0.35);
        ctx.fillStyle = cb && cb.hurtUntil > nowMs ? "#ffffff" : b.color;
        ctx.fillRect(X - s * 0.45, Y - s * 0.35, s * 0.9, s * 0.6);
        ctx.fillRect(X - s * 0.32, Y - s * 0.75, s * 0.64, s * 0.42);
        ctx.fillStyle = "#14171c";
        ctx.fillRect(X - s * 0.26, Y - s * 0.62, s * 0.52, s * 0.14);
        ctx.font = "bold " + Math.max(9, Math.round(cell * 0.62)) + "px Arial, sans-serif";
        ctx.lineWidth = 3;
        ctx.strokeStyle = "rgba(20,12,8,0.85)";
        ctx.strokeText(b.label, X, Y + s * 1.05);
        ctx.fillStyle = "#fff";
        ctx.fillText(b.label, X, Y + s * 1.05);
        if (cb) {
          const bw = s * 1.2, bh = Math.max(2, s * 0.16), by = Y - s * 1.0;
          ctx.fillStyle = "rgba(0,0,0,0.7)";
          ctx.fillRect(X - bw / 2 - 1, by - 1, bw + 2, bh + 2);
          ctx.fillStyle = hpColor(cb.hp);
          ctx.fillRect(X - bw / 2, by, bw * Math.max(0, Math.min(1, cb.hp / 100)), bh);
          if (cb.hurtUntil > nowMs) { ctx.strokeStyle = "#ff3b3b"; ctx.lineWidth = 2; ctx.strokeRect(X - s * 0.55, Y - s * 0.85, s * 1.1, s * 1.45); }
        }
      }
      // player
      const X = ox + px * cell;
      const Y = oy + pz * cell;
      if (!hog.occupied) {
        ctx.fillStyle = "#3f9f3a";
        ctx.fillRect(X - s * 0.4, Y - s * 0.4, s * 0.8, s * 0.8);
        ctx.strokeStyle = "#fff";
        ctx.lineWidth = 2;
        ctx.strokeRect(X - s * 0.4, Y - s * 0.4, s * 0.8, s * 0.8);
        ctx.beginPath();
        ctx.moveTo(X, Y);
        ctx.lineTo(X + Math.cos(yaw) * s * 1.1, Y + Math.sin(yaw) * s * 1.1);
        ctx.stroke();
        ctx.font = "bold " + Math.max(9, Math.round(cell * 0.55)) + "px Arial, sans-serif";
        ctx.fillStyle = "#eaffea";
        ctx.fillText("YOU", X, Y - s * 0.6);
      } else {
        ctx.font = "bold " + Math.max(9, Math.round(cell * 0.5)) + "px Arial, sans-serif";
        ctx.fillStyle = "#eaffea";
        ctx.fillText("YOU", ox + hog.x * cell, oy + hog.z * cell - cell * 0.9);
      }
      // bot return fire: red/orange tracers from the bot toward the player + bot muzzle flash
      for (const sh of botShots) {
        if (sh.until < nowMs) continue;
        const a = Math.max(0.25, (sh.until - nowMs) / 260);
        const X0 = ox + sh.fromX * cell, Y0 = oy + sh.fromZ * cell;
        const X1 = ox + sh.toX * cell, Y1 = oy + sh.toZ * cell;
        ctx.strokeStyle = (sh.hitPlayer ? "rgba(255,70,40," : "rgba(255,140,40,") + a.toFixed(2) + ")";
        ctx.lineWidth = Math.max(2, cell * 0.14);
        ctx.beginPath();
        ctx.moveTo(X0, Y0);
        ctx.lineTo(X1, Y1);
        ctx.stroke();
        const q = Math.max(3, cell * 0.3);
        ctx.fillStyle = "#fff27a";
        ctx.fillRect(X0 - q / 2, Y0 - q / 2, q, q);
      }
      if (botHitFlashUntil > nowMs && !hog.occupied) {
        ctx.strokeStyle = "#ff3b3b";
        ctx.lineWidth = 3;
        ctx.strokeRect(ox + px * cell - s * 0.6, oy + pz * cell - s * 0.6, s * 1.2, s * 1.2);
      }
      // local shots: blocky tracers, muzzle flash, rocket blast
      localShotFx = localShotFx.filter((f) => f.until > nowMs || (f.blast && nowMs - f.start < 420));
      for (const f of localShotFx) {
        const X0 = ox + f.x * cell, Y0 = oy + f.z * cell;
        const X1 = ox + (f.x + Math.cos(f.angle) * f.len) * cell, Y1 = oy + (f.z + Math.sin(f.angle) * f.len) * cell;
        if (f.until > nowMs) {
          const a = Math.max(0.2, (f.until - nowMs) / 170);
          ctx.strokeStyle = f.weapon === "rocket" ? "rgba(255,150,60," + a.toFixed(2) + ")" : "rgba(255,240,140," + a.toFixed(2) + ")";
          ctx.lineWidth = Math.max(2, cell * (f.weapon === "rocket" ? 0.22 : 0.12));
          ctx.beginPath();
          ctx.moveTo(X0, Y0);
          ctx.lineTo(X1, Y1);
          ctx.stroke();
          if (f.hit) {
            ctx.fillStyle = "#ff5a3c";
            const q = Math.max(3, cell * 0.22);
            ctx.fillRect(X1 - q / 2, Y1 - q / 2, q, q);
          }
          if (nowMs - f.start < 90) {
            const mx = ox + (px + Math.cos(yaw) * 0.55) * cell, my = oy + (pz + Math.sin(yaw) * 0.55) * cell;
            const q = Math.max(4, cell * 0.34);
            ctx.fillStyle = "#fff27a";
            ctx.fillRect(mx - q / 2, my - q / 2, q, q);
            ctx.fillStyle = "#ff9a2a";
            ctx.fillRect(mx - q / 4, my - q / 4, q / 2, q / 2);
          }
        }
        if (f.blast && nowMs - f.start < 420) {
          const t = (nowMs - f.start) / 420;
          const bx = ox + f.blast.x * cell, by = oy + f.blast.z * cell;
          const R = cell * (0.4 + 1.4 * t);
          ctx.globalAlpha = 1 - t;
          ctx.fillStyle = "#ff7a1a";
          ctx.fillRect(bx - R, by - R * 0.6, R * 2, R * 1.2);
          ctx.fillRect(bx - R * 0.6, by - R, R * 1.2, R * 2);
          ctx.fillStyle = "#ffe066";
          ctx.fillRect(bx - R * 0.4, by - R * 0.4, R * 0.8, R * 0.8);
          ctx.globalAlpha = 1;
        }
      }
      // hit marker beside the player
      if (!hog.occupied && (hitMarkerUntil > nowMs || killMarkerUntil > nowMs)) {
        const hx = ox + px * cell + cell * 0.7, hy = oy + pz * cell - cell * 0.7;
        ctx.strokeStyle = killMarkerUntil > nowMs ? "#ff3b3b" : "#ffffff";
        ctx.lineWidth = 2;
        ctx.beginPath();
        for (const [sx, sy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
          ctx.moveTo(hx + sx * 3, hy + sy * 3);
          ctx.lineTo(hx + sx * 7, hy + sy * 7);
        }
        ctx.stroke();
      }
      drawRemoteMap();
    };

    const drawGridLine = (
      c: CanvasRenderingContext2D, ex: number, ez: number, a: number, w: number, h: number,
      x0: number, z0: number, x1: number, z1: number,
      color = "#ffe066",
    ) => {
      const dirX = Math.cos(a), dirZ = Math.sin(a);
      const planeX = -dirZ * Math.tan(Math.PI / 6), planeZ = dirX * Math.tan(Math.PI / 6);
      const invDet = 1.0 / (planeX * dirZ - dirX * planeZ);
      const proj = (x: number, z: number) => {
        const sx = x - ex, sz = z - ez;
        const tx = invDet * (dirZ * sx - dirX * sz);
        const ty = invDet * (-planeZ * sx + planeX * sz);
        return { sx: (w / 2) * (1 + tx / ty), ty };
      };
      let p0 = proj(x0, z0), p1 = proj(x1, z1);
      if (p0.ty <= 0.2 && p1.ty <= 0.2) return;
      if (p0.ty <= 0.2) p0 = proj((x0 + x1) / 2, (z0 + z1) / 2);
      if (p1.ty <= 0.2) p1 = proj((x0 + x1) / 2, (z0 + z1) / 2);
      if (p0.ty <= 0.2 || p1.ty <= 0.2) return;
      c.strokeStyle = color;
      c.lineWidth = Math.max(1, Math.round(h / 180) * 2);
      c.beginPath();
      c.moveTo(p0.sx, h / 2 + (h / p0.ty) * 0.25);
      c.lineTo(p1.sx, h / 2 + (h / p1.ty) * 0.25);
      c.stroke();
    };

    // Blocky first-person Rover billboard for the Doom raycaster (classic 2D sprite, no 3D model).
    const hogSprite = (): RaySprite => ({ x: hog.x - 0.5, z: hog.z - 0.5, color: "#4b5d2a", label: hog.occupied ? "" : "Rover", kind: "rover" });

    // Classic Doom first-person weapon: seen from behind, aimed straight forward.
    // The muzzle (far end) is small and sits just BELOW the crosshair; the barrel/receiver
    // widens toward the bottom edge where the hands grip it (foreshortened perspective).
    const drawDoomWeapon = (w: number, h: number) => {
      const u = Math.max(1, Math.round(h / 60)); // 3px on the 180px canvas
      const ft = clock - lastFire;
      const kick = ft < 0.18 ? Math.round((1 - ft / 0.18) * u * 1.5) : 0;
      const bobX = moving ? Math.round(Math.sin(bob) * u) : 0;
      const bobY = moving ? Math.round(Math.abs(Math.cos(bob)) * u * 0.75) : 0;
      const cx = Math.round(w / 2 + bobX);
      const oy = bobY + kick;
      const rect = (x: number, y: number, ww: number, hh: number, color: string) => { ctx.fillStyle = color; ctx.fillRect(Math.round(x), Math.round(y), Math.max(1, Math.round(ww)), Math.max(1, Math.round(hh))); };
      const OUT = "#0d0d0f";
      // filled trapezoid from yA (top, half-width hwA) to yB (bottom, half-width hwB), scanline rows
      const trap = (yA: number, hwA: number, yB: number, hwB: number, color: string, outline = true) => {
        const a = Math.round(yA), b = Math.round(yB);
        for (let y = a; y < b; y++) {
          const t = b === a ? 0 : (y - a) / (b - a);
          const hw = hwA + (hwB - hwA) * t;
          if (outline) rect(cx - hw - u * 0.5, y, hw * 2 + u, 1, OUT);
          rect(cx - hw, y, hw * 2, 1, color);
        }
      };
      const tipY = h * 0.56 + oy; // muzzle, just below the crosshair (h/2)
      const bot = h + u * 2;
      if (weapon === "pistol") {
        // slide seen end-on: narrow at the muzzle, wider toward the grip
        trap(tipY, 1.6 * u, h * 0.80 + oy, 3.2 * u, "#4a4e55");
        trap(tipY + u * 0.4, 0.7 * u, h * 0.78 + oy, 1.2 * u, "#2b2d31", false); // top rib
        rect(cx - 0.5 * u, tipY + u * 0.3, u, u, "#0a0a0c"); // muzzle hole
        rect(cx - 0.6 * u, tipY - u * 0.6, 1.2 * u, u * 0.7, "#c9ccd1"); // front sight
        // grip + hands at the bottom
        trap(h * 0.80 + oy, 3.4 * u, bot, 4.6 * u, "#2a2c30");
        trap(h * 0.86 + oy, 6.5 * u, bot, 9 * u, "#3f6a2c");
        trap(h * 0.80 + oy, 3.2 * u, bot, 4.2 * u, "#2a2c30", false);
      } else if (weapon === "shotgun") {
        // pump shotgun: barrel + magazine tube converging to the muzzle
        trap(tipY, 2.0 * u, h * 0.74 + oy, 4.2 * u, "#3a3d42");
        trap(tipY + u * 0.3, 0.8 * u, h * 0.72 + oy, 1.4 * u, "#1d1f22", false);
        rect(cx - 0.7 * u, tipY + u * 0.2, 1.4 * u, u, "#050506");
        // pump / fore-end
        trap(h * 0.70 + oy, 4.6 * u, h * 0.82 + oy, 5.6 * u, "#6b4a2a");
        // receiver + wooden stock spreading to the bottom
        trap(h * 0.82 + oy, 5.2 * u, bot, 7.5 * u, "#5a3a22");
        trap(h * 0.84 + oy, 7.5 * u, bot, 10 * u, "#345a25");
        trap(h * 0.82 + oy, 5.0 * u, bot, 7.0 * u, "#5a3a22", false);
      } else {
        // rocket launcher tube: round muzzle ring facing away, tube widening to the shoulder
        trap(tipY, 3.4 * u, bot, 8.5 * u, "#3f5a2c");
        // muzzle ring
        const rw = 3.4 * u;
        rect(cx - rw, tipY, rw * 2, Math.max(1, u * 1.2), "#2a3d1e");
        rect(cx - rw * 0.55, tipY + u * 0.2, rw * 1.1, Math.max(1, u * 0.8), "#0a0c08");
        rect(cx - rw * 0.25, tipY + u * 0.35, rw * 0.5, Math.max(1, u * 0.5), "#b33a32");
        // highlight stripe along the tube
        trap(tipY + u * 1.4, 0.5 * u, bot, 1.1 * u, "#6b8a4a", false);
        trap(h * 0.86 + oy, 8.5 * u, bot, 11 * u, "#345a25");
        trap(h * 0.84 + oy, 6.8 * u, bot, 8.2 * u, "#3f5a2c", false);
      }
      // muzzle flash at the tip
      if (ft < 0.12) {
        const fy = tipY - u * 0.5;
        const big = weapon === "rocket" ? 1.6 : weapon === "shotgun" ? 1.3 : 1;
        rect(cx - 3 * u * big, fy - u, 6 * u * big, 2 * u, "#ff6a1a");
        rect(cx - u * big, fy - 3 * u, 2 * u * big, 5 * u, "#ff6a1a");
        rect(cx - 2 * u, fy - 2 * u, 4 * u, 4 * u, "#ffb02e");
        rect(cx - u, fy - u, 2 * u, 2 * u, "#fff27a");
      }
      // crisp crosshair
      const mx = Math.floor(w / 2), my = Math.floor(h / 2);
      const tick = (x: number, y: number, ww: number, hh: number) => { rect(x - 1, y - 1, ww + 2, hh + 2, "#000000"); rect(x, y, ww, hh, "#ffffff"); };
      tick(mx, my - 6, 1, 4); tick(mx, my + 3, 1, 4); tick(mx - 6, my, 4, 1); tick(mx + 3, my, 4, 1);
      if (lastHit && ft < 0.16) {
        const g = Math.round(u * 2);
        rect(mx - g * 2, my - u * 0.25, g * 4, u * 0.5, "#ffe066");
        rect(mx - u * 0.25, my - g * 2, u * 0.5, g * 4, "#ffe066");
      }
    };

    const drawMinimap = (w: number, h: number) => {
      const nowMs = Date.now();
      const size = Math.round(h * 0.36);
      const cs = size / Math.max(map.w, map.h);
      const mw = cs * map.w, mh = cs * map.h;
      const x0 = w - mw - 4, y0 = Math.round(h * 0.40);
      ctx.fillStyle = "rgba(10,8,6,0.62)";
      ctx.fillRect(x0 - 1, y0 - 1, mw + 2, mh + 2);
      for (let z = 0; z < map.h; z++) {
        for (let x = 0; x < map.w; x++) {
          const c = map.cells[x + z * map.w];
          if (!c) continue;
          ctx.fillStyle = c === 1 ? "#a0664f" : c === 2 ? "#d0503f" : "#4a80d8";
          ctx.fillRect(x0 + x * cs, y0 + z * cs, Math.max(1, cs), Math.max(1, cs));
        }
      }
      for (const b of bots) {
        const cb = combatOf(b.label);
        ctx.fillStyle = cb && isDown(cb, nowMs) ? "#555" : b.color;
        ctx.fillRect(x0 + (b.x + 0.2) * cs, y0 + (b.z + 0.2) * cs, Math.max(2, cs * 0.7), Math.max(2, cs * 0.7));
      }
      for (const r of remotes) {
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(x0 + r.x * cs - 1, y0 + r.z * cs - 1, 2, 2);
      }
      ctx.fillStyle = "#c8d86a";
      ctx.fillRect(x0 + hog.x * cs - 1.5, y0 + hog.z * cs - 1.5, 3, 3);
      ctx.fillStyle = "#5dff4d";
      ctx.fillRect(x0 + px * cs - 1.5, y0 + pz * cs - 1.5, 3, 3);
      ctx.strokeStyle = "#5dff4d";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x0 + px * cs, y0 + pz * cs);
      ctx.lineTo(x0 + (px + Math.cos(yaw) * 3) * cs, y0 + (pz + Math.sin(yaw) * 3) * cs);
      ctx.stroke();
    };

    const drawDoom = () => {
      const w = canvas.width;
      const h = canvas.height;
      const nowMs = Date.now();
      const sprites: RaySprite[] = [];
      for (const b of bots) {
        const cb = combatOf(b.label);
        if (cb && isDown(cb, nowMs)) {
          sprites.push({ x: b.x, z: b.z, color: "#5a4a44", label: b.label + " KO " + Math.ceil(respawnIn(cb, nowMs)) + "s", kind: "bot" });
          continue;
        }
        sprites.push({ x: b.x, z: b.z, color: cb && cb.hurtUntil > nowMs ? "#ffffff" : b.color, label: b.label, kind: "bot", hp: cb ? cb.hp : 100, hurt: !!cb && cb.hurtUntil > nowMs, flash: (botFlashUntil.get(b.label) || 0) > nowMs });
      }
      if (!hog.occupied) sprites.push(hogSprite());
      for (const r of remotes) sprites.push({ x: r.x, z: r.z, color: r.color, label: r.down ? r.name + " (down)" : r.name, kind: "player", flash: r.flashUntil > nowMs, hp: r.hp, hurt: r.hitUntil > nowMs });
      castRays(ctx, map, sprites, px, pz, yaw, w, h);
      for (const sh of remoteShots) {
        if (sh.until < nowMs) continue;
        drawGridLine(ctx, px, pz, yaw, w, h, sh.x, sh.z, sh.x + sh.dx * 2.5, sh.z + sh.dz * 2.5);
      }
      for (const sh of botShots) {
        if (sh.until < nowMs) continue;
        drawGridLine(ctx, px, pz, yaw, w, h, sh.fromX, sh.fromZ, sh.toX, sh.toZ, sh.hitPlayer ? "#ff4a2a" : "#ff8a2a");
      }
      if (!hog.occupied) drawDoomWeapon(w, h);
      else {
        // driving: blocky hood + steering wheel at the bottom of the view
        ctx.fillStyle = "#3f4f24";
        ctx.fillRect(w * 0.18, h * 0.8, w * 0.64, h * 0.2);
        ctx.fillStyle = "#55692f";
        ctx.fillRect(w * 0.18, h * 0.8, w * 0.64, 3);
        ctx.strokeStyle = "#151515";
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(w * 0.36, h * 0.9, h * 0.09, 0, Math.PI * 2);
        ctx.stroke();
      }
      // Doom HUD strip: weapon, kills, status
      ctx.fillStyle = "rgba(18,12,8,0.78)";
      ctx.fillRect(0, h - 16, w, 16);
      ctx.font = "bold 9px Arial, sans-serif";
      ctx.textAlign = "left";
      ctx.fillStyle = "#fff6ea";
      ctx.fillText(hog.occupied ? "ROVER" : WEAPONS[weapon].name.toUpperCase(), 5, h - 5);
      ctx.fillStyle = "#ffe066";
      ctx.fillText("KILLS " + kills, 62, h - 5);
      const n = nearest();
      ctx.textAlign = "right";
      ctx.fillStyle = "#fff6ea";
      if (hog.occupied) ctx.fillText("Rover: Talk/Exit button to get out · Horn button", w - 5, h - 5);
      else if (nearRover(hog, px, pz)) ctx.fillText("Rover nearby: Talk button to hop in", w - 5, h - 5);
      else if (n) ctx.fillText("Talk to " + n.label + ": Enter / Talk button", w - 5, h - 5);
      drawMinimap(w, h);
      // crisp hit marker (X) at the crosshair
      if (hitMarkerUntil > nowMs || killMarkerUntil > nowMs) {
        const mx = Math.floor(w / 2), my = Math.floor(h / 2);
        ctx.strokeStyle = killMarkerUntil > nowMs ? "#ff3b3b" : "#ffffff";
        ctx.lineWidth = 2;
        ctx.beginPath();
        for (const [sx, sy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
          ctx.moveTo(mx + sx * 4, my + sy * 4);
          ctx.lineTo(mx + sx * 9, my + sy * 9);
        }
        ctx.stroke();
      }
    };

    let audio: AudioContext | null = null;
    const tone = (type: OscillatorType, f0: number, f1: number, dur: number, vol: number, delay = 0) => {
      try {
        const AC = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!AC) return;
        if (!audio) audio = new AC();
        if (audio.state === "suspended") void audio.resume();
        const t0 = audio.currentTime + delay;
        const o = audio.createOscillator();
        const g = audio.createGain();
        o.type = type;
        o.frequency.setValueAtTime(f0, t0);
        o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t0 + dur);
        g.gain.setValueAtTime(vol, t0);
        g.gain.exponentialRampToValueAtTime(0.001, t0 + dur + 0.01);
        o.connect(g);
        g.connect(audio.destination);
        o.start(t0);
        o.stop(t0 + dur + 0.02);
      } catch {
        /* sound is optional */
      }
    };
    const pew = () => {
      if (weapon === "shotgun") { tone("sawtooth", 300, 60, 0.22, 0.1); tone("square", 120, 40, 0.18, 0.08); }
      else if (weapon === "rocket") { tone("sawtooth", 180, 40, 0.4, 0.1); }
      else tone("square", 880, 160, 0.12, 0.08);
    };
    const horn = () => { tone("sawtooth", 330, 330, 0.35, 0.07); tone("sawtooth", 415, 415, 0.35, 0.06); hogBump = Date.now() + 350; };
    const boom = () => { tone("triangle", 140, 30, 0.5, 0.14); };

    const down = (codes: string[]) => codes.some((c) => keys.current.has(c));
    const ps5Hold = new Ps5HoldTracker(420);
    const ps5Held = (code: number) => ps5Ref.current && ps5Hold.isHeld(code, performance.now());

    const cycleBot = (dir: 1 | -1) => {
      if (!bots.length) return;
      selectedIdx = selectedIdx < 0 ? (dir > 0 ? 0 : bots.length - 1) : (selectedIdx + dir + bots.length) % bots.length;
    };

    const toggleHog = () => {
      if (localDown) return;
      if (hog.occupied) {
        const spot = exitSpot(hog, (x, z, r) => isBlocked(map, x, z, r));
        hog.occupied = false;
        if (spot) { px = spot.x; pz = spot.z; }
        yaw = hog.yaw;
      } else if (nearRover(hog, px, pz)) {
        hog.occupied = true;
        px = hog.x; pz = hog.z; yaw = hog.yaw;
      }
    };

    const blockedForPlayer = (x: number, z: number, r: number) => {
      if (isBlocked(map, x, z, r)) return true;
      if (!hog.occupied && Math.hypot(x - hog.x, z - hog.z) < r + 0.75) return true;
      return false;
    };

    let lastHud = "";
    const step = (now: number) => {
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      const nowMs = Date.now();
      if (modeRef.current !== lastMode) {
        lastMode = modeRef.current;
        resize();
      }
      for (const label of tickCombat(combat, nowMs)) {
        void label;
      }
      {
        const botModeOffset = modeRef.current === "map" ? 0.5 : 0;
        const fired = tickBotReturnFire(map, combat, pc, px, pz, nowMs, { driving: hog.occupied, centerOffset: botModeOffset });
        for (const sh of fired) {
          botShots.push(sh);
          botFlashUntil.set(sh.label, nowMs + 140);
          if (sh.hitPlayer) { botHitFlashUntil = nowMs + 220; hurtUntil = Math.max(hurtUntil, nowMs + 220); }
        }
        if (botShots.length > 32) botShots = botShots.slice(-32);
        botShots = botShots.filter((sh) => sh.until > nowMs);
        const wasDown = isPlayerDown(pc, nowMs);
        if (tickPlayerCombat(pc, nowMs, dt) === "respawned") {
          px = world.spawn.x; pz = world.spawn.z; yaw = world.spawn.yaw;
          hog.occupied = false;
          localDown = false;
        } else if (wasDown) {
          localDown = true;
        }
        if (isPlayerDown(pc, nowMs)) localDown = true;
      }
      if (weaponQueued.current) {
        const q = weaponQueued.current;
        weaponQueued.current = null;
        weapon = q === "next" ? nextWeapon(weapon) : q;
      }
      if (hogQueued.current) { hogQueued.current = false; toggleHog(); }
      if (hornQueued.current) { hornQueued.current = false; if (hog.occupied) horn(); }
      if (voiceQueued.current) {
        const q = voiceQueued.current;
        voiceQueued.current = null;
        if (q === "banter") {
          const red = bots.filter((b) => ["Vance", "Jax", "Mira", "Orin", "Nova", "Echo"].includes(b.label));
          const blue = bots.filter((b) => !red.includes(b));
          const a = red[Math.floor(Math.random() * red.length)];
          const b = blue[Math.floor(Math.random() * blue.length)];
          if (a) say(a.label, "taunt");
          if (b) say(b.label, Math.random() < 0.5 ? "teamhit" : "taunt", 3200);
        } else {
          const label = selectedLabel() || nearest()?.label || null;
          if (label) say(label, "greeting");
        }
      }
      if (fireQueued.current) {
        fireQueued.current = false;
        if (hog.occupied) {
          horn();
        } else if (localDown) {
          /* knocked down: no firing */
        } else if (clock - lastFire > WEAPONS[weapon].cooldown) {
          lastFire = clock;
          const topDown = modeRef.current === "map";
          const res = fireWeapon(map, combat, weapon, px, pz, yaw, nowMs, Math.random, topDown ? 0.5 : 0);
          if (topDown) {
            const fx0 = px + Math.cos(yaw) * 0.45, fz0 = pz + Math.sin(yaw) * 0.45;
            const spec = WEAPONS[weapon];
            const angles = weapon === "shotgun" ? [-0.5, -0.25, 0, 0.25, 0.5].map((k) => yaw + k * spec.spread) : [yaw];
            for (const a of angles) {
              let len = tracerDistance(map, px, pz, a, Math.min(spec.range, weapon === "shotgun" ? 6 : 14));
              if (weapon === "rocket" && res.impact) len = Math.min(len, Math.hypot(res.impact.x - px, res.impact.z - pz));
              localShotFx.push({ x: fx0, z: fz0, angle: a, len: Math.max(0.2, len - 0.45), until: nowMs + (weapon === "shotgun" ? 140 : 170), start: nowMs, weapon, hit: res.anyHit, blast: weapon === "rocket" ? res.impact : null });
            }
            if (localShotFx.length > 24) localShotFx = localShotFx.slice(-24);
          }
          lastHit = res.anyHit;
          if (res.anyHit) hitMarkerUntil = nowMs + 180;
          for (const k of res.kills) {
            kills++;
            killMarkerUntil = nowMs + 420;
            say(k, "hit");
          }
          if (res.anyHit && !res.kills.length && Math.random() < 0.35) say(res.hits[0].label, "hit");
          if (weapon === "rocket" && res.impact) boom();
          pew();
          if (sync) {
            const fx = Math.cos(yaw), fz = Math.sin(yaw);
            const fired = sync.addShot({ ox: px + fx * 0.5, oy: 1.2, oz: pz + fz * 0.5, dx: fx, dy: 0, dz: fz });
            const target = fired ? findShotTarget(fired.hub, latestRemoteHub) : null;
            if (target && fired) { sync.claimHit(fired.id, target.clientId); lastHit = true; hitMarkerUntil = nowMs + 180; }
          }
        }
      }
      const H = held.current;
      const ps5Map = ps5Ref.current && modeRef.current === "map";
      const ps5Doom = ps5Ref.current && modeRef.current === "doom";
      void ps5Map;
      const up = down(["KeyW", "ArrowUp"]) || H.has("up") || ps5Held(PS5_KEYS.UP);
      const dn = down(["KeyS", "ArrowDown"]) || H.has("down") || ps5Held(PS5_KEYS.DOWN);
      const lf = down(["KeyA", "ArrowLeft"]) || H.has("left") || ps5Held(PS5_KEYS.LEFT);
      const rt = down(["KeyD", "ArrowRight"]) || H.has("right") || ps5Held(PS5_KEYS.RIGHT);
      let nx = px;
      let nz = pz;
      const speed = localDown ? 0 : 4.5 * dt;
      const sl = down(["KeyQ"]) || H.has("sl") || (ps5Doom && ps5Held(PS5_KEYS.L1));
      const sr = down(["KeyC"]) || H.has("sr") || (ps5Doom && ps5Held(PS5_KEYS.R1));
      if (hog.occupied) {
        stepRover(hog, { forward: up, back: dn, left: lf, right: rt }, dt, (x, z, r) => isBlocked(map, x, z, r));
        px = hog.x; pz = hog.z; yaw = hog.yaw;
        moving = up || dn;
      } else {
        if (modeRef.current === "map") {
          if (up) nz -= speed;
          if (dn) nz += speed;
          if (lf) nx -= speed;
          if (rt) nx += speed;
          // facing right gives yaw 0, which is falsy: never use '|| yaw' here
          if (up || dn || lf || rt) yaw = topDownFacing(nx - px, nz - pz, yaw);
        } else {
          const turn = 2.2 * dt;
          if (lf) yaw -= turn;
          if (rt) yaw += turn;
          const fx = Math.cos(yaw);
          const fz = Math.sin(yaw);
          if (up) {
            nx += fx * speed;
            nz += fz * speed;
          }
          if (dn) {
            nx -= fx * speed;
            nz -= fz * speed;
          }
          if (sl) {
            nx += fz * speed;
            nz -= fx * speed;
          }
          if (sr) {
            nx -= fz * speed;
            nz += fx * speed;
          }
        }
        const ox = px;
        const oz = pz;
        if (!blockedForPlayer(nx, pz, 0.25)) px = nx;
        if (!blockedForPlayer(px, nz, 0.25)) pz = nz;
        moving = Math.abs(px - ox) + Math.abs(pz - oz) > 0.0001;
      }
      clock += dt;
      if (moving) bob += dt * 9;

      if (interactQueued.current) {
        interactQueued.current = false;
        if (hog.occupied || nearRover(hog, px, pz)) {
          toggleHog();
        } else {
          const sel = modeRef.current === "map" ? selectedLabel() : null;
          const n = nearest();
          const label = n ? n.label : sel;
          const id = label ? idFor(label) : null;
          if (label) say(label, "greeting");
          if (id) openRef.current(id);
        }
      }
      const n = nearest();
      const nm = n ? n.label : null;
      if (nm !== lastNear) {
        lastNear = nm;
        setNearName(nm);
      }
      smoothRemotes();
      if (modeRef.current === "map") drawMap();
      else drawDoom();
      if (hurtUntil > Date.now() || localDown) {
        const w = canvas.width, h = canvas.height;
        ctx.fillStyle = localDown ? "rgba(120,0,0,0.45)" : "rgba(220,30,30,0.28)";
        ctx.fillRect(0, 0, w, h);
        if (localDown) {
          ctx.fillStyle = "#fff"; ctx.textAlign = "center"; ctx.font = "bold " + Math.max(12, Math.round(h / 16)) + "px Arial, sans-serif";
          ctx.fillText(isPlayerDown(pc, Date.now()) ? "KO - respawning..." : "You were knocked down - respawning...", w / 2, h * 0.3);
        }
      }
      if (hogBump > nowMs && hog.occupied) {
        ctx.fillStyle = "#fff6ea"; ctx.textAlign = "center"; ctx.font = "bold " + Math.max(10, Math.round(canvas.height / 18)) + "px Arial, sans-serif";
        ctx.fillText("HOOOONK!", canvas.width / 2, canvas.height * 0.22);
      }
      const hudNext: Hud = {
        weapon, kills, driving: hog.occupied, nearHog: !hog.occupied && nearRover(hog, px, pz),
        selected: selectedLabel(), caption, hitKind: killMarkerUntil > nowMs ? "kill" : hitMarkerUntil > nowMs ? "hit" : "none",
      };
      const shownHp = Math.max(0, Math.min(serverHp, Math.round(pc.hp)));
      if (shownHp !== lastShownHp) { lastShownHp = shownHp; setMyHp(shownHp); setMyDown(localDown); }
      const key = JSON.stringify(hudNext);
      if (key !== lastHud) { lastHud = key; setHud(hudNext); }
      raf = requestAnimationFrame(step);
    };

    const typing = (t: EventTarget | null) => t instanceof HTMLElement && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable);
    const onKeyDown = (e: KeyboardEvent) => {
      if (typing(e.target)) return;
      const c = e.code || e.key;
      if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space"].indexOf(c) >= 0) e.preventDefault();
      // PS5 DualSense keycodes, strictly gated to the PlayStation browser.
      if (ps5Ref.current) {
        const kc = ps5KeyCode(e);
        if (isPs5ControlCode(kc)) {
          e.preventDefault();
          const act = ps5Action(kc, modeRef.current);
          ps5Hold.keyDown(kc, e.repeat, performance.now());
          if (!e.repeat) {
            if (act === "toggleMode") toggleMode();
            else if (act === "fire") fireQueued.current = true;
            else if (act === "prevBot") cycleBot(-1);
            else if (act === "nextBot") cycleBot(1);
            else if (act === "interact") {
              if (hog.occupied) hornQueued.current = true;
              else interactQueued.current = true;
            }
          }
          if (kc >= PS5_KEYS.L1) return; // L1/R1/L2/R2 never fall through to keyboard handling
        }
      }
      if (!e.repeat) {
        if (c === "KeyV") toggleMode();
        if (c === "Enter" || c === "KeyE") interactQueued.current = true;
        if (c === "Space" || c === "KeyF") fireQueued.current = true;
        if (c === "KeyR") weaponQueued.current = "next";
        if (c === "Digit1") weaponQueued.current = "pistol";
        if (c === "Digit2") weaponQueued.current = "shotgun";
        if (c === "Digit3") weaponQueued.current = "rocket";
        if (c === "KeyH") hornQueued.current = true;
      }
      keys.current.add(c);
    };
    const onKeyUp = (e: KeyboardEvent) => {
      keys.current.delete(e.code || e.key);
      if (ps5Ref.current) ps5Hold.keyUp(ps5KeyCode(e));
    };
    const onBlur = () => { keys.current.clear(); ps5Hold.clear(); };

    const tap = (clientX: number, clientY: number) => {
      if (modeRef.current !== "map") return;
      const r = canvas.getBoundingClientRect();
      const cx = ((clientX - r.left) / r.width) * canvas.width;
      const cy = ((clientY - r.top) / r.height) * canvas.height;
      const v = view.current;
      const mx = (cx - v.ox) / v.cell;
      const mz = (cy - v.oy) / v.cell;
      if (!hog.occupied && Math.abs(hog.x - mx) < 1.4 && Math.abs(hog.z - mz) < 1.4 && nearRover(hog, px, pz, 3)) {
        toggleHog();
        return;
      }
      for (const b of bots) {
        if (Math.abs(b.x + 0.5 - mx) < 1.2 && Math.abs(b.z + 0.5 - mz) < 1.2) {
          const id = idFor(b.label);
          if (id) openRef.current(id);
          return;
        }
      }
    };
    const onMouse = (e: MouseEvent) => {
      if (modeRef.current === "doom") fireQueued.current = true;
      else tap(e.clientX, e.clientY);
    };
    const onTouch = (e: TouchEvent) => {
      if (modeRef.current === "doom") fireQueued.current = true;
      else if (e.touches.length) tap(e.touches[0].clientX, e.touches[0].clientY);
    };

    window.addEventListener("resize", resize);
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlur);
    canvas.addEventListener("mousedown", onMouse);
    canvas.addEventListener("touchstart", onTouch);
    raf = requestAnimationFrame(step);
    return () => {
      cancelAnimationFrame(raf);
      window.clearTimeout(captionTimer);
      window.removeEventListener("resize", resize);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onBlur);
      canvas.removeEventListener("mousedown", onMouse);
      canvas.removeEventListener("touchstart", onTouch);
      if (sync) sync.stop();
      try { voiceAudio?.pause(); } catch { /* ignore */ }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const press = (b: Btn) => ({
    onMouseDown: () => held.current.add(b),
    onMouseUp: () => held.current.delete(b),
    onMouseLeave: () => held.current.delete(b),
    onTouchStart: (e: React.TouchEvent) => {
      e.preventDefault();
      held.current.add(b);
    },
    onTouchEnd: () => held.current.delete(b),
    onTouchCancel: () => held.current.delete(b),
  });

  const doom = mode === "doom";
  const ticker = buildTickerLines(props.bots.map((b) => ({ name: b.name, status: b.status, work: b.work, activity: b.activity })), ps5 ? 5 : 4);
  const talkLabel = hud.driving ? "Exit Rover" : hud.nearHog ? "Hop in Rover" : nearName ? "Talk: " + nearName : "Talk";
  return (
    <div data-testid="classic-canvas-board" data-ps5={ps5 ? "1" : "0"} style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, overflow: "hidden", background: "#c99a63" }}>
      <style>{CANVAS_LAYOUT_CSS}</style>
      {ps5 && <style>{PS5_SAFE_CSS}</style>}
      <canvas ref={canvasRef} style={{ position: "absolute", top: 0, left: 0, width: "100%", height: "100%", display: "block", imageRendering: "pixelated" }} />
      <div data-classic-layout="view-toggle" data-bg-edge="tl" style={{ position: "absolute", top: 10, left: 10, zIndex: 20 }}>
        
        <button type="button" data-testid="classic-canvas-view-toggle" onClick={toggleMode} style={{ ...SMALL, background: doom ? "#3f6f3a" : "#8a3b1f", marginRight: 8 }}>
          {doom ? "2D Map" : "1st Person (Doom)"}
        </button>
      </div>
      {ps5 && (
        <div data-bg-edge="tr" data-bg-fade="" data-testid="ps5-mode-banner" aria-hidden={!hintsVisible} style={{ position: "absolute", top: 112, right: 10, zIndex: 20, padding: "6px 10px", borderRadius: 8, background: "rgba(20,20,20,0.75)", color: "#fff", fontSize: 13, opacity: hintsVisible ? 1 : 0, pointerEvents: "none" }}>
          PS5 mode · DualSense or buttons below
        </div>
      )}
      <div data-classic-layout="hp" data-testid="classic-canvas-hp" data-bg-edge="hp" aria-label={"Health " + myHp + " of 100"} style={{ position: "absolute", left: 12, top: 52, zIndex: 20, padding: "5px 10px", borderRadius: 8, background: "rgba(20,20,20,0.75)", color: "#fff", fontSize: 13, fontWeight: 800, minWidth: 120 }}>
        main server {myHp}{myDown ? " · DOWN" : ""}
        <div style={{ marginTop: 3, height: 6, borderRadius: 3, background: "rgba(255,255,255,0.2)" }}>
          <div style={{ width: Math.max(0, Math.min(100, myHp)) + "%", height: "100%", borderRadius: 3, background: myHp > 50 ? "#4ade80" : myHp > 25 ? "#facc15" : "#ef4444" }} />
        </div>
        <div data-testid="classic-canvas-kills" style={{ marginTop: 3, color: "#ffe066" }}>Kills {hud.kills} · {WEAPONS[hud.weapon].name}</div>
      </div>
      {props.radioVoice !== false && <ClassicRadioVoice />}
      <div data-classic-layout="online" data-testid="classic-canvas-online" data-bg-edge="tr2" style={{ position: "absolute", top: 46, right: 10, zIndex: 20, padding: "5px 10px", borderRadius: 8, background: "rgba(20,20,20,0.75)", color: "#b9f6b0", fontSize: 13, fontWeight: 800 }}>
        {online} online
      </div>
      {ticker.length > 0 && (
        <div data-classic-layout="ticker" data-testid="classic-canvas-ticker" style={{ position: "absolute", left: ps5 ? 24 : 12, top: ps5 ? 128 : 118, zIndex: 19, width: ps5 ? 380 : 280, maxWidth: "40vw", padding: ps5 ? "8px 12px" : "6px 9px", borderRadius: 10, background: "rgba(14,10,8,0.72)", color: "#fff6ea", fontSize: ps5 ? 17 : 12, lineHeight: 1.35, pointerEvents: "none" }}>
          <div style={{ fontWeight: 800, color: "#ffe066", marginBottom: 2, letterSpacing: 0.5 }}>BOT ACTIVITY</div>
          {ticker.map((line, i) => (
            <div key={i} style={{ whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{line}</div>
          ))}
        </div>
      )}
      {hud.caption && (
        <div data-classic-layout="caption" data-testid="classic-canvas-caption" style={{ position: "absolute", left: "50%", bottom: ps5 ? 70 : 64, transform: "translateX(-50%)", zIndex: 21, maxWidth: "70vw", padding: "6px 14px", borderRadius: 10, background: "rgba(10,8,6,0.82)", color: "#fff6ea", fontSize: ps5 ? 20 : 15, fontWeight: 700, pointerEvents: "none", textAlign: "center" }}>
          {hud.caption}
        </div>
      )}
      {hud.selected && !doom && (
        <div style={{ position: "absolute", left: "50%", bottom: ps5 ? 104 : 96, transform: "translateX(-50%)", zIndex: 21, padding: "3px 10px", borderRadius: 8, background: "rgba(10,8,6,0.7)", color: "#ffe066", fontSize: ps5 ? 17 : 13, fontWeight: 800, pointerEvents: "none" }}>
          Selected: {hud.selected}
        </div>
      )}
      <div data-classic-layout="dpad" data-bg-edge="bl" style={{ position: "absolute", left: 12, bottom: 12, zIndex: 20, width: 200 }}>
        <div style={{ textAlign: "center" }}>
          <button type="button" aria-label="Up" style={BTN} {...press("up")}>▲</button>
        </div>
        <div style={{ textAlign: "center", whiteSpace: "nowrap" }}>
          <button type="button" aria-label="Left" style={BTN} {...press("left")}>◀</button>
          <button type="button" aria-label="Down" style={BTN} {...press("down")}>▼</button>
          <button type="button" aria-label="Right" style={BTN} {...press("right")}>▶</button>
        </div>
        {doom && !hud.driving && (
          <div style={{ textAlign: "center", whiteSpace: "nowrap" }}>
            <button type="button" style={{ ...SMALL, minHeight: 40 }} {...press("sl")}>Strafe ◀</button>
            <button type="button" style={{ ...SMALL, minHeight: 40 }} {...press("sr")}>Strafe ▶</button>
          </div>
        )}
      </div>
      <div data-classic-layout="actions" data-bg-edge="br" style={{ position: "absolute", right: 12, bottom: 12, zIndex: 20, textAlign: "right" }}>
        <div style={{ whiteSpace: "nowrap" }}>
          <button type="button" data-testid="classic-canvas-weapon" onClick={() => (weaponQueued.current = "next")} style={{ ...TINY, background: "#3a3f4a" }}>
            Weapon: {WEAPONS[hud.weapon].name}
          </button>
          <button type="button" data-testid="classic-canvas-banter" onClick={() => (voiceQueued.current = "banter")} style={{ ...TINY, background: "#4a3a5a" }}>
            Banter
          </button>
          {!doom && (
            <button type="button" data-testid="classic-canvas-voice" onClick={() => (voiceQueued.current = "selected")} style={{ ...TINY, background: "#2f4f6b" }}>
              Voice
            </button>
          )}
        </div>
        <div style={{ whiteSpace: "nowrap" }}>
          {hud.driving && (
            <button type="button" data-testid="classic-canvas-horn" onClick={() => (hornQueued.current = true)} style={{ ...BTN, minWidth: 80, background: "#8a6a1f" }}>
              Horn
            </button>
          )}
          {!hud.driving && (
            <button type="button" data-testid="classic-canvas-fire" onClick={() => (fireQueued.current = true)} style={{ ...BTN, minWidth: 90, background: "#8a2a1f" }}>
              Fire
            </button>
          )}
          <button type="button" data-testid="classic-canvas-talk" onClick={() => { if (hud.driving || hud.nearHog) hogQueued.current = true; else interactQueued.current = true; }} style={{ ...BTN, minWidth: 110, background: nearName || hud.nearHog || hud.driving ? "#2f6b3a" : BTN.background as string }}>
            {talkLabel}
          </button>
          <button type="button" onClick={toggleMode} style={{ ...BTN, minWidth: 90 }}>{doom ? "Map" : "Doom"}</button>
        </div>
      </div>
      {ps5 && (
        <div data-testid="ps5-hint-pill" data-bg-fade="" aria-hidden={!hintsVisible} style={{ opacity: hintsVisible ? 1 : 0, position: "absolute", left: "50%", bottom: 24, transform: "translateX(-50%)", zIndex: 22, padding: "6px 16px", borderRadius: 999, background: "rgba(10,8,6,0.82)", border: "1px solid rgba(255,255,255,0.35)", color: "#fff6ea", fontSize: 17, fontWeight: 800, whiteSpace: "nowrap", pointerEvents: "none" }}>
          {ps5HintText(mode, hud.driving)}
        </div>
      )}
      <div data-bg-edge="hint" style={{ position: "absolute", left: "50%", top: 64, transform: "translateX(-50%)", width: 520, textAlign: "center", zIndex: 19, pointerEvents: "none", color: "#fff6ea", fontSize: 13, fontWeight: 700, textShadow: "0 1px 2px #000" }}>
        {doom ? "Doom: ▲▼ walk · ◀▶ turn · Q/C strafe · F / Space / Fire / click: shoot · R / 1-3 weapons · Enter/E talk · V: 2D Map" : "Map: WASD / arrows move · Space / F / Fire: shoot · R / 1-3 weapons · V or button: 1st Person · Enter/E or tap a bot to talk"}
      </div>
    </div>
  );
}
