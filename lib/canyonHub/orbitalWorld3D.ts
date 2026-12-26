import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { BASES, BASE_FLOOR_Y, BASE_ROOF_Y, GROUND_CAVE, RIDGE_PATH, terrainHeight, baseWorld } from "./terrain";
import type { Station } from "./stations";
import { GHOST_SPAWN } from "./ghostVehicle";
import { PICKUP_PADS } from "./weapons";
import type { MeshCollider } from "./meshCollider";
import { buildOrbitalStationExtras } from "./orbitalStationExtras";

export type OrbitalMaterialSet = {
  deckMap: THREE.CanvasTexture;
  deckBump: THREE.CanvasTexture;
  deckRough: THREE.CanvasTexture;
  hullMap: THREE.CanvasTexture;
  hullBump: THREE.CanvasTexture;
  metalMap: THREE.CanvasTexture;
  metalBump: THREE.CanvasTexture;
  serverMap: THREE.CanvasTexture;
  dockPadMap: THREE.CanvasTexture;
  textures: THREE.Texture[];
};

function makeCanvas(width: number, height: number): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D | null } {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext?.("2d") ?? null;
  return { canvas, ctx };
}

function finalizeTexture(
  canvas: HTMLCanvasElement,
  repeatX: number,
  repeatY: number,
  isColor: boolean,
  anisotropy: number,
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  if (isColor) tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = anisotropy;
  return tex;
}

/**
 * Generates bright, high-readability procedural canvas textures for the Orbital Station theme.
 * Safely degrades to plain canvases in headless unit tests where 2D canvas context may be null.
 */
export function createOrbitalTextures(renderer: THREE.WebGLRenderer): OrbitalMaterialSet {
  const maxAniso = typeof window !== "undefined" ? Math.min(renderer.capabilities.getMaxAnisotropy(), window.innerWidth < 500 ? 4 : 8) : 4;
  const textures: THREE.Texture[] = [];

  // 1. Bright brushed titanium / light-slate metallic promenade deck plating (#9eb0c4 / #b8c7d8)
  const deckColor = makeCanvas(512, 512);
  const deckBump = makeCanvas(512, 512);
  const deckRough = makeCanvas(512, 512);
  if (deckColor.ctx && deckBump.ctx && deckRough.ctx) {
    const dc = deckColor.ctx;
    const db = deckBump.ctx;
    const dr = deckRough.ctx;

    dc.fillStyle = "#687b92";
    dc.fillRect(0, 0, 512, 512);
    db.fillStyle = "#8c8c8c";
    db.fillRect(0, 0, 512, 512);
    dr.fillStyle = "#686868";
    dr.fillRect(0, 0, 512, 512);

    // Subtle alternating plate shades for crisp spatial readability
    const tiles = [
      { x: 0, y: 0, w: 256, h: 256, c: "#6b7e96", r: "#666666" },
      { x: 256, y: 0, w: 256, h: 256, c: "#5d7087", r: "#747474" },
      { x: 0, y: 256, w: 256, h: 256, c: "#63778e", r: "#707070" },
      { x: 256, y: 256, w: 256, h: 256, c: "#7488a0", r: "#606060" },
    ];
    for (const t of tiles) {
      dc.fillStyle = t.c;
      dc.fillRect(t.x + 3, t.y + 3, t.w - 6, t.h - 6);
      dr.fillStyle = t.r;
      dr.fillRect(t.x + 3, t.y + 3, t.w - 6, t.h - 6);

      // Subtle bevel edge highlight
      dc.strokeStyle = "rgba(210, 228, 248, 0.34)";
      dc.lineWidth = 2;
      dc.strokeRect(t.x + 5, t.y + 5, t.w - 10, t.h - 10);

      // Inner sub-panel joint
      dc.strokeStyle = "rgba(71, 85, 105, 0.32)";
      dc.lineWidth = 2;
      dc.strokeRect(t.x + 28, t.y + 28, t.w - 56, t.h - 56);
      db.strokeStyle = "#525252";
      db.lineWidth = 3;
      db.strokeRect(t.x + 28, t.y + 28, t.w - 56, t.h - 56);

      // Corner fastener rivets
      dc.fillStyle = "#52657a";
      db.fillStyle = "#404040";
      for (const [rx, ry] of [
        [t.x + 14, t.y + 14],
        [t.x + t.w - 14, t.y + 14],
        [t.x + 14, t.y + t.h - 14],
        [t.x + t.w - 14, t.y + t.h - 14],
      ]) {
        dc.beginPath(); dc.arc(rx, ry, 3, 0, Math.PI * 2); dc.fill();
        db.beginPath(); db.arc(rx, ry, 3, 0, Math.PI * 2); db.fill();
      }
    }

    // Crisp brushed titanium grain
    for (let y = 0; y < 512; y += 3) {
      const a = 0.025 + ((y * 37) % 13) * 0.004;
      dc.fillStyle = y % 6 === 0 ? `rgba(255,255,255,${a})` : `rgba(30,41,59,${a * 0.7})`;
      dc.fillRect(0, y, 512, 1);
    }

    // Deep primary seams
    dc.strokeStyle = "#38485c";
    dc.lineWidth = 5;
    dc.strokeRect(0, 0, 512, 512);
    dc.beginPath();
    dc.moveTo(256, 0); dc.lineTo(256, 512);
    dc.moveTo(0, 256); dc.lineTo(512, 256);
    dc.stroke();

    db.strokeStyle = "#2b2b2b";
    db.lineWidth = 6;
    db.strokeRect(0, 0, 512, 512);
    db.beginPath();
    db.moveTo(256, 0); db.lineTo(256, 512);
    db.moveTo(0, 256); db.lineTo(512, 256);
    db.stroke();

    // Subtle micro cyan deck accent dash in panel corner
    dc.fillStyle = "rgba(56, 189, 248, 0.55)";
    dc.fillRect(20, 240, 24, 4);
    dc.fillRect(276, 496, 24, 4);
  }
  const deckMap = finalizeTexture(deckColor.canvas, 28, 22, true, maxAniso);
  const deckBumpTex = finalizeTexture(deckBump.canvas, 28, 22, false, maxAniso);
  const deckRoughTex = finalizeTexture(deckRough.canvas, 28, 22, false, maxAniso);
  textures.push(deckMap, deckBumpTex, deckRoughTex);

  // 2. Bright white/light-silver armored orbital hull plating
  const hullColor = makeCanvas(256, 256);
  const hullBump = makeCanvas(256, 256);
  if (hullColor.ctx && hullBump.ctx) {
    const hc = hullColor.ctx;
    const hb = hullBump.ctx;
    hc.fillStyle = "#dce5ef";
    hc.fillRect(0, 0, 256, 256);
    hb.fillStyle = "#909090";
    hb.fillRect(0, 0, 256, 256);

    hc.fillStyle = "#cedae8";
    hc.fillRect(0, 128, 256, 64);

    hc.strokeStyle = "#7a8da3";
    hc.lineWidth = 3;
    hc.strokeRect(2, 2, 252, 252);
    hc.beginPath();
    hc.moveTo(0, 128); hc.lineTo(256, 128);
    hc.moveTo(128, 0); hc.lineTo(128, 128);
    hc.stroke();

    hb.strokeStyle = "#404040";
    hb.lineWidth = 4;
    hb.strokeRect(2, 2, 252, 252);
    hb.beginPath();
    hb.moveTo(0, 128); hb.lineTo(256, 128);
    hb.moveTo(128, 0); hb.lineTo(128, 128);
    hb.stroke();

    // Subtle light panel bevel
    hc.strokeStyle = "rgba(255,255,255,0.65)";
    hc.lineWidth = 2;
    hc.strokeRect(6, 6, 116, 116);
    hc.strokeRect(134, 6, 116, 116);
    hc.strokeRect(6, 198, 244, 52);

    // Subtle horizontal louver accents
    hc.fillStyle = "#8aa0b8";
    for (let x = 24; x < 232; x += 16) {
      hc.fillRect(x, 152, 8, 16);
    }
  }
  const hullMap = finalizeTexture(hullColor.canvas, 2, 1.5, true, maxAniso);
  const hullBumpTex = finalizeTexture(hullBump.canvas, 2, 1.5, false, maxAniso);
  textures.push(hullMap, hullBumpTex);

  // 3. Sleek slate anodized structural trim
  const metalColor = makeCanvas(256, 256);
  const metalBump = makeCanvas(256, 256);
  if (metalColor.ctx && metalBump.ctx) {
    const mc = metalColor.ctx;
    const mb = metalBump.ctx;
    mc.fillStyle = "#52647a";
    mc.fillRect(0, 0, 256, 256);
    mb.fillStyle = "#808080";
    mb.fillRect(0, 0, 256, 256);
    for (let y = 0; y < 256; y += 4) {
      mc.fillStyle = y % 8 === 0 ? "rgba(255,255,255,0.06)" : "rgba(15,23,42,0.08)";
      mc.fillRect(0, y, 256, 2);
    }
    mc.strokeStyle = "#334155";
    mc.lineWidth = 4;
    mc.strokeRect(4, 4, 248, 248);
    mb.strokeStyle = "#484848";
    mb.lineWidth = 4;
    mb.strokeRect(4, 4, 248, 248);
  }
  const metalMap = finalizeTexture(metalColor.canvas, 1, 1, true, maxAniso);
  const metalBumpTex = finalizeTexture(metalBump.canvas, 1, 1, false, maxAniso);
  textures.push(metalMap, metalBumpTex);

  // 4. Server rack LED matrix texture for Maintenance Bay / Server Core
  const serverCanvas = makeCanvas(256, 512);
  if (serverCanvas.ctx) {
    const sc = serverCanvas.ctx;
    sc.fillStyle = "#223044";
    sc.fillRect(0, 0, 256, 512);
    sc.strokeStyle = "#4f647d";
    sc.lineWidth = 6;
    sc.strokeRect(4, 4, 248, 504);

    for (let row = 0; row < 12; row++) {
      const y = 20 + row * 40;
      sc.fillStyle = "#172334";
      sc.fillRect(18, y, 220, 30);
      sc.strokeStyle = "#3b4f68";
      sc.lineWidth = 2;
      sc.strokeRect(18, y, 220, 30);

      // Glowing vertical data slats
      for (let col = 0; col < 10; col++) {
        const active = (row * 7 + col * 3) % 5 !== 0;
        const isAmber = (row + col) % 11 === 0;
        sc.fillStyle = active ? (isAmber ? "#fbbf24" : col % 3 === 0 ? "#67e8f9" : "#38bdf8") : "#2c3f55";
        sc.fillRect(28 + col * 19, y + 7, 10, 16);
      }
      // Status dot
      sc.fillStyle = row % 4 === 0 ? "#34d399" : "#22d3ee";
      sc.beginPath();
      sc.arc(224, y + 15, 4, 0, Math.PI * 2);
      sc.fill();
    }
  }
  const serverMap = finalizeTexture(serverCanvas.canvas, 1, 1, true, maxAniso);
  textures.push(serverMap);

  // 5. Circular central landing / docking pad decal
  const padCanvas = makeCanvas(512, 512);
  if (padCanvas.ctx) {
    const pc = padCanvas.ctx;
    pc.clearRect(0, 0, 512, 512);
    const cx = 256;
    const cy = 256;

    // Bright titanium pad disc
    const bg = pc.createRadialGradient(cx, cy, 20, cx, cy, 248);
    bg.addColorStop(0, "#cfdbe8");
    bg.addColorStop(0.72, "#a7b9cd");
    bg.addColorStop(1, "#6d8299");
    pc.fillStyle = bg;
    pc.beginPath();
    pc.arc(cx, cy, 246, 0, Math.PI * 2);
    pc.fill();

    // Outer luminous cyan ring
    pc.strokeStyle = "#38bdf8";
    pc.lineWidth = 10;
    pc.beginPath();
    pc.arc(cx, cy, 232, 0, Math.PI * 2);
    pc.stroke();

    // Segmented amber caution ring
    pc.strokeStyle = "#f59e0b";
    pc.lineWidth = 8;
    for (let i = 0; i < 8; i++) {
      const a0 = (i / 8) * Math.PI * 2 + 0.09;
      const a1 = ((i + 1) / 8) * Math.PI * 2 - 0.09;
      pc.beginPath();
      pc.arc(cx, cy, 198, a0, a1);
      pc.stroke();
    }

    // Inner bright steel ring
    pc.strokeStyle = "#e2ecf6";
    pc.lineWidth = 5;
    pc.beginPath();
    pc.arc(cx, cy, 134, 0, Math.PI * 2);
    pc.stroke();

    // Crosshairs
    pc.strokeStyle = "rgba(56, 189, 248, 0.85)";
    pc.lineWidth = 6;
    pc.beginPath();
    pc.moveTo(cx - 170, cy); pc.lineTo(cx - 65, cy);
    pc.moveTo(cx + 65, cy); pc.lineTo(cx + 170, cy);
    pc.moveTo(cx, cy - 170); pc.lineTo(cx, cy - 65);
    pc.moveTo(cx, cy + 65); pc.lineTo(cx, cy + 170);
    pc.stroke();

    // Center diamond
    pc.strokeStyle = "#f8fafc";
    pc.lineWidth = 4;
    pc.beginPath();
    pc.moveTo(cx, cy - 36);
    pc.lineTo(cx + 36, cy);
    pc.lineTo(cx, cy + 36);
    pc.lineTo(cx - 36, cy);
    pc.closePath();
    pc.stroke();

    pc.fillStyle = "#0f172a";
    pc.font = "bold 22px system-ui, sans-serif";
    pc.textAlign = "center";
    pc.textBaseline = "middle";
    pc.fillText("DOCK 01", cx, cy + 92);
    pc.fillStyle = "#0369a1";
    pc.font = "bold 16px system-ui, sans-serif";
    pc.fillText("ORBITAL PROMENADE", cx, cy - 92);
  }
  const dockPadMap = finalizeTexture(padCanvas.canvas, 1, 1, true, maxAniso);
  dockPadMap.wrapS = dockPadMap.wrapT = THREE.ClampToEdgeWrapping;
  textures.push(dockPadMap);

  return {
    deckMap,
    deckBump: deckBumpTex,
    deckRough: deckRoughTex,
    hullMap,
    hullBump: hullBumpTex,
    metalMap,
    metalBump: metalBumpTex,
    serverMap,
    dockPadMap,
    textures,
  };
}

export type OrbitalPerimeterHandle = {
  group: THREE.Group;
  colliderMeshes: THREE.Mesh[];
  worldObstacles: { x: number; z: number; r: number }[];
  update(time: number): void;
  dispose(): void;
};

/**
 * Builds the Orbital Station promenade markings, docking pad, curved ribbed bulkheads with
 * panoramic observation windows, overhead atrium arches, hydroponic light pylons, and
 * Maintenance Bay / Server Core structures while keeping all terrain/collision bounds intact.
 */
export function buildOrbitalPerimeterAndPromenade(
  scene: THREE.Scene,
  stations: Station[],
  orbitalTex: OrbitalMaterialSet,
): OrbitalPerimeterHandle {
  const group = new THREE.Group();
  group.name = "orbital-station-perimeter";
  const colliderMeshes: THREE.Mesh[] = [];
  const worldObstacles: { x: number; z: number; r: number }[] = [];
  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();
  const lights: THREE.PointLight[] = [];
  const pulseMaterials: { mat: THREE.MeshStandardMaterial; base: number; speed: number; phase: number }[] = [];

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => { geometries.add(g); return g; };
  const trackMat = <T extends THREE.Material>(m: T): T => { materials.add(m); return m; };

  const addMesh = (
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    x: number,
    y: number,
    z: number,
    opts?: { rx?: number; ry?: number; rz?: number; cast?: boolean; receive?: boolean; collide?: boolean; name?: string },
  ) => {
    const m = new THREE.Mesh(trackGeo(geo), mat);
    m.position.set(x, y, z);
    if (opts?.rx || opts?.ry || opts?.rz) m.rotation.set(opts.rx ?? 0, opts.ry ?? 0, opts.rz ?? 0);
    m.castShadow = opts?.cast ?? true;
    m.receiveShadow = opts?.receive ?? true;
    if (opts?.name) m.name = opts.name;
    group.add(m);
    if (opts?.collide) colliderMeshes.push(m);
    return m;
  };

  // Shared bright readable materials
  const ribWhiteMat = trackMat(new THREE.MeshStandardMaterial({
    color: "#d4dee9",
    map: orbitalTex.hullMap,
    bumpMap: orbitalTex.hullBump,
    bumpScale: 0.03,
    metalness: 0.42,
    roughness: 0.36,
  }));
  const ribSlateMat = trackMat(new THREE.MeshStandardMaterial({
    color: "#475569",
    map: orbitalTex.metalMap,
    bumpMap: orbitalTex.metalBump,
    bumpScale: 0.03,
    metalness: 0.68,
    roughness: 0.38,
  }));
  const windowGlassMat = trackMat(new THREE.MeshStandardMaterial({
    color: "#7dd3fc",
    metalness: 0.25,
    roughness: 0.08,
    transparent: true,
    opacity: 0.14,
    depthWrite: false,
    side: THREE.DoubleSide,
  }));
  const cyanStripMat = trackMat(new THREE.MeshStandardMaterial({
    color: "#67e8f9",
    emissive: "#22d3ee",
    emissiveIntensity: 1.45,
    roughness: 0.25,
    metalness: 0.2,
  }));
  const amberStripMat = trackMat(new THREE.MeshStandardMaterial({
    color: "#fcd34d",
    emissive: "#f59e0b",
    emissiveIntensity: 1.2,
    roughness: 0.28,
    metalness: 0.2,
  }));
  const mintGlowMat = trackMat(new THREE.MeshStandardMaterial({
    color: "#a7f3d0",
    emissive: "#2dd4bf",
    emissiveIntensity: 1.3,
    roughness: 0.25,
    metalness: 0.15,
  }));
  const serverRackMat = trackMat(new THREE.MeshStandardMaterial({
    color: "#dbeafe",
    map: orbitalTex.serverMap,
    emissive: "#38bdf8",
    emissiveMap: orbitalTex.serverMap,
    emissiveIntensity: 0.9,
    metalness: 0.4,
    roughness: 0.4,
  }));
  pulseMaterials.push(
    { mat: cyanStripMat, base: 1.35, speed: 1.7, phase: 0 },
    { mat: mintGlowMat, base: 1.25, speed: 1.2, phase: 1.1 },
  );

  // 1. Central circular landing / docking pad at (0, 0) following terrain slightly raised
  {
    const padRadius = 7.6;
    const padGeo = new THREE.CircleGeometry(padRadius, 48);
    padGeo.rotateX(-Math.PI / 2);
    const padPos = padGeo.attributes.position;
    for (let i = 0; i < padPos.count; i++) {
      const px = padPos.getX(i);
      const pz = padPos.getZ(i);
      padPos.setY(i, terrainHeight(px, pz) + 0.045);
    }
    padGeo.computeVertexNormals();
    const padMat = trackMat(new THREE.MeshStandardMaterial({
      map: orbitalTex.dockPadMap,
      transparent: true,
      roughness: 0.42,
      metalness: 0.36,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    }));
    addMesh(padGeo, padMat, 0, 0, 0, { cast: false, receive: true, name: "orbital-docking-pad" });

    // Subtle segmented glowing rim around docking pad
    const rimGeo = new THREE.TorusGeometry(padRadius + 0.14, 0.08, 8, 48);
    rimGeo.rotateX(Math.PI / 2);
    addMesh(rimGeo, cyanStripMat, 0, terrainHeight(0, 0) + 0.07, 0, { cast: false, receive: false });
  }

  // 2. Glowing cyan/amber walkway lane strips connecting Port Command, central plaza, and Starboard Lab
  const addLaneStrip = (pts: [number, number][], width: number, stripMat: THREE.Material, yLift = 0.04) => {
    const curve = new THREE.CatmullRomCurve3(pts.map(([x, z]) => new THREE.Vector3(x, terrainHeight(x, z) + yLift, z)));
    const segs = 36;
    const verts: number[] = [];
    const idx: number[] = [];
    for (let i = 0; i <= segs; i++) {
      const t = i / segs;
      const p = curve.getPoint(t);
      const tan = curve.getTangent(t);
      const nx = -tan.z;
      const nz = tan.x;
      const len = Math.hypot(nx, nz) || 1;
      const ux = (nx / len) * (width / 2);
      const uz = (nz / len) * (width / 2);
      verts.push(
        p.x - ux, terrainHeight(p.x - ux, p.z - uz) + yLift, p.z - uz,
        p.x + ux, terrainHeight(p.x + ux, p.z + uz) + yLift, p.z + uz,
      );
      if (i < segs) {
        const a = i * 2;
        idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(verts, 3));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    addMesh(geo, stripMat, 0, 0, 0, { cast: false, receive: true });
  };

  const walkwayDeckMat = trackMat(new THREE.MeshStandardMaterial({
    color: "#6b7f96",
    metalness: 0.45,
    roughness: 0.36,
    polygonOffset: true,
    polygonOffsetFactor: -1,
  }));
  const portDoor = baseWorld(BASES[0], 0, 10.2);
  const stbdDoor = baseWorld(BASES[1], 0, 10.2);
  // Central promenade connecting both modules
  addLaneStrip([[portDoor.x, portDoor.z], [-18, 12], [-8, 4], [0, 0], [8, -4], [18, -12], [stbdDoor.x, stbdDoor.z]], 3.1, walkwayDeckMat, 0.032);
  addLaneStrip([[portDoor.x, portDoor.z + 1.45], [-18, 13.45], [-8, 5.45], [-6.8, 4.4]], 0.22, cyanStripMat, 0.052);
  addLaneStrip([[portDoor.x, portDoor.z - 1.45], [-18, 10.55], [-8, 2.55], [-6.8, 1.5]], 0.22, amberStripMat, 0.052);
  addLaneStrip([[stbdDoor.x, stbdDoor.z + 1.45], [18, -10.55], [8, -2.55], [6.8, -1.5]], 0.22, amberStripMat, 0.052);
  addLaneStrip([[stbdDoor.x, stbdDoor.z - 1.45], [18, -13.45], [8, -5.45], [6.8, -4.4]], 0.22, cyanStripMat, 0.052);

  // North-south observation axis guide strips
  addLaneStrip([[0, -7.8], [0, -24], [0, -49]], 0.26, cyanStripMat, 0.05);
  addLaneStrip([[0, 7.8], [0, 24], [0, 49]], 0.26, cyanStripMat, 0.05);

  // 3. Curved ribbed orbital station bulkheads & panoramic observation windows around perimeter
  const xEdge = 67.5;
  const zEdge = 53.5;
  const kneeH = 2.6;
  const ribH = 21.5;

  // Wide outer station hull apron just below deck level so windows look out over station structure + space
  const apronMat = trackMat(new THREE.MeshStandardMaterial({
    color: "#64748b",
    map: orbitalTex.metalMap,
    metalness: 0.6,
    roughness: 0.45,
  }));
  const addApron = (w: number, d: number, x: number, z: number) => {
    addMesh(new THREE.BoxGeometry(w, 0.9, d), apronMat, x, -1.45, z, { cast: false, receive: true });
  };
  addApron(xEdge * 2 + 24, 10, 0, -zEdge - 5.2);
  addApron(xEdge * 2 + 24, 10, 0, zEdge + 5.2);
  addApron(10, zEdge * 2 + 8, -xEdge - 5.2, 0);
  addApron(10, zEdge * 2 + 8, xEdge + 5.2, 0);

  const buildCurvedRib = (x: number, z: number, rotY: number) => {
    const ribGroup = new THREE.Group();
    ribGroup.position.set(x, 0, z);
    ribGroup.rotation.y = rotY;
    // Lower vertical bulkhead pilaster
    const basePost = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.15, 6.2, 1.35)), ribSlateMat);
    basePost.position.set(0, 3.0, 0);
    basePost.castShadow = true;
    basePost.receiveShadow = true;
    ribGroup.add(basePost);
    // Mid inward-slanted silver-white arch segment
    const midArch = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.0, 9.6, 1.2)), ribWhiteMat);
    midArch.position.set(0, 10.1, 1.55);
    midArch.rotation.x = 0.31;
    midArch.castShadow = true;
    midArch.receiveShadow = true;
    ribGroup.add(midArch);
    // Upper curving arch rib segment
    const topArch = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.92, 8.2, 1.1)), ribWhiteMat);
    topArch.position.set(0, 17.8, 5.25);
    topArch.rotation.x = 0.68;
    topArch.castShadow = false;
    topArch.receiveShadow = true;
    ribGroup.add(topArch);
    // Glowing cyan accent strip along the inner face of the rib
    const accent = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.16, 8.6, 0.14)), cyanStripMat);
    accent.position.set(0, 10.1, 2.18);
    accent.rotation.x = 0.31;
    ribGroup.add(accent);
    group.add(ribGroup);
  };

  // North & South panoramic bulkhead walls (facing inward toward Z=0)
  for (const sideZ of [-1, 1]) {
    const wz = sideZ * zEdge;
    const rotY = sideZ === -1 ? 0 : Math.PI;
    // Lower armored bulkhead dado wall
    addMesh(new THREE.BoxGeometry(xEdge * 2 + 2, kneeH + 0.8, 1.1), ribWhiteMat, 0, (kneeH - 0.8) / 2, wz, { collide: true });
    addMesh(new THREE.BoxGeometry(xEdge * 2 + 2.2, 0.38, 1.38), ribSlateMat, 0, kneeH + 0.12, wz, { cast: false });
    addMesh(new THREE.BoxGeometry(xEdge * 2 + 0.4, 0.16, 0.18), cyanStripMat, 0, 0.65, wz - sideZ * 0.62, { cast: false, receive: false });
    // Upper structural header ring following curved rib top
    addMesh(new THREE.BoxGeometry(xEdge * 2 - 4, 0.95, 1.35), ribSlateMat, 0, 20.6, wz - sideZ * 7.8, { cast: false });
    addMesh(new THREE.BoxGeometry(xEdge * 2 - 4, 0.18, 0.24), cyanStripMat, 0, 20.1, wz - sideZ * 8.15, { cast: false, receive: false });
    // Panoramic tinted glass observation panes
    const paneH = 19.6;
    addMesh(new THREE.PlaneGeometry(xEdge * 2, paneH), windowGlassMat, 0, kneeH + paneH / 2 - 0.5, wz - sideZ * 1.1, {
      rx: sideZ === -1 ? 0.16 : -0.16,
      cast: false,
      receive: false,
    });
    // Vertical curved ribs spaced nicely to frame the luminous planet & starfield
    for (let x = -60; x <= 60; x += 15) {
      buildCurvedRib(x, wz, rotY);
    }
    // High horizontal window mullion for crisp scale
    addMesh(new THREE.BoxGeometry(xEdge * 2, 0.28, 0.42), ribSlateMat, 0, 12.2, wz - sideZ * 2.1, { cast: false });
  }

  // West & East panoramic bulkhead walls (leaving clean openings at GROUND_CAVE & RIDGE_PATH)
  for (const sideX of [-1, 1]) {
    const wx = sideX * xEdge;
    const rotY = sideX === -1 ? Math.PI / 2 : -Math.PI / 2;
    const gapZ = sideX === -1 ? GROUND_CAVE.centerZ : RIDGE_PATH.centerZ;
    const gapHalf = sideX === -1 ? GROUND_CAVE.halfWidth + 0.6 : RIDGE_PATH.halfWidth + 1.0;
    const segMin = -zEdge;
    const segMax = zEdge;
    const spans: [number, number][] = [
      [segMin, gapZ - gapHalf],
      [gapZ + gapHalf, segMax],
    ].filter(([a, b]) => b - a > 0.5) as [number, number][];
    for (const [z0, z1] of spans) {
      const len = z1 - z0;
      const cz = (z0 + z1) / 2;
      addMesh(new THREE.BoxGeometry(1.1, kneeH + 0.8, len), ribWhiteMat, wx, (kneeH - 0.8) / 2, cz, { collide: true });
      addMesh(new THREE.BoxGeometry(1.38, 0.38, len), ribSlateMat, wx, kneeH + 0.12, cz, { cast: false });
      addMesh(new THREE.BoxGeometry(0.18, 0.16, Math.max(0.5, len - 0.4)), cyanStripMat, wx - sideX * 0.62, 0.65, cz, { cast: false, receive: false });
    }
    addMesh(new THREE.BoxGeometry(1.35, 0.95, zEdge * 2 - 4), ribSlateMat, wx - sideX * 7.8, 20.6, 0, { cast: false });
    addMesh(new THREE.BoxGeometry(0.24, 0.18, zEdge * 2 - 4), cyanStripMat, wx - sideX * 8.15, 20.1, 0, { cast: false, receive: false });
    // Panoramic window panes
    const paneH = 19.6;
    addMesh(new THREE.PlaneGeometry(zEdge * 2, paneH), windowGlassMat, wx - sideX * 1.1, kneeH + paneH / 2 - 0.5, 0, {
      ry: Math.PI / 2,
      rx: sideX === -1 ? -0.16 : 0.16,
      cast: false,
      receive: false,
    });
    // Vertical curved ribs
    for (let z = -48; z <= 48; z += 16) {
      if (Math.abs(z - gapZ) < gapHalf + 1.5) continue;
      buildCurvedRib(wx, z, rotY);
    }
    addMesh(new THREE.BoxGeometry(0.42, 0.28, zEdge * 2), ribSlateMat, wx - sideX * 2.1, 12.2, 0, { cast: false });
  }

  // Corner structural bulkhead pylons tying walls seamlessly together
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      addMesh(new THREE.BoxGeometry(3.2, ribH, 3.2), ribSlateMat, sx * (xEdge - 0.4), ribH / 2 - 0.4, sz * (zEdge - 0.4), { collide: true, cast: false });
      addMesh(new THREE.BoxGeometry(0.22, 16, 0.22), cyanStripMat, sx * (xEdge - 2.05), 10, sz * (zEdge - 2.05), { cast: false, receive: false });
    }
  }

  // Subtle high overhead station atrium truss arches (wide-open skylight so the planet/stars shine through!)
  for (const ax of [-28, 0, 28]) {
    const spanZ = (zEdge - 7.8) * 2;
    const archBeam = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.1, 1.0, spanZ)), ribSlateMat);
    archBeam.position.set(ax, 23.8, 0);
    group.add(archBeam);
    const archGlow = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.24, 0.14, spanZ - 2)), cyanStripMat);
    archGlow.position.set(ax, 23.22, 0);
    group.add(archGlow);
  }
  for (const az of [-22, 22]) {
    const spanX = (xEdge - 7.8) * 2;
    const crossBeam = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(spanX, 0.72, 0.85)), ribWhiteMat);
    crossBeam.position.set(0, 24.1, az);
    group.add(crossBeam);
  }

  // 4. Maintenance Bay / Server Core at GROUND_CAVE (-57.7, -43)
  {
    const g = GROUND_CAVE;
    const cz = g.centerZ;
    const baseY = terrainHeight(g.mouthX, cz);
    const bayBackMat = trackMat(new THREE.MeshStandardMaterial({ color: "#1d3557", roughness: 0.55, metalness: 0.4, side: THREE.DoubleSide }));
    // Illuminated metallic recess frame (exact same position as canyon cave mouth)
    const backWall = addMesh(new THREE.BoxGeometry(0.4, 4.2, 4.6), bayBackMat, -57.95, baseY + 2.0, cz, { cast: false, name: "orbital-maintenance-bay-back" });
    backWall.receiveShadow = true;
    // Left & right server rack bays flanking the recess
    for (const side of [-1, 1]) {
      const rz = cz + side * 2.55;
      const post = addMesh(new THREE.BoxGeometry(1.4, 4.2, 1.35), serverRackMat, -57.15, terrainHeight(-57.15, rz) + 2.0, rz, { collide: true });
      post.name = "orbital-server-rack";
      addMesh(new THREE.BoxGeometry(0.18, 3.8, 0.14), cyanStripMat, -56.42, baseY + 2.0, rz - side * 0.4, { cast: false, receive: false });
    }
    // Bright overhead lintel archway
    addMesh(new THREE.BoxGeometry(1.8, 0.65, 6.4), ribWhiteMat, -57.15, baseY + 4.15, cz, { collide: true });
    addMesh(new THREE.BoxGeometry(0.32, 0.18, 5.2), cyanStripMat, -56.3, baseY + 3.82, cz, { cast: false, receive: false });
    const bayLight = new THREE.PointLight(0x7dd3fc, 8.5, 16, 1.3);
    bayLight.position.set(-55.2, baseY + 3.2, cz);
    group.add(bayLight);
    lights.push(bayLight);
  }

  // 5. Upper Maintenance Bay / Server Core module at (61, 32) matching RIDGE_PATH (mouthX=56.6, z=37, y=3.72)
  {
    const r = RIDGE_PATH;
    const modX = 61.0;
    const modZ = r.centerZ;
    const floorY = r.caveY;
    const ceilY = floorY + 3.9;
    const halfD = 4.6;
    const halfW = 4.4;
    // Foundation skirt extending down to deck
    addMesh(new THREE.BoxGeometry(halfW * 2, floorY + 0.5, halfD * 2), ribSlateMat, modX, (floorY - 0.5) / 2, modZ, { collide: true });
    // Side walls (flanking the tunnel opening)
    for (const side of [-1, 1]) {
      addMesh(new THREE.BoxGeometry(halfW * 2, ceilY - floorY, 0.8), ribWhiteMat, modX, (floorY + ceilY) / 2, modZ + side * (halfD - 0.4), { collide: true });
      // Interior glowing server racks lining the side walls
      addMesh(new THREE.BoxGeometry(5.6, 2.8, 0.55), serverRackMat, modX + 0.2, floorY + 1.45, modZ + side * (halfD - 1.15), { cast: false });
    }
    // Back server wall
    addMesh(new THREE.BoxGeometry(0.85, ceilY - floorY, halfD * 2), ribWhiteMat, modX + halfW - 0.4, (floorY + ceilY) / 2, modZ, { collide: true });
    addMesh(new THREE.BoxGeometry(0.45, 2.9, 6.2), serverRackMat, modX + halfW - 1.05, floorY + 1.5, modZ, { cast: false });
    // Front doorway pilasters & bright glowing lintel matching mouthX=56.6, caveHalfWidth=1.25
    const doorHalf = r.caveHalfWidth + 0.35;
    for (const side of [-1, 1]) {
      const segZ = halfD - doorHalf;
      addMesh(new THREE.BoxGeometry(0.75, ceilY - floorY, segZ), ribWhiteMat, modX - halfW + 0.35, (floorY + ceilY) / 2, modZ + side * (doorHalf + segZ / 2), { collide: true });
    }
    addMesh(new THREE.BoxGeometry(0.9, 0.65, halfD * 2 + 0.4), ribSlateMat, modX - halfW + 0.35, ceilY - 0.15, modZ, { collide: true });
    addMesh(new THREE.BoxGeometry(0.18, 0.22, doorHalf * 2 + 0.6), cyanStripMat, modX - halfW - 0.12, ceilY - 0.15, modZ, { cast: false, receive: false });
    // Roof slab + overhead bay strip light
    addMesh(new THREE.BoxGeometry(halfW * 2 + 0.4, 0.6, halfD * 2 + 0.4), ribWhiteMat, modX, ceilY + 0.25, modZ, { collide: true, name: "orbital-upper-server-core-roof" });
    addMesh(new THREE.BoxGeometry(5.8, 0.12, 0.36), cyanStripMat, modX - 0.2, ceilY - 0.08, modZ, { cast: false, receive: false });
    const coreLight = new THREE.PointLight(0xa5f3fc, 9.5, 18, 1.3);
    coreLight.position.set(modX - 1.0, ceilY - 0.6, modZ);
    group.add(coreLight);
    lights.push(coreLight);
  }

  // 6. Sleek illuminated orbital deck beacons / hydroponic light pylons (replacing desert canyon trees)
  const exclusions = [
    { x: 0, z: 0, r: 10.5 },
    { x: BASES[0].x, z: BASES[0].z, r: 21 },
    { x: BASES[1].x, z: BASES[1].z, r: 21 },
    { x: 10, z: 14, r: 7 },
    { x: GHOST_SPAWN.x, z: GHOST_SPAWN.z, r: 7 },
    { x: -22, z: 26, r: 8 },
    { x: RIDGE_PATH.mouthX, z: RIDGE_PATH.centerZ, r: 14 },
    { x: GROUND_CAVE.mouthX, z: GROUND_CAVE.centerZ, r: 10 },
    { x: -58, z: 0, r: 14 },
    { x: 20, z: 0, r: 7 }, { x: -20, z: 0, r: 7 }, { x: 0, z: 24, r: 7 }, { x: 0, z: -24, r: 7 },
    ...stations.filter(st => st.kind === "bot").map(st => ({ x: st.x, z: st.z, r: 5.5 })),
    ...PICKUP_PADS.map(p => ({ x: p.x, z: p.z, r: 5.0 })),
    // Keep light pylons off the Dropship docking bay, its ramp approach, the front-window walkway and station props.
    { x: 49, z: -36, r: 15 }, { x: 34, z: -36, r: 6 },
    { x: 58.5, z: -27.5, r: 4 }, { x: 61.5, z: -41.3, r: 3.5 }, { x: 58.3, z: -45.6, r: 3.5 }, { x: 40.5, z: -28, r: 3 },
    { x: -41.3, z: -44, r: 3.5 }, { x: 41.5, z: -45, r: 3.5 }, { x: -44, z: 40, r: 3 }, { x: -41.5, z: 42.5, r: 3 }, { x: 43, z: 41.5, r: 3 },
    ...[-30, -20, -10, 0, 10, 20, 30].map(x => ({ x, z: -48.2, r: 5.5 })),
    { x: -32.4, z: -44.5, r: 4 }, { x: 32.4, z: -44.5, r: 4 },
  ];
  const pylonCoords: [number, number][] = [];
  let pSeed = 77319;
  const pRand = () => { pSeed = (pSeed * 1664525 + 1013904223) >>> 0; return pSeed / 4294967296; };
  for (let attempt = 0; attempt < 260 && pylonCoords.length < 18; attempt++) {
    const px = -58 + pRand() * 116;
    const pz = -46 + pRand() * 92;
    if (exclusions.some(e => Math.hypot(px - e.x, pz - e.z) < e.r)) continue;
    if (pylonCoords.some(([ox, oz]) => Math.hypot(px - ox, pz - oz) < 11)) continue;
    pylonCoords.push([px, pz]);
  }
  const pylonBaseGeo = trackGeo(new THREE.CylinderGeometry(0.62, 0.85, 0.42, 10));
  const pylonCoreGeo = trackGeo(new THREE.CylinderGeometry(0.24, 0.24, 3.3, 10));
  const pylonRingGeo = trackGeo(new THREE.TorusGeometry(0.42, 0.06, 8, 16));
  pylonRingGeo.rotateX(Math.PI / 2);
  const pylonCapGeo = trackGeo(new THREE.CylinderGeometry(0.55, 0.36, 0.28, 10));
  for (let i = 0; i < pylonCoords.length; i++) {
    const [px, pz] = pylonCoords[i];
    const py = terrainHeight(px, pz);
    const pylon = new THREE.Group();
    pylon.position.set(px, py, pz);
    const base = new THREE.Mesh(pylonBaseGeo, ribSlateMat);
    base.position.y = 0.21;
    base.castShadow = true;
    base.receiveShadow = true;
    const core = new THREE.Mesh(pylonCoreGeo, i % 3 === 0 ? mintGlowMat : cyanStripMat);
    core.position.y = 1.95;
    const cap = new THREE.Mesh(pylonCapGeo, ribWhiteMat);
    cap.position.y = 3.72;
    cap.castShadow = true;
    pylon.add(base, core, cap);
    for (const ry of [1.15, 2.0, 2.85]) {
      const ring = new THREE.Mesh(pylonRingGeo, ribSlateMat);
      ring.position.y = ry;
      pylon.add(ring);
    }
    group.add(pylon);
    worldObstacles.push({ x: px, z: pz, r: 0.72 });
  }

  const extras = buildOrbitalStationExtras(scene);
  colliderMeshes.push(...extras.colliderMeshes);
  worldObstacles.push(...extras.worldObstacles);

  scene.add(group);

  return {
    group,
    colliderMeshes,
    worldObstacles,
    update(time: number) {
      for (const p of pulseMaterials) {
        p.mat.emissiveIntensity = p.base + Math.sin(time * p.speed + p.phase) * 0.22;
      }
    },
    dispose() {
      extras.dispose();
      scene.remove(group);
      for (const l of lights) group.remove(l);
      for (const g of geometries) g.dispose();
      for (const m of materials) m.dispose();
    },
  };
}

export type OrbitalPropsHandle = {
  update(time: number): void;
  dispose(): void;
};

/**
 * Loads the 3 staged local GLB props from /models/orbital/, normalizes scale cleanly via Box3,
 * and places them at scenic non-blocking positions around the Orbital Station.
 */
export async function loadOrbitalProps(
  scene: THREE.Scene,
  collider?: MeshCollider,
): Promise<OrbitalPropsHandle> {
  const loader = new GLTFLoader();
  const root = new THREE.Group();
  root.name = "orbital-station-glb-props";
  scene.add(root);

  const spinTargets: { obj: THREE.Object3D; baseYaw: number }[] = [];
  const bobTargets: { obj: THREE.Object3D; baseY: number; baseYaw: number; speed: number; phase: number; spin: number }[] = [];
  const protos: THREE.Group[] = [];
  let disposed = false;

  const loadNormalized = async (url: string, targetMaxDim: number): Promise<THREE.Group | null> => {
    try {
      const gltf = await new Promise<{ scene: THREE.Group }>((resolve, reject) => {
        loader.load(url, resolve, undefined, reject);
      });
      if (disposed) {
        disposeObject(gltf.scene);
        return null;
      }
      const model = gltf.scene;
      model.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(model);
      const size = box.getSize(new THREE.Vector3());
      const maxDim = Math.max(size.x, size.y, size.z, 1e-4);
      const scale = targetMaxDim / maxDim;
      model.scale.setScalar(scale);
      model.updateMatrixWorld(true);
      const scaledBox = new THREE.Box3().setFromObject(model);
      const center = scaledBox.getCenter(new THREE.Vector3());
      model.position.set(-center.x, -scaledBox.min.y, -center.z);
      model.traverse(o => {
        if (o instanceof THREE.Mesh) {
          o.castShadow = true;
          o.receiveShadow = true;
        }
      });
      const wrapper = new THREE.Group();
      wrapper.add(model);
      return wrapper;
    } catch {
      return null;
    }
  };

  // Load templates in parallel with graceful failure handling
  const [holoProto, radarProto, probeProto] = await Promise.all([
    loadNormalized("/models/orbital/orbital-holo-console.glb", 2.05),
    loadNormalized("/models/orbital/orbital-radar-array.glb", 4.6),
    loadNormalized("/models/orbital/orbital-satellite-probe.glb", 5.2),
  ]);

  if (disposed) {
    for (const p of [holoProto, radarProto, probeProto]) if (p) disposeObject(p);
    scene.remove(root);
    return { update() {}, dispose() {} };
  }

  const placeClone = (proto: THREE.Group, x: number, y: number, z: number, rotY: number, scaleMult = 1, collide = false) => {
    const inst = proto.clone(true);
    inst.position.set(x, y, z);
    inst.rotation.y = rotY;
    if (scaleMult !== 1) inst.scale.multiplyScalar(scaleMult);
    root.add(inst);
    if (collide && collider) {
      collider.addObject(inst);
      inst.traverse(o => { if (o instanceof THREE.Mesh) o.userData.outpostColliderBaked = true; });
    }
    return inst;
  };

  // Holo Consoles: flanking central docking plaza & outside Port/Starboard module approaches (non-blocking)
  if (holoProto) {
    protos.push(holoProto);
    const placements: [number, number, number][] = [
      [-6.8, -6.2, Math.PI * 0.25],
      [6.8, 6.2, -Math.PI * 0.75],
      [-26.5, 18.6, 0.2],
      [26.5, -19.6, Math.PI + 0.2],
    ];
    for (const [hx, hz, ry] of placements) {
      placeClone(holoProto, hx, terrainHeight(hx, hz) + 0.04, hz, ry, 1.0, false);
    }
  }

  // Radar Arrays: mounted cleanly atop Port Command roof, Starboard Lab roof, & Upper Server Core roof
  if (radarProto) {
    protos.push(radarProto);
    const roofPlacements: [number, number, number, number, number][] = [
      [BASES[0].x + 5.6, BASE_ROOF_Y, BASES[0].z + 4.0, 0.4, 1.0],
      [BASES[1].x - 5.6, BASE_ROOF_Y, BASES[1].z - 4.0, Math.PI + 0.4, 1.0],
      [61.5, 7.9, 36.2, -0.5, 0.92],
    ];
    for (const [rx, ry, rz, yaw, sc] of roofPlacements) {
      const inst = placeClone(radarProto, rx, ry, rz, yaw, sc, false);
      spinTargets.push({ obj: inst, baseYaw: yaw });
    }
  }

  // Dropship dropship is built procedurally with the station extras (no GLB).

  // Satellite Probes: floating outside the grand panoramic observation windows facing the sunlit planet
  if (probeProto) {
    protos.push(probeProto);
    const probePlacements: [number, number, number, number, number, number][] = [
      [-18, 17.5, -61.5, 0.6, 1.15, 0],
      [20, 15.8, -60.5, -0.8, 0.95, 1.7],
      [75.5, 18.2, -20, 1.1, 1.05, 3.1],
    ];
    for (const [px, py, pz, yaw, sc, phase] of probePlacements) {
      const inst = placeClone(probeProto, px, py, pz, yaw, sc, false);
      bobTargets.push({ obj: inst, baseY: py, baseYaw: yaw, speed: 0.7, phase, spin: 0.14 });
    }
  }

  return {
    update(time: number) {
      for (const s of spinTargets) {
        s.obj.rotation.y = s.baseYaw + time * 0.28;
      }
      for (const b of bobTargets) {
        b.obj.position.y = b.baseY + Math.sin(time * b.speed + b.phase) * 0.55;
        b.obj.rotation.y = b.baseYaw + time * b.spin;
        b.obj.rotation.z = Math.sin(time * 0.5 + b.phase) * 0.06;
      }
    },
    dispose() {
      disposed = true;
      for (const p of protos) disposeObject(p);
      protos.length = 0;
      scene.remove(root);
    },
  };
}

function disposeObject(obj: THREE.Object3D): void {
  const geos = new Set<THREE.BufferGeometry>();
  const mats = new Set<THREE.Material>();
  obj.traverse(o => {
    if (o instanceof THREE.Mesh) {
      if (o.geometry) geos.add(o.geometry);
      if (Array.isArray(o.material)) o.material.forEach(m => mats.add(m));
      else if (o.material) mats.add(o.material);
    }
  });
  for (const g of geos) g.dispose();
  for (const m of mats) m.dispose();
}
