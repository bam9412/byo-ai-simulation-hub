import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { resolveBaseCollisions, resolveCanyonWallCollision, terrainHeight } from "./terrain";
import { createEchoTankModel } from "./echoTankModel";

export type EchoRig = {
  root: THREE.Group;
  position: { x: number; z: number };
  update(dt: number, elapsed: number, player: { x: number; z: number }, chatOpen: boolean, obstacles?: readonly { x: number; z: number; r: number }[]): void;
  /** Combat: while knocked down the tank stops, settles and smokes; cleared on respawn (back at the start pad). */
  setKnockedDown(down: boolean): void;
  readonly knockedDown: boolean;
  /** World-space point at the end of the main cannon, used as the muzzle for Echo's shots. */
  muzzlePoint(): THREE.Vector3;
  dispose(): void;
};

// Expanded central-valley patrol oval: wide, scenic loop clear of Red Base (-32, 7),
// Blue Base (32, -8), the Rover pad (10, 14), and the canyon perimeter.
const LOOP_X = 20;
const LOOP_Z = 24;
const SPEED = 2.6;
const TANK_RADIUS = 2.6;
const VALLEY_LIMIT_X = 60;
const VALLEY_LIMIT_Z = 46;
const APPROACH_WAYPOINTS = [
  { x: -14, z: 27 },
  { x: 0, z: LOOP_Z },
] as const;

// Turret behaviour: track the player inside this radius, otherwise sweep/scan the canyon.
const TURRET_TRACK_RANGE = 24;
const TURRET_TURN_RATE = 1.5; // rad/s max slew speed (~86 deg/s), so the turret never snaps
const TURRET_SMOOTH = 3.2;    // exponential ease as it approaches its target angle

/** Smoothly slew `current` toward `target` along the shortest arc, capped at TURRET_TURN_RATE. */
export function slewAngle(current: number, target: number, dt: number): number {
  const delta = Math.atan2(Math.sin(target - current), Math.cos(target - current));
  const eased = delta * Math.min(1, dt * TURRET_SMOOTH);
  const maxStep = TURRET_TURN_RATE * dt;
  return current + THREE.MathUtils.clamp(eased, -maxStep, maxStep);
}

/** Side-to-side scanning patrol wave (~±58°, about ±1.0 rad) so the turret visibly sweeps the canyon. */
export function turretScanAngle(elapsed: number): number {
  return Math.sin(elapsed * 0.55) * 0.78 + Math.sin(elapsed * 0.19) * 0.25;
}

/**
 * Echo is the textured echo.glb split into `echo_hull` and `echo_turret` (turret pivot at the turret ring),
 * so her turret swivels independently of the hull. The baked PBR textures (base color, normal, metal/rough, emissive
 * cyan optics) are kept as authored. The solid procedural tank is only a fallback if the GLB fails to load.
 * The GLB's barrel and glacis point along local +Z, matching the patrol heading (atan2(vx, vz)), so no yaw flip.
 */
export function createEchoRig(startPos: { x: number; z: number } = { x: -22, z: 26 }): EchoRig {
  const root = new THREE.Group();
  root.name = "echo-rig";
  const fallback = createEchoTankModel();
  root.add(fallback.root);
  let disposed = false;
  let turret: THREE.Object3D | null = null;
  const owned: { dispose(): void }[] = [];
  new GLTFLoader().load("/models/canyon/echo.glb", gltf => {
    if (disposed) return;
    const model = gltf.scene;
    model.traverse(o => {
      if (!(o instanceof THREE.Mesh)) return;
      // Keep the authored normals + baked textures (detail lives in the texture maps).
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      for (const m of mats) {
        if (m instanceof THREE.MeshStandardMaterial) {
          m.envMapIntensity = 0.8;
          m.normalScale.set(1.15, 1.15);
        }
        owned.push(m);
        for (const key of ["map", "normalMap", "roughnessMap", "metalnessMap", "emissiveMap", "aoMap"] as const) {
          const tex = (m as unknown as Record<string, THREE.Texture | null>)[key];
          if (tex) owned.push(tex);
        }
      }
      o.castShadow = true; o.receiveShadow = true;
      owned.push(o.geometry);
    });
    model.scale.setScalar(4.2);
    model.rotation.y = 0; // GLB faces +Z (barrel + front glacis); patrol heading assumes local +Z forward
    model.updateMatrixWorld(true);
    const bb = new THREE.Box3().setFromObject(model);
    model.position.y = -bb.min.y;
    turret = model.getObjectByName("echo_turret") ?? null;
    fallback.root.visible = false;
    root.add(model);
  }, undefined, () => { /* keep the solid procedural fallback */ });

  const start = { x: startPos.x, z: startPos.z };
  const position = { x: start.x, z: start.z };
  root.position.set(position.x, terrainHeight(position.x, position.z), position.z);

  const useApproach = start.x < -10 && start.z > 16;
  let approachIndex = useApproach ? 0 : APPROACH_WAYPOINTS.length;
  let t = useApproach ? Math.PI / 2 : Math.atan2(start.z / LOOP_Z, start.x / LOOP_X);
  let heading = Math.PI / 2;
  let speed = 0;
  let turretYaw = 0;
  let pauseBlend = 0;
  let knockedDown = false;
  let downBlend = 0;
  const smoke: THREE.Mesh[] = [];
  const smokeMat = new THREE.MeshBasicMaterial({ color: "#3a3632", transparent: true, opacity: 0.0, depthWrite: false });
  const smokeGeo = new THREE.SphereGeometry(0.55, 8, 6);
  for (let i = 0; i < 5; i++) { const m = new THREE.Mesh(smokeGeo, smokeMat); m.visible = false; root.add(m); smoke.push(m); }
  let smokeClock = 0;

  return {
    root,
    position,
    setKnockedDown(down) {
      if (down === knockedDown) return;
      knockedDown = down;
      if (!down) {
        // Respawn cleanly at the start pad, hull upright, ready to patrol again.
        position.x = start.x; position.z = start.z;
        approachIndex = useApproach ? 0 : APPROACH_WAYPOINTS.length;
        t = useApproach ? Math.PI / 2 : Math.atan2(start.z / LOOP_Z, start.x / LOOP_X);
        heading = Math.PI / 2; speed = 0; pauseBlend = 0;
        root.rotation.set(0, heading, 0);
        root.position.set(position.x, terrainHeight(position.x, position.z), position.z);
      }
    },
    get knockedDown() { return knockedDown; },
    muzzlePoint() {
      root.updateMatrixWorld(true);
      const activeTurret = fallback.root.visible ? fallback.turretPivot : turret;
      const src = activeTurret ?? root;
      const origin = new THREE.Vector3();
      src.getWorldPosition(origin);
      const q = new THREE.Quaternion();
      src.getWorldQuaternion(q);
      const fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(q); fwd.y = 0;
      if (fwd.lengthSq() < 1e-6) fwd.set(0, 0, 1); else fwd.normalize();
      return origin.addScaledVector(fwd, 4.2).add(new THREE.Vector3(0, activeTurret ? 1.9 : 1.9, 0));
    },
    update(dt, elapsed, player, chatOpen, obstacles) {
      downBlend += ((knockedDown ? 1 : 0) - downBlend) * Math.min(1, dt * 5);
      smokeClock += dt;
      for (let i = 0; i < smoke.length; i++) {
        const m = smoke[i];
        m.visible = downBlend > 0.05;
        const u = (smokeClock * 0.45 + i / smoke.length) % 1;
        m.position.set(Math.sin(i * 2.1) * 0.6, 1.6 + u * 4.2, Math.cos(i * 1.7) * 0.6);
        m.scale.setScalar(0.6 + u * 1.6);
      }
      smokeMat.opacity = 0.42 * downBlend;
      root.rotation.z = downBlend * 0.07;
      root.rotation.x = downBlend * 0.05;
      if (knockedDown) {
        speed += (0 - speed) * Math.min(1, dt * 4);
        root.position.y = terrainHeight(position.x, position.z) - downBlend * 0.12;
        return;
      }
      const nearPlayer = Math.hypot(player.x - position.x, player.z - position.z) < 6.5;
      pauseBlend += ((nearPlayer || chatOpen ? 1 : 0) - pauseBlend) * Math.min(1, dt * 2.2);
      speed += (SPEED * (1 - pauseBlend) - speed) * Math.min(1, dt * 3);

      const prev = { x: position.x, z: position.z };
      let nextX = prev.x;
      let nextZ = prev.z;
      let vx = Math.sin(heading);
      let vz = Math.cos(heading);

      if (approachIndex < APPROACH_WAYPOINTS.length) {
        const target = APPROACH_WAYPOINTS[approachIndex];
        const dx = target.x - prev.x;
        const dz = target.z - prev.z;
        const dist = Math.hypot(dx, dz);
        if (dist > 0.01) {
          vx = dx / dist;
          vz = dz / dist;
        }
        const step = speed * dt;
        if (dist <= step + 0.5) {
          nextX = target.x;
          nextZ = target.z;
          approachIndex += 1;
        } else {
          nextX = prev.x + vx * step;
          nextZ = prev.z + vz * step;
        }
      } else {
        const arc = Math.hypot(LOOP_X * Math.sin(t), -LOOP_Z * Math.cos(t));
        t -= (speed * dt) / Math.max(0.1, arc);
        nextX = LOOP_X * Math.cos(t);
        nextZ = LOOP_Z * Math.sin(t);
        vx = LOOP_X * Math.sin(t);
        vz = -LOOP_Z * Math.cos(t);
      }

      const clamped = {
        x: THREE.MathUtils.clamp(nextX, -VALLEY_LIMIT_X, VALLEY_LIMIT_X),
        z: THREE.MathUtils.clamp(nextZ, -VALLEY_LIMIT_Z, VALLEY_LIMIT_Z),
      };
      const wallSafe = resolveCanyonWallCollision(prev, clamped, TANK_RADIUS);
      const safe = resolveBaseCollisions(prev, wallSafe, terrainHeight(wallSafe.x, wallSafe.z), TANK_RADIUS);
      position.x = safe.x;
      position.z = safe.z;
      // Valley boulders and tree trunks are solid for the tank too.
      if (obstacles) {
        for (let iter = 0; iter < 2; iter++) for (const o of obstacles) {
          const dx = position.x - o.x, dz = position.z - o.z, minD = o.r + TANK_RADIUS;
          const d = Math.hypot(dx, dz);
          if (d < minD) {
            const ux = d > 1e-4 ? dx / d : 1, uz = d > 1e-4 ? dz / d : 0;
            position.x = o.x + ux * minD; position.z = o.z + uz * minD;
          }
        }
      }
      root.position.set(position.x, terrainHeight(position.x, position.z), position.z);

      const want = Math.atan2(vx, vz);
      const diff = Math.atan2(Math.sin(want - heading), Math.cos(want - heading));
      heading += diff * Math.min(1, dt * 2.5);
      root.rotation.y = heading;

      // Independent turret: track the player within ~24 units, otherwise scan side to side.
      const px = player.x - position.x, pz = player.z - position.z;
      let turretWant: number;
      if (Math.hypot(px, pz) < TURRET_TRACK_RANGE) {
        turretWant = Math.atan2(px, pz) - heading; // yaw relative to the hull's facing
        turretWant = Math.atan2(Math.sin(turretWant), Math.cos(turretWant));
      } else {
        turretWant = turretScanAngle(elapsed);
      }
      turretYaw = slewAngle(turretYaw, turretWant, dt);
      const activeTurret = fallback.root.visible ? fallback.turretPivot : turret;
      if (activeTurret) activeTurret.rotation.y = turretYaw;
      if (fallback.root.visible) {
        for (const p of fallback.treadTextures) p.tex.offset.y -= speed * dt * 0.55;
      }
    },
    dispose() {
      disposed = true;
      smokeGeo.dispose(); smokeMat.dispose();
      fallback.dispose();
      for (const o of owned) o.dispose();
    },
  };
}
