import * as THREE from "three";

/**
 * Hard-surface generic DS-4-inspired Dropship dropship, built entirely from Three.js geometry.
 * Local frame: +Z = rear (boarding ramp), -Z = nose, +Y = up. Origin sits on the station deck.
 * The troop bay is the hollow lower hull: floor ~0.40 above the deck, enclosed by the armored
 * side walls, roof and forward bulkhead, with the lowered rear ramp attached to the threshold.
 */

export const DROPSHIP_BAY = {
  floorY: 0.4,
  halfW: 1.62,
  wallT: 0.42,
  front: -1.7,
  rear: 6.05,
  ceilY: 2.72,
  rampEnd: 9.75,
} as const;

export type DropshipBuild = {
  group: THREE.Group;
  colliders: THREE.Mesh[];
  geos: THREE.BufferGeometry[];
  mats: THREE.Material[];
  textures: THREE.Texture[];
  lights: THREE.PointLight[];
};

function makeCanvas(w: number, h: number): { canvas: HTMLCanvasElement | null; ctx: CanvasRenderingContext2D | null } {
  if (typeof document === "undefined") return { canvas: null, ctx: null };
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  return { canvas, ctx: canvas.getContext?.("2d") ?? null };
}

/** Panel-seam color map plus matching bump map for armor plating. */
function armorTextures(base: string, seam: string, label: string | null): { map: THREE.CanvasTexture | null; bump: THREE.CanvasTexture | null } {
  const size = 512;
  const color = makeCanvas(size, size);
  const bump = makeCanvas(size, size);
  if (!color.canvas || !bump.canvas) return { map: null, bump: null };
  const c = color.ctx;
  const b = bump.ctx;
  if (c) {
    c.fillStyle = base;
    c.fillRect(0, 0, size, size);
    // subtle plate tone variation
    const tones = ["rgba(255,255,255,0.035)", "rgba(0,0,0,0.05)", "rgba(255,255,255,0.02)", "rgba(0,0,0,0.03)"];
    let i = 0;
    for (let y = 0; y < size; y += 128) {
      for (let x = 0; x < size; x += 128) {
        c.fillStyle = tones[i++ % tones.length];
        c.fillRect(x, y, 128, 128);
      }
    }
    c.strokeStyle = seam;
    c.lineWidth = 3;
    for (let p = 0; p <= size; p += 128) {
      c.beginPath(); c.moveTo(p, 0); c.lineTo(p, size); c.stroke();
      c.beginPath(); c.moveTo(0, p); c.lineTo(size, p); c.stroke();
    }
    // secondary seams
    c.lineWidth = 1.5;
    c.strokeStyle = "rgba(0,0,0,0.35)";
    for (let p = 64; p < size; p += 128) {
      c.beginPath(); c.moveTo(p, 0); c.lineTo(p, size); c.stroke();
    }
    // rivets
    c.fillStyle = "rgba(0,0,0,0.45)";
    for (let y = 12; y < size; y += 32) {
      for (let x = 12; x < size; x += 32) {
        c.beginPath(); c.arc(x, y, 1.8, 0, Math.PI * 2); c.fill();
      }
    }
    if (label) {
      c.fillStyle = "rgba(214,220,206,0.82)";
      c.font = "bold 54px sans-serif";
      c.textAlign = "center";
      c.textBaseline = "middle";
      c.fillText(label, size / 2, size / 2 - 18);
      c.font = "bold 26px sans-serif";
      c.fillStyle = "rgba(214,220,206,0.6)";
      c.fillText("OUTPOST", size / 2, size / 2 + 34);
    }
  }
  if (b) {
    b.fillStyle = "#808080";
    b.fillRect(0, 0, size, size);
    b.strokeStyle = "#202020";
    b.lineWidth = 4;
    for (let p = 0; p <= size; p += 128) {
      b.beginPath(); b.moveTo(p, 0); b.lineTo(p, size); b.stroke();
      b.beginPath(); b.moveTo(0, p); b.lineTo(size, p); b.stroke();
    }
    b.strokeStyle = "#5a5a5a";
    b.lineWidth = 2;
    for (let p = 64; p < size; p += 128) {
      b.beginPath(); b.moveTo(p, 0); b.lineTo(p, size); b.stroke();
    }
    b.fillStyle = "#4a4a4a";
    for (let y = 12; y < size; y += 32) {
      for (let x = 12; x < size; x += 32) {
        b.beginPath(); b.arc(x, y, 2.2, 0, Math.PI * 2); b.fill();
      }
    }
  }
  const map = new THREE.CanvasTexture(color.canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = 4;
  const bumpTex = new THREE.CanvasTexture(bump.canvas);
  bumpTex.wrapS = bumpTex.wrapT = THREE.RepeatWrapping;
  bumpTex.anisotropy = 4;
  return { map, bump: bumpTex };
}

function hazardTexture(): THREE.CanvasTexture | null {
  const { canvas, ctx } = makeCanvas(256, 64);
  if (!canvas || !ctx) return null;
  ctx.fillStyle = "#e0b323";
  ctx.fillRect(0, 0, 256, 64);
  ctx.fillStyle = "#16181a";
  for (let x = -64; x < 320; x += 48) {
    ctx.beginPath();
    ctx.moveTo(x, 64);
    ctx.lineTo(x + 24, 64);
    ctx.lineTo(x + 24 + 64, 0);
    ctx.lineTo(x + 64, 0);
    ctx.closePath();
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

type Pt = [number, number];

/** Chamfered rectangle cross-section, counter-clockwise when viewed from +Z. */
function chamferRect(hw: number, y0: number, y1: number, ch: number): Pt[] {
  const c = Math.min(ch, hw * 0.6, (y1 - y0) * 0.4);
  return [
    [-hw + c, y0],
    [hw - c, y0],
    [hw, y0 + c],
    [hw, y1 - c],
    [hw - c, y1],
    [-hw + c, y1],
    [-hw, y1 - c],
    [-hw, y0 + c],
  ];
}

/** Loft chamfered cross-sections along Z into a faceted hard-surface solid. */
function loftHull(stations: { z: number; pts: Pt[] }[]): THREE.BufferGeometry {
  const pos: number[] = [];
  const tri = (a: number[], b: number[], c: number[]) => { pos.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]); };
  const n = stations[0].pts.length;
  for (let i = 0; i < stations.length - 1; i++) {
    const A = stations[i];
    const B = stations[i + 1];
    for (let k = 0; k < n; k++) {
      const k2 = (k + 1) % n;
      const a = [A.pts[k][0], A.pts[k][1], A.z];
      const b = [A.pts[k2][0], A.pts[k2][1], A.z];
      const c = [B.pts[k2][0], B.pts[k2][1], B.z];
      const d = [B.pts[k][0], B.pts[k][1], B.z];
      // outward winding (rings ordered nose -> rear)
      tri(a, d, c);
      tri(a, c, b);
    }
  }
  const cap = (st: { z: number; pts: Pt[] }, front: boolean) => {
    let cx = 0, cy = 0;
    for (const p of st.pts) { cx += p[0]; cy += p[1]; }
    cx /= n; cy /= n;
    const center = [cx, cy, st.z];
    for (let k = 0; k < n; k++) {
      const k2 = (k + 1) % n;
      const a = [st.pts[k][0], st.pts[k][1], st.z];
      const b = [st.pts[k2][0], st.pts[k2][1], st.z];
      if (front) tri(center, a, b);
      else tri(center, b, a);
    }
  };
  cap(stations[0], true);
  cap(stations[stations.length - 1], false);
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  // planar UVs from position so panel seams stay crisp
  const uv: number[] = [];
  for (let i = 0; i < pos.length; i += 3) uv.push((pos[i] + pos[i + 2]) * 0.22, (pos[i + 1] + pos[i + 2] * 0.15) * 0.22);
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.computeVertexNormals();
  return g;
}

/** Beveled armor plate: rounded-rectangle profile extruded and beveled. */
function beveledPlate(w: number, h: number, d: number, bevel = 0.05, radius = 0.06): THREE.BufferGeometry {
  const r = Math.min(radius, w / 2 - 0.001, h / 2 - 0.001);
  const s = new THREE.Shape();
  const x = w / 2, y = h / 2;
  s.moveTo(-x + r, -y);
  s.lineTo(x - r, -y);
  s.quadraticCurveTo(x, -y, x, -y + r);
  s.lineTo(x, y - r);
  s.quadraticCurveTo(x, y, x - r, y);
  s.lineTo(-x + r, y);
  s.quadraticCurveTo(-x, y, -x, y - r);
  s.lineTo(-x, -y + r);
  s.quadraticCurveTo(-x, -y, -x + r, -y);
  const g = new THREE.ExtrudeGeometry(s, {
    depth: Math.max(0.01, d - bevel * 2),
    bevelEnabled: bevel > 0,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 1,
    curveSegments: 2,
  });
  g.translate(0, 0, -(d - bevel * 2) / 2);
  return g;
}

/** Swept wing planform in XZ, extruded vertically. side = +1 or -1. */
function sweptWing(side: number): THREE.BufferGeometry {
  const s = new THREE.Shape();
  // shape XY becomes XZ after rotation; y of shape = -z
  const pts: Pt[] = [
    [1.9, 2.6],
    [5.55, 1.15],
    [5.75, -0.55],
    [2.05, -2.35],
  ];
  s.moveTo(side * pts[0][0], -pts[0][1]);
  for (let i = 1; i < pts.length; i++) s.lineTo(side * pts[i][0], -pts[i][1]);
  s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth: 0.26, bevelEnabled: true, bevelThickness: 0.05, bevelSize: 0.05, bevelSegments: 1 });
  g.rotateX(-Math.PI / 2);
  return g;
}

export function buildHardSurfaceDropship(): DropshipBuild {
  const group = new THREE.Group();
  group.name = "orbital-dropship-dropship";
  const colliders: THREE.Mesh[] = [];
  const geos: THREE.BufferGeometry[] = [];
  const mats: THREE.Material[] = [];
  const textures: THREE.Texture[] = [];
  const lights: THREE.PointLight[] = [];

  const oliveTex = armorTextures("#525d4a", "rgba(18,22,16,0.75)", "DS-4");
  const gunTex = armorTextures("#39434e", "rgba(8,10,12,0.8)", null);
  const hazard = hazardTexture();
  for (const t of [oliveTex.map, oliveTex.bump, gunTex.map, gunTex.bump, hazard]) if (t) textures.push(t);

  const olive = new THREE.MeshStandardMaterial({
    color: oliveTex.map ? "#ffffff" : "#525d4a",
    map: oliveTex.map, bumpMap: oliveTex.bump, bumpScale: 0.035,
    metalness: 0.42, roughness: 0.52, flatShading: false,
  });
  const oliveDark = new THREE.MeshStandardMaterial({
    color: "#46503f", map: oliveTex.map, bumpMap: oliveTex.bump, bumpScale: 0.03,
    metalness: 0.4, roughness: 0.56,
  });
  const gunmetal = new THREE.MeshStandardMaterial({
    color: gunTex.map ? "#ffffff" : "#3a4450",
    map: gunTex.map, bumpMap: gunTex.bump, bumpScale: 0.03,
    metalness: 0.72, roughness: 0.34,
  });
  const slate = new THREE.MeshStandardMaterial({ color: "#46505c", metalness: 0.68, roughness: 0.38 });
  const darkMetal = new THREE.MeshStandardMaterial({ color: "#2e3640", metalness: 0.78, roughness: 0.32 });
  const seamMat = new THREE.MeshStandardMaterial({ color: "#232a24", metalness: 0.4, roughness: 0.6 });
  const canopy = new THREE.MeshStandardMaterial({ color: "#0d1a24", metalness: 0.85, roughness: 0.12, emissive: "#123044", emissiveIntensity: 0.35 });
  const instrument = new THREE.MeshStandardMaterial({ color: "#7ef0c8", emissive: "#34d399", emissiveIntensity: 1.1, roughness: 0.3 });
  const cyan = new THREE.MeshStandardMaterial({ color: "#8ff3ff", emissive: "#22d3ee", emissiveIntensity: 1.15, roughness: 0.3 });
  const amber = new THREE.MeshStandardMaterial({ color: "#ffd27a", emissive: "#f59e0b", emissiveIntensity: 0.95, roughness: 0.35 });
  const thrusterCyan = new THREE.MeshStandardMaterial({ color: "#b8f6ff", emissive: "#38e0ff", emissiveIntensity: 1.35, roughness: 0.25 });
  const thrusterAmber = new THREE.MeshStandardMaterial({ color: "#ffd9a0", emissive: "#ffb347", emissiveIntensity: 1.1, roughness: 0.3 });
  const bayFloor = new THREE.MeshStandardMaterial({ color: "#4c5662", map: gunTex.map, bumpMap: gunTex.bump, bumpScale: 0.02, metalness: 0.55, roughness: 0.5 });
  const bayWall = new THREE.MeshStandardMaterial({ color: "#5a6652", map: oliveTex.map, bumpMap: oliveTex.bump, bumpScale: 0.025, metalness: 0.35, roughness: 0.58 });
  const seat = new THREE.MeshStandardMaterial({ color: "#2c3530", metalness: 0.25, roughness: 0.72 });
  const hazardMat = new THREE.MeshStandardMaterial({ color: hazard ? "#ffffff" : "#d4a017", map: hazard, metalness: 0.3, roughness: 0.55 });
  const medkit = new THREE.MeshStandardMaterial({ color: "#e8ecef", metalness: 0.2, roughness: 0.5 });
  const medCross = new THREE.MeshStandardMaterial({ color: "#d23b3b", emissive: "#7f1d1d", emissiveIntensity: 0.3, roughness: 0.45 });
  const screen = new THREE.MeshStandardMaterial({ color: "#0b2a33", emissive: "#1aa6c4", emissiveIntensity: 0.85, roughness: 0.25 });
  const invisible = new THREE.MeshBasicMaterial({ visible: false });
  mats.push(olive, oliveDark, gunmetal, slate, darkMetal, seamMat, canopy, instrument, cyan, amber, thrusterCyan, thrusterAmber, bayFloor, bayWall, seat, hazardMat, medkit, medCross, screen, invisible);

  const add = (geo: THREE.BufferGeometry, mat: THREE.Material, x = 0, y = 0, z = 0, collide = false, name?: string) => {
    geos.push(geo);
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.castShadow = mat !== invisible;
    m.receiveShadow = true;
    if (name) m.name = name;
    group.add(m);
    if (collide) colliders.push(m);
    return m;
  };
  const box = (w: number, h: number, d: number, mat: THREE.Material, x: number, y: number, z: number, collide = false, name?: string) =>
    add(new THREE.BoxGeometry(w, h, d), mat, x, y, z, collide, name);
  const plate = (w: number, h: number, d: number, mat: THREE.Material, x: number, y: number, z: number, bevel = 0.045) =>
    add(beveledPlate(w, h, d, bevel), mat, x, y, z);
  const cyl = (rt: number, rb: number, h: number, mat: THREE.Material, seg = 16) => {
    const g = new THREE.CylinderGeometry(rt, rb, h, seg);
    geos.push(g);
    const m = new THREE.Mesh(g, mat);
    m.castShadow = true;
    m.receiveShadow = true;
    group.add(m);
    return m;
  };

  const B = DROPSHIP_BAY;
  const outerHalf = B.halfW + B.wallT; // 2.04

  // ---- Lower hull / belly, continuous from nose root to rear threshold ----
  box(outerHalf * 2 - 0.1, 0.22, B.rear - (-6.4) , oliveDark, 0, 0.29, (-6.4 + B.rear) / 2);
  // bay floor slab: top at floorY
  box(B.halfW * 2 + 0.04, 0.16, B.rear - B.front + 0.1, bayFloor, 0, B.floorY - 0.08, (B.front + B.rear) / 2, true, "dropship-bay-floor");
  // deck panel strips
  for (let z = B.front + 0.6; z < B.rear - 0.3; z += 1.1) {
    box(B.halfW * 2 - 0.3, 0.015, 0.05, seamMat, 0, B.floorY + 0.008, z);
  }
  box(0.06, 0.015, B.rear - B.front - 0.5, amber, 0, B.floorY + 0.008, (B.front + B.rear) / 2);

  // ---- Armored side walls enclosing the troop bay ----
  for (const side of [-1, 1]) {
    const wx = side * (B.halfW + B.wallT / 2);
    box(B.wallT, B.ceilY - 0.18, B.rear - B.front + 0.25, olive, wx, (0.18 + B.ceilY) / 2, (B.front + B.rear) / 2, true, side < 0 ? "dropship-wall-left" : "dropship-wall-right");
    // outer chine armor plates, slightly proud, beveled
    plate(0.16, 1.15, B.rear - B.front - 0.3, gunmetal, side * (outerHalf + 0.05), 1.15, (B.front + B.rear) / 2, 0.04);
    plate(0.14, 0.7, B.rear - B.front - 0.8, oliveDark, side * (outerHalf + 0.04), 2.25, (B.front + B.rear) / 2, 0.035);
    // hull ribs
    for (const rz of [B.front + 0.5, 0.6, 2.4, 4.2, B.rear - 0.35]) {
      box(0.12, B.ceilY - 0.35, 0.16, slate, side * (outerHalf + 0.08), 1.45, rz);
    }
    // caution stripe along lower chine
    box(0.03, 0.16, B.rear - B.front - 1.2, hazardMat, side * (outerHalf + 0.14), 0.62, (B.front + B.rear) / 2 + 0.2);
  }

  // ---- Armored ceiling with recessed strip lights ----
  box(outerHalf * 2, 0.42, B.rear - B.front + 0.3, olive, 0, B.ceilY + 0.21, (B.front + B.rear) / 2, true, "dropship-roof");
  box(outerHalf * 2 - 0.5, 0.1, B.rear - B.front - 0.2, gunmetal, 0, B.ceilY + 0.46, (B.front + B.rear) / 2);
  // dorsal spine
  plate(1.1, 0.28, B.rear - B.front - 1.0, slate, 0, B.ceilY + 0.62, (B.front + B.rear) / 2 + 0.2, 0.05);
  for (const side of [-1, 1]) {
    box(0.16, 0.05, B.rear - B.front - 0.8, cyan, side * 0.85, B.ceilY - 0.03, (B.front + B.rear) / 2);
    box(0.1, 0.04, B.rear - B.front - 1.4, amber, side * 1.2, B.ceilY - 0.025, (B.front + B.rear) / 2);
    // angled upper bulkhead ribs inside the bay
    for (const rz of [B.front + 0.7, 0.8, 2.6, 4.4, B.rear - 0.5]) {
      const rib = box(0.14, 0.9, 0.12, slate, side * (B.halfW - 0.28), B.ceilY - 0.42, rz);
      rib.rotation.z = side * 0.55;
    }
  }

  // ---- Forward cockpit bulkhead + airlock door ----
  box(B.halfW * 2 + B.wallT * 2, B.ceilY - 0.18, 0.28, olive, 0, (0.18 + B.ceilY) / 2, B.front - 0.14, true, "dropship-front-bulkhead");
  // airlock door
  plate(1.35, 1.95, 0.1, gunmetal, 0, B.floorY + 1.0, B.front + 0.06, 0.03);
  box(0.08, 1.7, 0.04, darkMetal, 0, B.floorY + 1.0, B.front + 0.12);
  box(0.22, 0.08, 0.05, amber, 0.42, B.floorY + 1.05, B.front + 0.13);
  box(1.15, 0.08, 0.04, cyan, 0, B.floorY + 2.05, B.front + 0.12);
  // door frame
  box(1.55, 0.1, 0.08, slate, 0, B.floorY + 2.02, B.front + 0.1);
  box(0.1, 2.05, 0.08, slate, -0.74, B.floorY + 1.0, B.front + 0.1);
  box(0.1, 2.05, 0.08, slate, 0.74, B.floorY + 1.0, B.front + 0.1);

  // ---- Nose / cockpit, faceted loft ----
  const nose = loftHull([
    { z: -9.35, pts: chamferRect(0.62, 0.78, 1.42, 0.16) },
    { z: -8.55, pts: chamferRect(1.15, 0.42, 1.85, 0.22) },
    { z: -7.35, pts: chamferRect(1.62, 0.28, 2.35, 0.28) },
    { z: -5.6, pts: chamferRect(2.02, 0.2, 2.95, 0.32) },
    { z: -3.4, pts: chamferRect(outerHalf, 0.18, 3.22, 0.34) },
    { z: B.front - 0.05, pts: chamferRect(outerHalf, 0.18, 3.28, 0.34) },
  ]);
  add(nose, olive, 0, 0, 0, false, "dropship-nose");
  // solid nose collider (not enterable)
  box(3.6, 2.8, 6.6, invisible, 0, 1.6, B.front - 3.5, true, "dropship-nose-collider");

  // Sloped twin-pane canopy
  const canopyFrame = plate(2.15, 0.16, 3.3, gunmetal, 0, 2.55, -6.15, 0.03);
  canopyFrame.rotation.x = -0.42;
  for (const side of [-1, 1]) {
    const pane = box(0.82, 0.06, 2.55, canopy, side * 0.5, 2.62, -6.2);
    pane.rotation.x = -0.42;
    // instrument glow visible through the glass, just under the pane
    const glow = box(0.42, 0.03, 0.5, instrument, side * 0.48, 2.28, -5.55);
    glow.rotation.x = -0.42;
  }
  const divider = box(0.1, 0.1, 2.7, slate, 0, 2.66, -6.18);
  divider.rotation.x = -0.42;
  // canopy side frames
  for (const side of [-1, 1]) {
    const rail = box(0.1, 0.12, 2.8, gunmetal, side * 1.02, 2.55, -6.15);
    rail.rotation.x = -0.42;
  }

  // Chin-mounted 70mm autocannon
  plate(0.85, 0.55, 1.15, gunmetal, 0, 0.42, -7.55, 0.05);
  const turret = cyl(0.28, 0.32, 0.42, darkMetal, 14);
  turret.position.set(0, 0.28, -7.7);
  const barrel = cyl(0.09, 0.11, 1.7, slate, 12);
  barrel.rotation.x = Math.PI / 2;
  barrel.position.set(0, 0.26, -8.55);
  const muzzle = cyl(0.13, 0.13, 0.22, darkMetal, 12);
  muzzle.rotation.x = Math.PI / 2;
  muzzle.position.set(0, 0.26, -9.35);
  // sensor blister beside chin gun
  const sensor = cyl(0.16, 0.18, 0.28, darkMetal, 10);
  sensor.rotation.x = Math.PI / 2;
  sensor.position.set(0.55, 0.7, -8.15);

  // nose side armor cheeks
  for (const side of [-1, 1]) {
    const cheek = plate(0.12, 0.85, 2.4, gunmetal, side * 1.95, 1.55, -4.6, 0.03);
    cheek.rotation.y = side * 0.08;
    box(0.04, 0.12, 1.6, hazardMat, side * 2.05, 0.85, -4.4);
  }

  // ---- Swept stub wings ----
  for (const side of [-1, 1]) {
    const wing = add(sweptWing(side), oliveDark, 0, 1.72, 0.15);
    wing.name = side < 0 ? "dropship-wing-left" : "dropship-wing-right";
    // wing root fairing
    plate(0.7, 0.55, 3.6, olive, side * 2.15, 1.95, 0.1, 0.05);
  }

  // ---- Forward VTOL nacelles, tilted ----
  const nacelle = (x: number, y: number, z: number, radius: number, len: number, tilt: number, glow: THREE.Material) => {
    const body = cyl(radius * 0.92, radius, len, gunmetal, 20);
    body.rotation.x = Math.PI / 2 + tilt;
    body.position.set(x, y, z);
    // armored cowling bands
    for (const t of [-0.32, 0.28]) {
      const band = cyl(radius * 1.04, radius * 1.04, 0.22, slate, 20);
      band.rotation.x = Math.PI / 2 + tilt;
      band.position.set(x, y - Math.sin(tilt) * t * len, z + Math.cos(tilt) * t * len);
    }
    // intake ring at forward (-Z) end
    const dir = new THREE.Vector3(0, -Math.sin(tilt), -Math.cos(tilt));
    const front = new THREE.Vector3(x, y, z).addScaledVector(dir, len / 2);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(radius * 0.86, 0.09, 8, 22), darkMetal);
    geos.push(ring.geometry);
    ring.position.copy(front);
    ring.rotation.x = tilt;
    ring.castShadow = true;
    group.add(ring);
    const intake = cyl(radius * 0.72, radius * 0.72, 0.08, darkMetal, 18);
    intake.rotation.x = Math.PI / 2 + tilt;
    intake.position.copy(front).addScaledVector(dir, -0.12);
    const glowDisk = cyl(radius * 0.42, radius * 0.42, 0.05, glow, 16);
    glowDisk.rotation.x = Math.PI / 2 + tilt;
    glowDisk.position.copy(front).addScaledVector(dir, -0.2);
    // exhaust at rear end
    const rearDir = dir.clone().negate();
    const rear = new THREE.Vector3(x, y, z).addScaledVector(rearDir, len / 2 - 0.05);
    const exhaust = cyl(radius * 0.62, radius * 0.5, 0.16, darkMetal, 16);
    exhaust.rotation.x = Math.PI / 2 + tilt;
    exhaust.position.copy(rear);
    const exGlow = cyl(radius * 0.34, radius * 0.34, 0.05, glow, 14);
    exGlow.rotation.x = Math.PI / 2 + tilt;
    exGlow.position.copy(rear).addScaledVector(rearDir, 0.08);
  };
  for (const side of [-1, 1]) {
    nacelle(side * 5.15, 2.15, -0.35, 1.08, 3.7, 0.16, thrusterCyan);
    // pylon from wing to nacelle
    plate(0.28, 0.7, 1.6, slate, side * 5.15, 1.85, 0.2, 0.04);
  }

  // ---- Rear tail-boom thruster pods + booms ----
  for (const side of [-1, 1]) {
    // boom from wing trailing area back to pod
    const boom = plate(0.42, 0.38, 3.4, olive, side * 3.55, 2.35, 3.55, 0.04);
    boom.rotation.y = side * -0.12;
    nacelle(side * 3.85, 2.55, 5.15, 0.68, 2.35, 0.05, thrusterAmber);
    // angled tail stabilizer
    const fin = plate(0.12, 1.55, 1.7, gunmetal, side * 3.85, 3.55, 5.55, 0.03);
    fin.rotation.z = side * -0.38;
    fin.rotation.x = -0.15;
  }
  // small dorsal tail fin
  const tail = plate(0.14, 1.15, 1.5, oliveDark, 0, 3.85, 5.35, 0.03);
  tail.rotation.x = -0.25;

  // ---- Low landing skids, flush on the deck ----
  for (const side of [-1, 1]) {
    const sx = side * 1.55;
    plate(0.46, 0.16, 8.6, darkMetal, sx, 0.08, -0.6, 0.03);
    // upturned skid tips
    const tipF = plate(0.42, 0.12, 0.9, slate, sx, 0.16, -5.15, 0.03);
    tipF.rotation.x = 0.35;
    const tipR = plate(0.42, 0.12, 0.8, slate, sx, 0.15, 3.95, 0.03);
    tipR.rotation.x = -0.3;
    // short hydraulic legs
    for (const lz of [-3.6, -0.4, 2.6]) {
      const leg = cyl(0.09, 0.11, 0.28, slate, 8);
      leg.position.set(sx, 0.26, lz);
      const piston = cyl(0.05, 0.05, 0.22, darkMetal, 8);
      piston.position.set(sx + side * 0.16, 0.28, lz);
    }
  }

  // ---- Lowered rear boarding ramp, attached at the threshold ----
  {
    const run = B.rampEnd - B.rear;
    const rise = B.floorY - 0.03;
    const len = Math.hypot(run, rise);
    const ang = Math.atan2(rise, run);
    const ramp = box(B.halfW * 2 - 0.06, 0.12, len, bayFloor, 0, (B.floorY + 0.03) / 2 - 0.02, B.rear + run / 2, true, "dropship-rear-ramp");
    ramp.rotation.x = ang;
    // hinge barrel at the threshold
    const hinge = cyl(0.09, 0.09, B.halfW * 2 - 0.1, darkMetal, 10);
    hinge.rotation.z = Math.PI / 2;
    hinge.position.set(0, B.floorY - 0.02, B.rear + 0.02);
    // hazard trim along both ramp edges
    for (const side of [-1, 1]) {
      const trim = box(0.16, 0.05, len, hazardMat, side * (B.halfW - 0.16), (B.floorY + 0.03) / 2 + 0.06, B.rear + run / 2);
      trim.rotation.x = ang;
      // hydraulic piston from rear hull side down to ramp side
      const a = new THREE.Vector3(side * (outerHalf - 0.05), 1.85, B.rear + 0.15);
      const b = new THREE.Vector3(side * (B.halfW - 0.05), 0.28, B.rear + run * 0.62);
      const dir = b.clone().sub(a);
      const plen = dir.length();
      const piston = cyl(0.055, 0.055, plen, slate, 8);
      piston.position.copy(a).add(b).multiplyScalar(0.5);
      piston.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize());
      const sleeve = cyl(0.085, 0.085, plen * 0.45, darkMetal, 8);
      sleeve.position.copy(a).addScaledVector(dir.clone().normalize(), plen * 0.24);
      sleeve.quaternion.copy(piston.quaternion);
    }
    // rear hull frame around the opening
    for (const side of [-1, 1]) {
      box(0.28, B.ceilY - 0.2, 0.28, gunmetal, side * (B.halfW + 0.2), (B.ceilY + 0.2) / 2, B.rear + 0.08);
    }
    box(B.halfW * 2 + 0.7, 0.28, 0.3, gunmetal, 0, B.ceilY + 0.05, B.rear + 0.08);
    box(B.halfW * 2 - 0.2, 0.08, 0.08, amber, 0, B.ceilY - 0.12, B.rear + 0.2);
  }

  // ---- Troop jump seats bolted to interior walls ----
  for (const side of [-1, 1]) {
    for (const sz of [-0.7, 0.5, 1.7, 3.6, 4.8]) {
      // seat pan
      box(0.46, 0.08, 0.62, seat, side * (B.halfW - 0.26), B.floorY + 0.46, sz);
      // backrest against the wall
      box(0.08, 0.72, 0.62, seat, side * (B.halfW - 0.05), B.floorY + 0.86, sz);
      // bracket
      box(0.06, 0.4, 0.08, slate, side * (B.halfW - 0.04), B.floorY + 0.24, sz);
      // harness strap
      box(0.03, 0.42, 0.06, amber, side * (B.halfW - 0.1), B.floorY + 0.9, sz);
    }
    // weapon rack
    box(0.08, 0.7, 1.3, darkMetal, side * (B.halfW - 0.06), B.floorY + 1.55, 2.65);
    for (const wz of [2.25, 2.65, 3.05]) {
      const rifle = box(0.06, 0.08, 0.9, slate, side * (B.halfW - 0.14), B.floorY + 1.55, wz);
      rifle.rotation.x = Math.PI / 2;
    }
  }
  // medkit on left interior wall
  box(0.08, 0.55, 0.7, medkit, -(B.halfW - 0.06), B.floorY + 1.5, -1.05);
  box(0.03, 0.28, 0.08, medCross, -(B.halfW - 0.12), B.floorY + 1.5, -1.05);
  box(0.03, 0.08, 0.28, medCross, -(B.halfW - 0.12), B.floorY + 1.5, -1.05);
  // tactical screen on right interior wall
  box(0.06, 0.62, 0.9, darkMetal, B.halfW - 0.05, B.floorY + 1.55, -1.0);
  box(0.03, 0.48, 0.74, screen, B.halfW - 0.1, B.floorY + 1.55, -1.0);

  const bayLight = new THREE.PointLight(0xdff4ff, 5, 8, 1.4);
  bayLight.position.set(0, B.ceilY - 0.25, (B.front + B.rear) / 2);
  group.add(bayLight);
  lights.push(bayLight);
  const rampLight = new THREE.PointLight(0xffe2b8, 3, 6, 1.4);
  rampLight.position.set(0, 1.8, B.rear + 1.5);
  group.add(rampLight);
  lights.push(rampLight);

  return { group, colliders, geos, mats, textures, lights };
}
