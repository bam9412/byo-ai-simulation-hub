// Procedural 3D weapon viewmodels/world models, grenade meshes, pickup pads, and Web Audio SFX.
import * as THREE from "three";
import { GRENADES, WEAPONS, type GrenadeType, type WeaponId } from "./weapons";

export interface WeaponModel {
  root: THREE.Group;
  muzzle: THREE.Mesh;
  dispose: () => void;
}

export function createWeaponModel(id: WeaponId): WeaponModel {
  const root = new THREE.Group();
  const geos: THREE.BufferGeometry[] = [];
  const mats: THREE.Material[] = [];

  const part = (
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    x: number,
    y: number,
    z: number,
    rx = 0,
    ry = 0,
    rz = 0,
  ) => {
    geos.push(geo);
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    if (rx || ry || rz) m.rotation.set(rx, ry, rz);
    m.castShadow = true;
    root.add(m);
    return m;
  };

  const darkMetal = new THREE.MeshStandardMaterial({ color: "#2d3339", metalness: 0.75, roughness: 0.34 });
  const polymer = new THREE.MeshStandardMaterial({ color: "#1c2024", metalness: 0.25, roughness: 0.74 });
  const silver = new THREE.MeshStandardMaterial({ color: "#a5b0ba", metalness: 0.85, roughness: 0.26 });
  const olive = new THREE.MeshStandardMaterial({ color: "#4e5f3d", metalness: 0.35, roughness: 0.62 });
  const cyanGlow = new THREE.MeshStandardMaterial({ color: "#4be8ff", emissive: "#28d6f5", emissiveIntensity: 1.5, roughness: 0.2 });
  const flashColor = id === "sniper" ? "#b8f4ff" : id === "rocket" ? "#ff8b2c" : "#ffe48f";
  const flashMat = new THREE.MeshBasicMaterial({ color: flashColor, transparent: true, opacity: 0.92, blending: THREE.AdditiveBlending, depthWrite: false });
  mats.push(darkMetal, polymer, silver, olive, cyanGlow, flashMat);

  let muzzleZ = -0.58;
  let muzzleY = 0.03;

  if (id === "ar") {
    // Classic Glow AR-5 Assault Rifle
    part(new THREE.BoxGeometry(0.11, 0.14, 0.62), darkMetal, 0, 0.02, -0.02);
    part(new THREE.BoxGeometry(0.095, 0.08, 0.44), polymer, 0, 0.095, -0.06);
    part(new THREE.BoxGeometry(0.085, 0.05, 0.28), silver, 0, 0.015, -0.34);
    part(new THREE.CylinderGeometry(0.022, 0.022, 0.32, 8), darkMetal, 0, 0.03, -0.44, Math.PI / 2);
    part(new THREE.BoxGeometry(0.056, 0.028, 0.065), cyanGlow, 0, 0.132, 0.04, -0.42);
    part(new THREE.BoxGeometry(0.075, 0.17, 0.09), polymer, 0, -0.1, 0.06, 0.22);
    part(new THREE.BoxGeometry(0.095, 0.14, 0.26), polymer, 0, 0.0, 0.34);
    muzzleZ = -0.62;
    muzzleY = 0.03;
  } else if (id === "pistol") {
    // Heavy M6D Magnum Pistol
    part(new THREE.BoxGeometry(0.085, 0.09, 0.36), silver, 0, 0.05, -0.08);
    part(new THREE.BoxGeometry(0.075, 0.055, 0.34), darkMetal, 0, -0.01, -0.07);
    part(new THREE.BoxGeometry(0.09, 0.03, 0.11), polymer, 0, 0.095, -0.14); // top rail/sight
    part(new THREE.BoxGeometry(0.065, 0.16, 0.085), polymer, 0, -0.1, 0.05, 0.24);
    part(new THREE.CylinderGeometry(0.018, 0.018, 0.08, 8), darkMetal, 0, 0.05, -0.28, Math.PI / 2);
    part(new THREE.BoxGeometry(0.02, 0.016, 0.016), cyanGlow, 0, 0.112, -0.21);
    muzzleZ = -0.34;
    muzzleY = 0.05;
  } else if (id === "sniper") {
    // SRS99 Long-Barrel Sniper Rifle with tall optical scope
    part(new THREE.BoxGeometry(0.09, 0.11, 0.56), darkMetal, 0, 0.01, 0.02);
    part(new THREE.CylinderGeometry(0.018, 0.022, 0.78, 10), silver, 0, 0.03, -0.58, Math.PI / 2);
    part(new THREE.BoxGeometry(0.05, 0.045, 0.11), darkMetal, 0, 0.03, -0.96); // muzzle brake
    part(new THREE.CylinderGeometry(0.032, 0.028, 0.28, 10), darkMetal, 0, 0.135, -0.08, Math.PI / 2); // scope body
    part(new THREE.CylinderGeometry(0.026, 0.026, 0.02, 10), cyanGlow, 0, 0.135, -0.22, Math.PI / 2); // scope lens
    part(new THREE.BoxGeometry(0.04, 0.06, 0.03), polymer, 0, 0.085, -0.04); // scope mount
    part(new THREE.BoxGeometry(0.04, 0.06, 0.03), polymer, 0, 0.085, -0.14);
    part(new THREE.BoxGeometry(0.065, 0.16, 0.08), polymer, 0, -0.1, 0.12, 0.22);
    part(new THREE.BoxGeometry(0.08, 0.12, 0.3), polymer, 0, -0.01, 0.38);
    muzzleZ = -1.04;
    muzzleY = 0.03;
  } else {
    // SPNKr Twin-Tube Rocket Launcher
    part(new THREE.CylinderGeometry(0.078, 0.078, 0.96, 12), olive, -0.075, 0.05, -0.14, Math.PI / 2);
    part(new THREE.CylinderGeometry(0.078, 0.078, 0.96, 12), olive, 0.075, 0.05, -0.14, Math.PI / 2);
    part(new THREE.CylinderGeometry(0.088, 0.088, 0.06, 12), darkMetal, -0.075, 0.05, -0.62, Math.PI / 2);
    part(new THREE.CylinderGeometry(0.088, 0.088, 0.06, 12), darkMetal, 0.075, 0.05, -0.62, Math.PI / 2);
    part(new THREE.BoxGeometry(0.24, 0.16, 0.24), darkMetal, 0, 0.02, 0.04);
    part(new THREE.BoxGeometry(0.07, 0.09, 0.18), polymer, -0.16, 0.12, -0.08); // side optic
    part(new THREE.BoxGeometry(0.05, 0.04, 0.02), cyanGlow, -0.16, 0.12, -0.17);
    part(new THREE.BoxGeometry(0.07, 0.16, 0.08), polymer, 0, -0.11, 0.02, 0.18);
    muzzleZ = -0.68;
    muzzleY = 0.05;
  }

  const muzzleGeo = new THREE.ConeGeometry(id === "rocket" ? 0.14 : 0.075, id === "rocket" ? 0.34 : 0.22, 6);
  geos.push(muzzleGeo);
  const muzzle = new THREE.Mesh(muzzleGeo, flashMat);
  muzzle.position.set(0, muzzleY, muzzleZ);
  muzzle.rotation.x = -Math.PI / 2;
  muzzle.visible = false;
  root.add(muzzle);

  return {
    root,
    muzzle,
    dispose() {
      for (const g of geos) g.dispose();
      for (const m of mats) m.dispose();
    },
  };
}

export function createGrenadeMesh(type: GrenadeType): { mesh: THREE.Group; lightMat?: THREE.MeshBasicMaterial; dispose: () => void } {
  const group = new THREE.Group();
  const geos: THREE.BufferGeometry[] = [];
  const mats: THREE.Material[] = [];

  if (type === "frag") {
    const bodyGeo = new THREE.DodecahedronGeometry(0.14, 0);
    const bandGeo = new THREE.CylinderGeometry(0.145, 0.145, 0.04, 10);
    const bodyMat = new THREE.MeshStandardMaterial({ color: "#5c7a44", metalness: 0.55, roughness: 0.45 });
    const bandMat = new THREE.MeshStandardMaterial({ color: "#d6a438", metalness: 0.7, roughness: 0.35 });
    geos.push(bodyGeo, bandGeo);
    mats.push(bodyMat, bandMat);
    group.add(new THREE.Mesh(bodyGeo, bodyMat));
    group.add(new THREE.Mesh(bandGeo, bandMat));
    return {
      mesh: group,
      dispose() {
        for (const g of geos) g.dispose();
        for (const m of mats) m.dispose();
      },
    };
  }

  // Plasma grenade: glowing electric-blue Hover orb
  const coreGeo = new THREE.IcosahedronGeometry(0.13, 1);
  const glowGeo = new THREE.SphereGeometry(0.22, 10, 8);
  const coreMat = new THREE.MeshBasicMaterial({ color: "#7ff4ff" });
  const glowMat = new THREE.MeshBasicMaterial({
    color: "#18c8ff",
    transparent: true,
    opacity: 0.58,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  geos.push(coreGeo, glowGeo);
  mats.push(coreMat, glowMat);
  group.add(new THREE.Mesh(coreGeo, coreMat));
  group.add(new THREE.Mesh(glowGeo, glowMat));
  return {
    mesh: group,
    lightMat: glowMat,
    dispose() {
      for (const g of geos) g.dispose();
      for (const m of mats) m.dispose();
    },
  };
}

export function createPickupPadMesh(kind: "weapon" | "grenade", item: WeaponId | GrenadeType): {
  root: THREE.Group;
  spinner: THREE.Group;
  ring: THREE.Mesh;
  dispose: () => void;
} {
  const root = new THREE.Group();
  const spinner = new THREE.Group();
  const geos: THREE.BufferGeometry[] = [];
  const mats: THREE.Material[] = [];
  let childDispose: (() => void) | null = null;

  const accent =
    kind === "weapon"
      ? WEAPONS[item as WeaponId].color
      : GRENADES[item as GrenadeType].color;

  const padGeo = new THREE.CylinderGeometry(0.75, 0.88, 0.14, 16);
  const padMat = new THREE.MeshStandardMaterial({ color: "#2b3036", metalness: 0.72, roughness: 0.38 });
  const ringGeo = new THREE.RingGeometry(0.55, 0.74, 24);
  const ringMat = new THREE.MeshBasicMaterial({
    color: accent,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.85,
  });
  geos.push(padGeo, ringGeo);
  mats.push(padMat, ringMat);

  const pad = new THREE.Mesh(padGeo, padMat);
  pad.position.y = 0.07;
  pad.receiveShadow = true;
  root.add(pad);

  const ring = new THREE.Mesh(ringGeo, ringMat);
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.15;
  root.add(ring);

  spinner.position.y = 0.85;
  if (kind === "weapon") {
    const model = createWeaponModel(item as WeaponId);
    model.root.scale.setScalar(1.35);
    spinner.add(model.root);
    childDispose = model.dispose;
  } else {
    const g1 = createGrenadeMesh(item as GrenadeType);
    g1.mesh.scale.setScalar(1.55);
    g1.mesh.position.x = -0.18;
    const g2 = createGrenadeMesh(item as GrenadeType);
    g2.mesh.scale.setScalar(1.55);
    g2.mesh.position.set(0.18, 0.06, 0.08);
    spinner.add(g1.mesh, g2.mesh);
    childDispose = () => {
      g1.dispose();
      g2.dispose();
    };
  }
  root.add(spinner);

  return {
    root,
    spinner,
    ring,
    dispose() {
      childDispose?.();
      for (const g of geos) g.dispose();
      for (const m of mats) m.dispose();
    },
  };
}

// Synthesized Web Audio SFX (lazy singleton AudioContext, silent if blocked/unavailable)
let sfxCtx: AudioContext | null = null;
function getAudioCtx(): AudioContext | null {
  if (typeof window === "undefined") return null;
  const Ctor = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  if (!sfxCtx) {
    try {
      sfxCtx = new Ctor();
    } catch {
      return null;
    }
  }
  if (sfxCtx.state === "suspended") {
    void sfxCtx.resume().catch(() => {});
  }
  return sfxCtx;
}

export function playWeaponSound(id: WeaponId): void {
  const ctx = getAudioCtx();
  if (!ctx) return;
  const t = ctx.currentTime;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.connect(gain);
  gain.connect(ctx.destination);

  if (id === "ar") {
    osc.type = "sawtooth";
    osc.frequency.setValueAtTime(240, t);
    osc.frequency.exponentialRampToValueAtTime(70, t + 0.075);
    gain.gain.setValueAtTime(0.09, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.08);
    osc.start(t);
    osc.stop(t + 0.085);
  } else if (id === "pistol") {
    osc.type = "triangle";
    osc.frequency.setValueAtTime(420, t);
    osc.frequency.exponentialRampToValueAtTime(95, t + 0.11);
    gain.gain.setValueAtTime(0.16, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.12);
    osc.start(t);
    osc.stop(t + 0.125);
  } else if (id === "sniper") {
    osc.type = "sawtooth";
    osc.frequency.setValueAtTime(680, t);
    osc.frequency.exponentialRampToValueAtTime(52, t + 0.24);
    gain.gain.setValueAtTime(0.22, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.26);
    osc.start(t);
    osc.stop(t + 0.27);
  } else {
    // Rocket launch whoosh + thump
    osc.type = "sawtooth";
    osc.frequency.setValueAtTime(140, t);
    osc.frequency.exponentialRampToValueAtTime(42, t + 0.28);
    gain.gain.setValueAtTime(0.18, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.3);
    osc.start(t);
    osc.stop(t + 0.31);
  }
}

export function playExplosionSound(kind: "rocket" | "frag" | "plasma"): void {
  const ctx = getAudioCtx();
  if (!ctx) return;
  const t = ctx.currentTime;

  // Low boom oscillator
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = kind === "plasma" ? "sine" : "sawtooth";
  osc.frequency.setValueAtTime(kind === "plasma" ? 310 : 120, t);
  osc.frequency.exponentialRampToValueAtTime(kind === "plasma" ? 55 : 28, t + 0.42);
  gain.gain.setValueAtTime(0.24, t);
  gain.gain.exponentialRampToValueAtTime(0.001, t + 0.45);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(t);
  osc.stop(t + 0.46);

  // Short noise burst
  const len = Math.floor(ctx.sampleRate * 0.28);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const noise = ctx.createBufferSource();
  noise.buffer = buf;
  const filter = ctx.createBiquadFilter();
  filter.type = kind === "plasma" ? "bandpass" : "lowpass";
  filter.frequency.setValueAtTime(kind === "plasma" ? 1200 : 520, t);
  const ng = ctx.createGain();
  ng.gain.setValueAtTime(0.18, t);
  ng.gain.exponentialRampToValueAtTime(0.001, t + 0.28);
  noise.connect(filter);
  filter.connect(ng);
  ng.connect(ctx.destination);
  noise.start(t);
}

export function playGrenadeBounce(): void {
  const ctx = getAudioCtx();
  if (!ctx) return;
  const t = ctx.currentTime;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = "triangle";
  osc.frequency.setValueAtTime(920, t);
  osc.frequency.exponentialRampToValueAtTime(380, t + 0.045);
  gain.gain.setValueAtTime(0.08, t);
  gain.gain.exponentialRampToValueAtTime(0.001, t + 0.05);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(t);
  osc.stop(t + 0.055);
}

export function playPlasmaStick(): void {
  const ctx = getAudioCtx();
  if (!ctx) return;
  const t = ctx.currentTime;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = "sine";
  osc.frequency.setValueAtTime(620, t);
  osc.frequency.exponentialRampToValueAtTime(1480, t + 0.22);
  gain.gain.setValueAtTime(0.12, t);
  gain.gain.exponentialRampToValueAtTime(0.001, t + 0.24);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(t);
  osc.stop(t + 0.25);
}

export function playPickupSound(): void {
  const ctx = getAudioCtx();
  if (!ctx) return;
  const t = ctx.currentTime;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = "sine";
  osc.frequency.setValueAtTime(520, t);
  osc.frequency.setValueAtTime(780, t + 0.06);
  gain.gain.setValueAtTime(0.1, t);
  gain.gain.exponentialRampToValueAtTime(0.001, t + 0.16);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(t);
  osc.stop(t + 0.17);
}
