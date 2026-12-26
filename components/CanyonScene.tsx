"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { rosterById, type SpotDef } from "../lib/roster";
import type { SkirmishCue } from "../lib/skirmish";
import type { BotView } from "../lib/types";

export type CanyonSceneProps = {
  bots: BotView[];
  selectedId: string | null;
  aimId: string | null;
  speakingSlug: string | null;
  skirmish: SkirmishCue | null;
  filter: "all" | "red" | "blue";
  phone: boolean;
  onPick: (id: string) => void;
  onRefresh: (id: string) => void;
};

type Waypoint = { x: number; y: number };

type Placement = {
  level: "roof" | "ground" | "ledge";
  desktop: Waypoint[];
  mobile: Waypoint[];
  speed: number;
  pauseMs: number;
  phase: number;
};

const PLACEMENTS: Record<string, Placement> = {
  vance: {
    level: "roof",
    desktop: [
      { x: 25, y: 36 },
      { x: 28.5, y: 36.5 },
      { x: 23.5, y: 37 },
    ],
    mobile: [
      { x: 45, y: 44 },
      { x: 48, y: 44.5 },
      { x: 43, y: 44.5 },
    ],
    speed: 1.0,
    pauseMs: 2200,
    phase: 0.1,
  },
  mira: {
    level: "roof",
    desktop: [
      { x: 14.5, y: 37.5 },
      { x: 17.5, y: 37 },
      { x: 13.5, y: 38.5 },
    ],
    mobile: [
      { x: 17, y: 45 },
      { x: 20, y: 44.5 },
      { x: 16, y: 45.5 },
    ],
    speed: 0.85,
    pauseMs: 2500,
    phase: 0.45,
  },
  orin: {
    level: "ledge",
    desktop: [
      { x: 36.5, y: 31 },
      { x: 40, y: 31.8 },
      { x: 35, y: 32.5 },
    ],
    mobile: [
      { x: 24, y: 33.5 },
      { x: 28, y: 34 },
      { x: 22, y: 34.2 },
    ],
    speed: 1.15,
    pauseMs: 1800,
    phase: 0.25,
  },
  nova: {
    level: "ground",
    desktop: [
      { x: 29, y: 56 },
      { x: 32.5, y: 57.5 },
      { x: 27.5, y: 58 },
    ],
    mobile: [
      { x: 27, y: 56.5 },
      { x: 30, y: 57.5 },
      { x: 25, y: 57.5 },
    ],
    speed: 0.9,
    pauseMs: 2400,
    phase: 0.6,
  },
  echo: {
    level: "ground",
    desktop: [{ x: 15, y: 61 }],
    mobile: [{ x: 18.5, y: 68 }],
    speed: 0,
    pauseMs: 3000,
    phase: 0,
  },
  jax: {
    level: "ground",
    desktop: [
      { x: 48, y: 63.5 },
      { x: 52.5, y: 64.5 },
      { x: 46, y: 65.2 },
    ],
    mobile: [
      { x: 53, y: 68 },
      { x: 57, y: 68.8 },
      { x: 50, y: 69 },
    ],
    speed: 1.05,
    pauseMs: 2000,
    phase: 0.35,
  },
  sol: {
    level: "roof",
    desktop: [
      { x: 74, y: 36 },
      { x: 77.5, y: 36.5 },
      { x: 72.5, y: 37 },
    ],
    mobile: [
      { x: 79, y: 44.5 },
      { x: 82, y: 45 },
      { x: 77, y: 45 },
    ],
    speed: 0.95,
    pauseMs: 2300,
    phase: 0.72,
  },
  rhee: {
    level: "ledge",
    desktop: [
      { x: 86, y: 31.5 },
      { x: 82.5, y: 32.5 },
      { x: 87.5, y: 33 },
    ],
    mobile: [
      { x: 76, y: 33.5 },
      { x: 72, y: 34.2 },
      { x: 78, y: 34.4 },
    ],
    speed: 1.2,
    pauseMs: 1700,
    phase: 0.18,
  },
  kael: {
    level: "ground",
    desktop: [
      { x: 71.5, y: 57.5 },
      { x: 68, y: 58.8 },
      { x: 73, y: 59.2 },
    ],
    mobile: [
      { x: 74, y: 57 },
      { x: 70, y: 57.8 },
      { x: 76, y: 58 },
    ],
    speed: 1.0,
    pauseMs: 2100,
    phase: 0.85,
  },
};

function samplePath(points: Waypoint[], elapsedSec: number, speed: number, pauseMs: number, phase: number): { x: number; y: number; facing: 1 | -1 } {
  if (points.length <= 1 || speed <= 0) {
    return { x: points[0]?.x ?? 50, y: points[0]?.y ?? 50, facing: 1 };
  }
  const pauseSec = pauseMs / 1000;
  const segDurations: number[] = [];
  let totalSec = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    const dist = Math.hypot(b.x - a.x, b.y - a.y);
    const moveSec = Math.max(0.8, dist / speed);
    segDurations.push(moveSec + pauseSec);
    totalSec += moveSec + pauseSec;
  }
  let t = (elapsedSec + phase * totalSec) % totalSec;
  for (let i = 0; i < points.length; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    const dur = segDurations[i];
    const moveSec = dur - pauseSec;
    if (t <= dur) {
      const frac = moveSec > 0 ? Math.min(1, t / moveSec) : 1;
      // Smoothstep easing so turns/pauses feel natural
      const eased = frac * frac * (3 - 2 * frac);
      return {
        x: a.x + (b.x - a.x) * eased,
        y: a.y + (b.y - a.y) * eased,
        facing: b.x >= a.x ? 1 : -1,
      };
    }
    t -= dur;
  }
  return { x: points[0].x, y: points[0].y, facing: 1 };
}

function CharacterFigure({
  spot,
  speaking,
  selected,
  aimed,
  facing,
}: {
  spot: SpotDef;
  speaking: boolean;
  selected: boolean;
  aimed: boolean;
  facing: 1 | -1;
}) {
  const armor = spot.armor || (spot.base === "red" ? "#bf3e35" : "#2f67cc");
  const visor =
    spot.slug === "sol"
      ? "#9de3f7"
      : spot.slug === "rhee"
        ? "#9eeed3"
        : spot.slug === "vance"
          ? "#efd070"
          : spot.slug === "orin"
            ? "#f2c1bb"
            : "#16191f";

  if (spot.vehicle === "tank") {
    return (
      <svg width="64" height="44" viewBox="0 0 64 44" aria-hidden="true" style={{ overflow: "visible", display: "block" }}>
        <ellipse cx="32" cy="39" rx="26" ry="4.5" fill="rgba(16,11,7,0.45)" />
        {(speaking || selected || aimed) && (
          <ellipse
            cx="32"
            cy="39"
            rx="29"
            ry="6.5"
            fill="none"
            stroke={aimed ? "#f0b85b" : speaking ? "#f7d07a" : "#e15a4a"}
            strokeWidth="2"
            className={speaking ? "outpost-speak-pulse" : undefined}
          />
        )}
        <rect x="8" y="27" width="48" height="10" rx="4" fill="#232528" />
        <circle cx="15" cy="32" r="3" fill="#41454a" />
        <circle cx="26" cy="32" r="3" fill="#41454a" />
        <circle cx="38" cy="32" r="3" fill="#41454a" />
        <circle cx="49" cy="32" r="3" fill="#41454a" />
        <rect x="13" y="19" width="38" height="10" rx="3" fill={armor} stroke="#2a2a1e" strokeWidth="1" />
        <rect x="16" y="23" width="32" height="2.5" rx="1" fill={spot.accent} />
        <rect x="21" y="10" width="20" height="10" rx="3" fill={armor} stroke="#2a2a1e" strokeWidth="1" />
        <rect x="39" y="12.5" width="18" height="3.6" rx="1.5" fill="#2a2c30" />
        <line x1="25" y1="10" x2="23" y2="2" stroke="#d9d5cc" strokeWidth="1.3" />
        <circle cx="23" cy="2" r="1.8" fill={speaking ? "#f7d07a" : "#34c77b"} />
      </svg>
    );
  }

  return (
    <svg
      width="38"
      height="48"
      viewBox="0 0 38 48"
      aria-hidden="true"
      style={{ overflow: "visible", display: "block" }}
    >
      <ellipse cx="19" cy="44" rx="11" ry="3.2" fill="rgba(16,11,7,0.42)" />
      {(speaking || selected || aimed) && (
        <ellipse
          cx="19"
          cy="44"
          rx="15"
          ry="4.8"
          fill="none"
          stroke={aimed ? "#f0b85b" : speaking ? "#f7d07a" : spot.base === "red" ? "#e15a4a" : "#4c86e8"}
          strokeWidth="2"
          className={speaking ? "outpost-speak-pulse" : undefined}
        />
      )}
      <g transform={`translate(19 0) scale(${facing} 1) translate(-19 0)`}>
        {/* Boots & legs */}
        <rect x="12.5" y="30" width="4.8" height="12" rx="2" fill="#2b2623" />
        <rect x="20.7" y="30" width="4.8" height="12" rx="2" fill="#2b2623" />
        {/* Torso & chest plate */}
        <rect x="10.5" y="17" width="17" height="14.5" rx="3.5" fill={armor} stroke="rgba(15,12,10,0.45)" strokeWidth="1" />
        <rect x="13" y="21" width="12" height="3.2" rx="1" fill={spot.accent} opacity="0.92" />
        {spot.armor && (
          <rect x="14.5" y="25.5" width="9" height="2.4" rx="1" fill={spot.base === "red" ? "#c2443a" : "#2f67cc"} />
        )}
        {/* Shoulders */}
        <rect x="7.5" y="17.5" width="4" height="9" rx="2" fill={armor} />
        <rect x="26.5" y="17.5" width="4" height="9" rx="2" fill={armor} />
        {/* Helmet & visor */}
        <rect x="11.5" y="5" width="15" height="12.5" rx="4.5" fill={armor} stroke="rgba(15,12,10,0.45)" strokeWidth="1" />
        {spot.lead && <rect x="15" y="2.8" width="8" height="2.6" rx="1.2" fill="#e6c56a" />}
        <rect x="14" y="9.2" width="11.5" height="4.4" rx="1.8" fill={visor} />
        <rect x="15.5" y="10" width="3.8" height="1.2" rx="0.6" fill="rgba(255,255,255,0.48)" />
      </g>
      {speaking && (
        <g transform="translate(27 2)">
          <circle cx="5" cy="5" r="5" fill="#f7d07a" />
          <path d="M3 5 L5 3 L5 7 Z M6.5 3.2 A2.5 2.5 0 0 1 6.5 6.8" stroke="#1b1409" strokeWidth="1.2" fill="none" strokeLinecap="round" />
        </g>
      )}
    </svg>
  );
}

/**
 * the canyon-style layered canyon scene rendered purely with SVG + GPU CSS transforms.
 * Isolated from chat/API state so the scene art and paths can evolve independently.
 */
export default function CanyonScene(props: CanyonSceneProps) {
  const [parallax, setParallax] = useState({ x: 0, y: 0 });
  const [elapsed, setElapsed] = useState(0);
  const [reducedMotion, setReducedMotion] = useState(false);
  const targetParallax = useRef({ x: 0, y: 0 });
  const currentParallax = useRef({ x: 0, y: 0 });

  useEffect(() => {
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReducedMotion(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);

  useEffect(() => {
    if (reducedMotion) {
      setParallax({ x: 0, y: 0 });
      return;
    }
    const onPointer = (event: PointerEvent) => {
      const nx = (event.clientX / Math.max(1, window.innerWidth) - 0.5) * 2;
      const ny = (event.clientY / Math.max(1, window.innerHeight) - 0.5) * 2;
      targetParallax.current = { x: nx, y: ny };
    };
    const onOrient = (event: DeviceOrientationEvent) => {
      if (event.gamma == null || event.beta == null) return;
      const nx = Math.max(-1, Math.min(1, event.gamma / 30));
      const ny = Math.max(-1, Math.min(1, (event.beta - 45) / 30));
      targetParallax.current = { x: nx, y: ny };
    };
    window.addEventListener("pointermove", onPointer, { passive: true });
    window.addEventListener("deviceorientation", onOrient, { passive: true });

    let raf = 0;
    const start = performance.now();
    const tick = (now: number) => {
      const cur = currentParallax.current;
      const tgt = targetParallax.current;
      cur.x += (tgt.x - cur.x) * 0.08;
      cur.y += (tgt.y - cur.y) * 0.08;
      setParallax({ x: cur.x, y: cur.y });
      setElapsed((now - start) / 1000);
      raf = window.requestAnimationFrame(tick);
    };
    raf = window.requestAnimationFrame(tick);
    return () => {
      window.cancelAnimationFrame(raf);
      window.removeEventListener("pointermove", onPointer);
      window.removeEventListener("deviceorientation", onOrient);
    };
  }, [reducedMotion]);

  const positions = useMemo(() => {
    const out: Record<string, { x: number; y: number; facing: 1 | -1 }> = {};
    for (const bot of props.bots) {
      const spot = rosterById(bot.id);
      if (!spot) continue;
      const placement = PLACEMENTS[spot.slug];
      if (!placement) {
        out[bot.id] = { x: spot.fx, y: spot.fy, facing: 1 };
        continue;
      }
      const pts = props.phone ? placement.mobile : placement.desktop;
      out[bot.id] = samplePath(pts, reducedMotion ? 0 : elapsed, placement.speed, placement.pauseMs, placement.phase);
    }
    return out;
  }, [props.bots, props.phone, elapsed, reducedMotion]);

  const layerTransform = (depth: number) =>
    reducedMotion
      ? undefined
      : `translate3d(${(-parallax.x * depth * 10).toFixed(2)}px, ${(-parallax.y * depth * 6).toFixed(2)}px, 0)`;

  const attackerPos = props.skirmish ? positions[props.skirmish.attackerId] : null;
  const targetPos = props.skirmish ? positions[props.skirmish.targetId] : null;
  const attackerSpot = props.skirmish ? rosterById(props.skirmish.attackerId) : null;

  return (
    <div
      data-testid="canyon-scene"
      data-ready="1"
      style={{
        position: "absolute",
        inset: 0,
        overflow: "hidden",
        userSelect: "none",
        background: "linear-gradient(180deg, #4b6c8c 0%, #9ab7cb 28%, #e4be96 54%, #ba8050 100%)",
      }}
    >
      {/* Layer 1: Sky & Sun Haze */}
      <div
        data-layer="sky"
        style={{
          position: "absolute",
          inset: "-3%",
          transform: layerTransform(0.15),
          pointerEvents: "none",
        }}
      >
        <svg viewBox="0 0 1200 700" preserveAspectRatio="xMidYMid slice" style={{ width: "100%", height: "100%", display: "block" }}>
          <defs>
            <linearGradient id="canyon-sky-grad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#46688a" />
              <stop offset="0.38" stopColor="#94b3c8" />
              <stop offset="0.72" stopColor="#ebd0ac" />
              <stop offset="1" stopColor="#d9aa78" />
            </linearGradient>
            <radialGradient id="canyon-sun" cx="56%" cy="30%" r="36%">
              <stop offset="0" stopColor="#fff4dc" stopOpacity="0.85" />
              <stop offset="0.35" stopColor="#f8d8a8" stopOpacity="0.4" />
              <stop offset="1" stopColor="#f8d8a8" stopOpacity="0" />
            </radialGradient>
          </defs>
          <rect width="1200" height="700" fill="url(#canyon-sky-grad)" />
          <circle cx="672" cy="210" r="220" fill="url(#canyon-sun)" />
          <circle cx="672" cy="210" r="30" fill="#fff5df" opacity="0.88" />
          <g fill="#fff5e6" opacity="0.22">
            <ellipse cx="260" cy="118" rx="115" ry="18" />
            <ellipse cx="320" cy="112" rx="70" ry="14" />
            <ellipse cx="920" cy="145" rx="130" ry="16" />
            <ellipse cx="860" cy="138" rx="65" ry="12" />
          </g>
        </svg>
      </div>

      {/* Layer 2: Far Canyon Walls & Distant Mesas with Atmospheric Haze */}
      <div
        data-layer="far-cliffs"
        style={{
          position: "absolute",
          inset: "-3%",
          transform: layerTransform(0.35),
          pointerEvents: "none",
        }}
      >
        <svg viewBox="0 0 1200 700" preserveAspectRatio="xMidYMid slice" style={{ width: "100%", height: "100%", display: "block" }}>
          <defs>
            <linearGradient id="far-haze" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#cfa98e" stopOpacity="0.25" />
              <stop offset="1" stopColor="#e8c8a6" stopOpacity="0.72" />
            </linearGradient>
          </defs>
          {/* Far canyon rim & distant mesas */}
          <polygon
            points="0,280 0,165 90,150 185,180 280,130 390,140 465,195 560,210 645,205 740,145 845,132 955,175 1060,145 1200,170 1200,290"
            fill="#8b5a4d"
          />
          <polygon
            points="0,295 140,215 260,220 385,180 510,235 695,235 815,175 940,215 1090,190 1200,220 1200,320 0,320"
            fill="#9d644f"
          />
          <rect x="0" y="180" width="1200" height="150" fill="url(#far-haze)" />
        </svg>
      </div>

      {/* Layer 3: Mid Cliffs, Ledges & Canyon Pass */}
      <div
        data-layer="mid-cliffs"
        style={{
          position: "absolute",
          inset: "-3%",
          transform: layerTransform(0.6),
          pointerEvents: "none",
        }}
      >
        <svg viewBox="0 0 1200 700" preserveAspectRatio="xMidYMid slice" style={{ width: "100%", height: "100%", display: "block" }}>
          {/* Left mid cliffs (Red side) with Orin's upper cliff ledge */}
          <polygon points="0,470 0,175 130,190 215,245 340,240 430,270 500,295 450,470" fill="#7d4132" />
          <polygon points="0,470 0,215 110,225 190,275 320,272 410,305 460,470" fill="#924e3a" />
          {/* Red cliff ledge shelf */}
          <polygon points="365,244 485,244 510,264 355,264" fill="#b46b4b" />
          <polygon points="355,264 510,264 495,286 365,286" fill="#6b3729" />

          {/* Right mid cliffs (Blue side) with Rhee's upper cliff ledge */}
          <polygon points="1200,470 1200,175 1070,195 975,242 840,242 745,275 695,305 745,470" fill="#6c453a" />
          <polygon points="1200,470 1200,215 1085,228 990,275 860,275 765,308 730,470" fill="#845243" />
          {/* Blue cliff ledge shelf */}
          <polygon points="945,242 1085,242 1100,264 930,264" fill="#ac6d52" />
          <polygon points="930,264 1100,264 1088,288 942,288" fill="#5e372d" />
        </svg>
      </div>

      {/* Layer 4: Canyon Floor + Two-Level Red & Blue Outposts */}
      <div
        data-layer="floor-bases"
        style={{
          position: "absolute",
          inset: "-2%",
          transform: layerTransform(0.9),
          pointerEvents: "none",
        }}
      >
        <svg viewBox="0 0 1200 700" preserveAspectRatio="none" style={{ width: "100%", height: "100%", display: "block" }}>
          <defs>
            <linearGradient id="floor-sand" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#d4ab78" />
              <stop offset="0.55" stopColor="#c4925e" />
              <stop offset="1" stopColor="#9f6d43" />
            </linearGradient>
          </defs>
          {/* Canyon floor */}
          <polygon points="0,305 1200,305 1200,700 0,700" fill="url(#floor-sand)" />
          {/* Dusty road / tire tracks curving across the outpost */}
          <path d="M 330 435 C 470 480, 720 455, 860 435" fill="none" stroke="#9e7248" strokeWidth="36" strokeLinecap="round" opacity="0.45" />
          <path d="M 330 435 C 470 480, 720 455, 860 435" fill="none" stroke="#855d38" strokeWidth="6" strokeDasharray="14 10" opacity="0.35" />
          {/* Center canyon rock spire */}
          <polygon points="560,468 595,382 645,392 678,468" fill="#8b523c" />
          <polygon points="595,382 645,392 630,468 585,468" fill="#a26348" />
          <ellipse cx="618" cy="472" rx="68" ry="12" fill="rgba(40,24,14,0.28)" />

          {/* RED OUTPOST (Left) — Ground Courtyard + Upper Top Deck */}
          <g>
            {/* Ground courtyard shadow & pad */}
            <ellipse cx="265" cy="465" rx="185" ry="26" fill="rgba(35,20,12,0.3)" />
            <polygon points="95,390 420,390 445,470 80,470" fill="#5e5249" stroke="#3c332d" strokeWidth="2" />
            {/* Tank bay pad for Echo */}
            <rect x="105" y="405" width="115" height="54" rx="6" fill="#463e38" stroke="#c2443a" strokeWidth="2" />
            {/* Lower fortress bunker */}
            <rect x="145" y="295" width="245" height="108" rx="4" fill="#7d2b24" stroke="#421612" strokeWidth="2" />
            <rect x="165" y="345" width="58" height="58" rx="3" fill="#2d201d" />
            <rect x="295" y="345" width="64" height="58" rx="3" fill="#2d201d" />
            {/* Ramp between ground and top deck */}
            <polygon points="390,395 435,395 390,295 370,295" fill="#6b251f" />
            {/* Top Deck / Roof */}
            <polygon points="130,275 400,275 390,300 140,300" fill="#9c362e" stroke="#4a1915" strokeWidth="2" />
            <rect x="135" y="255" width="260" height="22" rx="3" fill="#b34036" stroke="#4a1915" strokeWidth="2" />
            {/* Battlements & Red beacon */}
            <rect x="150" y="242" width="38" height="14" rx="2" fill="#8f2f27" />
            <rect x="220" y="242" width="48" height="14" rx="2" fill="#8f2f27" />
            <rect x="330" y="242" width="42" height="14" rx="2" fill="#8f2f27" />
            <line x1="205" y1="255" x2="205" y2="202" stroke="#d5cfc6" strokeWidth="3" />
            <circle cx="205" cy="200" r="5" fill="#e15a4a" />
          </g>

          {/* BLUE OUTPOST (Right) — Ground Courtyard + Upper Top Deck */}
          <g>
            {/* Ground courtyard shadow & pad */}
            <ellipse cx="930" cy="465" rx="180" ry="26" fill="rgba(22,26,38,0.3)" />
            <polygon points="780,390 1105,390 1120,470 760,470" fill="#4f5661" stroke="#2f353d" strokeWidth="2" />
            {/* Lower fortress bunker */}
            <rect x="815" y="295" width="240" height="108" rx="4" fill="#254c92" stroke="#142b57" strokeWidth="2" />
            <rect x="845" y="345" width="62" height="58" rx="3" fill="#182236" />
            <rect x="970" y="345" width="58" height="58" rx="3" fill="#182236" />
            {/* Ramp */}
            <polygon points="815,395 770,395 815,295 835,295" fill="#1f417d" />
            {/* Top Deck / Roof */}
            <polygon points="805,275 1070,275 1060,300 815,300" fill="#2d5cb0" stroke="#163061" strokeWidth="2" />
            <rect x="810" y="255" width="255" height="22" rx="3" fill="#376bc7" stroke="#163061" strokeWidth="2" />
            {/* Battlements & Blue comms dish */}
            <rect x="825" y="242" width="42" height="14" rx="2" fill="#2853a1" />
            <rect x="920" y="242" width="48" height="14" rx="2" fill="#2853a1" />
            <rect x="1005" y="242" width="40" height="14" rx="2" fill="#2853a1" />
            <line x1="990" y1="255" x2="990" y2="206" stroke="#d5dce8" strokeWidth="3" />
            <circle cx="990" cy="204" r="5" fill="#4c86e8" />
          </g>
        </svg>
      </div>

      {/* Skirmish tracer bolt overlay */}
      {attackerPos && targetPos && attackerSpot && (
        <svg
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          aria-hidden="true"
          style={{ position: "absolute", inset: 0, width: "100%", height: "100%", pointerEvents: "none", zIndex: 6 }}
        >
          <line
            x1={attackerPos.x}
            y1={attackerPos.y - 2}
            x2={targetPos.x}
            y2={targetPos.y - 2}
            stroke={attackerSpot.base === "red" ? "#ff7a6b" : "#7bb3ff"}
            strokeWidth="0.45"
            strokeDasharray="1.8 1.2"
            className="outpost-skirmish-bolt"
          />
          <circle
            cx={targetPos.x}
            cy={targetPos.y - 2}
            r="1.4"
            fill="#ffd675"
            className="outpost-skirmish-bolt"
          />
        </svg>
      )}

      {/* Interactive Bot Characters + Compact Name Plates */}
      <div style={{ position: "absolute", inset: 0, zIndex: 7, pointerEvents: "none" }}>
        {props.bots.map((bot) => {
          const spot = rosterById(bot.id);
          if (!spot) return null;
          const pos = positions[bot.id] || { x: spot.fx, y: spot.fy, facing: 1 as const };
          const dim = props.filter !== "all" && bot.base !== props.filter;
          const selected = props.selectedId === bot.id;
          const aimed = props.aimId === bot.id;
          const speaking = props.speakingSlug === spot.slug;
          const sample = bot.sample || !bot.stored;
          const borderAccent = aimed
            ? "#f0b85b"
            : speaking
              ? "#f7d07a"
              : selected
                ? spot.base === "red"
                  ? "var(--team-red)"
                  : "var(--team-blue)"
                : "rgba(239,233,223,0.18)";

          return (
            <div
              key={bot.id}
              style={{
                position: "absolute",
                left: `${pos.x}%`,
                top: `${pos.y}%`,
                transform: "translate3d(-50%, -50%, 0)",
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                gap: 4,
                opacity: dim ? 0.42 : 1,
                pointerEvents: "auto",
                zIndex: selected || speaking || aimed ? 9 : 7,
                transition: "opacity var(--ease-ui)",
              }}
            >
              {/* Tappable Character Sprite */}
              <button
                type="button"
                aria-label={`Open ${bot.name} (${bot.role})`}
                onClick={() => props.onPick(bot.id)}
                style={{
                  background: "transparent",
                  border: 0,
                  padding: 2,
                  cursor: "pointer",
                  borderRadius: 12,
                  transform: speaking || selected ? "scale(1.06)" : "scale(1)",
                }}
              >
                <CharacterFigure
                  spot={spot}
                  speaking={speaking}
                  selected={selected}
                  aimed={aimed}
                  facing={pos.facing}
                />
              </button>

              {/* Compact Plate: Name + Pending + Refresh */}
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 4,
                  maxWidth: props.phone ? 124 : 206,
                  padding: props.phone ? "2px 3px 2px 6px" : "3px 4px 3px 8px",
                  borderRadius: "var(--radius-md)",
                  background: "var(--bg-chip)",
                  color: "#efe9df",
                  border: `1px solid ${borderAccent}`,
                  borderLeft: `4px solid ${bot.base === "red" ? "var(--team-red)" : "var(--team-blue)"}`,
                  boxShadow: "var(--shadow-chip)",
                }}
              >
                <button
                  type="button"
                  data-testid={`spot-${spot.slug}`}
                  onClick={() => props.onPick(bot.id)}
                  style={{
                    font: "inherit",
                    color: "inherit",
                    background: "transparent",
                    border: 0,
                    textAlign: "left",
                    cursor: "pointer",
                    minWidth: 0,
                    minHeight: 44,
                    padding: "2px 2px",
                  }}
                >
                  <span style={{ display: "flex", gap: 4, alignItems: "center" }}>
                    <strong style={{ fontSize: props.phone ? 12 : 13, lineHeight: 1.2 }}>{bot.name}</strong>
                    {aimed && (
                      <span style={{ fontSize: 9, fontWeight: 800, background: "#f0b85b", color: "#1a1208", borderRadius: 999, padding: "1px 5px" }}>
                        AIM
                      </span>
                    )}
                    {sample && !props.phone && (
                      <span style={{ fontSize: 9, fontWeight: 800, background: "#e9a23b", color: "#1a1208", borderRadius: 999, padding: "1px 5px" }}>
                        SAMPLE
                      </span>
                    )}
                    {bot.pending.length > 0 && (
                      <span className="tabular" style={{ fontSize: 10, fontWeight: 800, background: "var(--accent-plum)", color: "#fff", borderRadius: 999, padding: "1px 5px" }}>
                        {bot.pending.length}
                      </span>
                    )}
                  </span>
                  {!props.phone && (
                    <span className="truncate" style={{ display: "block", color: "#b6aba0", fontSize: 11, maxWidth: 132 }}>
                      {bot.role}
                    </span>
                  )}
                </button>
                <button
                  type="button"
                  data-testid={`refresh-${spot.slug}`}
                  aria-label={`Refresh ${bot.name} only`}
                  onClick={() => props.onRefresh(bot.id)}
                  style={{
                    width: 44,
                    height: 44,
                    flex: "0 0 auto",
                    borderRadius: 9,
                    border: 0,
                    background: "rgba(255,255,255,0.12)",
                    color: "#efe9df",
                    font: "inherit",
                    fontSize: 16,
                    cursor: "pointer",
                    display: "grid",
                    placeItems: "center",
                  }}
                >
                  ⟳
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {/* Layer 5: Near Framing Foreground Ledges (decorative, pointer-events: none) */}
      <div
        data-layer="near-ledges"
        style={{
          position: "absolute",
          inset: "-2%",
          transform: layerTransform(1.15),
          pointerEvents: "none",
          zIndex: 8,
        }}
      >
        <svg viewBox="0 0 1200 700" preserveAspectRatio="none" style={{ width: "100%", height: "100%", display: "block" }}>
          <polygon points="0,700 0,585 95,620 190,665 250,700" fill="#522a1e" opacity="0.88" />
          <polygon points="1200,700 1200,580 1105,620 1015,668 955,700" fill="#47271f" opacity="0.88" />
        </svg>
      </div>
    </div>
  );
}
