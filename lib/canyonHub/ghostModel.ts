import * as THREE from "three";

/**
 * Hover HX-2 "Ghost" — smooth sculpted hover vehicle built procedurally from lofted,
 * superelliptical cross-sections (no box primitives): teardrop central hull with a raised rear
 * engine cowl, forward-swept curved twin wing nacelles, contoured saddle cockpit with a glowing
 * cyan console, side handlebars, underslung twin plasma cannons, dark undershell and cyan hover
 * vents / rear thrusters.
 *
 * Model space: belly of the hull at y = 0, +Z forward, +X right. Overall length ~3.6 units.
 */

export interface GhostRig {
  root: THREE.Group;
  /** Hovering body (bob / bank / pitch are applied here). */
  body: THREE.Group;
  seat: THREE.Object3D;
  cannons: [THREE.Object3D, THREE.Object3D];
  muzzles: [THREE.Mesh, THREE.Mesh];
  thrusters: THREE.Mesh[];
  hoverGlows: THREE.Mesh[];
  hoverLight: THREE.PointLight;
  /** Update hover bob, banking, pitch and boost flare. */
  update: (time: number, bob: number, bank: number, pitchTilt: number, boost: number, speed01: number) => void;
  flashMuzzle: (index: 0 | 1) => void;
  dispose: () => void;
}

type Section = {
  z: number;
  /** Half width. */
  w: number;
  /** Top height above center. */
  top: number;
  /** Bottom depth below center. */
  bot: number;
  /** Center height. */
  y: number;
  /** Lateral offset. */
  x?: number;
  /** Superellipse exponent (2 = ellipse, higher = squarer). */
  e?: number;
};

const SEG = 28;

function ringPoints(s: Section, seg = SEG): THREE.Vector3[] {
  const pts: THREE.Vector3[] = [];
  const e = s.e ?? 2.3;
  for (let i = 0; i < seg; i++) {
    const a = (i / seg) * Math.PI * 2;
    const c = Math.cos(a), sn = Math.sin(a);
    const px = Math.sign(c) * Math.pow(Math.abs(c), 2 / e) * s.w;
    const py = sn >= 0 ? Math.pow(sn, 2 / e) * s.top : -Math.pow(-sn, 2 / e) * s.bot;
    pts.push(new THREE.Vector3((s.x ?? 0) + px, s.y + py, s.z));
  }
  return pts;
}

/** Lofts a closed tube through cross-sections, optionally capping the ends with rounded domes. */
function loft(sections: Section[], opts: { capStart?: boolean; capEnd?: boolean; seg?: number } = {}): THREE.BufferGeometry {
  const seg = opts.seg ?? SEG;
  const rings = sections.map(s => ringPoints(s, seg));
  const positions: number[] = [];
  const uvs: number[] = [];
  const vs: number[] = [0];
  for (let r = 1; r < sections.length; r++) {
    const a = sections[r - 1], b = sections[r];
    vs.push(vs[r - 1] + Math.hypot(b.z - a.z, (b.x ?? 0) - (a.x ?? 0), b.y - a.y));
  }
  const total = Math.max(1e-3, vs[vs.length - 1]);
  const push = (v: THREE.Vector3, uv: [number, number]) => { positions.push(v.x, v.y, v.z); uvs.push(uv[0], uv[1]); };
  const U = (i: number) => i / seg;
  for (let r = 0; r < rings.length - 1; r++) {
    const a = rings[r], b = rings[r + 1];
    for (let i = 0; i < seg; i++) {
      const j = i + 1;
      const aj = a[j % seg], bj = b[j % seg];
      push(a[i], [U(i), vs[r] / total]); push(b[i], [U(i), vs[r + 1] / total]); push(bj, [U(j), vs[r + 1] / total]);
      push(a[i], [U(i), vs[r] / total]); push(bj, [U(j), vs[r + 1] / total]); push(a[j % seg], [U(j), vs[r] / total]);
    }
  }
  const cap = (ring: THREE.Vector3[], s: Section, dir: 1 | -1, vBase: number) => {
    const depth = Math.max(0.04, Math.min(s.w, (s.top + s.bot) * 0.5) * 0.9);
    const c0 = new THREE.Vector3(s.x ?? 0, s.y, s.z);
    let prev = ring;
    let pv = vBase;
    for (const [k, ang] of [[0.55, 0.62], [0.88, 1.15]] as const) {
      const rr = ring.map(p => new THREE.Vector3(
        c0.x + (p.x - c0.x) * Math.cos(ang),
        c0.y + (p.y - c0.y) * Math.cos(ang),
        s.z + dir * depth * k,
      ));
      const nv = vBase + dir * depth * k / total;
      for (let i = 0; i < seg; i++) {
        const j = i + 1;
        if (dir > 0) { push(prev[i], [U(i), pv]); push(rr[i], [U(i), nv]); push(rr[j % seg], [U(j), nv]); push(prev[i], [U(i), pv]); push(rr[j % seg], [U(j), nv]); push(prev[j % seg], [U(j), pv]); }
        else { push(prev[i], [U(i), pv]); push(rr[j % seg], [U(j), nv]); push(rr[i], [U(i), nv]); push(prev[i], [U(i), pv]); push(prev[j % seg], [U(j), pv]); push(rr[j % seg], [U(j), nv]); }
      }
      prev = rr; pv = nv;
    }
    const tip = new THREE.Vector3(c0.x, c0.y, s.z + dir * depth * 1.0);
    const tv = vBase + dir * depth / total;
    for (let i = 0; i < seg; i++) {
      const j = i + 1;
      if (dir > 0) { push(prev[i], [U(i), pv]); push(tip, [U(i) + 0.5 / seg, tv]); push(prev[j % seg], [U(j), pv]); }
      else { push(prev[i], [U(i), pv]); push(prev[j % seg], [U(j), pv]); push(tip, [U(i) + 0.5 / seg, tv]); }
    }
  };
  if (opts.capStart) cap(rings[0], sections[0], -1, 0);
  if (opts.capEnd) cap(rings[rings.length - 1], sections[sections.length - 1], 1, 1);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geo.computeVertexNormals();
  return geo;
}

/** Procedural weathered Hover plating: mottled violet with fine scuffs and panel seams. */
function makeHullTextures(): { map: THREE.CanvasTexture; rough: THREE.CanvasTexture; bump: THREE.CanvasTexture } | null {
  if (typeof document === "undefined") return null;
  const size = 512;
  const mk = () => { const c = document.createElement("canvas"); c.width = c.height = size; return c; };
  const mc = mk(), rc = mk(), bc = mk();
  const m = mc.getContext("2d")!, r = rc.getContext("2d")!, b = bc.getContext("2d")!;
  if (!m || !r || !b) return null;
  let seed = 1337;
  const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  m.fillStyle = "#6d3fa8"; m.fillRect(0, 0, size, size);
  r.fillStyle = "#5a5a5a"; r.fillRect(0, 0, size, size);
  b.fillStyle = "#808080"; b.fillRect(0, 0, size, size);
  // Soft cloudy iridescent patches (violet -> magenta -> blue-violet).
  const patches = ["#8a4fd0", "#5b2f96", "#9b4bb8", "#4d3aa8", "#7a3fb0", "#a35ac4"];
  for (let i = 0; i < 260; i++) {
    const x = rnd() * size, y = rnd() * size, rad = 18 + rnd() * 70;
    const g = m.createRadialGradient(x, y, 0, x, y, rad);
    const col = patches[Math.floor(rnd() * patches.length)];
    g.addColorStop(0, col + "aa"); g.addColorStop(1, col + "00");
    m.fillStyle = g; m.beginPath(); m.arc(x, y, rad, 0, Math.PI * 2); m.fill();
  }
  // Fine grain.
  for (let i = 0; i < 9000; i++) {
    const x = rnd() * size, y = rnd() * size, v = rnd();
    m.fillStyle = v > 0.5 ? "rgba(255,230,255,0.05)" : "rgba(20,0,40,0.07)";
    m.fillRect(x, y, 1 + rnd() * 2, 1 + rnd() * 2);
  }
  // Panel seams: curved longitudinal grooves.
  for (const yy of [70, 186, 322, 440]) {
    for (const ctx of [m, b, r]) {
      ctx.strokeStyle = ctx === m ? "rgba(40,15,70,0.35)" : ctx === b ? "rgba(40,40,40,0.9)" : "rgba(200,200,200,0.6)";
      ctx.lineWidth = ctx === b ? 3 : 2;
      ctx.beginPath();
      for (let x = 0; x <= size; x += 8) ctx.lineTo(x, yy + Math.sin(x * 0.012 + yy) * 6);
      ctx.stroke();
    }
  }
  // Cross seams.
  for (const xx of [40, 170, 300, 430]) {
    for (const ctx of [m, b]) {
      ctx.strokeStyle = ctx === m ? "rgba(30,8,50,0.4)" : "rgba(60,60,60,0.8)";
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(xx, 0);
      for (let y = 0; y <= size; y += 8) ctx.lineTo(xx + Math.sin(y * 0.02) * 4, y);
      ctx.stroke();
    }
  }
  // Scratches and scuffs: bright thin streaks + darker worn edges.
  for (let i = 0; i < 150; i++) {
    const x = rnd() * size, y = rnd() * size, len = 6 + rnd() * 40, ang = (rnd() - 0.5) * 0.8;
    m.strokeStyle = rnd() > 0.45 ? "rgba(225,210,240,0.28)" : "rgba(30,10,50,0.35)";
    m.lineWidth = 0.6 + rnd() * 1.1;
    m.beginPath(); m.moveTo(x, y); m.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len); m.stroke();
    r.strokeStyle = "rgba(120,120,120,0.5)"; r.lineWidth = 1.2;
    r.beginPath(); r.moveTo(x, y); r.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len); r.stroke();
  }
  // Dust / grime blotches near seams.
  for (let i = 0; i < 60; i++) {
    const x = rnd() * size, y = rnd() * size, rad = 4 + rnd() * 16;
    const g = m.createRadialGradient(x, y, 0, x, y, rad);
    g.addColorStop(0, "rgba(70,45,30,0.16)"); g.addColorStop(1, "rgba(70,45,30,0)");
    m.fillStyle = g; m.beginPath(); m.arc(x, y, rad, 0, Math.PI * 2); m.fill();
  }
  const tex = (c: HTMLCanvasElement, srgb: boolean) => {
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    t.repeat.set(1.5, 1.0);
    return t;
  };
  return { map: tex(mc, true), rough: tex(rc, false), bump: tex(bc, false) };
}

export function createGhost(): GhostRig {
  const root = new THREE.Group();
  root.name = "ghost-root";
  const body = new THREE.Group();
  body.name = "ghost-body";
  root.add(body);

  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];
  const textures: THREE.Texture[] = [];
  const G = <T extends THREE.BufferGeometry>(g: T): T => { geometries.push(g); return g; };
  const M = <T extends THREE.Material>(m: T): T => { materials.push(m); return m; };
  const mesh = (geo: THREE.BufferGeometry, mat: THREE.Material, parent: THREE.Object3D = body, shadow = true) => {
    const m = new THREE.Mesh(G(geo), mat);
    m.castShadow = shadow; m.receiveShadow = shadow;
    parent.add(m);
    return m;
  };

  const ht = makeHullTextures();
  if (ht) textures.push(ht.map, ht.rough, ht.bump);

  // Iridescent metallic violet Hover plating.
  const hullMat = M(new THREE.MeshPhysicalMaterial({
    color: ht ? 0xffffff : 0x6e3fb0,
    map: ht?.map ?? null,
    roughnessMap: ht?.rough ?? null,
    bumpMap: ht?.bump ?? null,
    bumpScale: 0.35,
    metalness: 0.78,
    roughness: 0.34,
    clearcoat: 0.85,
    clearcoatRoughness: 0.18,
    iridescence: 0.55,
    iridescenceIOR: 1.45,
    iridescenceThicknessRange: [180, 520],
    envMapIntensity: 1.25,
  }));
  // Slightly deeper violet for the nacelles' outer shells.
  const nacelleMat = M(new THREE.MeshPhysicalMaterial({
    color: ht ? 0xd9c4f2 : 0x5a2f96,
    map: ht?.map ?? null,
    roughnessMap: ht?.rough ?? null,
    bumpMap: ht?.bump ?? null,
    bumpScale: 0.3,
    metalness: 0.8,
    roughness: 0.3,
    clearcoat: 0.9,
    clearcoatRoughness: 0.15,
    iridescence: 0.6,
    iridescenceIOR: 1.5,
    envMapIntensity: 1.3,
  }));
  const underMat = M(new THREE.MeshStandardMaterial({ color: 0x241a33, metalness: 0.7, roughness: 0.55, envMapIntensity: 0.7 }));
  const darkTrimMat = M(new THREE.MeshStandardMaterial({ color: 0x2d2340, metalness: 0.85, roughness: 0.38 }));
  const gunMetalMat = M(new THREE.MeshStandardMaterial({ color: 0x4a3d63, metalness: 0.9, roughness: 0.3, envMapIntensity: 1.1 }));
  const seatMat = M(new THREE.MeshStandardMaterial({ color: 0x1c1624, metalness: 0.1, roughness: 0.85 }));
  const gripMat = M(new THREE.MeshStandardMaterial({ color: 0x15111c, metalness: 0.2, roughness: 0.75 }));
  const cyanGlow = (intensity = 2.4, color = 0x49e6ff) => M(new THREE.MeshStandardMaterial({
    color: 0x0a3a48, emissive: color, emissiveIntensity: intensity, metalness: 0.2, roughness: 0.3,
  }));
  const consoleMat = cyanGlow(1.9, 0x3fdcff);
  const ventMat = cyanGlow(2.6, 0x35d8ff);
  const thrusterMat = M(new THREE.MeshBasicMaterial({ color: 0x6ff0ff, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false }));
  const thrusterGlowMat = M(new THREE.MeshBasicMaterial({ color: 0x8a5cff, transparent: true, opacity: 0.45, blending: THREE.AdditiveBlending, depthWrite: false }));
  const hoverGlowMat = M(new THREE.MeshBasicMaterial({ color: 0x3fdcff, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false }));
  const groundGlowMat = M(new THREE.MeshBasicMaterial({ color: 0x3cc8ff, transparent: true, opacity: 0.16, blending: THREE.AdditiveBlending, depthWrite: false }));
  const muzzleMat = M(new THREE.MeshBasicMaterial({ color: 0xa8f8ff, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false }));
  const glassMat = M(new THREE.MeshPhysicalMaterial({ color: 0x2a6f8c, roughness: 0.08, metalness: 0.2, transmission: 0, transparent: true, opacity: 0.55, emissive: 0x1aa0c8, emissiveIntensity: 0.6 }));

  // ---- Central hull: teardrop, pointed nose, bulbous rear cowl ----
  const hull: Section[] = [
    { z: -1.62, w: 0.20, top: 0.16, bot: 0.10, y: 0.46, e: 2.2 },
    { z: -1.45, w: 0.40, top: 0.34, bot: 0.22, y: 0.48, e: 2.4 },
    { z: -1.20, w: 0.53, top: 0.50, bot: 0.30, y: 0.50, e: 2.5 },
    { z: -0.90, w: 0.58, top: 0.60, bot: 0.34, y: 0.50, e: 2.6 },
    { z: -0.55, w: 0.57, top: 0.50, bot: 0.34, y: 0.48, e: 2.6 },
    { z: -0.20, w: 0.52, top: 0.36, bot: 0.33, y: 0.45, e: 2.5 },
    { z: 0.15, w: 0.47, top: 0.34, bot: 0.31, y: 0.43, e: 2.4 },
    { z: 0.50, w: 0.40, top: 0.30, bot: 0.28, y: 0.41, e: 2.3 },
    { z: 0.85, w: 0.30, top: 0.24, bot: 0.22, y: 0.39, e: 2.2 },
    { z: 1.15, w: 0.19, top: 0.16, bot: 0.15, y: 0.37, e: 2.1 },
    { z: 1.38, w: 0.07, top: 0.06, bot: 0.06, y: 0.36, e: 2.0 },
  ];
  mesh(loft(hull, { capStart: true, capEnd: true }), hullMat);

  // Dark undershell belly plate, slightly inset, running under the hull.
  const belly: Section[] = hull.slice(1, 10).map(s => ({ z: s.z, w: s.w * 0.86, top: 0.10, bot: s.bot * 0.72, y: s.y - s.bot * 0.55, e: 3.0 }));
  mesh(loft(belly, { capStart: true, capEnd: true }), underMat);

  // Rear engine cowl ridge: raised dorsal spine over the back.
  const spine: Section[] = [
    { z: -1.50, w: 0.10, top: 0.06, bot: 0.05, y: 0.78 },
    { z: -1.25, w: 0.17, top: 0.11, bot: 0.08, y: 0.95 },
    { z: -0.95, w: 0.19, top: 0.12, bot: 0.08, y: 1.06 },
    { z: -0.70, w: 0.16, top: 0.09, bot: 0.07, y: 0.98 },
    { z: -0.50, w: 0.09, top: 0.05, bot: 0.04, y: 0.90 },
  ];
  mesh(loft(spine, { capStart: true, capEnd: true }), nacelleMat);

  // ---- Cockpit: contoured saddle recess, seat cushion, back rest, cyan console ----
  const tub = mesh(new THREE.SphereGeometry(1, 24, 14), underMat);
  tub.scale.set(0.40, 0.16, 0.62);
  tub.position.set(0, 0.74, -0.34);
  const cushion = mesh(new THREE.SphereGeometry(1, 24, 14), seatMat);
  cushion.scale.set(0.33, 0.09, 0.40);
  cushion.position.set(0, 0.80, -0.50);
  const backrest = mesh(new THREE.SphereGeometry(1, 24, 14), seatMat);
  backrest.scale.set(0.27, 0.17, 0.10);
  backrest.position.set(0, 0.92, -0.92);
  backrest.rotation.x = -0.25;
  // Console hood in front of the saddle, with a glowing cyan display and side readouts.
  const consoleHood: Section[] = [
    { z: -0.12, w: 0.30, top: 0.06, bot: 0.10, y: 0.80, e: 2.8 },
    { z: 0.10, w: 0.34, top: 0.10, bot: 0.12, y: 0.80, e: 2.8 },
    { z: 0.36, w: 0.30, top: 0.10, bot: 0.12, y: 0.76, e: 2.6 },
    { z: 0.56, w: 0.18, top: 0.06, bot: 0.08, y: 0.72, e: 2.4 },
  ];
  mesh(loft(consoleHood, { capStart: true, capEnd: true }), nacelleMat);
  const display = mesh(new THREE.SphereGeometry(1, 20, 10), consoleMat, body, false);
  display.scale.set(0.20, 0.025, 0.13);
  display.position.set(0, 0.905, 0.10);
  display.rotation.x = -0.35;
  for (const sx of [-1, 1]) {
    const led = mesh(new THREE.SphereGeometry(1, 10, 8), cyanGlow(2.2, 0x66f0ff), body, false);
    led.scale.set(0.035, 0.015, 0.06);
    led.position.set(sx * 0.24, 0.885, 0.14);
  }
  // Small curved windscreen lip ahead of the console.
  const screen = mesh(new THREE.SphereGeometry(1, 20, 10, 0, Math.PI * 2, 0, Math.PI * 0.5), glassMat, body, false);
  screen.scale.set(0.26, 0.16, 0.10);
  screen.position.set(0, 0.80, 0.50);
  screen.rotation.x = -0.9;

  // ---- Side handlebars with grips ----
  for (const sx of [-1, 1]) {
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(sx * 0.24, 0.80, 0.20),
      new THREE.Vector3(sx * 0.46, 0.86, 0.10),
      new THREE.Vector3(sx * 0.66, 0.92, -0.10),
      new THREE.Vector3(sx * 0.74, 0.93, -0.34),
    ]);
    mesh(new THREE.TubeGeometry(curve, 24, 0.035, 10, false), gunMetalMat);
    const gripCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(sx * 0.66, 0.92, -0.12),
      new THREE.Vector3(sx * 0.74, 0.93, -0.34),
      new THREE.Vector3(sx * 0.75, 0.925, -0.46),
    ]);
    mesh(new THREE.TubeGeometry(gripCurve, 12, 0.052, 10, false), gripMat);
    const gripEnd = mesh(new THREE.SphereGeometry(0.056, 12, 8), darkTrimMat);
    gripEnd.position.set(sx * 0.75, 0.925, -0.47);
    // Cyan grip ring accent.
    const ring = mesh(new THREE.TorusGeometry(0.05, 0.012, 8, 16), cyanGlow(1.6), body, false);
    ring.position.set(sx * 0.655, 0.92, -0.11);
    ring.rotation.x = Math.PI / 2 - 0.1;
  }

  // ---- Twin forward wing nacelles: curved, forward-swept, drooping slightly ----
  const cannons: THREE.Object3D[] = [];
  const muzzles: THREE.Mesh[] = [];
  const hoverGlows: THREE.Mesh[] = [];
  for (const sx of [-1, 1]) {
    const nac: Section[] = [
      { z: -1.05, x: sx * 0.50, w: 0.08, top: 0.07, bot: 0.06, y: 0.46, e: 2.2 },
      { z: -0.80, x: sx * 0.66, w: 0.17, top: 0.15, bot: 0.13, y: 0.45, e: 2.4 },
      { z: -0.45, x: sx * 0.80, w: 0.24, top: 0.21, bot: 0.18, y: 0.43, e: 2.6 },
      { z: -0.05, x: sx * 0.88, w: 0.27, top: 0.23, bot: 0.20, y: 0.41, e: 2.7 },
      { z: 0.40, x: sx * 0.90, w: 0.27, top: 0.22, bot: 0.19, y: 0.39, e: 2.7 },
      { z: 0.85, x: sx * 0.88, w: 0.25, top: 0.20, bot: 0.18, y: 0.37, e: 2.6 },
      { z: 1.25, x: sx * 0.83, w: 0.21, top: 0.17, bot: 0.15, y: 0.35, e: 2.4 },
      { z: 1.60, x: sx * 0.78, w: 0.15, top: 0.12, bot: 0.11, y: 0.33, e: 2.2 },
      { z: 1.85, x: sx * 0.75, w: 0.07, top: 0.06, bot: 0.05, y: 0.32, e: 2.0 },
    ];
    mesh(loft(nac, { capStart: true, capEnd: true }), nacelleMat);
    // Dark underside strip on each nacelle.
    const nacUnder: Section[] = nac.slice(1, 8).map(s => ({ ...s, w: s.w * 0.8, top: 0.05, bot: s.bot * 0.55, y: s.y - s.bot * 0.7, e: 3 }));
    mesh(loft(nacUnder, { capStart: true, capEnd: true }), underMat);
    // Dorsal nacelle ridge line (raised spine) for crisp Hover panel detail.
    const ridge: Section[] = nac.slice(2, 8).map(s => ({ ...s, w: s.w * 0.34, top: 0.05, bot: 0.02, y: s.y + s.top * 0.92 }));
    mesh(loft(ridge, { capStart: true, capEnd: true }), hullMat);
    // Glowing cyan vent slit on the outer flank of the nacelle.
    const ventCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(sx * 1.06, 0.42, -0.35),
      new THREE.Vector3(sx * 1.15, 0.40, 0.10),
      new THREE.Vector3(sx * 1.13, 0.37, 0.60),
      new THREE.Vector3(sx * 1.04, 0.35, 1.05),
    ]);
    mesh(new THREE.TubeGeometry(ventCurve, 24, 0.028, 8, false), ventMat, body, false);
    // Connecting strut from hull to nacelle.
    const strut: Section[] = [
      { z: -0.10, x: sx * 0.40, w: 0.12, top: 0.08, bot: 0.07, y: 0.42, e: 2.6 },
      { z: -0.10, x: sx * 0.66, w: 0.14, top: 0.07, bot: 0.06, y: 0.42, e: 2.6 },
    ];
    // Struts run across X; build via a scaled capsule instead.
    const strutMesh = mesh(new THREE.CapsuleGeometry(0.09, 0.30, 6, 12), darkTrimMat);
    strutMesh.rotation.z = Math.PI / 2;
    strutMesh.scale.set(1, 1, 2.2);
    strutMesh.position.set(sx * 0.62, 0.40, -0.12);
    void strut;

    // Underslung plasma cannon beneath the nacelle nose.
    const cannon = new THREE.Group();
    cannon.name = sx < 0 ? "ghost-cannon-left" : "ghost-cannon-right";
    cannon.position.set(sx * 0.80, 0.17, 1.05);
    body.add(cannon);
    const barrel: Section[] = [
      { z: -0.55, w: 0.10, top: 0.09, bot: 0.09, y: 0, e: 2.4 },
      { z: -0.30, w: 0.125, top: 0.11, bot: 0.11, y: 0, e: 2.6 },
      { z: 0.10, w: 0.115, top: 0.10, bot: 0.10, y: 0, e: 2.6 },
      { z: 0.45, w: 0.09, top: 0.08, bot: 0.08, y: 0, e: 2.3 },
      { z: 0.62, w: 0.075, top: 0.07, bot: 0.07, y: 0, e: 2.2 },
    ];
    mesh(loft(barrel, { capStart: true }), gunMetalMat, cannon);
    const shroud: Section[] = [
      { z: -0.40, w: 0.15, top: 0.07, bot: 0.05, y: 0.08, e: 2.8 },
      { z: 0.05, w: 0.15, top: 0.07, bot: 0.05, y: 0.08, e: 2.8 },
      { z: 0.40, w: 0.11, top: 0.05, bot: 0.04, y: 0.07, e: 2.6 },
    ];
    mesh(loft(shroud, { capStart: true, capEnd: true }), nacelleMat, cannon);
    const muzzleRing = mesh(new THREE.TorusGeometry(0.07, 0.018, 8, 18), darkTrimMat, cannon);
    muzzleRing.position.set(0, 0, 0.62);
    const bore = mesh(new THREE.CircleGeometry(0.06, 16), cyanGlow(2.8, 0x5ae8ff), cannon, false);
    bore.position.set(0, 0, 0.625);
    const muzzle = mesh(new THREE.SphereGeometry(0.13, 12, 10), muzzleMat, cannon, false);
    muzzle.position.set(0, 0, 0.70);
    muzzle.visible = false;
    const muzzlePoint = new THREE.Object3D();
    muzzlePoint.position.set(0, 0, 0.74);
    cannon.add(muzzlePoint);
    cannons.push(muzzlePoint);
    muzzles.push(muzzle);

    // Hover vent glow under each nacelle.
    const vent = mesh(new THREE.CircleGeometry(0.17, 20), hoverGlowMat, body, false);
    vent.rotation.x = Math.PI / 2;
    vent.position.set(sx * 0.88, 0.19, 0.25);
    hoverGlows.push(vent);
    const vent2 = mesh(new THREE.CircleGeometry(0.12, 18), hoverGlowMat, body, false);
    vent2.rotation.x = Math.PI / 2;
    vent2.position.set(sx * 0.80, 0.20, -0.55);
    hoverGlows.push(vent2);
  }

  // Belly hover glow + soft ground light pool (attached to root so it stays near the ground).
  const bellyVent = mesh(new THREE.CircleGeometry(0.26, 22), hoverGlowMat, body, false);
  bellyVent.rotation.x = Math.PI / 2;
  bellyVent.position.set(0, 0.08, -0.25);
  hoverGlows.push(bellyVent);

  // ---- Rear thrusters: twin cyan cores with violet glow ----
  const thrusters: THREE.Mesh[] = [];
  for (const sx of [-1, 1]) {
    const housing: Section[] = [
      { z: -1.30, x: sx * 0.27, w: 0.14, top: 0.13, bot: 0.12, y: 0.46, e: 2.2 },
      { z: -1.55, x: sx * 0.27, w: 0.15, top: 0.14, bot: 0.13, y: 0.46, e: 2.2 },
      { z: -1.70, x: sx * 0.27, w: 0.13, top: 0.12, bot: 0.11, y: 0.46, e: 2.2 },
    ];
    mesh(loft(housing, { capStart: false }), darkTrimMat);
    const core = mesh(new THREE.SphereGeometry(1, 16, 12), thrusterMat, body, false);
    core.scale.set(0.10, 0.10, 0.16);
    core.position.set(sx * 0.27, 0.46, -1.72);
    thrusters.push(core);
    const glow = mesh(new THREE.SphereGeometry(1, 16, 12), thrusterGlowMat, body, false);
    glow.scale.set(0.17, 0.17, 0.30);
    glow.position.set(sx * 0.27, 0.46, -1.78);
    thrusters.push(glow);
  }
  // Central rear thruster under the cowl.
  const midCore = mesh(new THREE.SphereGeometry(1, 16, 12), thrusterMat, body, false);
  midCore.scale.set(0.12, 0.09, 0.18);
  midCore.position.set(0, 0.34, -1.66);
  thrusters.push(midCore);

  const hoverLight = new THREE.PointLight(0x49dcff, 1.2, 5.5, 2);
  hoverLight.position.set(0, -0.1, 0);
  body.add(hoverLight);

  const groundGlow = new THREE.Mesh(G(new THREE.CircleGeometry(1.05, 28)), groundGlowMat);
  groundGlow.rotation.x = -Math.PI / 2;
  groundGlow.scale.set(1, 1.5, 1);
  groundGlow.position.y = 0.04;
  root.add(groundGlow);

  const seat = new THREE.Object3D();
  seat.name = "ghost-seat";
  seat.position.set(0, 0.5, -0.62);
  body.add(seat);

  const muzzleUntil: [number, number] = [0, 0];
  const flashMuzzle = (index: 0 | 1) => { muzzles[index].visible = true; muzzleUntil[index] = performance.now() + 70; };

  const update = (time: number, bob: number, bank: number, pitchTilt: number, boost: number, speed01: number) => {
    body.position.y = bob;
    body.rotation.z = bank;
    body.rotation.x = pitchTilt;
    const pulse = 0.85 + Math.sin(time * 9) * 0.15;
    const flare = (0.9 + boost * 1.6 + speed01 * 0.3) * pulse;
    for (let i = 0; i < thrusters.length; i++) {
      const t = thrusters[i];
      const glow = i % 2 === 1 && i < 4;
      const len = glow ? 0.30 : 0.16;
      t.scale.z = len * flare * (glow ? 1.25 : 1);
      t.position.z = (glow ? -1.78 : i === 4 ? -1.66 : -1.72) - len * (flare - 1) * 0.5;
    }
    thrusterMat.color.setRGB(0.44 + boost * 0.4, 0.94, 1.0);
    thrusterGlowMat.opacity = 0.4 + boost * 0.4;
    thrusterGlowMat.color.set(boost > 0.4 ? 0xb070ff : 0x8a5cff);
    for (const g of hoverGlows) (g.material as THREE.MeshBasicMaterial).opacity = 0.45 + 0.12 * pulse + boost * 0.2;
    groundGlowMat.opacity = 0.12 + 0.05 * pulse + boost * 0.1;
    hoverLight.intensity = 1.0 + 0.3 * pulse + boost * 1.2;
    const now = performance.now();
    for (const i of [0, 1] as const) if (muzzles[i].visible && now >= muzzleUntil[i]) muzzles[i].visible = false;
  };

  const dispose = () => {
    for (const g of geometries) g.dispose();
    for (const m of materials) m.dispose();
    for (const t of textures) t.dispose();
    root.clear();
  };

  return {
    root, body, seat,
    cannons: cannons as [THREE.Object3D, THREE.Object3D],
    muzzles: muzzles as [THREE.Mesh, THREE.Mesh],
    thrusters, hoverGlows, hoverLight,
    update, flashMuzzle, dispose,
  };
}
