
import * as THREE from "three";
import { terrainHeight } from "./terrain";
import { buildHardSurfaceDropship } from "./dropship";

/**
 * Orbital Station extras (Orbital theme only):
 *  - one elevated observation walkway in front of the north ("front") panoramic window, with end stairs
 *  - hard-surface Dropship dropship with integrated walkable troop bay, attached rear ramp and low skids
 *  - cohesive station props: cargo crates, supply pallets, weapon lockers, cryo pods, holo consoles,
 *    safety bollards and overhead docking gantry arms around the dropship bay.
 * Every placement keeps generous clearance from pickups, vehicles, player spawn and bot homes.
 */

export const ORBITAL_DROPSHIP = {
  x: 49,
  z: -36,
  /** rotation.y; local +Z (rear / ramp) maps to world (sin yaw, cos yaw) = (-1, 0): rear faces the station interior. */
  yaw: -Math.PI / 2,
  /** Target length of the GLB along its long axis (world units). */
  length: 17,
} as const;

export const ORBITAL_FRONT_WALKWAY = { z: -48.2, x0: -34, x1: 34, deckY: 3.3, width: 3.0 } as const;

type Obstacle = { x: number; z: number; r: number };

export type OrbitalExtrasHandle = {
  group: THREE.Group;
  colliderMeshes: THREE.Mesh[];
  worldObstacles: Obstacle[];
  dispose(): void;
};

export function buildOrbitalStationExtras(scene: THREE.Scene): OrbitalExtrasHandle {
  const group = new THREE.Group();
  group.name = "orbital-station-extras";
  const colliderMeshes: THREE.Mesh[] = [];
  const worldObstacles: Obstacle[] = [];
  const geos = new Set<THREE.BufferGeometry>();
  const mats = new Set<THREE.Material>();
  const lights: THREE.PointLight[] = [];
  const textures: THREE.Texture[] = [];

  const M = <T extends THREE.Material>(m: T): T => { mats.add(m); return m; };
  const deckMat = M(new THREE.MeshStandardMaterial({ color: "#7f93a9", metalness: 0.5, roughness: 0.42 }));
  const deckDarkMat = M(new THREE.MeshStandardMaterial({ color: "#56687c", metalness: 0.55, roughness: 0.4 }));
  const slateMat = M(new THREE.MeshStandardMaterial({ color: "#3f4d5e", metalness: 0.62, roughness: 0.36 }));
  const hullMat = M(new THREE.MeshStandardMaterial({ color: "#b9c6d4", metalness: 0.4, roughness: 0.38 }));
  const cyanMat = M(new THREE.MeshStandardMaterial({ color: "#67e8f9", emissive: "#22d3ee", emissiveIntensity: 1.3, roughness: 0.25 }));
  const amberMat = M(new THREE.MeshStandardMaterial({ color: "#fbbf24", emissive: "#f59e0b", emissiveIntensity: 0.9, roughness: 0.35 }));
  const oliveMat = M(new THREE.MeshStandardMaterial({ color: "#4b5540", metalness: 0.45, roughness: 0.5 }));
  const crateMat = M(new THREE.MeshStandardMaterial({ color: "#6d7a6a", metalness: 0.4, roughness: 0.52 }));
  const bayFloorMat = M(new THREE.MeshStandardMaterial({ color: "#4a5562", metalness: 0.55, roughness: 0.55 }));
  const seatMat = M(new THREE.MeshStandardMaterial({ color: "#2f3a33", metalness: 0.3, roughness: 0.7 }));
  const warmStripMat = M(new THREE.MeshStandardMaterial({ color: "#fff1d6", emissive: "#ffd9a0", emissiveIntensity: 1.4, roughness: 0.3 }));
  const glassMat = M(new THREE.MeshStandardMaterial({ color: "#7dd3fc", emissive: "#38bdf8", emissiveIntensity: 0.55, transparent: true, opacity: 0.55, roughness: 0.15, metalness: 0.2 }));
  const invisibleMat = M(new THREE.MeshBasicMaterial({ visible: false }));

  type Opts = { rx?: number; ry?: number; rz?: number; collide?: boolean; cast?: boolean; parent?: THREE.Object3D; name?: string };
  const box = (
    w: number, h: number, d: number, mat: THREE.Material, x: number, y: number, z: number, o: Opts = {},
  ) => {
    const g = new THREE.BoxGeometry(w, h, d); geos.add(g);
    const m = new THREE.Mesh(g, mat);
    m.position.set(x, y, z);
    m.rotation.set(o.rx ?? 0, o.ry ?? 0, o.rz ?? 0);
    m.castShadow = o.cast ?? true;
    m.receiveShadow = true;
    (o.parent ?? group).add(m);
    if (o.collide) colliderMeshes.push(m);
    if (o.name) m.name = o.name;
    return m;
  };
  const cyl = (rt: number, rb: number, h: number, mat: THREE.Material, x: number, y: number, z: number, o: Opts = {}) => {
    const g = new THREE.CylinderGeometry(rt, rb, h, 12); geos.add(g);
    const m = new THREE.Mesh(g, mat);
    m.position.set(x, y, z);
    m.rotation.set(o.rx ?? 0, o.ry ?? 0, o.rz ?? 0);
    m.castShadow = o.cast ?? true;
    m.receiveShadow = true;
    (o.parent ?? group).add(m);
    if (o.collide) colliderMeshes.push(m);
    return m;
  };

  // ---------------------------------------------------------------------------
  // 1. Front-window observation walkway (north panoramic window, z ~ -53.5)
  // ---------------------------------------------------------------------------
  {
    const w = ORBITAL_FRONT_WALKWAY;
    const len = w.x1 - w.x0;
    const cx = (w.x0 + w.x1) / 2;
    const deck = box(len, 0.32, w.width, deckMat, cx, w.deckY - 0.16, w.z, { collide: true, name: "orbital-front-walkway" });
    void deck;
    // Edge beams + cyan accent trim on both long edges
    for (const side of [-1, 1]) {
      const ez = w.z + side * (w.width / 2 - 0.06);
      box(len, 0.22, 0.14, slateMat, cx, w.deckY - 0.4, ez, { cast: false });
      box(len - 0.4, 0.06, 0.06, cyanMat, cx, w.deckY - 0.3, ez + side * 0.08, { cast: false });
    }
    // Slim support columns down to the deck
    for (let x = w.x0 + 3; x <= w.x1 - 3; x += 8.5) {
      const g = terrainHeight(x, w.z);
      const h = w.deckY - 0.32 - g;
      for (const side of [-1, 1]) {
        box(0.34, h, 0.34, slateMat, x, g + h / 2, w.z + side * (w.width / 2 - 0.35), { collide: true });
      }
      box(w.width - 0.4, 0.16, 0.22, slateMat, x, w.deckY - 0.42, w.z, { cast: false });
    }
    // Guardrails: station-side (south) rail full length; window-side rail lower kick + handrail
    for (const side of [-1, 1]) {
      const rz = w.z + side * (w.width / 2 - 0.05);
      box(len, 0.08, 0.08, hullMat, cx, w.deckY + 1.02, rz, { cast: false });
      box(len, 0.04, 0.05, cyanMat, cx, w.deckY + 0.56, rz, { cast: false });
      for (let x = w.x0 + 0.4; x <= w.x1 - 0.4; x += 3.4) {
        box(0.08, 1.02, 0.08, slateMat, x, w.deckY + 0.51, rz, { cast: false });
      }
    }
    // End stairs descending toward the station interior (+z), 0.33 rise per step
    const steps = 10;
    const tread = 0.62;
    for (const end of [-1, 1]) {
      const sx = end === -1 ? w.x0 + 1.6 : w.x1 - 1.6;
      const zStart = w.z + w.width / 2;
      for (let i = 1; i <= steps; i++) {
        const top = w.deckY * (1 - i / steps);
        const zc = zStart + (i - 0.5) * tread;
        const g = terrainHeight(sx, zc) - 0.3;
        const h = Math.max(0.2, top - g);
        box(2.6, h, tread + 0.02, deckMat, sx, g + h / 2, zc, { collide: true, name: "orbital-front-walkway-step" });
        box(2.5, 0.04, 0.08, cyanMat, sx, top + 0.02, zc + tread / 2 - 0.05, { cast: false });
      }
      // Stair stringers / handrails
      const runLen = steps * tread;
      const slope = Math.atan2(w.deckY, runLen);
      const zMid = zStart + runLen / 2;
      for (const side of [-1, 1]) {
        const rail = box(0.08, 0.08, Math.hypot(runLen, w.deckY) + 0.2, hullMat, sx + side * 1.36, w.deckY / 2 + 0.95, zMid, { cast: false });
        rail.rotation.x = slope;
        for (const t of [0.15, 0.5, 0.85]) {
          const zz = zStart + runLen * t;
          const top = w.deckY * (1 - t);
          box(0.07, 0.95, 0.07, slateMat, sx + side * 1.36, top + 0.47, zz, { cast: false });
        }
      }
    }
    // Walkway end caps connecting deck to the top step
    for (const end of [-1, 1]) {
      const sx = end === -1 ? w.x0 + 1.6 : w.x1 - 1.6;
      box(2.6, 0.3, 0.5, deckMat, sx, w.deckY - 0.15, w.z + w.width / 2 + 0.2, { collide: true });
    }
  }

  // ---------------------------------------------------------------------------
  // 2. Hard-surface Dropship dropship: one procedural ship with integrated troop bay,
  //    attached rear ramp, low skids, and matching collision.
  // ---------------------------------------------------------------------------
  {
    const built = buildHardSurfaceDropship();
    const ship = built.group;
    ship.position.set(ORBITAL_DROPSHIP.x, terrainHeight(ORBITAL_DROPSHIP.x, ORBITAL_DROPSHIP.z), ORBITAL_DROPSHIP.z);
    ship.rotation.y = ORBITAL_DROPSHIP.yaw;
    group.add(ship);
    for (const g of built.geos) geos.add(g);
    for (const m of built.mats) mats.add(m);
    for (const t of built.textures) textures.push(t);
    for (const l of built.lights) lights.push(l);
    colliderMeshes.push(...built.colliders);

    // Wing / nacelle footprint blockers (so players and bots don't walk through the engine pods)
    ship.updateMatrixWorld(true);
    for (const side of [-1, 1]) {
      const v = new THREE.Vector3(side * 5.15, 0, -0.35).applyMatrix4(ship.matrixWorld);
      worldObstacles.push({ x: v.x, z: v.z, r: 1.6 });
      const rr = new THREE.Vector3(side * 3.85, 0, 5.15).applyMatrix4(ship.matrixWorld);
      worldObstacles.push({ x: rr.x, z: rr.z, r: 1.1 });
    }
  }

  // ---------------------------------------------------------------------------
  // 3. Station props around the dropship bay (east side), clear of spawns/pickups
  // ---------------------------------------------------------------------------
  const crate = (x: number, z: number, s: number, ry: number, mat: THREE.Material = crateMat) => {
    const g = terrainHeight(x, z);
    box(s, s * 0.85, s, mat, x, g + s * 0.425, z, { ry, collide: true });
    box(s * 1.02, 0.08, s * 0.18, amberMat, x, g + s * 0.62, z, { ry, cast: false });
    worldObstacles.push({ x, z, r: s * 0.75 });
  };
  const pallet = (x: number, z: number, ry: number) => {
    const g = terrainHeight(x, z);
    box(2.4, 0.18, 1.8, slateMat, x, g + 0.09, z, { ry });
    box(1.0, 0.9, 1.5, crateMat, x - 0.55, g + 0.63, z, { ry, collide: true });
    box(1.0, 0.9, 1.5, oliveMat, x + 0.55, g + 0.63, z, { ry, collide: true });
    box(1.0, 0.8, 1.4, crateMat, x, g + 1.48, z, { ry: ry + 0.1, collide: true });
    worldObstacles.push({ x, z, r: 1.6 });
  };
  const locker = (x: number, z: number, ry: number) => {
    const g = terrainHeight(x, z);
    box(1.3, 2.3, 0.7, slateMat, x, g + 1.15, z, { ry, collide: true });
    box(1.1, 0.08, 0.04, cyanMat, x, g + 2.0, z, { ry, cast: false });
    box(0.5, 0.9, 0.05, hullMat, x, g + 1.2, z, { ry, cast: false });
    worldObstacles.push({ x, z, r: 0.9 });
  };
  const cryoPod = (x: number, z: number, ry: number) => {
    const g = terrainHeight(x, z);
    box(1.1, 0.3, 1.0, slateMat, x, g + 0.15, z, { ry });
    cyl(0.48, 0.52, 2.2, hullMat, x, g + 1.4, z, { ry, collide: true });
    box(0.5, 1.4, 0.08, glassMat, x + Math.sin(ry) * 0.48, g + 1.5, z + Math.cos(ry) * 0.48, { ry, cast: false });
    worldObstacles.push({ x, z, r: 0.75 });
  };
  const holoConsole = (x: number, z: number, ry: number) => {
    const g = terrainHeight(x, z);
    box(1.4, 0.95, 0.7, slateMat, x, g + 0.475, z, { ry, collide: true });
    const holo = box(1.1, 0.7, 0.04, glassMat, x, g + 1.45, z, { ry, cast: false });
    holo.rotation.x = -0.35;
    worldObstacles.push({ x, z, r: 0.95 });
  };
  const bollard = (x: number, z: number) => {
    const g = terrainHeight(x, z);
    cyl(0.14, 0.18, 0.95, slateMat, x, g + 0.475, z, { collide: true });
    cyl(0.16, 0.16, 0.1, amberMat, x, g + 0.8, z, { cast: false });
    worldObstacles.push({ x, z, r: 0.3 });
  };

  // Dropship bay: ship spans roughly x 40.5..57.5, z -39.5..-32.5 (fuselage), wings to z ~ -41/-31.
  pallet(58.5, -27.5, 0.2);
  crate(60.6, -29.2, 1.2, 0.5);
  crate(60.2, -27.4, 0.9, 1.1, oliveMat);
  locker(61.5, -40.5, -Math.PI / 2);
  locker(61.5, -42.2, -Math.PI / 2);
  cryoPod(57.5, -45.5, 0.3);
  cryoPod(59.2, -45.8, -0.2);
  holoConsole(40.5, -28.0, Math.PI * 0.8);
  // Safety bollards marking the bay approach lane (rear ramp faces -x toward the station)
  for (const [bx, bz] of [[37.5, -31.0], [37.5, -41.0], [34.5, -31.0], [34.5, -41.0]] as const) bollard(bx, bz);
  // Overhead docking gantry arms reaching over the dropship from the east bulkhead
  for (const gz of [-32.0, -40.0]) {
    box(9.5, 0.55, 0.7, slateMat, 61.5, 8.6, gz, { cast: false });
    box(0.8, 0.8, 0.8, hullMat, 57.0, 8.2, gz, { cast: false });
    box(0.12, 1.6, 0.12, slateMat, 57.0, 7.1, gz, { cast: false });
    box(6.0, 0.06, 0.1, cyanMat, 61.5, 8.28, gz, { cast: false });
    box(1.0, 8.6, 1.0, slateMat, 66.0, 4.3, gz, { cast: false });
  }
  // Bay flood lights
  for (const [lx, lz] of [[44, -30], [55, -42]] as const) {
    const l = new THREE.PointLight(0xe6f2ff, 7, 18, 1.3);
    l.position.set(lx, 6.5, lz);
    group.add(l);
    lights.push(l);
  }

  // A few props along the front walkway ends and side alcoves (clear of pickups/spawns)
  crate(-40.5, -44.5, 1.3, 0.3);
  crate(-42.2, -43.6, 1.0, 0.9, oliveMat);
  pallet(41.5, -45.0, -0.2);
  locker(-44.0, 40.0, Math.PI / 2);
  cryoPod(-41.5, 42.5, 0.6);
  holoConsole(43.0, 41.5, Math.PI);

  scene.add(group);
  return {
    group,
    colliderMeshes,
    worldObstacles,
    dispose() {
      scene.remove(group);
      for (const l of lights) group.remove(l);
      for (const g of geos) g.dispose();
      for (const m of mats) m.dispose();
      for (const t of textures) t.dispose();
    },
  };
}
