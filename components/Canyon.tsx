"use client";

import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { firstGamepad, gamepadVector, pressedEdge, radialStick } from "../lib/canyonHub/input";
import { stepVertical } from "../lib/canyonHub/movement";
import {
  applyDamage,
  BOT_HIT_DAMAGE,
  createHealthState,
  DAMAGE_FLASH_MS,
  hpBarColor,
  hpFraction,
  isHitFlashing,
  MAX_HP,
  PLAYER_HIT_DAMAGE,
  remainingRespawnSeconds,
  RESPAWN_MS,
  SPAWN_PROTECT_MS,
  tickRespawn,
  type HealthState,
} from "../lib/canyonHub/combatHealth";
import { dampYaw, PATROLS, seedPatrol, stepPatrol, type PatrolState } from "../lib/patrol";
import { ROSTER, rosterById, type SpotDef } from "../lib/roster";
import { FIGHT_CLOCK, type SkirmishCue } from "../lib/skirmish";
import { notifyBotRespawn } from "../lib/canyonHub/respawnVoice";
import TouchJoystick from "./canyonHub/TouchJoystick";
import { clampClassicToFloor, classicToHub, hubToClassic, mapShot, yawFromHub, yawToHub } from "../lib/canyonHub/coordMap";
import { startPresenceSync, type PresenceSync, type RemotePlayer } from "../lib/canyonHub/presence2d";
import { createTrack, pushSample, sampleTrack, type SmoothTrack } from "../lib/canyonHub/remoteSmooth";
import { findShotTarget } from "../lib/canyonHub/presence";
import { overviewAroundPlayer } from "../lib/classicCanvas/overviewCamera";

export type CanyonAnchor = { id: string; x: number; y: number; visible: boolean };
export type CanyonMeta = { status: string; pending: number; selected: boolean; dim: boolean };

const STATUS: Record<string, string> = {
  active: "#2ecc71",
  partial: "#f5a623",
  hold: "#ff8a1f",
  frozen: "#8a8a8a",
};

// Solid outpost bunker footprints and jeep circle for player collision on the Classic board.
const BUNKERS = [
  { minX: -16.3, maxX: -12.8, minZ: -2.95, maxZ: 2.65 },
  { minX: 12.8, maxX: 16.3, minZ: -2.95, maxZ: 2.65 },
] as const;
const BUNKER_ROOFS = [
  { minX: -16.5, maxX: -12.6, minZ: -3.15, maxZ: 2.85, y: 2.65 },
  { minX: 12.6, maxX: 16.5, minZ: -3.15, maxZ: 2.85, y: 2.65 },
] as const;
const JEEP_POS = { x: 1.6, z: 5.4, r: 1.8 } as const;
const PLAYER_R = 0.6;
const PLAYER_SPEED = 7.2;
const MAX_PITCH = Math.PI / 4; // ±45°
const PITCH_SPEED = 1.65;

function classicGroundY(x: number, z: number, currentY = 0): number {
  let y = 0;
  if (x >= -18 && x <= -8 && z >= -16 && z <= 21) y = 0.5;
  else if (x >= 8 && x <= 18 && z >= -16 && z <= 16) y = 0.5;
  else if (Math.abs(x) < 20) y = -Math.exp(-(z * z) / 22) * 0.55 * (1 - Math.abs(x) / 20);

  // Outpost ramps (z around -3.25, width 1.35) climb smoothly from 0.5 deck to 2.65 bunker roof.
  if (z >= -3.95 && z <= -2.55) {
    let rampY: number | null = null;
    if (x <= -12.6 && x >= -14.7) {
      const u = Math.max(0, Math.min(1, (-12.85 - x) / (14.55 - 12.85)));
      rampY = 0.5 + u * (2.65 - 0.5);
    } else if (x >= 12.6 && x <= 14.7) {
      const u = Math.max(0, Math.min(1, (x - 12.85) / (14.55 - 12.85)));
      rampY = 0.5 + u * (2.65 - 0.5);
    }
    if (rampY !== null && currentY >= rampY - 0.9) {
      y = Math.max(y, rampY);
    }
  }

  // Bunker roofs are walkable when arriving from the ramp or jumping high enough.
  if (currentY >= 2.05) {
    for (const roof of BUNKER_ROOFS) {
      if (x >= roof.minX && x <= roof.maxX && z >= roof.minZ && z <= roof.maxZ) {
        y = Math.max(y, roof.y);
      }
    }
  }
  return y;
}

type Props = {
  focusId: string | null;
  aimId: string | null;
  skirmish: SkirmishCue | null;
  meta: Record<string, CanyonMeta>;
  paused?: boolean;
  phone?: boolean;
  onPick: (id: string) => void;
  onAnchors: (anchors: CanyonAnchor[]) => void;
  onReady: () => void;
  onFail: () => void;
};

function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (Math.imul(1664525, a) + 1013904223) >>> 0;
    return a / 4294967296;
  };
}

function pose(focusId: string | null, width: number, height: number) {
  const aspect = Math.max(0.45, width / Math.max(1, height));
  const spot = focusId ? rosterById(focusId) : null;
  if (!spot) {
    if (aspect < 0.85) {
      return {
        pos: new THREE.Vector3(0, 58, 20),
        target: new THREE.Vector3(0, 0, 0),
      };
    }
    const halfV = THREE.MathUtils.degToRad(26);
    const hFov = 2 * Math.atan(Math.tan(halfV) * aspect);
    const distance = Math.max(42, 62 / Math.tan(Math.max(0.2, hFov / 2)));
    return {
      pos: new THREE.Vector3(0, distance * 0.58, distance * 0.5),
      target: new THREE.Vector3(0, 0.2, -1),
    };
  }
  const phone = width < 700;
  const deck = spot.deck;
  if (phone) {
    return {
      pos: new THREE.Vector3(spot.x, deck + 8.6, spot.z + 8.2),
      target: new THREE.Vector3(spot.x, deck + 1.5, spot.z),
    };
  }
  return {
    pos: new THREE.Vector3(spot.x - 1.6, deck + 6.6, spot.z + 8.6),
    target: new THREE.Vector3(spot.x + 2.2, deck + 1.35, spot.z),
  };
}

export default function Canyon(props: Props) {
  const host = useRef<HTMLDivElement>(null);
  const overlay = useRef<SVGSVGElement>(null);
  const comic = useRef<HTMLDivElement>(null);
  const weapon = useRef<HTMLDivElement>(null);
  const live = useRef(props);
  live.current = props;
  const [doom, setDoom] = useState(false);
  const [near, setNear] = useState<{ id: string; name: string; d: number } | null>(null);
  const [statusNear, setStatusNear] = useState<{ name: string; d: number } | null>(null);
  const [playerHp, setPlayerHp] = useState(MAX_HP);
  const [playerRespawnSec, setPlayerRespawnSec] = useState(0);
  const [damageFlash, setDamageFlash] = useState(false);
  // The render loop owns the live view mode; React state only mirrors it for the HUD.
  // (Copying state back into the ref every render could undo a toggle made by F / pad Y
  // before React committed it, which left the board stuck in first person.)
  const doomRef = useRef(false);
  const touch = useRef({ x: 0, z: 0 });
  const interactQueued = useRef(false);
  const toggleDoomQueued = useRef(false);
  const jumpTouch = useRef(false);
  const doomFlash = useRef<SVGSVGElement>(null);
  const botHudRef = useRef<HTMLDivElement>(null);
  const fireHeld = useRef(false);
  const [online, setOnline] = useState(1);
  const onlineRef = useRef<(n: number) => void>(() => {});
  onlineRef.current = (n) => setOnline((prev) => (prev === n ? prev : n));

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: "high-performance", preserveDrawingBuffer: true });
    } catch {
      props.onFail();
      return;
    }
    const phone = window.innerWidth < 700;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, phone ? 1.5 : 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.shadowMap.enabled = !phone;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.domElement.style.width = "100%";
    renderer.domElement.style.height = "100%";
    renderer.domElement.style.display = "block";
    renderer.domElement.style.touchAction = "none";
    renderer.domElement.dataset.ready = "0";
    el.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color("#f3d2ae");
    scene.fog = new THREE.Fog(0xf0d2b4, 90, 220);
    const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 420);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.maxPolarAngle = 1.32;
    controls.minPolarAngle = 0.28;
    controls.enableZoom = true;
    controls.enablePan = true;
    controls.minDistance = 6;
    controls.maxDistance = 280;
    controls.target.set(0, 1, -1);

    scene.add(new THREE.AmbientLight(0xfff2e0, 0.62));
    scene.add(new THREE.HemisphereLight(0xfff6ea, 0x8a5a3c, 0.72));
    const sun = new THREE.DirectionalLight(0xffe2b8, 2.35);
    sun.position.set(-24, 28, 10);
    sun.castShadow = !phone;
    sun.shadow.mapSize.set(2048, 2048);
    const shadowCam = sun.shadow.camera as THREE.OrthographicCamera;
    shadowCam.left = -50;
    shadowCam.right = 50;
    shadowCam.top = 40;
    shadowCam.bottom = -40;
    shadowCam.near = 1;
    shadowCam.far = 140;
    sun.shadow.bias = -0.0004;
    scene.add(sun);
    const fill = new THREE.DirectionalLight(0x9eb7d8, 0.38);
    fill.position.set(18, 10, 6);
    scene.add(fill);
    const sunBall = new THREE.Mesh(new THREE.SphereGeometry(2.1, 16, 12), new THREE.MeshBasicMaterial({ color: 0xfff3c4 }));
    sunBall.position.set(-30, 34, 8);
    scene.add(sunBall);

    const skyCanvas = document.createElement("canvas");
    skyCanvas.width = 4;
    skyCanvas.height = 512;
    const skyCtx = skyCanvas.getContext("2d")!;
    const gradient = skyCtx.createLinearGradient(0, 0, 0, 512);
    gradient.addColorStop(0, "#7eadd4");
    gradient.addColorStop(0.42, "#d7e6f4");
    gradient.addColorStop(0.7, "#f6d7b4");
    gradient.addColorStop(1, "#e7c296");
    skyCtx.fillStyle = gradient;
    skyCtx.fillRect(0, 0, 4, 512);
    const skyMap = new THREE.CanvasTexture(skyCanvas);
    skyMap.colorSpace = THREE.SRGBColorSpace;
    scene.add(new THREE.Mesh(new THREE.SphereGeometry(180, 28, 18), new THREE.MeshBasicMaterial({ map: skyMap, side: THREE.BackSide, depthWrite: false })));

    const rockColors = ["#7a3e34", "#8d4b38", "#62342e", "#a06248", "#4e2a28"];
    const rockMats = rockColors.map((color) => new THREE.MeshStandardMaterial({ color, roughness: 0.94, metalness: 0 }));
    const scrubMat = new THREE.MeshStandardMaterial({ color: "#6d7a46", roughness: 0.9 });
    const crateMat = new THREE.MeshStandardMaterial({ color: "#c2a36a", roughness: 0.82 });
    const stoneMat = new THREE.MeshStandardMaterial({ color: "#8d7560", roughness: 0.95 });

    const addBox = (material: THREE.Material, w: number, h: number, d: number, x: number, baseY: number, z: number, rotY = 0) => {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
      mesh.position.set(x, baseY + h / 2, z);
      mesh.rotation.y = rotY;
      mesh.castShadow = !phone;
      mesh.receiveShadow = !phone;
      scene.add(mesh);
      return mesh;
    };

    const groundGeo = new THREE.PlaneGeometry(100, 58, 80, 46);
    groundGeo.rotateX(-Math.PI / 2);
    const positions = groundGeo.attributes.position as THREE.BufferAttribute;
    const colors = new Float32Array(positions.count * 3);
    const sandA = new THREE.Color("#e7cb9d");
    const sandB = new THREE.Color("#c79a62");
    const wash = new THREE.Color("#8a6244");
    const tint = new THREE.Color();
    for (let i = 0; i < positions.count; i++) {
      const x = positions.getX(i);
      const z = positions.getZ(i);
      const n = Math.sin(x * 12.9898 + z * 78.233) * 43758.5453;
      const noise = n - Math.floor(n);
      let y = (noise - 0.5) * 0.05;
      let wet = 0;
      if (Math.abs(x) < 20) {
        wet = Math.exp(-(z * z) / 22) * 0.55 * (1 - Math.abs(x) / 20);
        y -= wet;
      }
      positions.setY(i, y);
      tint.copy(sandA).lerp(sandB, noise);
      tint.lerp(wash, Math.min(1, wet * 1.8));
      colors[i * 3] = tint.r;
      colors[i * 3 + 1] = tint.g;
      colors[i * 3 + 2] = tint.b;
    }
    groundGeo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    groundGeo.computeVertexNormals();
    const ground = new THREE.Mesh(groundGeo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0 }));
    ground.receiveShadow = !phone;
    scene.add(ground);

    const rand = rng(11);
    for (let x = -40; x <= 40; x += 2.1) {
      const notch = Math.abs(x) < 4;
      const h = notch ? 3.6 : 5.1 + rand() * 3.2;
      const depth = 2.4 + rand() * 2;
      const mat = rockMats[Math.floor(rand() * rockMats.length)];
      addBox(mat, 2.3, h, depth, x, -1, -20.4 - rand() * 1.2);
      if (!notch && rand() > 0.62) addBox(rockMats[4], 1.4, 0.45, 1.2, x, -1 + h, -20.2);
    }
    for (let x = -40; x <= 40; x += 2.1) {
      const edge = Math.min(1, Math.abs(x) / 28);
      const h = 0.7 + edge * 1.6 + rand() * 0.2;
      // The red outpost pad runs further north for Nova. Keep that rim behind the pad.
      const north = x < -6 ? 26.4 : 17.6;
      addBox(rockMats[Math.floor(rand() * rockMats.length)], 2.3, h, 2.6 + rand(), x, -1, north + rand() * 0.6);
    }
    for (let z = -15; z <= 15; z += 2.05) {
      const h = 5.4 + rand() * 2.4;
      addBox(rockMats[Math.floor(rand() * rockMats.length)], 3.1, h, 2.2, -38.2, -1, z);
      addBox(rockMats[Math.floor(rand() * rockMats.length)], 3.1, h * 0.94, 2.2, 38.2, -1, z);
    }

    const label = (text: string, w: number, h: number, bg: string, fg: string) => {
      const canvas = document.createElement("canvas");
      canvas.width = 1024;
      canvas.height = Math.max(128, Math.round(1024 * (h / w)));
      const ctx = canvas.getContext("2d")!;
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = fg;
      ctx.font = `700 ${Math.floor(canvas.height * 0.58)}px system-ui, sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(text, canvas.width / 2, canvas.height / 2 + 4);
      const map = new THREE.CanvasTexture(canvas);
      map.colorSpace = THREE.SRGBColorSpace;
      return new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map }));
    };

    addBox(rockMats[4], 8.6, 2.5, 0.55, 0, -0.2, -18.6);
    const outpostSign = label("OUTPOST HUB", 7.4, 1.05, "#4e2a28", "#fff6ee");
    outpostSign.position.set(0, 1.55, -18.25);
    scene.add(outpostSign);

    const sandMat = new THREE.MeshStandardMaterial({ color: "#b7a06a", roughness: 0.95 });
    const metal = new THREE.MeshStandardMaterial({ color: "#3a3836", roughness: 0.45, metalness: 0.35 });
    const jeepPaint = new THREE.MeshStandardMaterial({ color: "#6e6b63", roughness: 0.55, metalness: 0.22 });
    const glassMat = new THREE.MeshStandardMaterial({ color: "#b7d0dc", roughness: 0.12, metalness: 0.08, transparent: true, opacity: 0.45 });

    const ramp = (x0: number, y0: number, z: number, x1: number, y1: number, width: number, material: THREE.Material) => {
      const len = Math.hypot(x1 - x0, y1 - y0);
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(len, 0.16, width), material);
      mesh.position.set((x0 + x1) / 2, (y0 + y1) / 2, z);
      mesh.rotation.z = Math.atan2(y1 - y0, x1 - x0);
      mesh.castShadow = !phone;
      mesh.receiveShadow = !phone;
      scene.add(mesh);
    };
    const sandbags = (x: number, z: number, along: "x" | "z", count: number, y: number) => {
      for (let i = 0; i < count; i++) {
        const bag = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.28, 0.36), sandMat);
        const offset = (i - (count - 1) / 2) * 0.5;
        bag.position.set(along === "x" ? x + offset : x, y + 0.16 + (i % 2) * 0.1, along === "z" ? z + offset : z);
        bag.rotation.y = (i % 3) * 0.18;
        bag.castShadow = !phone;
        bag.receiveShadow = !phone;
        scene.add(bag);
      }
    };
    const teamFlag = (x: number, y: number, z: number, color: string, toward: number) => {
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.055, 2.5, 6), metal);
      pole.position.set(x, y + 1.25, z);
      pole.castShadow = !phone;
      scene.add(pole);
      const cloth = new THREE.Mesh(
        new THREE.PlaneGeometry(1.05, 0.62),
        new THREE.MeshStandardMaterial({ color, roughness: 0.72, side: THREE.DoubleSide }),
      );
      cloth.position.set(x + toward * 0.58, y + 2.15, z);
      cloth.rotation.y = toward > 0 ? -0.35 : 0.35;
      cloth.castShadow = !phone;
      scene.add(cloth);
    };
    const telepad = (x: number, z: number, color: string, deck: number) => {
      const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.78, 0.86, 0.08, 8), metal);
      disc.position.set(x, deck + 0.05, z);
      disc.receiveShadow = !phone;
      scene.add(disc);
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(0.58, 0.8, 8),
        new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide, transparent: true, opacity: 0.95 }),
      );
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(x, deck + 0.1, z);
      scene.add(ring);
      const column = new THREE.Mesh(
        new THREE.CylinderGeometry(0.48, 0.48, 1.7, 8, 1, true),
        new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.22, side: THREE.DoubleSide }),
      );
      column.position.set(x, deck + 0.95, z);
      scene.add(column);
    };

    const buildOutpost = (base: "red" | "blue") => {
      const red = base === "red";
      const s = red ? -1 : 1;
      const cx = 13 * s;
      // Red deck is longer on +Z so Vance, Nova, and Orin each keep a bay. South edge stays at -16.
      const depth = red ? 37 : 32;
      const zc = red ? 2.5 : 0;
      const deep = new THREE.MeshStandardMaterial({ color: red ? "#6e221c" : "#17367a", roughness: 0.86 });
      const paint = new THREE.MeshStandardMaterial({ color: red ? "#c45448" : "#3c78d8", roughness: 0.7 });
      const padTop = 0.42;
      addBox(deep, 10, padTop, depth, cx, 0, zc);
      addBox(paint, 9.6, 0.08, depth - 0.4, cx, padTop, zc);
      const bunkerX = cx + s * 1.55;
      addBox(deep, 3.5, 2.05, 5.6, bunkerX, padTop, -0.15);
      addBox(paint, 3.9, 0.18, 6.0, bunkerX, padTop + 2.05, -0.15);
      addBox(deep, 0.28, 1.15, 1.7, bunkerX - s * 1.75, padTop, -1.7);
      addBox(deep, 0.28, 1.15, 1.7, bunkerX - s * 1.75, padTop, 1.45);
      const lip = cx - s * 3.85;
      addBox(deep, 0.28, 0.72, 2.3, lip, padTop, -2.55);
      addBox(deep, 0.28, 0.72, 2.3, lip, padTop, 2.55);
      ramp(cx - s * 0.15, padTop + 0.08, -3.25, bunkerX, padTop + 2.14, 1.35, paint);
      sandbags(lip - s * 0.35, -1.15, "z", 4, padTop + 0.08);
      sandbags(lip - s * 0.35, 1.35, "z", 4, padTop + 0.08);
      teamFlag(bunkerX - s * 0.4, padTop + 2.2, 2.15, red ? "#d6453a" : "#3c78e0", -s);
      telepad(cx - s * 2.15, red ? -2.05 : 2.15, red ? "#ffb089" : "#9ec2ff", padTop);
      const sign = label(red ? "RED OUTPOST" : "BLUE OUTPOST", 3.4, 0.55, red ? "#6e221c" : "#17367a", "#fff7ef");
      sign.position.set(bunkerX - s * 1.85, 1.7, 0.05);
      sign.rotation.y = red ? Math.PI / 2 : -Math.PI / 2;
      scene.add(sign);
    };
    buildOutpost("red");
    buildOutpost("blue");

    const creekPath = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-30, 0.12, -8), new THREE.Vector3(-22, 0.12, -6), new THREE.Vector3(-14, 0.12, -9),
      new THREE.Vector3(-5, 0.12, -5), new THREE.Vector3(5, 0.12, -7), new THREE.Vector3(15, 0.12, -3),
      new THREE.Vector3(25, 0.12, -1), new THREE.Vector3(32, 0.12, 2),
    ]);
    const creekLine = new THREE.Line(new THREE.BufferGeometry().setFromPoints(creekPath.getPoints(80)), new THREE.LineBasicMaterial({ color: "#668f91", transparent: true, opacity: 0.62 }));
    creekLine.name = "classic-valley-creek"; scene.add(creekLine);

    addBox(rockMats[1], 3.2, 0.9, 2.5, 6.8, 0, -17.5, 0.22);
    addBox(rockMats[3], 2.15, 0.55, 1.65, 6.45, 0.9, -17.75, -0.18);
    addBox(rockMats[0], 1.5, 0.37, 1.2, 7.0, 1.45, -17.4, 0.4);

    const jeep = new THREE.Group();
    const chassis = new THREE.Mesh(new THREE.BoxGeometry(2.7, 0.32, 1.2), jeepPaint);
    chassis.position.y = 0.58;
    const hood = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.28, 1.12), jeepPaint);
    hood.position.set(0.95, 0.82, 0);
    const cab = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.62, 1.12), jeepPaint);
    cab.position.set(-0.15, 1.02, 0);
    const windshield = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.42, 1.02), glassMat);
    windshield.position.set(0.34, 1.12, 0);
    windshield.rotation.y = 0.08;
    const bed = new THREE.Mesh(new THREE.BoxGeometry(1.05, 0.22, 1.12), metal);
    bed.position.set(-1.0, 0.82, 0);
    const roll = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.62, 1.12), metal);
    roll.position.set(-0.55, 1.4, 0);
    const cargo = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.32, 0.4), crateMat);
    cargo.position.set(-0.95, 1.12, 0.22);
    const cargo2 = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.28, 0.34), crateMat);
    cargo2.position.set(-1.15, 1.08, -0.28);
    jeep.add(chassis, hood, cab, windshield, bed, roll, cargo, cargo2);
    [[0.9, 0.62], [0.9, -0.62], [-0.9, 0.62], [-0.9, -0.62]].forEach(([wx, wz]) => {
      const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.2, 8), metal);
      wheel.rotation.x = Math.PI / 2;
      wheel.position.set(wx, 0.32, wz);
      wheel.castShadow = !phone;
      jeep.add(wheel);
    });
    jeep.position.set(1.6, 0, 5.4);
    jeep.rotation.y = 0.42;
    jeep.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (mesh.isMesh) {
        mesh.castShadow = !phone;
        mesh.receiveShadow = !phone;
      }
    });
    scene.add(jeep);
    [[-8.4, 4.2], [6.2, -4.2], [4.8, 3.6], [-7.6, -3.4], [8.6, 2.4], [7.4, -1.2]].forEach(([x, z], index) => {
      const bush = new THREE.Mesh(new THREE.ConeGeometry(0.28 + (index % 2) * 0.08, 0.7, 5), scrubMat);
      bush.position.set(x, 0.35, z);
      bush.castShadow = !phone;
      scene.add(bush);
    });
    [[-6.4, -0.2], [5.6, 0.4], [7.2, -3.4], [-8.2, 1.2]].forEach(([x, z], index) => {
      const stone = new THREE.Mesh(new THREE.CylinderGeometry(0.28 + index * 0.03, 0.34, 0.1, 6), stoneMat);
      stone.position.set(x, 0.05, z);
      stone.receiveShadow = !phone;
      scene.add(stone);
    });
    [[-22, 16, -6], [16, 18, 4], [-8, 20, 10], [24, 15, -12]].forEach(([x, y, z], index) => {
      const cloud = new THREE.Group();
      const mat = new THREE.MeshBasicMaterial({ color: 0xfff8f1 });
      [[0, 1], [0.9, 0.72], [-0.85, 0.6]].forEach(([dx, scale]) => {
        const puff = new THREE.Mesh(new THREE.BoxGeometry(1.5 * scale, 0.42, 0.7), mat);
        puff.position.x = dx * (1.1 + index * 0.05);
        cloud.add(puff);
      });
      cloud.position.set(x, y, z);
      scene.add(cloud);
    });

    const handset = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.08, 0.42), new THREE.MeshStandardMaterial({ color: "#242424", roughness: 0.45 }));
    handset.position.set(-9.4, 0.72, 19.3);
    scene.add(handset);
    const speaker = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.2, 0.55, 8), new THREE.MeshStandardMaterial({ color: "#1c1c1c", roughness: 0.5 }));
    speaker.position.set(5.8, 2.2, -16.8);
    scene.add(speaker);
    const led = new THREE.Mesh(new THREE.SphereGeometry(0.045, 8, 8), new THREE.MeshBasicMaterial({ color: "#7dffb2" }));
    led.position.set(5.8, 2.52, -16.8);
    scene.add(led);

    const LEG_H = 0.62;
    const HIP_Y = LEG_H;
    const NECK_Y = 1.22;
    const SHOULDER_Y = 1.02;
    const FIGURE_SCALE = 1.75;
    const STRIDE = 0.5;
    const ARM_SWING = 0.55;
    const STEP_LIFT = 0.09;

    type Recorded = {
      spot: SpotDef;
      kind: "soldier" | "tank";
      root: THREE.Group;
      figure: THREE.Group;
      leftLeg: THREE.Group;
      rightLeg: THREE.Group;
      leftArm: THREE.Group;
      rightArm: THREE.Group;
      torso: THREE.Group;
      head: THREE.Group;
      wheels: THREE.Mesh[];
      walk: PatrolState;
      mats: THREE.Material[];
      lamp: THREE.Mesh;
      beacon: THREE.Mesh;
      ring: THREE.Mesh;
    };
    // M808-style hull: wide body, four separated track pods, turret, long gun. Local +Z is forward.
    const buildTank = (body: THREE.Material, dark: THREE.Material, accent: THREE.Material, joint: THREE.Material) => {
      const figure = new THREE.Group();
      const wheels: THREE.Mesh[] = [];
      const addPod = (x: number, z: number) => {
        const pod = new THREE.Group();
        pod.position.set(x, 0, z);
        const shoe = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.26, 0.86), dark);
        shoe.position.y = 0.24;
        const skirt = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.16, 0.78), accent);
        skirt.position.set(Math.sign(x) * 0.18, 0.36, 0);
        pod.add(shoe, skirt);
        for (const wz of [-0.24, 0.24]) {
          const axle = new THREE.Group();
          axle.position.set(0, 0.18, wz);
          axle.rotation.z = Math.PI / 2;
          const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 0.32, 8), joint);
          axle.add(wheel);
          pod.add(axle);
          wheels.push(wheel);
        }
        figure.add(pod);
      };
      addPod(-0.76, 0.62);
      addPod(0.76, 0.62);
      addPod(-0.76, -0.62);
      addPod(0.76, -0.62);
      const torso = new THREE.Group();
      const hull = new THREE.Mesh(new THREE.BoxGeometry(1.22, 0.48, 2.25), body);
      hull.position.y = 0.64;
      const nose = new THREE.Mesh(new THREE.BoxGeometry(1.05, 0.18, 0.52), body);
      nose.position.set(0, 0.7, 1.12);
      nose.rotation.x = 0.5;
      const deck = new THREE.Mesh(new THREE.BoxGeometry(1.12, 0.1, 0.64), accent);
      deck.position.set(0, 0.92, -0.64);
      const band = new THREE.Mesh(new THREE.BoxGeometry(1.24, 0.08, 0.14), accent);
      band.position.set(0, 0.52, 0.46);
      torso.add(hull, nose, deck, band);
      const head = new THREE.Group();
      head.position.set(0.08, 0.9, 0.06);
      const housing = new THREE.Mesh(new THREE.BoxGeometry(0.78, 0.34, 0.82), body);
      housing.position.y = 0.17;
      const hatch = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.13, 0.08, 6), accent);
      hatch.position.set(-0.16, 0.38, -0.08);
      const cupola = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.12, 0.18), dark);
      cupola.position.set(0.22, 0.38, 0.18);
      head.add(housing, hatch, cupola);
      const gun = new THREE.Group();
      gun.position.set(0.04, 0.16, 0.34);
      const mantlet = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.18, 0.2), body);
      const barrel = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, 1.7), dark);
      barrel.position.z = 0.92;
      const brake = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.14, 0.18), joint);
      brake.position.z = 1.82;
      gun.add(mantlet, barrel, brake);
      head.add(gun);
      figure.add(torso, head);
      return {
        figure,
        leftLeg: new THREE.Group(),
        rightLeg: new THREE.Group(),
        leftArm: new THREE.Group(),
        rightArm: new THREE.Group(),
        torso,
        head,
        wheels,
      };
    };
    // Retro blocky rifle held forward at chest height (local +Z forward). Parented to the torso so
    // walk arm-swing never lifts it into the helmet.
    const gunMetal = new THREE.MeshStandardMaterial({ color: "#2b2e31", roughness: 0.42, metalness: 0.35 });
    const gunDark = new THREE.MeshStandardMaterial({ color: "#141618", roughness: 0.5, metalness: 0.25 });
    const muzzleTips: THREE.Mesh[] = [];
    const buildRifle = (tipColor: string) => {
      const rifle = new THREE.Group();
      const tip = new THREE.MeshStandardMaterial({ color: tipColor, emissive: tipColor, emissiveIntensity: 1.1, roughness: 0.3 });
      const receiver = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.11, 0.42), gunMetal);
      receiver.position.set(0, 0, 0.2);
      const barrel = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.05, 0.34), gunDark);
      barrel.position.set(0, 0.015, 0.57);
      const tipMesh = new THREE.Mesh(new THREE.BoxGeometry(0.065, 0.065, 0.05), tip);
      tipMesh.position.set(0, 0.015, 0.765);
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.03, 0.2), tip);
      rail.position.set(0, 0.07, 0.26);
      const stock = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.1, 0.18), gunDark);
      stock.position.set(0, -0.01, -0.09);
      const grip = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.13, 0.06), gunDark);
      grip.position.set(0, -0.1, 0.08);
      grip.rotation.x = 0.3;
      const mag = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.14, 0.09), gunMetal);
      mag.position.set(0, -0.11, 0.26);
      rifle.add(receiver, barrel, tipMesh, rail, stock, grip, mag);
      rifle.userData.tip = tipMesh;
      rifle.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (mesh.isMesh) mesh.castShadow = !phone;
      });
      muzzleTips.push(tipMesh);
      return rifle;
    };
    const holdRifle = (torso: THREE.Group, leftArm: THREE.Group, rightArm: THREE.Group, rifle: THREE.Group) => {
      // Chest height, just right of center, pointing forward from the right hand.
      rifle.position.set(0.2, 0.3, 0.2);
      torso.add(rifle);
      rightArm.rotation.set(-1.25, 0, -0.35);
      leftArm.rotation.set(-1.05, 0, 0.55);
    };

    const recorded: Recorded[] = ROSTER.map((spot) => {
      const body = new THREE.MeshStandardMaterial({ color: spot.armor || (spot.base === "red" ? "#b33a32" : "#2c5ec4"), roughness: 0.52, metalness: 0.08 });
      const dark = new THREE.MeshStandardMaterial({ color: "#1a1c1f", roughness: 0.4, metalness: 0.18 });
      const accent = new THREE.MeshStandardMaterial({ color: spot.accent, roughness: 0.42, metalness: 0.12 });
      const joint = new THREE.MeshStandardMaterial({ color: "#2c2624", roughness: 0.72 });
      const mats: THREE.Material[] = [body, dark, accent, joint];
      const tank = spot.vehicle === "tank";
      const built = tank ? buildTank(body, dark, accent, joint) : null;
      const figure = built?.figure || new THREE.Group();
      const leftLeg = built?.leftLeg || new THREE.Group();
      const rightLeg = built?.rightLeg || new THREE.Group();
      const leftArm = built?.leftArm || new THREE.Group();
      const rightArm = built?.rightArm || new THREE.Group();
      const torso = built?.torso || new THREE.Group();
      const head = built?.head || new THREE.Group();
      const wheels = built?.wheels || [];
      if (!tank) {
        const legGeo = new THREE.BoxGeometry(0.22, LEG_H, 0.24);
        leftLeg.position.set(-0.14, HIP_Y, 0);
        const left = new THREE.Mesh(legGeo, joint);
        left.position.y = -LEG_H / 2;
        leftLeg.add(left);
        rightLeg.position.set(0.14, HIP_Y, 0);
        const right = new THREE.Mesh(legGeo, joint);
        right.position.y = -LEG_H / 2;
        rightLeg.add(right);
        torso.position.y = HIP_Y;
        const chest = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.62, 0.4), body);
        chest.position.y = 0.3;
        const tab = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.1, 0.16), accent);
        tab.position.set(0.34, 0.53, 0);
        torso.add(chest, tab);
        if (spot.armor) {
          const team = new THREE.MeshStandardMaterial({ color: spot.base === "red" ? "#c4453c" : "#3c78d8", roughness: 0.46, metalness: 0.16 });
          const plate = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.22, 0.06), team);
          plate.position.set(0, 0.32, 0.23);
          const leftPaul = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.1, 0.26), team);
          leftPaul.position.set(-0.46, 0.46, 0);
          const rightPaul = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.1, 0.26), team);
          rightPaul.position.set(0.46, 0.46, 0);
          torso.add(plate, leftPaul, rightPaul);
          mats.push(team);
        }
        const armGeo = new THREE.BoxGeometry(0.16, 0.46, 0.18);
        leftArm.position.set(-0.46, SHOULDER_Y, 0);
        const leftArmMesh = new THREE.Mesh(armGeo, body);
        leftArmMesh.position.y = -0.23;
        leftArm.add(leftArmMesh);
        rightArm.position.set(0.46, SHOULDER_Y, 0);
        const rightArmMesh = new THREE.Mesh(armGeo, body);
        rightArmMesh.position.y = -0.23;
        rightArm.add(rightArmMesh);
        head.position.y = NECK_Y;
        const helmet = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.4, 0.48), body);
        helmet.position.y = 0.2;
        const visor = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.12, 0.06), dark);
        visor.position.set(0, 0.2, 0.25);
        head.add(helmet, visor);
        figure.add(leftLeg, rightLeg, torso, leftArm, rightArm, head);
        if (spot.lead) {
          const gold = new THREE.MeshStandardMaterial({ color: "#e6c56a", roughness: 0.32, metalness: 0.45 });
          const bar = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.06, 0.12), gold);
          bar.position.y = 0.44;
          const antenna = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.28, 6), dark);
          antenna.position.set(-0.16, 0.56, 0);
          head.add(bar, antenna);
          mats.push(gold);
        }
        holdRifle(torso, leftArm, rightArm, buildRifle(spot.accent || (spot.base === "red" ? "#ff8a6a" : "#7fb4ff")));
        figure.scale.setScalar(FIGURE_SCALE);
      }
      const foot = tank ? 1.55 : 0.72;
      const padMat = new THREE.MeshStandardMaterial({ color: spot.base === "red" ? "#5c1c18" : "#142e66", roughness: 0.84 });
      const pad = new THREE.Mesh(new THREE.CylinderGeometry(foot, foot + 0.06, 0.08, tank ? 10 : 8), padMat);
      pad.position.y = 0.04;
      const ringMat = new THREE.MeshBasicMaterial({ color: spot.base === "red" ? "#ffb4a8" : "#c5daff", side: THREE.DoubleSide, transparent: true, opacity: 0.55 });
      const ring = new THREE.Mesh(new THREE.RingGeometry(foot, foot + 0.16, tank ? 10 : 8), ringMat);
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = 0.09;
      const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.08, 10, 8), new THREE.MeshBasicMaterial({ color: "#2ecc71" }));
      lamp.position.set(tank ? -0.9 : 0.55, tank ? 0.34 : 0.18, tank ? -1.2 : 0.5);
      const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.09, 10, 8), new THREE.MeshBasicMaterial({ color: "#c22576" }));
      beacon.position.y = tank ? 1.55 : 2.7;
      beacon.visible = false;
      const patrol = PATROLS[spot.slug];
      const walk = patrol ? seedPatrol(patrol, patrol.phase) : { index: 0, wait: 0, yaw: spot.yaw, x: spot.x, z: spot.z };
      const root = new THREE.Group();
      root.add(pad, ring, figure, lamp, beacon);
      root.position.set(walk.x, patrol ? patrol.deck(walk.x, walk.z) : spot.deck, walk.z);
      root.rotation.y = walk.yaw;
      root.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (mesh.isMesh) {
          mesh.userData.botId = spot.id;
          mesh.castShadow = !phone;
          mesh.receiveShadow = !phone;
        }
      });
      scene.add(root);
      return { spot, kind: tank ? "tank" : "soldier", root, figure, leftLeg, rightLeg, leftArm, rightArm, torso, head, wheels, walk, mats: [...mats, padMat, ringMat], lamp, beacon, ring };
    });

    // Player character on the same Classic board (matching blocky trooper style, green armor).
    const playerRoot = new THREE.Group();
    const playerFigure = new THREE.Group();
    const pArmor = new THREE.MeshStandardMaterial({ color: "#3f8f4a", roughness: 0.52, metalness: 0.08 });
    const pDark = new THREE.MeshStandardMaterial({ color: "#1a1c1f", roughness: 0.4, metalness: 0.18 });
    const pAccent = new THREE.MeshStandardMaterial({ color: "#7fd67a", roughness: 0.42, metalness: 0.12 });
    const pJoint = new THREE.MeshStandardMaterial({ color: "#263024", roughness: 0.72 });
    const pLegGeo = new THREE.BoxGeometry(0.22, LEG_H, 0.24);
    const pLeftLeg = new THREE.Group();
    pLeftLeg.position.set(-0.14, HIP_Y, 0);
    const pLeftMesh = new THREE.Mesh(pLegGeo, pJoint);
    pLeftMesh.position.y = -LEG_H / 2;
    pLeftLeg.add(pLeftMesh);
    const pRightLeg = new THREE.Group();
    pRightLeg.position.set(0.14, HIP_Y, 0);
    const pRightMesh = new THREE.Mesh(pLegGeo, pJoint);
    pRightMesh.position.y = -LEG_H / 2;
    pRightLeg.add(pRightMesh);
    const pTorso = new THREE.Group();
    pTorso.position.y = HIP_Y;
    const pChest = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.62, 0.4), pArmor);
    pChest.position.y = 0.3;
    const pPlate = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.22, 0.06), pAccent);
    pPlate.position.set(0, 0.32, 0.23);
    pTorso.add(pChest, pPlate);
    const pArmGeo = new THREE.BoxGeometry(0.16, 0.46, 0.18);
    const pLeftArm = new THREE.Group();
    pLeftArm.position.set(-0.46, SHOULDER_Y, 0);
    const pLeftArmMesh = new THREE.Mesh(pArmGeo, pArmor);
    pLeftArmMesh.position.y = -0.23;
    pLeftArm.add(pLeftArmMesh);
    const pRightArm = new THREE.Group();
    pRightArm.position.set(0.46, SHOULDER_Y, 0);
    const pRightArmMesh = new THREE.Mesh(pArmGeo, pArmor);
    pRightArmMesh.position.y = -0.23;
    pRightArm.add(pRightArmMesh);
    const pHead = new THREE.Group();
    pHead.position.y = NECK_Y;
    const pHelmet = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.4, 0.48), pArmor);
    pHelmet.position.y = 0.2;
    const pVisor = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.12, 0.06), pDark);
    pVisor.position.set(0, 0.2, 0.25);
    pHead.add(pHelmet, pVisor);
    const pRifle = buildRifle("#9cf090");
    holdRifle(pTorso, pLeftArm, pRightArm, pRifle);
    const pMuzzleTip = pRifle.userData.tip as THREE.Mesh;
    playerFigure.add(pLeftLeg, pRightLeg, pTorso, pLeftArm, pRightArm, pHead);
    playerFigure.scale.setScalar(FIGURE_SCALE);
    const pRing = new THREE.Mesh(
      new THREE.RingGeometry(0.72, 0.92, 16),
      new THREE.MeshBasicMaterial({ color: "#9cf090", side: THREE.DoubleSide, transparent: true, opacity: 0.78 }),
    );
    pRing.rotation.x = -Math.PI / 2;
    pRing.position.y = 0.08;
    playerRoot.add(pRing, playerFigure);
    const pPos = { x: 0, z: 0 };
    let pY = classicGroundY(pPos.x, pPos.z, 0);
    let pVertical = { y: pY, velocity: 0, grounded: true };
    let pFacing = Math.PI;
    let doomYaw = pFacing;
    let aimPitch = 0;
    let pWalkPhase = 0;
    let bobPhase = 0;
    playerRoot.position.set(pPos.x, pY, pPos.z);
    playerRoot.rotation.y = pFacing;
    playerRoot.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (mesh.isMesh) {
        mesh.castShadow = !phone;
        mesh.receiveShadow = !phone;
      }
    });
    scene.add(playerRoot);

    // ---- Cross-platform multiplayer: remote players from /api/canyon/presence (3D hub coords) ----
    type RemoteView = {
      root: THREE.Group;
      target: { x: number; z: number; yaw: number };
      flash: THREE.Mesh;
      flashUntil: number;
      mats: THREE.Material[];
      label: THREE.Sprite;
      track: SmoothTrack;
      hp: number;
      hpBar: THREE.Mesh;
      hpBg: THREE.Mesh;
      seenSnap: number;
    };
    let remoteSnapSeq = 0;
    const remoteViews = new Map<string, RemoteView>();
    const remoteSeenShots = new Set<string>();
    const remoteBolts: { mesh: THREE.Mesh; dir: THREE.Vector3; born: number }[] = [];
    let remoteSnapshot: RemotePlayer[] = [];
    const makeLabel = (text: string) => {
      const c = document.createElement("canvas");
      c.width = 256;
      c.height = 64;
      const g = c.getContext("2d");
      if (g) {
        g.font = "bold 34px Arial, sans-serif";
        g.textAlign = "center";
        g.textBaseline = "middle";
        g.lineWidth = 7;
        g.strokeStyle = "rgba(20,12,8,0.9)";
        g.strokeText(text, 128, 32);
        g.fillStyle = "#ffffff";
        g.fillText(text, 128, 32);
      }
      const tex = new THREE.CanvasTexture(c);
      const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true }));
      sprite.scale.set(3.2, 0.8, 1);
      sprite.position.y = 3.3;
      return sprite;
    };
    const makeRemote = (p: RemotePlayer): RemoteView => {
      const root = new THREE.Group();
      const armor = new THREE.MeshStandardMaterial({ color: p.color || "#4ade80", roughness: 0.52, metalness: 0.08 });
      const dark = new THREE.MeshStandardMaterial({ color: "#1a1c1f", roughness: 0.4, metalness: 0.18 });
      const joint = new THREE.MeshStandardMaterial({ color: "#263024", roughness: 0.72 });
      const fig = new THREE.Group();
      const legGeo = new THREE.BoxGeometry(0.22, LEG_H, 0.24);
      for (const sx of [-0.14, 0.14]) {
        const leg = new THREE.Mesh(legGeo, joint);
        leg.position.set(sx, LEG_H / 2, 0);
        fig.add(leg);
      }
      const chest = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.62, 0.4), armor);
      chest.position.y = LEG_H + 0.3;
      fig.add(chest);
      const armGeo = new THREE.BoxGeometry(0.16, 0.46, 0.18);
      for (const sx of [-0.46, 0.46]) {
        const arm = new THREE.Mesh(armGeo, armor);
        arm.position.set(sx, LEG_H + 0.36, 0);
        fig.add(arm);
      }
      const helmet = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.4, 0.48), armor);
      helmet.position.y = LEG_H + 0.82;
      const visor = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.12, 0.06), dark);
      visor.position.set(0, LEG_H + 0.82, 0.25);
      const gun = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 0.7), dark);
      gun.position.set(0.3, LEG_H + 0.3, 0.45);
      fig.add(helmet, visor, gun);
      fig.scale.setScalar(FIGURE_SCALE);
      const ring = new THREE.Mesh(new THREE.RingGeometry(0.72, 0.92, 16), new THREE.MeshBasicMaterial({ color: p.color || "#4ade80", side: THREE.DoubleSide, transparent: true, opacity: 0.7 }));
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = 0.08;
      const flash = new THREE.Mesh(new THREE.SphereGeometry(0.28, 8, 6), new THREE.MeshBasicMaterial({ color: "#fff27a" }));
      flash.position.set(0.3 * FIGURE_SCALE, (LEG_H + 0.3) * FIGURE_SCALE, 0.85 * FIGURE_SCALE);
      flash.visible = false;
      const label = makeLabel(p.name || "Pilot");
      const hpBg = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 0.2), new THREE.MeshBasicMaterial({ color: "#000000", transparent: true, opacity: 0.7, depthTest: false }));
      hpBg.position.y = 3.75;
      const hpBar = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 0.13), new THREE.MeshBasicMaterial({ color: "#4ade80", depthTest: false }));
      hpBar.position.set(0, 3.75, 0.01);
      root.add(fig, ring, flash, label, hpBg, hpBar);
      scene.add(root);
      return { root, target: { x: 0, z: 0, yaw: 0 }, flash, flashUntil: 0, mats: [armor, dark, joint], label, track: createTrack(), hp: 100, hpBar, hpBg, seenSnap: -1 };
    };
    const disposeRemote = (v: RemoteView) => {
      scene.remove(v.root);
      v.root.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.geometry) m.geometry.dispose();
      });
      v.mats.forEach((m) => m.dispose());
      const lm = v.label.material as THREE.SpriteMaterial;
      lm.map?.dispose();
      lm.dispose();
      (v.flash.material as THREE.Material).dispose();
    };
    const updateRemotes = (dt: number) => {
      const now = Date.now();
      const present = new Set<string>();
      for (const p of remoteSnapshot) {
        if (!p || typeof p.clientId !== "string") continue;
        present.add(p.clientId);
        let v = remoteViews.get(p.clientId);
        if (!v) {
          v = makeRemote(p);
          const c0 = clampClassicToFloor(hubToClassic(p.x, p.z).x, hubToClassic(p.x, p.z).z);
          v.root.position.set(c0.x, classicGroundY(c0.x, c0.z, 0), c0.z);
          remoteViews.set(p.clientId, v);
        }
        if (v.seenSnap !== remoteSnapSeq) {
          v.seenSnap = remoteSnapSeq;
          pushSample(v.track, { t: remoteSnapAt, x: p.x, y: p.y || 0, z: p.z, yaw: p.yaw || 0 });
          const hp = typeof p.hp === "number" ? p.hp : 100;
          if (hp < v.hp) v.flashUntil = Math.max(v.flashUntil, now + 200);
          v.hp = hp;
          const frac = Math.max(0.0001, Math.min(1, hp / 100));
          v.hpBar.scale.x = frac;
          v.hpBar.position.x = -(1.5 * (1 - frac)) / 2;
          (v.hpBar.material as THREE.MeshBasicMaterial).color.set(hp > 50 ? "#4ade80" : hp > 25 ? "#facc15" : "#ef4444");
          v.root.visible = !p.down;
          v.label.visible = true;
        }
        const pose = sampleTrack(v.track, now) ?? { x: p.x, z: p.z, yaw: p.yaw || 0 };
        const hc = hubToClassic(pose.x, pose.z);
        const c = clampClassicToFloor(hc.x, hc.z);
        if (Math.hypot(c.x - v.root.position.x, c.z - v.root.position.z) > 14) v.root.position.set(c.x, 0, c.z);
        v.target.x = c.x;
        v.target.z = c.z;
        v.target.yaw = yawFromHub(pose.yaw, "classic");
        const k = Math.min(1, dt * 18);
        v.root.position.x += (v.target.x - v.root.position.x) * k;
        v.root.position.z += (v.target.z - v.root.position.z) * k;
        v.root.position.y = classicGroundY(v.root.position.x, v.root.position.z, 0);
        const dyaw = Math.atan2(Math.sin(v.target.yaw - v.root.rotation.y), Math.cos(v.target.yaw - v.root.rotation.y));
        v.root.rotation.y += dyaw * k;
        v.hpBg.quaternion.copy(camera.quaternion);
        v.hpBar.quaternion.copy(camera.quaternion);
        if (p.down) { v.root.visible = false; }
        if (Array.isArray(p.shots)) {
          for (const sh of p.shots) {
            if (!sh || typeof sh.id !== "string" || remoteSeenShots.has(sh.id)) continue;
            remoteSeenShots.add(sh.id);
            if (now - sh.t > 2500) continue;
            v.flashUntil = now + 160;
            const cs = mapShot(sh, "hub", "classic");
            const o = hubToClassic(sh.ox, sh.oz);
            const mesh = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, 1.1), new THREE.MeshBasicMaterial({ color: p.color || "#ffe066" }));
            const dir = new THREE.Vector3(cs.dx, cs.dy, cs.dz).normalize();
            mesh.position.set(o.x, classicGroundY(o.x, o.z, 0) + Math.max(0.6, sh.oy), o.z);
            mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir);
            scene.add(mesh);
            remoteBolts.push({ mesh, dir, born: now });
          }
        }
        v.flash.visible = v.flashUntil > now;
      }
      for (const [id, v] of remoteViews) {
        if (!present.has(id)) {
          disposeRemote(v);
          remoteViews.delete(id);
        }
      }
      for (let i = remoteBolts.length - 1; i >= 0; i--) {
        const b = remoteBolts[i];
        const age = (now - b.born) / 1000;
        if (age > 0.9) {
          scene.remove(b.mesh);
          b.mesh.geometry.dispose();
          (b.mesh.material as THREE.Material).dispose();
          remoteBolts.splice(i, 1);
          continue;
        }
        b.mesh.position.addScaledVector(b.dir, dt * 40);
      }
      if (remoteSeenShots.size > 400) remoteSeenShots.clear();
    };
    let mpMoving = false;
    let mpYaw = pFacing;
    let remoteSnapAt = Date.now();
    let mpSync: PresenceSync | null = startPresenceSync({
      space: "classic",
      intervalMs: 200,
      getLocal: () => ({ x: pPos.x, z: pPos.z, yaw: mpYaw, moving: mpMoving }),
      toHub: classicToHub,
      yawToHub: (y) => yawToHub(y, "classic"),
      onRemote: (players, count, you) => {
        remoteSnapshot = players;
        remoteSnapSeq++;
        remoteSnapAt = Date.now();
        onlineRef.current(count);
        if (you) {
          const nowMs = Date.now();
          if (you.hp < playerHealth.hp && !playerHealth.knockedDown) damagePlayer(playerHealth.hp - you.hp, nowMs);
          if (you.down && !playerHealth.knockedDown) damagePlayer(Math.max(1, playerHealth.hp), nowMs);
        }
      },
    });

    // Health & respawn state (local/client-side only).
    let playerHealth: HealthState = createHealthState();
    let playerSpawnProtectUntil = 0;
    let lastPlayerHpUi = MAX_HP;
    let lastPlayerSecUi = 0;
    let lastDamageFlashUi = false;
    let lastSkirmishPlayerHitAt = 0;
    const botHealth = new Map<string, HealthState>(recorded.map((rec) => [rec.spot.id, createHealthState()]));
    const botDownAt = new Map<string, number>();
    const botReturnQueue: { at: number; shooter: Recorded }[] = [];
    const botLastReturnAt = new Map<string, number>();
    const rememberBotBody = (rec: Recorded) => {
      const mat = rec.mats[0] as THREE.MeshStandardMaterial;
      if (mat.userData.fightBase == null) mat.userData.fightBase = mat.color.getHex();
    };
    const restoreBotBody = (rec: Recorded) => {
      const mat = rec.mats[0] as THREE.MeshStandardMaterial;
      if (mat.userData.fightBase != null) mat.color.setHex(mat.userData.fightBase as number);
    };
    const botHudNodes = new Map<string, { wrap: HTMLDivElement; fill: HTMLDivElement; label: HTMLSpanElement }>();
    const botHudHost = botHudRef.current;
    if (botHudHost) {
      botHudHost.innerHTML = "";
      for (const rec of recorded) {
        const wrap = document.createElement("div");
        wrap.dataset.testid = `classic-bot-hp-${rec.spot.slug}`;
        wrap.style.cssText =
          "position:absolute;display:none;transform:translate(-50%,-100%);pointer-events:none;flex-direction:column;align-items:center;gap:2px;";
        const label = document.createElement("span");
        label.style.cssText =
          "padding:1px 6px;border-radius:999px;background:rgba(18,12,8,0.86);color:#ffe8b8;border:1px solid rgba(255,255,255,0.35);font-size:10px;font-weight:800;white-space:nowrap;display:none;";
        const bar = document.createElement("div");
        bar.style.cssText =
          "width:48px;height:6px;border-radius:999px;background:rgba(12,10,8,0.82);border:1px solid rgba(255,255,255,0.45);overflow:hidden;";
        const fill = document.createElement("div");
        fill.style.cssText = "height:100%;width:100%;background:#4ade80;transition:width 80ms linear;";
        bar.appendChild(fill);
        wrap.appendChild(label);
        wrap.appendChild(bar);
        botHudHost.appendChild(wrap);
        botHudNodes.set(rec.spot.id, { wrap, fill, label });
      }
    }

    const isBlocked = (x: number, z: number, curY = 0) => {
      for (const b of BUNKERS) {
        const onTop = curY >= 2.1;
        const onRampExit = z <= -2.5 && curY >= 1.8;
        if (!onTop && !onRampExit && x > b.minX - PLAYER_R && x < b.maxX + PLAYER_R && z > b.minZ - PLAYER_R && z < b.maxZ + PLAYER_R) {
          return true;
        }
      }
      if (curY < 1.65 && Math.hypot(x - JEEP_POS.x, z - JEEP_POS.z) < JEEP_POS.r + PLAYER_R) return true;
      for (const rec of recorded) {
        if (botHealth.get(rec.spot.id)?.knockedDown) continue;
        const rr = (rec.kind === "tank" ? 2.35 : 1.05) + PLAYER_R * 0.4;
        if (Math.hypot(x - rec.root.position.x, z - rec.root.position.z) < rr) return true;
      }
      return false;
    };

    const flashMat = new THREE.MeshBasicMaterial({ color: 0xfff6c4, transparent: true, opacity: 1, depthWrite: false, depthTest: false });
    const flash = new THREE.Mesh(new THREE.SphereGeometry(0.42, 10, 8), flashMat);
    flash.visible = false;
    flash.frustumCulled = false;
    flash.renderOrder = 50;
    scene.add(flash);
    const sparkMat = new THREE.MeshBasicMaterial({ color: 0xfff1c2, transparent: true, opacity: 1, depthWrite: false, depthTest: false });
    const spark = new THREE.Mesh(new THREE.SphereGeometry(0.28, 8, 6), sparkMat);
    spark.visible = false;
    spark.frustumCulled = false;
    spark.renderOrder = 50;
    scene.add(spark);
    const shotA = new THREE.Vector3();
    const shotB = new THREE.Vector3();
    const shotHead = new THREE.Vector3();
    const proj = new THREE.Vector3();
    let skirmish: { token: number; attacker: Recorded; target: Recorded; kind: "exchange" | "teamkill"; age: number } | null = null;
    let seenToken = 0;
    const svg = overlay.current;
    const bolts: { glow: SVGLineElement; core: SVGLineElement }[] = [];
    const bursts: SVGCircleElement[] = [];
    if (svg) {
      const ns = "http://www.w3.org/2000/svg";
      for (let i = 0; i < 8; i++) {
        const glow = document.createElementNS(ns, "line");
        glow.setAttribute("stroke-linecap", "round");
        glow.setAttribute("stroke-width", "22");
        glow.style.display = "none";
        const core = document.createElementNS(ns, "line");
        core.setAttribute("stroke", "#fff8d0");
        core.setAttribute("stroke-linecap", "round");
        core.setAttribute("stroke-width", "8");
        core.style.display = "none";
        svg.appendChild(glow);
        svg.appendChild(core);
        bolts.push({ glow, core });
      }
      for (let i = 0; i < 6; i++) {
        const dot = document.createElementNS(ns, "circle");
        dot.setAttribute("r", "7");
        dot.setAttribute("fill", "#fff4c4");
        dot.style.display = "none";
        svg.appendChild(dot);
        bursts.push(dot);
      }
    }
    const hideOverlay = () => {
      bolts.forEach(({ glow, core }) => {
        glow.style.display = "none";
        core.style.display = "none";
      });
      bursts.forEach((dot) => {
        dot.style.display = "none";
      });
      if (svg) {
        svg.dataset.active = "0";
        svg.dataset.knock = "0";
      }
      if (comic.current) comic.current.style.display = "none";
    };
    const toScreen = (point: THREE.Vector3) => {
      proj.copy(point).project(camera);
      const width = el.clientWidth || 1;
      const height = el.clientHeight || 1;
      return {
        x: (proj.x * 0.5 + 0.5) * width,
        y: (-proj.y * 0.5 + 0.5) * height,
        behind: proj.z > 1,
      };
    };

    const start = pose(null, el.clientWidth || window.innerWidth, el.clientHeight || window.innerHeight);
    camera.position.copy(start.pos);
    controls.target.copy(start.target);
    controls.enableDamping = false;
    controls.update();
    controls.enableDamping = true;
    let lastFocus: string | null | undefined = null;
    let tween: { t0: number; fromP: THREE.Vector3; toP: THREE.Vector3; fromT: THREE.Vector3; toT: THREE.Vector3 } | null = null;
    let userMoved = false;
    const readyOnce = { done: false };
    const clock = new THREE.Clock();
    const motionQuery = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    const chip = new THREE.Vector3();
    const camDir = new THREE.Vector3();
    const camRight = new THREE.Vector3();
    const upVec = new THREE.Vector3(0, 1, 0);
    let down: { id: number; x: number; y: number; moved: boolean } | null = null;
    let lastDoom = false;
    let savedOverview: { pos: THREE.Vector3; target: THREE.Vector3; fov: number } | null = null;
    let nearId: string | null = null;
    let statusTick = 0;
    let padPrev = [false, false, false];

    const keys = new Set<string>();
    const isTyping = (t: EventTarget | null) => t instanceof HTMLElement && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable);
    const onKeyDown = (event: KeyboardEvent) => {
      if (isTyping(event.target)) return;
      if (["KeyW", "KeyA", "KeyS", "KeyD", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space"].includes(event.code)) {
        const elTarget = event.target as HTMLElement | null;
        const interactive = elTarget && (elTarget.tagName === "BUTTON" || elTarget.tagName === "A");
        if (event.code !== "Space" || !interactive) event.preventDefault();
      }
      if (!event.repeat && !live.current.paused) {
        if (event.code === "KeyE") interactQueued.current = true;
        else if (event.code === "Enter") {
          const elTarget = event.target as HTMLElement | null;
          const interactive = elTarget && (elTarget.tagName === "BUTTON" || elTarget.tagName === "A" || elTarget.getAttribute("role") === "button");
          if (!interactive) interactQueued.current = true;
        } else if (event.code === "KeyF") {
          toggleDoomQueued.current = true;
        } else if (event.code === "Space" && !playerHealth.knockedDown) {
          jumpTouch.current = true;
        }
      }
      keys.add(event.code);
    };
    const onKeyUp = (event: KeyboardEvent) => keys.delete(event.code);
    const onBlur = () => keys.clear();
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlur);

    const resize = () => {
      const w = el.clientWidth || 1;
      const h = el.clientHeight || 1;
      camera.aspect = w / h;
      if (!doomRef.current) camera.fov = w < 700 ? 78 : 52;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h, false);
      if (!doomRef.current && !userMoved && !tween) {
        const next = pose(live.current.focusId, w, h);
        camera.position.copy(next.pos);
        controls.target.copy(next.target);
      }
    };
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(el);

    const onDown = (event: PointerEvent) => {
      down = { id: event.pointerId, x: event.clientX, y: event.clientY, moved: false };
      if (doomRef.current && event.pointerType === "mouse" && event.button === 0 && !live.current.paused && !playerHealth.knockedDown) {
        mouseFire = true;
      }
    };
    const onMove = (event: PointerEvent) => {
      if (!down || down.id !== event.pointerId) return;
      const dx = event.clientX - down.x;
      const dy = event.clientY - down.y;
      if (Math.abs(dx) + Math.abs(dy) > 4) down.moved = true;
      if (doomRef.current && !live.current.paused && !playerHealth.knockedDown) {
        doomYaw -= dx * 0.006;
        aimPitch = THREE.MathUtils.clamp(aimPitch - dy * 0.0055, -MAX_PITCH, MAX_PITCH);
      }
      down.x = event.clientX;
      down.y = event.clientY;
    };
    const onUp = (event: PointerEvent) => {
      if (!down || down.id !== event.pointerId) return;
      const wasClick = !down.moved && !doomRef.current && event.button === 0;
      down = null;
      if (!wasClick || live.current.paused) return;
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const aliveRoots = recorded.filter((rec) => !botHealth.get(rec.spot.id)?.knockedDown).map((rec) => rec.root);
      const hits = raycaster.intersectObjects(aliveRoots, true);
      const hit = hits.find((item) => item.object.userData.botId);
      if (hit?.object.userData.botId) {
        const pickedId = String(hit.object.userData.botId);
        if (!botHealth.get(pickedId)?.knockedDown) live.current.onPick(pickedId);
      } else if (!playerHealth.knockedDown && fireCooldown <= 0) {
        // Quick left-click on empty ground/sky in overview fires a bolt without interfering with orbiting.
        fireCooldown = FIRE_INTERVAL;
        fireShot(clock.elapsedTime, false);
      }
    };
    const onCancel = () => {
      down = null;
      mouseFire = false;
    };
    const onUpFire = () => {
      mouseFire = false;
    };
    window.addEventListener("pointerup", onUpFire);
    controls.addEventListener("start", () => {
      userMoved = true;
      tween = null;
    });
    renderer.domElement.addEventListener("pointerdown", onDown);
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onCancel);
    const onLost = (event: Event) => {
      event.preventDefault();
      live.current.onFail();
    };
    renderer.domElement.addEventListener("webglcontextlost", onLost);

    // ---- Player firing (2D Classic overview + Doom first-person) ----
    let mouseFire = false;
    const FIRE_INTERVAL = 0.18; // ~5.5 shots/sec
    const BOLT_SPEED = 34;
    const BOLT_RANGE = 30;
    let fireCooldown = 0;
    let shotKickAt = -10;
    let playerFlashUntil = -10;
    const boltCoreMat = new THREE.MeshBasicMaterial({ color: 0xf4ffd8 });
    const boltGlowMat = new THREE.MeshBasicMaterial({ color: 0x8dff5a, transparent: true, opacity: 0.45, depthWrite: false, blending: THREE.AdditiveBlending });
    const hitMat = new THREE.MeshBasicMaterial({ color: 0xfff2b0, transparent: true, opacity: 1, depthWrite: false });
    const pMuzzleMat = new THREE.MeshBasicMaterial({ color: 0xd8ffb0, transparent: true, opacity: 0.95, depthWrite: false });
    const pMuzzle = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.22, 0.22), pMuzzleMat);
    pMuzzle.visible = false;
    pMuzzle.frustumCulled = false;
    scene.add(pMuzzle);
    type Bolt = { group: THREE.Group; dir: THREE.Vector3; travelled: number; life: number; active: boolean };
    const playerBolts: Bolt[] = [];
    for (let i = 0; i < 10; i++) {
      const group = new THREE.Group();
      const core = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.12, 0.9), boltCoreMat);
      const glow = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.3, 1.5), boltGlowMat);
      glow.position.z = -0.3;
      group.add(core, glow);
      group.visible = false;
      group.frustumCulled = false;
      scene.add(group);
      playerBolts.push({ group, dir: new THREE.Vector3(), travelled: 0, life: 0, active: false });
    }
    const hits: { mesh: THREE.Mesh; until: number }[] = [];
    for (let i = 0; i < 6; i++) {
      const mesh = new THREE.Mesh(new THREE.OctahedronGeometry(0.32, 0), hitMat.clone());
      mesh.visible = false;
      mesh.frustumCulled = false;
      scene.add(mesh);
      hits.push({ mesh, until: -10 });
    }
    let hitCursor = 0;
    const burst = (x: number, y: number, z: number, now: number) => {
      const h = hits[hitCursor++ % hits.length];
      h.mesh.position.set(x, y, z);
      h.mesh.scale.setScalar(1);
      h.mesh.visible = true;
      h.until = now + 0.14;
    };
    let pewCtx: AudioContext | null = null;
    const pew = (freqStart = 920, freqEnd = 180, vol = 0.035) => {
      try {
        const Ctor = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!Ctor) return;
        if (!pewCtx) pewCtx = new Ctor();
        if (pewCtx.state === "suspended") void pewCtx.resume().catch(() => {});
        const t0 = pewCtx.currentTime;
        const osc = pewCtx.createOscillator();
        const gain = pewCtx.createGain();
        osc.type = "square";
        osc.frequency.setValueAtTime(freqStart, t0);
        osc.frequency.exponentialRampToValueAtTime(freqEnd, t0 + 0.11);
        gain.gain.setValueAtTime(vol, t0);
        gain.gain.exponentialRampToValueAtTime(0.0005, t0 + 0.12);
        osc.connect(gain).connect(pewCtx.destination);
        osc.start(t0);
        osc.stop(t0 + 0.13);
      } catch {
        // Audio not unlocked or unavailable: stay silent.
      }
    };
    const zAxis = new THREE.Vector3(0, 0, 1);
    const muzzleWorld = new THREE.Vector3();
    const prevBoltPos = new THREE.Vector3();
    const enemyCoreRed = new THREE.MeshBasicMaterial({ color: 0xffe4df });
    const enemyGlowRed = new THREE.MeshBasicMaterial({ color: 0xff3b30, transparent: true, opacity: 0.45, depthWrite: false, blending: THREE.AdditiveBlending });
    const enemyCoreBlue = new THREE.MeshBasicMaterial({ color: 0xdff2ff });
    const enemyGlowBlue = new THREE.MeshBasicMaterial({ color: 0x3b9dff, transparent: true, opacity: 0.45, depthWrite: false, blending: THREE.AdditiveBlending });
    type EnemyBolt = { group: THREE.Group; core: THREE.Mesh; glow: THREE.Mesh; dir: THREE.Vector3; travelled: number; active: boolean; shooterId: string };
    const enemyBolts: EnemyBolt[] = [];
    for (let i = 0; i < 12; i++) {
      const group = new THREE.Group();
      const core = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.11, 0.85), enemyCoreRed);
      const glow = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.28, 1.35), enemyGlowRed);
      glow.position.z = -0.25;
      group.add(core, glow);
      group.visible = false;
      group.frustumCulled = false;
      scene.add(group);
      enemyBolts.push({ group, core, glow, dir: new THREE.Vector3(), travelled: 0, active: false, shooterId: "" });
    }
    const spawnEnemyBolt = (shooter: Recorded, nowMs: number) => {
      if (botHealth.get(shooter.spot.id)?.knockedDown) return;
      const bolt = enemyBolts.find((b) => !b.active) ?? enemyBolts[0];
      const sx = shooter.root.position.x;
      const sy = shooter.root.position.y + (shooter.kind === "tank" ? 1.15 : 1.75);
      const sz = shooter.root.position.z;
      const tx = pPos.x;
      const ty = pY + 1.25;
      const tz = pPos.z;
      const baseYaw = Math.atan2(tx - sx, tz - sz);
      // Light, low-accuracy return fire (±0.18 rad spread).
      const spreadYaw = baseYaw + (Math.random() - 0.5) * 0.36;
      const horiz = Math.max(0.5, Math.hypot(tx - sx, tz - sz));
      const basePitch = THREE.MathUtils.clamp(Math.atan2(ty - sy, horiz) + (Math.random() - 0.5) * 0.12, -0.5, 0.5);
      const dir = new THREE.Vector3(Math.sin(spreadYaw) * Math.cos(basePitch), Math.sin(basePitch), Math.cos(spreadYaw) * Math.cos(basePitch)).normalize();
      const red = shooter.spot.base === "red";
      bolt.core.material = red ? enemyCoreRed : enemyCoreBlue;
      bolt.glow.material = red ? enemyGlowRed : enemyGlowBlue;
      bolt.active = true;
      bolt.travelled = 0;
      bolt.shooterId = shooter.spot.id;
      bolt.dir.copy(dir);
      bolt.group.position.set(sx + dir.x * 1.1, sy + dir.y * 0.5, sz + dir.z * 1.1);
      bolt.group.quaternion.setFromUnitVectors(zAxis, dir);
      bolt.group.visible = true;
      if (nowMs >= 0) shooter.walk.yaw = baseYaw;
    };
    const damagePlayer = (dmg: number, nowMs: number) => {
      if (playerHealth.knockedDown || nowMs < playerSpawnProtectUntil) return;
      const res = applyDamage(playerHealth, dmg, nowMs, { respawnMs: RESPAWN_MS, flashMs: DAMAGE_FLASH_MS });
      if (res.applied <= 0) return;
      playerHealth = res.state;
      pew(220, 75, 0.05);
      if (res.downed) {
        mouseFire = false;
        fireHeld.current = false;
        keys.clear();
        jumpTouch.current = false;
      }
    };
    const fireShot = (now: number, inDoom: boolean) => {
      const yaw = inDoom ? doomYaw : pFacing;
      mpYaw = yaw;
      const cosP = Math.cos(aimPitch);
      const dir = new THREE.Vector3(Math.sin(yaw) * cosP, Math.sin(aimPitch), Math.cos(yaw) * cosP).normalize();
      const bolt = playerBolts.find((b) => !b.active) ?? playerBolts[0];
      let sx: number, sy: number, sz: number;
      if (inDoom) {
        sx = pPos.x + dir.x * 0.9;
        sy = pY + 1.25 + dir.y * 0.5;
        sz = pPos.z + dir.z * 0.9;
      } else {
        pMuzzleTip.getWorldPosition(muzzleWorld);
        sx = muzzleWorld.x + dir.x * 0.15;
        sy = muzzleWorld.y + dir.y * 0.1;
        sz = muzzleWorld.z + dir.z * 0.15;
        pMuzzle.position.set(sx, sy, sz);
        pMuzzle.visible = true;
        playerFlashUntil = now + 0.07;
      }
      bolt.active = true;
      bolt.travelled = 0;
      bolt.dir.copy(dir);
      bolt.group.position.set(sx, sy, sz);
      bolt.group.quaternion.setFromUnitVectors(zAxis, dir);
      bolt.group.visible = true;
      shotKickAt = now;
      pew();
      if (mpSync) {
        const fired = mpSync.addShot({ ox: sx, oy: sy, oz: sz, dx: bolt.dir.x, dy: bolt.dir.y, dz: bolt.dir.z });
        const target = fired ? findShotTarget(fired.hub, remoteSnapshot) : null;
        if (target && fired) mpSync.claimHit(fired.id, target.clientId);
      }
    };
    const findBotHit = (x: number, y: number, z: number): Recorded | null => {
      for (const rec of recorded) {
        if (botHealth.get(rec.spot.id)?.knockedDown) continue;
        const bx = rec.root.position.x;
        const by = rec.root.position.y;
        const bz = rec.root.position.z;
        const hr = rec.kind === "tank" ? 1.95 : 0.85;
        const maxY = by + (rec.kind === "tank" ? 1.7 : 3.0);
        if (y >= by - 0.15 && y <= maxY && Math.hypot(x - bx, z - bz) < hr) return rec;
      }
      return null;
    };
    const boltBlockedWorld = (x: number, y: number, z: number, travelled: number) => {
      if (y < 2.65) {
        for (const b of BUNKERS) if (x > b.minX && x < b.maxX && z > b.minZ && z < b.maxZ) return true;
      }
      if (y < 1.85 && Math.hypot(x - JEEP_POS.x, z - JEEP_POS.z) < JEEP_POS.r) return true;
      if (travelled > 0.35 && y <= classicGroundY(x, z, y) + 0.05) return true;
      const maxZ = x < -6 ? 24.6 : 15.8;
      return x < -36.5 || x > 36.5 || z < -18 || z > maxZ + 0.6;
    };

    let frame = 0;
    const loop = () => {
      frame = requestAnimationFrame(loop);
      const width = el.clientWidth || 1;
      const height = el.clientHeight || 1;
      const dt = Math.min(0.1, clock.getDelta());
      const t = clock.elapsedTime;
      const nowMs = Date.now();
      const reduce = motionQuery?.matches ?? false;
      const paused = Boolean(live.current.paused);
      const typingNow = isTyping(document.activeElement);

      // Tick player respawn & damage flash UI.
      const pTick = tickRespawn(playerHealth, nowMs);
      if (pTick.respawned) {
        playerHealth = pTick.state;
        playerSpawnProtectUntil = nowMs + SPAWN_PROTECT_MS;
        pPos.x = 0;
        pPos.z = 0;
        pY = classicGroundY(0, 0, 0);
        pVertical = { y: pY, velocity: 0, grounded: true };
        pFacing = Math.PI;
        doomYaw = Math.PI;
        aimPitch = 0;
      }
      const pSec = remainingRespawnSeconds(playerHealth, nowMs);
      if (playerHealth.hp !== lastPlayerHpUi) {
        lastPlayerHpUi = playerHealth.hp;
        setPlayerHp(playerHealth.hp);
      }
      if (pSec !== lastPlayerSecUi) {
        lastPlayerSecUi = pSec;
        setPlayerRespawnSec(pSec);
      }
      const flashNow = isHitFlashing(playerHealth, nowMs);
      if (flashNow !== lastDamageFlashUi) {
        lastDamageFlashUi = flashNow;
        setDamageFlash(flashNow);
      }

      // Tick bot respawns.
      for (const rec of recorded) {
        const bh = botHealth.get(rec.spot.id);
        if (!bh) continue;
        const bt = tickRespawn(bh, nowMs);
        if (bt.respawned) {
          botHealth.set(rec.spot.id, bt.state);
          botDownAt.delete(rec.spot.id);
          notifyBotRespawn(rec.spot.slug);
          rec.walk = { index: 0, wait: 0, yaw: rec.spot.yaw, x: rec.spot.x, z: rec.spot.z };
          rec.root.position.set(rec.spot.x, rec.spot.deck, rec.spot.z);
          rec.root.rotation.y = rec.spot.yaw;
          rec.figure.position.set(0, 0, 0);
          rec.figure.rotation.set(0, 0, 0);
          restoreBotBody(rec);
        }
      }

      // Gamepad polling (stick move, right stick turn/pitch, A talk near bot / jump otherwise, LB jump, Y toggle Doom).
      const pad = typingNow ? null : firstGamepad(navigator.getGamepads?.());
      const gp = gamepadVector(pad);
      const padA = Boolean(pad?.buttons[0]?.pressed);
      const padY = Boolean(pad?.buttons[3]?.pressed);
      const padLB = Boolean(pad?.buttons[4]?.pressed);
      if (!paused && !playerHealth.knockedDown && pressedEdge(padA, padPrev[0])) {
        if (nearId !== null) interactQueued.current = true;
        else jumpTouch.current = true;
      }
      if (!paused && !playerHealth.knockedDown && pressedEdge(padLB, padPrev[2])) {
        jumpTouch.current = true;
      }
      if (!paused && pressedEdge(padY, padPrev[1])) toggleDoomQueued.current = true;
      padPrev = [padA, padY, padLB];

      if (toggleDoomQueued.current) {
        toggleDoomQueued.current = false;
        doomRef.current = !doomRef.current;
        setDoom(doomRef.current);
      }

      const inDoom = doomRef.current;
      if (inDoom !== lastDoom) {
        lastDoom = inDoom;
        if (inDoom) {
          savedOverview = { pos: camera.position.clone(), target: controls.target.clone(), fov: camera.fov };
          tween = null;
          controls.enabled = false;
          doomYaw = pFacing;
          camera.fov = 72;
          camera.updateProjectionMatrix();
          playerRoot.visible = false;
        } else {
          controls.enabled = true;
          // Frame the overview on where the player actually is now (never a stale spot / Blue Base bot focus).
          const framed = overviewAroundPlayer(
            { x: pPos.x, y: pY, z: pPos.z },
            savedOverview ? { pos: savedOverview.pos, target: savedOverview.target } : null,
            pose(null, width, height),
          );
          const restore = { pos: new THREE.Vector3(framed.pos.x, framed.pos.y, framed.pos.z), target: new THREE.Vector3(framed.target.x, framed.target.y, framed.target.z) };
          camera.fov = framed.usedSaved && savedOverview ? savedOverview.fov : width < 700 ? 78 : 52;
          // Don't let a pending bot-focus change yank the camera away from the player on this frame.
          lastFocus = live.current.focusId;
          camera.updateProjectionMatrix();
          playerRoot.visible = true;
          tween = {
            t0: performance.now(),
            fromP: camera.position.clone(),
            toP: restore.pos.clone(),
            fromT: controls.target.clone(),
            toT: restore.target.clone(),
          };
          savedOverview = null;
          down = null;
        }
      }

      const focus = live.current.focusId;
      if (!inDoom) {
        if (focus !== lastFocus) {
          lastFocus = focus;
          userMoved = false;
          const end = pose(focus, width, height);
          tween = {
            t0: performance.now(),
            fromP: camera.position.clone(),
            toP: end.pos,
            fromT: controls.target.clone(),
            toT: end.target,
          };
        }
        if (tween) {
          const k = Math.min(1, (performance.now() - tween.t0) / 900);
          const eased = k * k * (3 - 2 * k);
          camera.position.lerpVectors(tween.fromP, tween.toP, eased);
          controls.target.lerpVectors(tween.fromT, tween.toT, eased);
          controls.enableDamping = false;
          if (k >= 1) tween = null;
        } else {
          controls.enableDamping = !userMoved ? false : true;
        }
        controls.update();
      } else if (focus !== lastFocus) {
        lastFocus = focus;
        if (focus) {
          const end = pose(focus, width, height);
          savedOverview = { pos: end.pos, target: end.target, fov: width < 700 ? 78 : 52 };
        }
      }

      // Player movement, vertical jump arc, aim pitch & animation.
      let mx = 0;
      let mz = 0;
      let wantJump = false;
      const canControl = !paused && !typingNow && !playerHealth.knockedDown;
      if (canControl) {
        let fwd = 0;
        let strafe = 0;
        if (keys.has("KeyW")) fwd += 1;
        if (keys.has("KeyS")) fwd -= 1;
        if (keys.has("KeyD")) strafe += 1;
        if (keys.has("KeyA")) strafe -= 1;
        // R/V pitch up/down in both views.
        if (keys.has("KeyR")) aimPitch = THREE.MathUtils.clamp(aimPitch + PITCH_SPEED * dt, -MAX_PITCH, MAX_PITCH);
        if (keys.has("KeyV")) aimPitch = THREE.MathUtils.clamp(aimPitch - PITCH_SPEED * dt, -MAX_PITCH, MAX_PITCH);
        // Right stick Y pitches in both views; right stick X turns in Doom.
        const rightStick = radialStick(pad?.axes[2] ?? 0, pad?.axes[3] ?? 0);
        if (rightStick.z !== 0) {
          aimPitch = THREE.MathUtils.clamp(aimPitch - rightStick.z * 1.8 * dt, -MAX_PITCH, MAX_PITCH);
        }
        if (inDoom) {
          if (keys.has("ArrowUp")) aimPitch = THREE.MathUtils.clamp(aimPitch + PITCH_SPEED * dt, -MAX_PITCH, MAX_PITCH);
          if (keys.has("ArrowDown")) aimPitch = THREE.MathUtils.clamp(aimPitch - PITCH_SPEED * dt, -MAX_PITCH, MAX_PITCH);
          if (keys.has("ArrowLeft")) doomYaw += 2.2 * dt;
          if (keys.has("ArrowRight")) doomYaw -= 2.2 * dt;
          doomYaw -= rightStick.x * 2.4 * dt;
        } else {
          if (keys.has("ArrowUp")) fwd += 1;
          if (keys.has("ArrowDown")) fwd -= 1;
          if (keys.has("ArrowRight")) strafe += 1;
          if (keys.has("ArrowLeft")) strafe -= 1;
        }
        if (Math.hypot(gp.move.x, gp.move.z) > Math.hypot(strafe, fwd)) {
          strafe = gp.move.x;
          fwd = gp.move.z;
        }
        if (Math.hypot(touch.current.x, touch.current.z) > Math.hypot(strafe, fwd)) {
          strafe = touch.current.x;
          fwd = touch.current.z;
        }
        const mLen = Math.hypot(strafe, fwd);
        if (mLen > 1) {
          strafe /= mLen;
          fwd /= mLen;
        }
        if (inDoom) {
          // Local +Z forward: forward = (sin(yaw), cos(yaw)), right = (-cos(yaw), sin(yaw)).
          mx = Math.sin(doomYaw) * fwd - Math.cos(doomYaw) * strafe;
          mz = Math.cos(doomYaw) * fwd + Math.sin(doomYaw) * strafe;
        } else {
          camera.getWorldDirection(camDir);
          camDir.y = 0;
          if (camDir.lengthSq() < 1e-4) camDir.set(0, 0, -1);
          else camDir.normalize();
          camRight.crossVectors(camDir, upVec).normalize();
          mx = camDir.x * fwd + camRight.x * strafe;
          mz = camDir.z * fwd + camRight.z * strafe;
        }
        wantJump = jumpTouch.current || keys.has("Space");
        jumpTouch.current = false;
      } else {
        keys.clear();
        interactQueued.current = false;
        jumpTouch.current = false;
      }

      const moveLen = Math.hypot(mx, mz);
      const moving = moveLen > 0.05;
      if (moving) {
        const step = PLAYER_SPEED * dt;
        const cx = THREE.MathUtils.clamp(pPos.x + mx * step, -35.8, 35.8);
        const maxZ = (cx < -6 ? 24.6 : 15.8);
        const cz = THREE.MathUtils.clamp(pPos.z + mz * step, -17.4, maxZ);
        if (!isBlocked(cx, pPos.z, pY)) pPos.x = cx;
        if (!isBlocked(pPos.x, cz, pY)) pPos.z = cz;
        if (!inDoom) pFacing = dampYaw(pFacing, Math.atan2(mx, mz), dt, 12);
        mpMoving = moving;
        pWalkPhase += dt * 10.5;
      }
      if (inDoom) pFacing = doomYaw;
      mpYaw = inDoom ? doomYaw : pFacing;
      if (!moving) mpMoving = false;
      const targetGroundY = classicGroundY(pPos.x, pPos.z, pY);
      pVertical = stepVertical(pVertical, dt, targetGroundY, wantJump);
      pY = pVertical.y;
      playerRoot.position.set(pPos.x, pY, pPos.z);
      playerRoot.rotation.y = pFacing;
      playerRoot.visible = !inDoom && !playerHealth.knockedDown;
      pRifle.rotation.x = -aimPitch;
      if (moving && !reduce && pVertical.grounded) {
        const swing = Math.sin(pWalkPhase);
        const stride = swing * STRIDE;
        pLeftLeg.rotation.x = -stride;
        pRightLeg.rotation.x = stride;
        pLeftLeg.position.y = HIP_Y + Math.max(0, Math.cos(pWalkPhase)) * STEP_LIFT;
        pRightLeg.position.y = HIP_Y + Math.max(0, -Math.cos(pWalkPhase)) * STEP_LIFT;
        playerFigure.position.y = -FIGURE_SCALE * LEG_H * (1 - Math.cos(stride));
        pLeftArm.rotation.set(-1.05 - aimPitch * 0.35 + swing * 0.06, 0, 0.55);
        pRightArm.rotation.set(-1.25 - aimPitch * 0.35 - swing * 0.06, 0, -0.35);
        pTorso.rotation.y = -swing * 0.08;
      } else if (!pVertical.grounded && !reduce) {
        playerFigure.position.y = 0;
        pLeftLeg.position.y = HIP_Y;
        pRightLeg.position.y = HIP_Y;
        pLeftLeg.rotation.x = -0.32;
        pRightLeg.rotation.x = 0.24;
        pLeftArm.rotation.set(-1.05 - aimPitch * 0.35, 0, 0.55);
        pRightArm.rotation.set(-1.25 - aimPitch * 0.35, 0, -0.35);
        pTorso.rotation.y = 0;
      } else {
        playerFigure.position.y = 0;
        pLeftLeg.position.y = HIP_Y;
        pRightLeg.position.y = HIP_Y;
        pLeftLeg.rotation.x = 0;
        pRightLeg.rotation.x = 0;
        pLeftArm.rotation.set(-1.05 - aimPitch * 0.35, 0, 0.55);
        pRightArm.rotation.set(-1.25 - aimPitch * 0.35, 0, -0.35);
        pTorso.rotation.y = 0;
      }

      if (inDoom) {
        bobPhase += moving && pVertical.grounded && !reduce ? dt * 10 : 0;
        const bob = moving && pVertical.grounded && !reduce ? Math.abs(Math.sin(bobPhase)) * 0.055 : 0;
        const cosP = Math.cos(aimPitch);
        const sinP = Math.sin(aimPitch);
        const eyeY = pY + 1.6 + bob;
        camera.position.set(pPos.x, eyeY, pPos.z);
        camera.lookAt(
          pPos.x + Math.sin(doomYaw) * cosP,
          eyeY + sinP,
          pPos.z + Math.cos(doomYaw) * cosP,
        );
        if (weapon.current) {
          const wy = (moving && pVertical.grounded && !reduce ? Math.abs(Math.sin(bobPhase)) * 8 : 0) - aimPitch * 22;
          const wx = moving && pVertical.grounded && !reduce ? Math.sin(bobPhase * 0.5) * 4 : 0;
          weapon.current.style.transform = `translateX(calc(-50% + ${wx.toFixed(1)}px)) translateY(${wy.toFixed(1)}px)`;
        }
      }
      const stand = (rec: Recorded) => {
        rec.figure.position.set(0, 0, 0);
        rec.figure.rotation.set(0, 0, 0);
        rec.leftLeg.position.y = HIP_Y;
        rec.rightLeg.position.y = HIP_Y;
        rec.leftLeg.rotation.set(0, 0, 0);
        rec.rightLeg.rotation.set(0, 0, 0);
        rec.leftArm.rotation.set(0, 0, 0);
        rec.rightArm.rotation.set(0, 0, 0);
        rec.torso.rotation.set(0, 0, 0);
        rec.head.rotation.set(0, 0, 0);
      };
      const cue = live.current.skirmish;
      if (cue && cue.token !== seenToken) {
        seenToken = cue.token;
        const attacker = recorded.find((rec) => rec.spot.id === cue.attackerId);
        const target = recorded.find((rec) => rec.spot.id === cue.targetId);
        if (attacker && target && attacker !== target) {
          skirmish = { token: cue.token, attacker, target, kind: cue.kind, age: 0 };
        }
      }
      const fighting = (rec: Recorded) => !!(skirmish && (rec === skirmish.attacker || rec === skirmish.target));
      recorded.forEach((rec, index) => {
        const phase = index * 1.37;
        const patrol = PATROLS[rec.spot.slug];
        const bh = botHealth.get(rec.spot.id);
        rec.figure.position.x = 0;
        rec.figure.position.z = 0;
        if (bh?.knockedDown) {
          const downAge = Math.max(0, (nowMs - (botDownAt.get(rec.spot.id) ?? nowMs)) / 1000);
          const fall = Math.min(1, downAge / 0.28);
          if (rec.kind === "tank") {
            rec.figure.position.y = -fall * 0.14;
            rec.figure.rotation.set(fall * 0.12, 0, fall * 0.08);
            rec.head.rotation.set(fall * 0.15, 0, 0);
          } else {
            rec.figure.position.y = -fall * 0.32;
            rec.figure.rotation.set(fall * 1.25, 0, fall * (rec.spot.base === "red" ? 0.45 : -0.45));
            rec.leftArm.rotation.set(-0.2, 0, -0.35);
            rec.rightArm.rotation.set(-0.2, 0, 0.35);
            rec.leftLeg.rotation.set(0, 0, 0);
            rec.rightLeg.rotation.set(0, 0, 0);
          }
          return;
        }
        if (fighting(rec)) {
          // Wander stays frozen. The fight pass composes facing, pose, and knockback.
        } else if (reduce || !patrol) {
          rec.walk = { index: 0, wait: 0, yaw: rec.spot.yaw, x: rec.spot.x, z: rec.spot.z };
          rec.root.position.set(rec.spot.x, rec.spot.deck, rec.spot.z);
          rec.root.rotation.y = rec.spot.yaw;
          stand(rec);
        } else {
          const stepped = stepPatrol(patrol, rec.walk, dt);
          rec.walk = stepped.state;
          rec.root.position.set(rec.walk.x, patrol.deck(rec.walk.x, rec.walk.z), rec.walk.z);
          rec.root.rotation.y = rec.walk.yaw;
          if (rec.kind === "tank") {
            rec.figure.position.set(0, 0, 0);
            rec.figure.rotation.set(0, 0, 0);
            rec.torso.rotation.set(0, 0, 0);
            rec.leftLeg.rotation.set(0, 0, 0);
            rec.rightLeg.rotation.set(0, 0, 0);
            rec.leftArm.rotation.set(0, 0, 0);
            rec.rightArm.rotation.set(0, 0, 0);
            if (stepped.moving) {
              const spin = dt * Math.max(2.2, patrol.speed) * 3.4;
              rec.wheels.forEach((wheel) => {
                wheel.rotation.y -= spin;
              });
              rec.head.rotation.y = dampYaw(rec.head.rotation.y, 0, dt, 2.5);
              rec.head.rotation.x = 0;
              rec.head.rotation.z = 0;
            } else {
              rec.head.rotation.set(0, Math.sin(t * 0.42 + phase) * 0.62, 0);
            }
          } else if (stepped.moving) {
            const pace = t * Math.max(2.2, patrol.speed * 2.1) + phase;
            const swing = Math.sin(pace);
            const step = Math.cos(pace);
            const stride = swing * STRIDE;
            rec.leftLeg.rotation.x = -stride;
            rec.rightLeg.rotation.x = stride;
            rec.leftLeg.position.y = HIP_Y + Math.max(0, step) * STEP_LIFT;
            rec.rightLeg.position.y = HIP_Y + Math.max(0, -step) * STEP_LIFT;
            // Parent-space drop cancels the scaled hip arc so the stance foot stays on the pad.
            rec.figure.position.y = -FIGURE_SCALE * LEG_H * (1 - Math.cos(stride));
            rec.figure.rotation.set(0, 0, 0);
            rec.leftArm.rotation.set(-1.05 + swing * 0.06, 0, 0.55);
            rec.rightArm.rotation.set(-1.25 - swing * 0.06, 0, -0.35);
            rec.torso.rotation.set(0, -swing * 0.08, 0);
            rec.head.rotation.set(0, 0, 0);
          } else {
            stand(rec);
            const look = Math.sin(t * 1.35 + phase * 1.8);
            rec.head.rotation.set(Math.sin(t * 0.85 + phase) * 0.07, look * 0.55, 0);
            rec.figure.rotation.y = look * 0.045;
          }
        }
      });
      recorded.forEach((rec) => {
        if (rec.kind === "tank" || fighting(rec)) return;
        rec.rightArm.rotation.y = 0;
        rec.rightArm.rotation.z = -0.35;
        rec.leftArm.rotation.y = 0;
        rec.leftArm.rotation.z = 0.55;
        if (rec.rightArm.rotation.x > -1.0) {
          rec.rightArm.rotation.x = -1.25;
          rec.leftArm.rotation.x = -1.05;
        }
      });
      if (!skirmish) {
        flash.visible = false;
        spark.visible = false;
        hideOverlay();
        el.dataset.fight = "0";
      } else {
        const { attacker, target, kind } = skirmish;
        const duration = (kind === "exchange" ? FIGHT_CLOCK.exchangeMs : FIGHT_CLOCK.teamMs) / 1000;
        const deckOf = (rec: Recorded) => {
          const patrol = PATROLS[rec.spot.slug];
          return patrol ? patrol.deck(rec.walk.x, rec.walk.z) : rec.spot.deck;
        };
        const bodyOf = (rec: Recorded) => rec.mats[0] as THREE.MeshStandardMaterial;
        const remember = (rec: Recorded) => {
          const mat = bodyOf(rec);
          if (mat.userData.fightBase == null) mat.userData.fightBase = mat.color.getHex();
        };
        const restore = (rec: Recorded) => {
          const mat = bodyOf(rec);
          if (mat.userData.fightBase != null) mat.color.setHex(mat.userData.fightBase as number);
        };
        const place = (rec: Recorded, slide: number, hop: number, other: Recorded) => {
          const y = deckOf(rec);
          const dx = rec.walk.x - other.walk.x;
          const dz = rec.walk.z - other.walk.z;
          const len = Math.hypot(dx, dz) || 1;
          rec.root.position.set(rec.walk.x + (dx / len) * slide, y + hop, rec.walk.z + (dz / len) * slide);
        };
        const aimPose = (rec: Recorded, recoil: number) => {
          if (rec.kind === "tank") {
            rec.figure.position.set(0, 0, 0);
            rec.figure.rotation.set(0, 0, 0);
            rec.head.rotation.set(0, 0, 0);
            return;
          }
          rec.figure.position.set(0, 0, 0);
          rec.figure.rotation.set(0, 0, 0);
          rec.rightArm.rotation.set(-1.5 - recoil * 0.45, 0, -0.2);
          rec.leftArm.rotation.set(-0.35, 0, 0.25);
          rec.torso.rotation.set(0.18, 0, recoil * 0.15);
          rec.head.rotation.set(-0.05, 0, 0);
          rec.leftLeg.rotation.set(0.2, 0, 0);
          rec.rightLeg.rotation.set(-0.12, 0, 0);
        };
        const downPose = (rec: Recorded, amount: number) => {
          if (rec.kind === "tank") {
            rec.figure.position.set(0, 0, 0);
            rec.figure.rotation.set(amount * 0.06, 0, 0);
            rec.head.rotation.set(amount * 0.12, 0, 0);
            return;
          }
          rec.figure.position.set(0, 0, 0);
          rec.figure.rotation.set(amount * 0.45, 0, amount * (rec.spot.base === "red" ? 0.7 : -0.7));
          rec.rightArm.rotation.set(-0.2, 0, 0.4);
          rec.leftArm.rotation.set(-0.15, 0, -0.35);
          rec.torso.rotation.set(amount * 0.55, 0, 0);
          rec.head.rotation.set(amount * 0.3, 0, 0);
          rec.leftLeg.rotation.set(0, 0, 0);
          rec.rightLeg.rotation.set(0, 0, 0);
        };
        const knockOf = (age: number, hitAt: number) => {
          const u = age - hitAt;
          if (u < 0) return { slide: 0, hop: 0, down: 0, flash: 0 };
          if (u < 0.24) {
            const k = u / 0.24;
            const eased = 1 - (1 - k) * (1 - k);
            return { slide: eased * FIGHT_CLOCK.knock, hop: Math.sin(k * Math.PI) * 0.95, down: k, flash: 1 - k };
          }
          if (u < 0.62) return { slide: FIGHT_CLOCK.knock, hop: 0, down: 1, flash: 0 };
          const back = Math.min(1, (u - 0.62) / 0.38);
          return { slide: FIGHT_CLOCK.knock * (1 - back), hop: 0, down: 1 - back, flash: 0 };
        };
        if (skirmish.age >= duration) {
          attacker.walk.yaw = attacker.root.rotation.y;
          target.walk.yaw = target.root.rotation.y;
          place(attacker, 0, 0, target);
          place(target, 0, 0, attacker);
          stand(attacker);
          stand(target);
          restore(attacker);
          restore(target);
          flash.visible = false;
          spark.visible = false;
          hideOverlay();
          el.dataset.fight = "0";
          skirmish = null;
        } else {
          const age = skirmish.age;
          const face = (rec: Recorded, other: Recorded) => {
            const yaw = Math.atan2(other.walk.x - rec.walk.x, other.walk.z - rec.walk.z);
            rec.root.rotation.y = dampYaw(rec.root.rotation.y, yaw, dt, 14);
          };
          face(attacker, target);
          face(target, attacker);
          const volleys: [number, Recorded, Recorded][] = [[FIGHT_CLOCK.firstShot, attacker, target]];
          if (kind === "exchange") volleys.push([FIGHT_CLOCK.returnShot, target, attacker]);
          const hitAt = (start: number) => start + FIGHT_CLOCK.travel * 0.85;
          const attackerHit = kind === "exchange" ? knockOf(age, hitAt(FIGHT_CLOCK.returnShot)) : { slide: 0, hop: 0, down: 0, flash: 0 };
          const targetHit = knockOf(age, hitAt(FIGHT_CLOCK.firstShot));
          place(attacker, attackerHit.slide, attackerHit.hop, target);
          place(target, targetHit.slide, targetHit.hop, attacker);
          remember(attacker);
          remember(target);
          const paint = (rec: Recorded, hit: { flash: number; down: number }) => {
            const mat = bodyOf(rec);
            const base = mat.userData.fightBase as number;
            if (hit.flash > 0.45) mat.color.set(0xffffff);
            else if (hit.flash > 0) mat.color.set(0xff6a62);
            else mat.color.setHex(base);
          };
          paint(attacker, attackerHit);
          paint(target, targetHit);
          let recoilA = 0;
          let recoilB = 0;
          let bolt = 0;
          let showed = false;
          hideOverlay();
          flash.visible = false;
          spark.visible = false;
          for (const [start, from, to] of volleys) {
            const color = from.spot.base === "red" ? "#ff4b3a" : "#4da6ff";
            for (let n = 0; n < FIGHT_CLOCK.burst; n++) {
              const at = start + n * FIGHT_CLOCK.shotGap;
              const u = (age - at) / FIGHT_CLOCK.travel;
              if (u >= 0 && u < 0.12) {
                const kick = 1 - u / 0.12;
                if (from === attacker) recoilA = Math.max(recoilA, kick);
                else recoilB = Math.max(recoilB, kick);
              }
              if (u < 0 || u > 1.15 || bolt >= bolts.length) continue;
              const yaw = from.root.rotation.y;
              const tankShot = from.kind === "tank";
              const muzzleY = from.root.position.y + (tankShot ? 1.0 : 1.85);
              const muzzleFwd = tankShot ? 1.9 : 1.35;
              shotA.set(from.root.position.x + Math.sin(yaw) * muzzleFwd, muzzleY, from.root.position.z + Math.cos(yaw) * muzzleFwd);
              shotB.set(to.root.position.x, to.root.position.y + 1.45, to.root.position.z);
              const travel = Math.min(1, u);
              shotHead.lerpVectors(shotA, shotB, travel);
              if (u < 0.2) {
                flash.position.copy(shotA);
                flash.scale.setScalar(1.15 + (1 - u / 0.2) * 0.9);
                flashMat.color.set(0xfff6bf);
                flashMat.opacity = 1;
                flash.visible = true;
                showed = true;
              }
              if (u > 0.78 && u < 1.12) {
                spark.position.copy(shotB);
                spark.scale.setScalar(0.55 + (u - 0.78) * 3.2);
                sparkMat.opacity = Math.max(0, 1 - (u - 0.78) / 0.34);
                spark.visible = true;
              }
              const fromScreen = toScreen(shotA);
              const headScreen = toScreen(shotHead);
              if (!fromScreen.behind && !headScreen.behind) {
                const line = bolts[bolt];
                bolt += 1;
                const fade = u > 0.72 ? Math.max(0, 1 - (u - 0.72) / 0.43) : 1;
                line.glow.setAttribute("x1", String(fromScreen.x));
                line.glow.setAttribute("y1", String(fromScreen.y));
                line.glow.setAttribute("x2", String(headScreen.x));
                line.glow.setAttribute("y2", String(headScreen.y));
                line.glow.setAttribute("stroke", color);
                line.glow.setAttribute("stroke-opacity", String(0.85 * fade));
                line.glow.style.display = "block";
                line.core.setAttribute("x1", String(fromScreen.x));
                line.core.setAttribute("y1", String(fromScreen.y));
                line.core.setAttribute("x2", String(headScreen.x));
                line.core.setAttribute("y2", String(headScreen.y));
                line.core.setAttribute("stroke-opacity", String(fade));
                line.core.style.display = "block";
                showed = true;
                if (u > 0.8) {
                  const dot = bursts[n % bursts.length];
                  dot.setAttribute("cx", String(headScreen.x));
                  dot.setAttribute("cy", String(headScreen.y));
                  dot.setAttribute("r", String(14 + (u - 0.8) * 48));
                  dot.setAttribute("fill-opacity", String(Math.max(0, 1 - (u - 0.8) / 0.35)));
                  dot.style.display = "block";
                }
              }
              // Skirmish bolts passing near the player can hit them.
              if (u >= 0.05 && u <= 1.0 && nowMs - lastSkirmishPlayerHitAt > 550) {
                const hd = Math.hypot(shotHead.x - pPos.x, shotHead.z - pPos.z);
                if (hd < 1.05 && shotHead.y >= pY - 0.15 && shotHead.y <= pY + 2.8) {
                  lastSkirmishPlayerHitAt = nowMs;
                  damagePlayer(PLAYER_HIT_DAMAGE, nowMs);
                }
              }
            }
          }
          if (attackerHit.down > 0.35) downPose(attacker, attackerHit.down);
          else aimPose(attacker, recoilA);
          if (targetHit.down > 0.35) downPose(target, targetHit.down);
          else aimPose(target, recoilB);
          const kickBack = (rec: Recorded, amount: number) => {
            if (amount <= 0) return;
            const yaw = rec.root.rotation.y;
            rec.root.position.x -= Math.sin(yaw) * amount * 0.55;
            rec.root.position.z -= Math.cos(yaw) * amount * 0.55;
          };
          kickBack(attacker, recoilA);
          kickBack(target, recoilB);
          if (svg) {
            svg.dataset.active = showed ? "1" : "0";
            svg.dataset.knock = targetHit.slide > 1.2 || attackerHit.slide > 1.2 ? "1" : "0";
          }
          el.dataset.fight = "1";
          if (comic.current) {
            const showBang = kind === "teamkill" && targetHit.down > 0.2 && targetHit.down < 0.95;
            if (showBang) {
              const bang = toScreen(shotB.set(target.root.position.x, target.root.position.y + 2.4, target.root.position.z));
              comic.current.style.display = "block";
              comic.current.style.left = `${bang.x}px`;
              comic.current.style.top = `${bang.y}px`;
            } else {
              comic.current.style.display = "none";
            }
          }
          skirmish.age += dt;
        }
      }
      recorded.forEach((rec, index) => {
        const meta = live.current.meta[rec.spot.id];
        const bh = botHealth.get(rec.spot.id);
        const lampMat = rec.lamp.material as THREE.MeshBasicMaterial;
        lampMat.color.set(STATUS[meta?.status || "active"] || STATUS.active);
        rec.beacon.visible = (meta?.pending || 0) > 0 && !bh?.knockedDown;
        const beaconY = rec.kind === "tank" ? 1.55 : 2.7;
        rec.beacon.position.y = beaconY + (reduce ? 0 : Math.sin(t * 3 + index) * 0.05);
        const ringMat = rec.ring.material as THREE.MeshBasicMaterial;
        const aimed = live.current.aimId === rec.spot.id;
        ringMat.opacity = bh?.knockedDown ? 0.18 : meta?.selected || aimed ? 1 : 0.4;
        ringMat.color.set(aimed ? "#e6c56a" : rec.spot.base === "red" ? "#ffb4a8" : "#c5daff");
        const dim = (!!meta?.dim && !meta?.selected) || !!bh?.knockedDown;
        const downAge = bh?.knockedDown ? Math.max(0, (nowMs - (botDownAt.get(rec.spot.id) ?? nowMs)) / 1000) : 0;
        rec.mats.forEach((material) => {
          const mat = material as THREE.Material & { opacity: number; transparent: boolean };
          const opacity = bh?.knockedDown
            ? Math.max(0.22, 0.9 - downAge * 0.35)
            : dim
              ? 0.22
              : material === rec.ring.material
                ? ringMat.opacity
                : 1;
          mat.opacity = opacity;
          mat.transparent = opacity < 0.99;
        });
        if (!fighting(rec) && bh) {
          if (isHitFlashing(bh, nowMs)) {
            rememberBotBody(rec);
            const mat = rec.mats[0] as THREE.MeshStandardMaterial;
            mat.color.set(nowMs < bh.hitFlashUntil - 75 ? 0xffffff : 0xff6a62);
          } else {
            restoreBotBody(rec);
          }
        }
        const plateY = rec.kind === "tank" ? 1.9 : 3.05;
        chip.set(rec.root.position.x, rec.root.position.y + plateY, rec.root.position.z);
        chip.project(camera);
        const screenX = (chip.x * 0.5 + 0.5) * width;
        const screenY = (-chip.y * 0.5 + 0.5) * (el.clientHeight || 1);
        const onScreen = chip.z < 1 && chip.x > -1.25 && chip.x < 1.25 && chip.y > -1.25 && chip.y < 1.25;
        rec.root.userData.anchor = {
          id: rec.spot.id,
          x: screenX,
          y: screenY,
          visible: onScreen && !bh?.knockedDown,
        };
        const hudNode = botHudNodes.get(rec.spot.id);
        if (hudNode && bh) {
          const damaged = bh.hp < bh.maxHp && !bh.knockedDown;
          if (onScreen && (damaged || bh.knockedDown)) {
            hudNode.wrap.style.display = "flex";
            hudNode.wrap.style.left = `${screenX.toFixed(1)}px`;
            hudNode.wrap.style.top = `${(screenY - (inDoom ? 14 : 26)).toFixed(1)}px`;
            const frac = hpFraction(bh);
            hudNode.fill.style.width = `${(frac * 100).toFixed(1)}%`;
            hudNode.fill.style.background = hpBarColor(bh.hp, bh.maxHp);
            if (bh.knockedDown) {
              const sec = remainingRespawnSeconds(bh, nowMs);
              hudNode.label.style.display = "inline-block";
              hudNode.label.textContent = sec > 0 ? `Respawn ${sec}s` : "Respawn";
            } else {
              hudNode.label.style.display = "none";
            }
          } else {
            hudNode.wrap.style.display = "none";
          }
        }
      });
      let best: { id: string; name: string; d: number } | null = null;
      let closest: { name: string; d: number } | null = null;
      for (const rec of recorded) {
        if (botHealth.get(rec.spot.id)?.knockedDown) continue;
        const d = Math.hypot(pPos.x - rec.root.position.x, pPos.z - rec.root.position.z);
        if (!closest || d < closest.d) closest = { name: rec.spot.name, d };
        const reach = rec.kind === "tank" ? 4.4 : 3.4;
        if (d <= reach && (!best || d < best.d)) best = { id: rec.spot.id, name: rec.spot.name, d };
      }
      if ((best?.id ?? null) !== nearId) {
        nearId = best?.id ?? null;
        setNear(best);
      }
      statusTick += dt;
      if (statusTick > 0.25) {
        statusTick = 0;
        setStatusNear(closest);
      }
      if (interactQueued.current) {
        interactQueued.current = false;
        if (best && !paused) live.current.onPick(best.id);
      }
      // Firing input + projectile update (player + bot return fire).
      {
        const now = t;
        fireCooldown -= dt;
        const canFire = !paused && !typingNow && !playerHealth.knockedDown;
        const padFire = Boolean(pad && (pad.buttons[7]?.pressed || (pad.buttons[7]?.value ?? 0) > 0.5 || pad.buttons[2]?.pressed));
        const keyFire = keys.has("ShiftLeft") || keys.has("ShiftRight") || keys.has("ControlLeft") || keys.has("ControlRight");
        const wantFire = canFire && (keyFire || (inDoom && mouseFire) || padFire || fireHeld.current);
        if (!canFire) {
          mouseFire = false;
          fireHeld.current = false;
        }
        if (wantFire && fireCooldown <= 0) {
          fireCooldown = FIRE_INTERVAL;
          fireShot(now, inDoom);
        }
        // Drain queued bot return-fire shots.
        for (let qi = botReturnQueue.length - 1; qi >= 0; qi--) {
          const item = botReturnQueue[qi];
          if (nowMs < item.at) continue;
          botReturnQueue.splice(qi, 1);
          spawnEnemyBolt(item.shooter, nowMs);
        }
        // Player bolts (swept midpoint + endpoint check against alive bots, accounting for height).
        for (const bolt of playerBolts) {
          if (!bolt.active) continue;
          const stepLen = BOLT_SPEED * dt;
          prevBoltPos.copy(bolt.group.position);
          bolt.group.position.addScaledVector(bolt.dir, stepLen);
          bolt.travelled += stepLen;
          const bp = bolt.group.position;
          const hitBot =
            findBotHit((prevBoltPos.x + bp.x) * 0.5, (prevBoltPos.y + bp.y) * 0.5, (prevBoltPos.z + bp.z) * 0.5) ??
            findBotHit(bp.x, bp.y, bp.z);
          if (hitBot) {
            bolt.active = false;
            bolt.group.visible = false;
            burst(bp.x, bp.y, bp.z, now);
            const bh = botHealth.get(hitBot.spot.id);
            if (bh && !bh.knockedDown) {
              const res = applyDamage(bh, BOT_HIT_DAMAGE, nowMs, { respawnMs: RESPAWN_MS });
              botHealth.set(hitBot.spot.id, res.state);
              if (res.downed) {
                botDownAt.set(hitBot.spot.id, nowMs);
                pew(320, 90, 0.045);
              } else {
                const lastRet = botLastReturnAt.get(hitBot.spot.id) ?? 0;
                if (nowMs - lastRet > 1100 && Math.random() < 0.72) {
                  botLastReturnAt.set(hitBot.spot.id, nowMs);
                  botReturnQueue.push({ at: nowMs + 280, shooter: hitBot });
                  if (Math.random() < 0.45) botReturnQueue.push({ at: nowMs + 560, shooter: hitBot });
                }
              }
            }
          } else if (bolt.travelled >= BOLT_RANGE || boltBlockedWorld(bp.x, bp.y, bp.z, bolt.travelled)) {
            bolt.active = false;
            bolt.group.visible = false;
            burst(bp.x, bp.y, bp.z, now);
          }
        }
        // Enemy return-fire bolts.
        const ENEMY_BOLT_SPEED = 24;
        for (const bolt of enemyBolts) {
          if (!bolt.active) continue;
          const stepLen = ENEMY_BOLT_SPEED * dt;
          bolt.group.position.addScaledVector(bolt.dir, stepLen);
          bolt.travelled += stepLen;
          const bp = bolt.group.position;
          const hitPlayer =
            !playerHealth.knockedDown &&
            bp.y >= pY - 0.15 &&
            bp.y <= pY + 2.85 &&
            Math.hypot(bp.x - pPos.x, bp.z - pPos.z) < 0.92;
          if (hitPlayer) {
            bolt.active = false;
            bolt.group.visible = false;
            burst(bp.x, bp.y, bp.z, now);
            damagePlayer(PLAYER_HIT_DAMAGE, nowMs);
          } else if (bolt.travelled >= BOLT_RANGE || boltBlockedWorld(bp.x, bp.y, bp.z, bolt.travelled)) {
            bolt.active = false;
            bolt.group.visible = false;
            burst(bp.x, bp.y, bp.z, now);
          }
        }
        for (const h of hits) {
          if (!h.mesh.visible) continue;
          const left = h.until - now;
          if (left <= 0) {
            h.mesh.visible = false;
          } else {
            h.mesh.scale.setScalar(0.5 + (1 - left / 0.14) * 1.3);
            h.mesh.rotation.y += dt * 9;
          }
        }
        if (pMuzzle.visible) {
          if (now > playerFlashUntil || inDoom) pMuzzle.visible = false;
          else pMuzzleTip.getWorldPosition(pMuzzle.position);
        }
        if (inDoom && weapon.current) {
          const since = now - shotKickAt;
          let kick = 0;
          if (since >= 0 && since < 0.14 && !reduce) {
            const u = since / 0.14;
            kick = u < 0.25 ? u / 0.25 : 1 - (u - 0.25) / 0.75;
          }
          if (kick > 0) {
            const prev = weapon.current.style.transform;
            weapon.current.style.transform = `${prev} translateY(${(kick * 16).toFixed(1)}px) scale(${(1 + kick * 0.05).toFixed(3)})`;
          }
          if (doomFlash.current) doomFlash.current.style.opacity = since >= 0 && since < 0.075 ? "1" : "0";
        } else if (doomFlash.current) {
          doomFlash.current.style.opacity = "0";
        }
      }
      live.current.onAnchors(recorded.map((rec) => rec.root.userData.anchor));
      updateRemotes(dt);
      renderer.render(scene, camera);
      if (!readyOnce.done) {
        readyOnce.done = true;
        renderer.domElement.dataset.ready = "1";
        live.current.onReady();
      }
    };
    loop();

    return () => {
      cancelAnimationFrame(frame);
      if (mpSync) {
        mpSync.stop();
        mpSync = null;
      }
      observer.disconnect();
      controls.dispose();
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onBlur);
      renderer.domElement.removeEventListener("pointerdown", onDown);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onCancel);
      window.removeEventListener("pointerup", onUpFire);
      try {
        void pewCtx?.close().catch(() => {});
      } catch {}
      renderer.domElement.removeEventListener("webglcontextlost", onLost);
      renderer.dispose();
      renderer.domElement.remove();
      scene.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (!mesh.isMesh) return;
        mesh.geometry?.dispose();
        const material = mesh.material;
        const list = Array.isArray(material) ? material : [material];
        list.forEach((item) => item?.dispose());
      });
    };
    // The scene is built once. Later data arrives through live.current.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const isPhone = Boolean(props.phone);
  const [touchDevice, setTouchDevice] = useState(false);
  const [isLandscape, setIsLandscape] = useState(false);
  useEffect(() => {
    const syncViewport = () => {
      const coarse =
        typeof window !== "undefined" &&
        (window.matchMedia("(pointer: coarse)").matches || navigator.maxTouchPoints > 0);
      setTouchDevice(coarse);
      setIsLandscape(window.innerWidth > window.innerHeight);
    };
    syncViewport();
    window.addEventListener("resize", syncViewport);
    window.addEventListener("orientationchange", syncViewport);
    return () => {
      window.removeEventListener("resize", syncViewport);
      window.removeEventListener("orientationchange", syncViewport);
    };
  }, []);
  const showTouch = isPhone || touchDevice;
  const paused = Boolean(props.paused);
  const hudBtn: React.CSSProperties = {
    minHeight: 38,
    padding: "0 13px",
    borderRadius: 10,
    border: "1px solid rgba(255,255,255,0.4)",
    background: "rgba(24,18,12,0.88)",
    color: "#fff6ea",
    font: "inherit",
    fontSize: 13,
    fontWeight: 800,
    cursor: "pointer",
    pointerEvents: "auto",
  };

  return (
    <>
      <div ref={host} style={{ position: "absolute", inset: 0 }} />
      <div ref={botHudRef} style={{ position: "absolute", inset: 0, zIndex: 11, pointerEvents: "none", overflow: "hidden" }} />
      <div data-classic-layout="online" data-testid="classic-online" style={{ position: "absolute", top: "calc(10px + env(safe-area-inset-top))", right: 10, zIndex: 15, padding: "5px 10px", borderRadius: 8, background: "rgba(20,20,20,0.75)", color: "#b9f6b0", fontSize: 13, fontWeight: 800, pointerEvents: "none" }}>
        {online} online
      </div>
      {damageFlash && (
        <div
          aria-hidden
          data-testid="classic-damage-flash"
          style={{
            position: "absolute",
            inset: 0,
            zIndex: 23,
            pointerEvents: "none",
            boxShadow: "inset 0 0 90px 28px rgba(220, 38, 38, 0.62)",
            background: "rgba(220, 38, 38, 0.14)",
          }}
        />
      )}
      {playerRespawnSec > 0 && (
        <div
          role="status"
          data-testid="classic-respawning"
          style={{
            position: "absolute",
            inset: 0,
            zIndex: 26,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            background: "rgba(20, 8, 8, 0.45)",
            pointerEvents: "none",
          }}
        >
          <div
            style={{
              padding: "14px 26px",
              borderRadius: 12,
              background: "rgba(24, 14, 12, 0.92)",
              border: "2px solid #f87171",
              color: "#fff6ea",
              fontSize: 20,
              fontWeight: 800,
              letterSpacing: 0.4,
            }}
          >
            Respawning… {playerRespawnSec}s
          </div>
        </div>
      )}
      {!doom && !paused && (
        <div
          data-classic-layout="hp" data-testid="classic-player-hp"
          aria-label={`Player health ${playerHp} out of ${MAX_HP}`}
          style={{
            position: "absolute",
            ...(showTouch
              ? {
                  left: "50%",
                  transform: "translateX(-50%)",
                  bottom: isLandscape
                    ? "calc(76px + env(safe-area-inset-bottom))"
                    : "calc(82px + env(safe-area-inset-bottom))",
                }
              : {
                  left: 16,
                  bottom: 124,
                }),
            zIndex: 14,
            pointerEvents: "none",
            display: "flex",
            alignItems: "center",
            gap: 8,
            padding: "5px 10px",
            borderRadius: 10,
            border: "1px solid rgba(255,255,255,0.35)",
            background: "rgba(24,18,12,0.84)",
            color: "#fff6ea",
            fontSize: 12,
            fontWeight: 800,
          }}
        >
          <span>main server</span>
          <div style={{ width: 72, height: 8, borderRadius: 999, background: "rgba(255,255,255,0.18)", overflow: "hidden" }}>
            <div
              style={{
                width: `${(playerHp / MAX_HP) * 100}%`,
                height: "100%",
                background: hpBarColor(playerHp, MAX_HP),
                transition: "width 100ms linear",
              }}
            />
          </div>
          <span style={{ minWidth: 26, textAlign: "right", color: hpBarColor(playerHp, MAX_HP) }}>{playerHp}</span>
        </div>
      )}
      <button
        type="button"
        data-classic-layout="doom-toggle" data-testid="classic-doom-toggle"
        aria-pressed={doom}
        onClick={() => {
          toggleDoomQueued.current = true;
        }}
        style={{
          ...hudBtn,
          position: "absolute",
          left: showTouch ? "calc(12px + env(safe-area-inset-left))" : 16,
          bottom: showTouch
            ? isLandscape
              ? "calc(194px + env(safe-area-inset-bottom))"
              : "calc(210px + env(safe-area-inset-bottom))"
            : 78,
          zIndex: 16,
          background: doom ? "#3f6f3ae6" : "rgba(24,18,12,0.88)",
        }}
      >
        {doom ? "Overview" : "Doom view"}
      </button>
      {near && !paused && playerRespawnSec === 0 && (
        <button
          type="button"
          data-classic-layout="talk-prompt" data-testid="classic-talk-prompt"
          onClick={() => live.current.onPick(near.id)}
          style={{
            ...hudBtn,
            position: "absolute",
            left: "50%",
            bottom: showTouch
              ? isLandscape
                ? "calc(120px + env(safe-area-inset-bottom))"
                : "calc(132px + env(safe-area-inset-bottom))"
              : doom
                ? 116
                : 86,
            transform: "translateX(-50%)",
            zIndex: 15,
            whiteSpace: "nowrap",
          }}
        >
          Talk to {near.name}{showTouch ? "" : " (E)"}
        </button>
      )}
      {showTouch && !paused && (
        <div
          style={{
            position: "absolute",
            left: 0,
            right: 0,
            bottom: isLandscape ? 60 : 68,
            height: 0,
            zIndex: 18,
            pointerEvents: "none",
          }}
        >
          <TouchJoystick onMove={(v) => { touch.current = v; }} size={isLandscape ? 104 : 112} />
        </div>
      )}
      {showTouch && near && !paused && playerRespawnSec === 0 && (
        <button
          type="button"
          data-classic-layout="talk" data-testid="classic-mobile-talk"
          onClick={() => live.current.onPick(near.id)}
          style={{
            ...hudBtn,
            position: "absolute",
            right: "calc(16px + env(safe-area-inset-right))",
            bottom: isLandscape
              ? "calc(154px + env(safe-area-inset-bottom))"
              : "calc(172px + env(safe-area-inset-bottom))",
            zIndex: 15,
            width: 58,
            height: 58,
            padding: 0,
            borderRadius: "50%",
          }}
        >
          Talk
        </button>
      )}
      {showTouch && !paused && (
        <button
          type="button"
          data-classic-layout="jump" data-testid="classic-jump"
          aria-label="Jump"
          onPointerDown={(e) => {
            e.preventDefault();
            jumpTouch.current = true;
          }}
          onContextMenu={(e) => e.preventDefault()}
          style={{
            ...hudBtn,
            position: "absolute",
            right: "calc(88px + env(safe-area-inset-right))",
            bottom: isLandscape
              ? "calc(82px + env(safe-area-inset-bottom))"
              : "calc(96px + env(safe-area-inset-bottom))",
            zIndex: 16,
            width: 56,
            height: 56,
            padding: 0,
            borderRadius: "50%",
            background: "#315d8de6",
            touchAction: "none",
            userSelect: "none",
          }}
        >
          Jump
        </button>
      )}
      {!paused && (
        <button
          type="button"
          data-classic-layout="fire" data-testid="classic-fire"
          aria-label="Fire"
          onPointerDown={(e) => {
            e.preventDefault();
            fireHeld.current = true;
          }}
          onPointerUp={() => {
            fireHeld.current = false;
          }}
          onPointerLeave={() => {
            fireHeld.current = false;
          }}
          onPointerCancel={() => {
            fireHeld.current = false;
          }}
          onContextMenu={(e) => e.preventDefault()}
          style={{
            ...hudBtn,
            position: "absolute",
            right: "calc(16px + env(safe-area-inset-right))",
            bottom: showTouch
              ? isLandscape
                ? "calc(82px + env(safe-area-inset-bottom))"
                : "calc(96px + env(safe-area-inset-bottom))"
              : 78,
            zIndex: 16,
            width: showTouch ? 64 : undefined,
            height: showTouch ? 64 : undefined,
            padding: showTouch ? 0 : "0 16px",
            borderRadius: showTouch ? "50%" : 10,
            background: "#8a3a1ee6",
            touchAction: "none",
            userSelect: "none",
          }}
        >
          Fire
        </button>
      )}
      {!paused && !showTouch && (
        <div
          aria-hidden
          data-testid="classic-fire-hint"
          style={{
            position: "absolute",
            right: 16,
            bottom: 122,
            zIndex: 13,
            pointerEvents: "none",
            padding: "2px 8px",
            borderRadius: 8,
            background: "rgba(24,18,12,0.75)",
            color: "#fff6ea",
            fontSize: 11,
            fontWeight: 700,
          }}
        >
          Jump: Space/A/LB · Fire: Click/Shift/Ctrl/RT/X · Pitch: {doom ? "↑↓/R/V/Drag" : "R/V/RStick"}
        </div>
      )}
      {doom && (
        <>
          <div
            aria-hidden
            style={{
              position: "absolute",
              left: "50%",
              top: "50%",
              width: 14,
              height: 14,
              transform: "translate(-50%, -50%)",
              pointerEvents: "none",
              zIndex: 9,
            }}
          >
            <span style={{ position: "absolute", left: 6, top: 0, width: 2, height: 14, background: "#fff", boxShadow: "0 0 2px #000" }} />
            <span style={{ position: "absolute", top: 6, left: 0, height: 2, width: 14, background: "#fff", boxShadow: "0 0 2px #000" }} />
          </div>
          <div
            ref={weapon}
            aria-hidden
            data-testid="doom-weapon"
            style={{
              position: "absolute",
              left: "50%",
              bottom: isPhone ? "calc(100px + env(safe-area-inset-bottom))" : 96,
              transform: "translateX(-50%)",
              width: "min(34vw, 220px)",
              pointerEvents: "none",
              zIndex: 9,
            }}
          >
            <svg viewBox="0 0 200 170" width="100%" style={{ display: "block", imageRendering: "pixelated", shapeRendering: "crispEdges" }}>
              <rect x="86" y="8" width="28" height="70" fill="#3a3f42" stroke="#111" strokeWidth="3" />
              <rect x="92" y="0" width="16" height="12" fill="#1c1f21" />
              <rect x="94" y="20" width="5" height="46" fill="#6b7378" />
              <rect x="70" y="70" width="60" height="46" fill="#4b5155" stroke="#111" strokeWidth="3" />
              <rect x="78" y="80" width="44" height="8" fill="#2a2e30" />
              <rect x="84" y="112" width="32" height="58" fill="#5a4636" stroke="#111" strokeWidth="3" />
              <rect x="40" y="118" width="40" height="52" fill="#3d6b3a" stroke="#111" strokeWidth="3" />
              <rect x="120" y="118" width="40" height="52" fill="#3d6b3a" stroke="#111" strokeWidth="3" />
              <rect x="46" y="126" width="10" height="40" fill="#5a8f52" />
              <rect x="144" y="126" width="10" height="40" fill="#5a8f52" />
            </svg>
            <svg
              ref={doomFlash}
              data-testid="doom-muzzle-flash"
              viewBox="0 0 100 100"
              aria-hidden
              style={{
                position: "absolute",
                left: "50%",
                top: "-16%",
                width: "46%",
                transform: "translate(-50%, -50%)",
                opacity: 0,
                pointerEvents: "none",
                shapeRendering: "crispEdges",
              }}
            >
              <polygon points="50,0 58,34 92,18 68,46 100,50 68,56 90,84 57,66 50,100 43,66 10,84 32,56 0,50 32,46 8,18 42,34" fill="#ffd23a" stroke="#ff7a1a" strokeWidth="3" />
              <polygon points="50,22 55,42 74,36 60,50 74,64 55,58 50,78 45,58 26,64 40,50 26,36 45,42" fill="#fffbe0" />
            </svg>
          </div>
          <div
            aria-hidden
            data-classic-layout="doom-status" data-testid="doom-status"
            style={{
              position: "absolute",
              left: "50%",
              bottom: isPhone ? "calc(78px + env(safe-area-inset-bottom))" : 74,
              transform: "translateX(-50%)",
              zIndex: 9,
              pointerEvents: "none",
              display: "flex",
              gap: 14,
              padding: "3px 12px",
              background: "#2b2f33e6",
              border: "2px solid #8a8f94",
              color: "#d8d8d8",
              fontFamily: "monospace",
              fontSize: 12,
              fontWeight: 700,
              letterSpacing: 1,
              whiteSpace: "nowrap",
            }}
          >
            <span style={{ color: hpBarColor(playerHp, MAX_HP) }}>HEALTH {playerHp}</span>
            <span>NEAREST {statusNear ? `${statusNear.name.toUpperCase()} ${statusNear.d.toFixed(0)}m` : "--"}</span>
          </div>
        </>
      )}
      <svg
        ref={overlay}
        data-testid="fight-overlay"
        data-active="0"
        data-knock="0"
        style={{ position: "absolute", inset: 0, zIndex: 24, width: "100%", height: "100%", pointerEvents: "none", overflow: "visible" }}
      />
      <div
        ref={comic}
        data-testid="fight-bang"
        style={{
          display: "none",
          position: "absolute",
          zIndex: 25,
          pointerEvents: "none",
          transform: "translate(-50%, -80%)",
          font: "900 64px system-ui, sans-serif",
          color: "#ffe14a",
          textShadow: "0 3px 0 #1a1208, -2px 0 #1a1208, 2px 0 #1a1208",
        }}
      >
        !
      </div>
    </>
  );
}
