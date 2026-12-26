"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { rosterById } from "../../lib/roster";
import type { BotView } from "../../lib/types";
import {
  CANCEL_KEYS,
  INTERACT_KEYS,
  MOVE_KEYS,
  RUN_KEYS,
  anyPressed,
  combineMove,
  gamepadVector,
  keyboardVector,
} from "../../lib/canyonHub/input";
import {
  DEFAULT_BOUNDS,
  facingFromInput,
  followCamera,
  nearestStation,
  obstaclesFromStations,
  stepPlayer,
  type Facing,
  type Vec2,
  type WorldBounds,
} from "../../lib/canyonHub/movement";
import { SECRET_DOOR_ID, hubStations, PLAYER_SPAWN, type Station } from "../../lib/canyonHub/stations";
import TouchJoystick from "./TouchJoystick";
import SecretRoomPanel from "./SecretRoomPanel";

export type CanyonHubProps = {
  bots: BotView[];
  phone: boolean;
  /** Opens the existing bot panel/chat for this bot id (OutpostAppCanyon's onSpotTap). */
  onOpenBot: (botId: string) => void;
  onSwitchToClassic?: () => void;
  /** Latest Shootout cue from the board's Shootout button (null between fights). */
  skirmish?: import("../../lib/skirmish").SkirmishCue | null;
  worldStatus?: string;
  worldUpdated?: string;
  onShootout?: () => void;
  aiming?: boolean;
  onToggleAiming?: () => void;
  soundOn?: boolean;
  onToggleSound?: () => void;
  fightsOn?: boolean;
  onToggleFights?: () => void;
  onOpenTray?: () => void;
  onOpenHelp?: () => void;
};

const STATUS_DOT: Record<string, string> = { active: "#2ecc71", partial: "#f5a623", hold: "#ff8a1f", frozen: "#8a8a8a" };

// Starter renderer: 2.5D top-down on a 2D canvas (procedural shapes only, no external assets).
// Upgrade path: swap draw() for a three.js scene reusing components/Canyon.tsx geometry.
export default function CanyonHub({ bots, phone, onOpenBot, onSwitchToClassic }: CanyonHubProps) {
  const [touchDevice2D, setTouchDevice2D] = useState(false);
  useEffect(() => { setTouchDevice2D((navigator.maxTouchPoints || 0) > 0 || Boolean(window.matchMedia?.("(pointer: coarse)").matches)); }, []);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stations = useMemo(() => hubStations(), []);
  const bounds = useMemo<WorldBounds>(() => ({ ...DEFAULT_BOUNDS, obstacles: obstaclesFromStations(stations) }), [stations]);
  const player = useRef<Vec2>({ ...PLAYER_SPAWN });
  const camera = useRef<Vec2>({ ...PLAYER_SPAWN });
  const facing = useRef<Facing>("down");
  const keys = useRef<Set<string>>(new Set());
  const touch = useRef<Vec2>({ x: 0, z: 0 });
  const padInteractPrev = useRef(false);
  const nearRef = useRef<Station | null>(null);
  const panelOpen = useRef(false);
  const [near, setNear] = useState<Station | null>(null);
  const [secretOpen, setSecretOpen] = useState(false);
  const botsRef = useRef(bots);
  botsRef.current = bots;
  panelOpen.current = secretOpen;

  const interact = useCallback(() => {
    const s = nearRef.current;
    if (!s || panelOpen.current) return;
    if (s.id === SECRET_DOOR_ID) setSecretOpen(true);
    else onOpenBot(s.id);
  }, [onOpenBot]);

  // Keyboard
  useEffect(() => {
    const typing = (t: EventTarget | null) =>
      t instanceof HTMLElement && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable);
    const down = (e: KeyboardEvent) => {
      if (typing(e.target)) return;
      if (MOVE_KEYS[e.code] || INTERACT_KEYS.has(e.code)) e.preventDefault();
      if (INTERACT_KEYS.has(e.code) && !e.repeat) interact();
      if (CANCEL_KEYS.has(e.code)) setSecretOpen(false);
      keys.current.add(e.code);
    };
    const up = (e: KeyboardEvent) => keys.current.delete(e.code);
    const blur = () => keys.current.clear();
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", blur);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", blur);
    };
  }, [interact]);

  // Game loop + drawing
  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    let raf = 0;
    let last = performance.now();
    let t = 0;

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const rect = canvas.getBoundingClientRect();
      canvas.width = Math.max(1, Math.round(rect.width * dpr));
      canvas.height = Math.max(1, Math.round(rect.height * dpr));
    };
    resize();
    window.addEventListener("resize", resize);
    // Phone browser chrome showing/hiding and rotation change the canvas box without a window resize on some Androids.
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(resize) : null;
    ro?.observe(canvas);

    const frame = (now: number) => {
      const dt = (now - last) / 1000;
      last = now;
      t += dt;

      const pad = typeof navigator !== "undefined" && navigator.getGamepads ? navigator.getGamepads()[0] : null;
      const gp = gamepadVector(pad as unknown as { axes: number[]; buttons: { pressed: boolean }[] } | null);
      if (gp.actions.interact && !padInteractPrev.current) interact();
      padInteractPrev.current = gp.actions.interact;

      const move = panelOpen.current ? { x: 0, z: 0 } : combineMove(keyboardVector(keys.current), gp.move, touch.current);
      const run = anyPressed(keys.current, RUN_KEYS) || gp.actions.run;
      player.current = stepPlayer(player.current, move, dt, bounds, { run });
      facing.current = facingFromInput(move, facing.current);
      camera.current = reduced ? { ...player.current } : followCamera(camera.current, player.current, dt);

      const n = nearestStation(player.current, stations);
      if ((n?.id ?? null) !== (nearRef.current?.id ?? null)) {
        nearRef.current = n;
        setNear(n);
      }
      draw(ctx, canvas, { stations, player: player.current, camera: camera.current, facing: facing.current, near: n, bots: botsRef.current, time: reduced ? 0 : t, phone });
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", resize);
      ro?.disconnect();
    };
  }, [bounds, stations, interact, phone]);

  return (
    <div
      data-testid="canyon-hub"
      className="hub2d-root"
      style={{
        position: "absolute",
        inset: 0,
        overflow: "hidden",
        background: "#c99a63",
        touchAction: "none",
        overscrollBehavior: "none",
        userSelect: "none",
        WebkitUserSelect: "none",
        WebkitTapHighlightColor: "transparent",
      }}
    >
      <canvas
        ref={canvasRef}
        style={{ position: "absolute", inset: 0, width: "100%", height: "100%", display: "block", touchAction: "none" }}
      />
      {near && !secretOpen && (
        <button
          type="button"
          data-testid="hub-interact"
          data-layout="interact"
          onClick={interact}
          style={{
            position: "absolute",
            // Phone: centred in the space right of the joystick (joystick ends ~136px from the left), low enough to reach with the thumb.
            left: phone ? "calc(50% + 68px)" : "50%",
            bottom: phone ? "calc(64px + env(safe-area-inset-bottom))" : 40,
            transform: "translateX(-50%)",
            maxWidth: phone ? "calc(100% - 152px)" : undefined,
            touchAction: "manipulation",
            whiteSpace: "nowrap",
            minHeight: 44,
            padding: "10px 18px",
            borderRadius: 999,
            border: "1px solid rgba(255,255,255,0.35)",
            background: "rgba(20,14,10,0.8)",
            color: "#fff6ea",
            fontSize: 16,
            zIndex: 21,
          }}
        >
          {near.kind === "secret-door" ? "Open the hidden door" : `Talk to ${near.label}`} {phone ? "" : "(E)"}
        </button>
      )}
      {(phone || touchDevice2D) && !secretOpen && <TouchJoystick onMove={(v) => (touch.current = v)} />}
      {secretOpen && <SecretRoomPanel onClose={() => setSecretOpen(false)} />}
    </div>
  );
}

type DrawState = {
  stations: Station[];
  player: Vec2;
  camera: Vec2;
  facing: Facing;
  near: Station | null;
  bots: BotView[];
  time: number;
  phone: boolean;
};

function draw(ctx: CanvasRenderingContext2D, canvas: HTMLCanvasElement, s: DrawState) {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = canvas.width / dpr;
  const h = canvas.height / dpr;
  const scale = s.phone ? 22 : 28; // pixels per world unit
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);

  // Ground
  const ground = ctx.createLinearGradient(0, 0, 0, h);
  ground.addColorStop(0, "#d8ad76");
  ground.addColorStop(1, "#c08d5a");
  ctx.fillStyle = ground;
  ctx.fillRect(0, 0, w, h);

  const sx = (x: number) => w / 2 + (x - s.camera.x) * scale;
  const sy = (z: number, deck = 0) => h / 2 + (z - s.camera.z) * scale - deck * scale;

  // Canyon walls (top and bottom bands) with a simple rock edge
  ctx.fillStyle = "#7a4034";
  const topEdge = sy(DEFAULT_BOUNDS.minZ);
  const botEdge = sy(DEFAULT_BOUNDS.maxZ);
  if (topEdge > 0) ctx.fillRect(0, 0, w, topEdge);
  if (botEdge < h) ctx.fillRect(0, botEdge, w, h - botEdge);
  ctx.fillStyle = "#6b372d";
  const leftEdge = sx(DEFAULT_BOUNDS.minX);
  const rightEdge = sx(DEFAULT_BOUNDS.maxX);
  if (leftEdge > 0) ctx.fillRect(0, 0, leftEdge, h);
  if (rightEdge < w) ctx.fillRect(rightEdge, 0, w - rightEdge, h);

  // Outposts
  ctx.fillStyle = "#9d342c";
  ctx.fillRect(sx(-15.5), sy(-13), 6.5 * scale, 5 * scale);
  ctx.fillStyle = "#fff1e6";
  ctx.font = "bold 12px system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.fillText("RED", sx(-12.25), sy(-13) + 16);
  ctx.fillStyle = "#2a5fbf";
  ctx.fillRect(sx(8.5), sy(-12), 6 * scale, 5 * scale);
  ctx.fillStyle = "#eef4ff";
  ctx.fillText("BLUE", sx(11.5), sy(-12) + 16);

  // Stations and bots
  const statusById = new Map(s.bots.map((b) => [b.id, (b as unknown as { status?: string }).status || ""]));
  for (const st of s.stations) {
    const x = sx(st.x);
    const y = sy(st.z, st.deck);
    if (st.kind === "secret-door") {
      ctx.fillStyle = s.near?.id === st.id ? "#3a2c22" : "#5a3b2c";
      ctx.fillRect(x - 0.9 * scale, y - 1.4 * scale, 1.8 * scale, 1.6 * scale);
      ctx.strokeStyle = "#2a1c14";
      ctx.strokeRect(x - 0.9 * scale, y - 1.4 * scale, 1.8 * scale, 1.6 * scale);
      continue;
    }
    const spot = rosterById(st.id);
    const color = spot?.armor || (st.base === "red" ? "#bf3e35" : "#2f67cc");
    // station pad
    ctx.beginPath();
    ctx.ellipse(x, sy(st.z) + 0.4 * scale, st.radius * scale * 0.8, st.radius * scale * 0.4, 0, 0, Math.PI * 2);
    ctx.fillStyle = s.near?.id === st.id ? "rgba(255, 220, 140, 0.45)" : "rgba(0, 0, 0, 0.12)";
    ctx.fill();
    // shadow + body
    ctx.beginPath();
    ctx.ellipse(x, y + 0.55 * scale, 0.7 * scale, 0.25 * scale, 0, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(0,0,0,0.25)";
    ctx.fill();
    if (spot?.vehicle === "tank") {
      ctx.fillStyle = color;
      ctx.fillRect(x - 1.3 * scale, y - 0.5 * scale, 2.6 * scale, 1 * scale);
      ctx.fillRect(x - 0.5 * scale, y - 1 * scale, 1 * scale, 0.6 * scale);
    } else {
      const bob = Math.sin(s.time * 2 + st.x) * 0.05 * scale;
      ctx.fillStyle = color;
      ctx.fillRect(x - 0.45 * scale, y - 1.1 * scale + bob, 0.9 * scale, 1.5 * scale);
      ctx.fillStyle = "#1c1c22";
      ctx.fillRect(x - 0.32 * scale, y - 1.45 * scale + bob, 0.64 * scale, 0.4 * scale);
      ctx.fillStyle = spot?.accent || "#f0b85b";
      ctx.fillRect(x - 0.26 * scale, y - 1.32 * scale + bob, 0.52 * scale, 0.12 * scale);
    }
    ctx.fillStyle = "#fff8ee";
    ctx.font = "600 12px system-ui, sans-serif";
    ctx.fillText(st.label, x, y + 1.2 * scale);
    const dot = STATUS_DOT[statusById.get(st.id) || ""];
    if (dot) {
      ctx.beginPath();
      ctx.arc(x + 0.6 * scale, y - 1.5 * scale, 4, 0, Math.PI * 2);
      ctx.fillStyle = dot;
      ctx.fill();
    }
  }

  // Player (your character)
  const px = sx(s.player.x);
  const py = sy(s.player.z);
  ctx.beginPath();
  ctx.ellipse(px, py + 0.5 * scale, 0.6 * scale, 0.22 * scale, 0, 0, Math.PI * 2);
  ctx.fillStyle = "rgba(0,0,0,0.3)";
  ctx.fill();
  ctx.fillStyle = "#3b3f46";
  ctx.fillRect(px - 0.42 * scale, py - 1.05 * scale, 0.84 * scale, 1.45 * scale);
  ctx.fillStyle = "#e8c39a";
  ctx.fillRect(px - 0.3 * scale, py - 1.5 * scale, 0.6 * scale, 0.48 * scale);
  ctx.fillStyle = "#f2c14e";
  const visor = { up: [0, -1.38], down: [0, -1.3], left: [-0.18, -1.34], right: [0.18, -1.34] }[s.facing];
  ctx.fillRect(px + visor[0] * scale - 0.2 * scale, py + visor[1] * scale, 0.4 * scale, 0.1 * scale);
}
