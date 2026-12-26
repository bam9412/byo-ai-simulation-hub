import * as THREE from "three";
import { createVehiclePoser, type VehiclePoseKind } from "./vehiclePose";

export type TrooperClipKey = "idle" | "walk" | "jump" | "walkUnarmed" | "jumpUnarmed";
export type TrooperAssets = { model: THREE.Group; clips: Partial<Record<TrooperClipKey, THREE.AnimationClip>>; cloneModel: (root: THREE.Object3D) => THREE.Object3D };
export const TROOPER_GROUND_OFFSET = .34; // matches the procedural figure root offset used by local, remote, and bot figures

/** World-space drop applied to hand-mounted rifles. */
export const RIFLE_LOWER_Y = .05;

export function orientRifleToHands(rifle: THREE.Object3D, rightHand: THREE.Bone, leftHand: THREE.Bone, fallback = new THREE.Vector3(-.169, .926, .338), shoulderRoot?: THREE.Object3D) {
  rightHand.updateWorldMatrix(true, true); leftHand.updateWorldMatrix(true, false);
  const rightWorld = rightHand.getWorldPosition(new THREE.Vector3());
  const leftWorld = leftHand.getWorldPosition(new THREE.Vector3());
  const direction = rightHand.worldToLocal(leftWorld.clone()).normalize(); // worldToLocal mutates its argument
  if (!Number.isFinite(direction.length()) || direction.lengthSq() < .5) direction.copy(fallback).normalize();
  if (!shoulderRoot) { shoulderRoot = rightHand; while (shoulderRoot.parent && !shoulderRoot.getObjectByName("mixamorigLeftShoulder")) shoulderRoot = shoulderRoot.parent; }
  const leftShoulder = shoulderRoot.getObjectByName("mixamorigLeftShoulder") ?? null;
  const rightShoulder = shoulderRoot.getObjectByName("mixamorigRightShoulder") ?? null;
  let forwardWorld = new THREE.Vector3(0, 0, -1);
  const hasShoulders = !!leftShoulder && !!rightShoulder;
  if (hasShoulders && leftShoulder && rightShoulder) {
    const across = leftShoulder.getWorldPosition(new THREE.Vector3()).sub(rightShoulder.getWorldPosition(new THREE.Vector3()));
    forwardWorld.crossVectors(across, new THREE.Vector3(0, 1, 0)).setY(0).normalize();
    if (forwardWorld.lengthSq() < .5) forwardWorld.set(0, 0, -1);
    const toSupport = leftWorld.clone().sub(rightWorld).normalize();
    if (toSupport.lengthSq() > 1e-4 && toSupport.dot(forwardWorld) > -0.2) {
      forwardWorld = rightHand.worldToLocal(rightWorld.clone().add(toSupport)).normalize();
    }
  }
  if (hasShoulders) direction.copy(forwardWorld);
  const up = rightHand.worldToLocal(rightWorld.clone().add(new THREE.Vector3(0, 1, 0))).normalize();
  const z = direction.clone().negate();
  const y = up.addScaledVector(z, -up.dot(z)).normalize();
  const x = y.clone().cross(z).normalize(); y.copy(z).cross(x).normalize();
  rifle.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
  const worldScale = rightHand.getWorldScale(new THREE.Vector3());
  rifle.scale.set(.976 / worldScale.x, .976 / worldScale.y, .976 / worldScale.z);
  rifle.position.copy(new THREE.Vector3(0, -.2 * rifle.scale.y, .03 * rifle.scale.z).negate().applyQuaternion(rifle.quaternion));
  // Lower the rifle slightly in world space so it rests in the front hand and clears the helmet top while walking.
  if (rifle.parent) {
    rifle.parent.updateWorldMatrix(true, false);
    const world = rifle.parent.localToWorld(rifle.position.clone());
    world.y -= RIFLE_LOWER_Y;
    rifle.position.copy(rifle.parent.worldToLocal(world));
  }
  return { direction, rightWorld, leftWorld };
}

export function sanitizeRootMotion(clip: THREE.AnimationClip): THREE.AnimationClip {
  const copy = clip.clone();
  for (const track of copy.tracks) {
    if (!/(?:^|[.:])mixamorigHips\.position$/i.test(track.name)) continue;
    const values = track.values;
    const size = track.getValueSize();
    const x = values[0], z = values[2];
    for (let i = 0; i < values.length; i += size) { values[i] = x; if (size > 2) values[i + 2] = z; }
  }
  return copy;
}

export function normalizeModel(root: THREE.Object3D, targetHeight = 1.9) {
  root.updateMatrixWorld(true);
  const bounds = new THREE.Box3();
  root.traverse(o => { if (o instanceof THREE.SkinnedMesh) { o.computeBoundingBox(); if (o.boundingBox) bounds.union(o.boundingBox.clone().applyMatrix4(o.matrixWorld)); } });
  if (bounds.isEmpty() || bounds.max.y <= bounds.min.y) return { scale: 1, offsetY: 0 };
  const scale = targetHeight / (bounds.max.y - bounds.min.y);
  return { scale, offsetY: -bounds.min.y * scale };
}

export function animatedModelMinY(root: THREE.Object3D, rigRoot: THREE.Object3D) {
  rigRoot.updateMatrixWorld(true);
  root.updateMatrixWorld(true);
  let minY = Infinity;
  root.traverse(o => {
    const mesh = o as THREE.SkinnedMesh;
    if (!mesh.isSkinnedMesh) return;
    const vertex = new THREE.Vector3();
    for (let i = 0; i < mesh.geometry.attributes.position.count; i++) {
      mesh.getVertexPosition(i, vertex);
      vertex.applyMatrix4(mesh.matrixWorld);
      minY = Math.min(minY, rigRoot.worldToLocal(vertex).y);
    }
  });
  return minY;
}

export function detectFacing(root: THREE.Object3D): 1 | -1 {
  root.updateMatrixWorld(true);
  const left = root.getObjectByName("mixamorigLeftToeBase"), right = root.getObjectByName("mixamorigRightToeBase");
  const lf = left?.getWorldPosition(new THREE.Vector3()), rf = right?.getWorldPosition(new THREE.Vector3());
  const hips = root.getObjectByName("mixamorigHips")?.getWorldPosition(new THREE.Vector3());
  return lf && rf && hips ? ((lf.z + rf.z) / 2 > hips.z ? 1 : -1) : 1;
}

export function chooseTrooperState(moving: boolean, airborne: boolean): "idle" | "walk" | "jump" {
  return airborne ? "jump" : moving ? "walk" : "idle";
}

let cached: Promise<TrooperAssets | null> | null = null;
export function loadTrooperAssets(): Promise<TrooperAssets | null> {
  if (cached) return cached;
  cached = (async () => {
    try {
      const [{ FBXLoader }, skeletonUtils] = await Promise.all([
        import("three/examples/jsm/loaders/FBXLoader.js"),
        import("three/examples/jsm/utils/SkeletonUtils.js"),
      ]);
      const loader = new FBXLoader();
      const load = (url: string) => new Promise<THREE.Group>((resolve, reject) => loader.load(url, resolve, undefined, reject));
      const model = await load("/models/trooper/trooper-idle.fbx");
      const clips: TrooperAssets["clips"] = { idle: model.animations[0]?.clone() };
      const required = await Promise.all([load("/models/trooper/trooper-walk.fbx"), load("/models/trooper/trooper-jump.fbx")]);
      clips.walk = required[0].animations[0] && sanitizeRootMotion(required[0].animations[0]);
      clips.jump = required[1].animations[0] && sanitizeRootMotion(required[1].animations[0]);
      for (const [key, file] of [["walkUnarmed", "trooper-walk-unarmed.fbx"], ["jumpUnarmed", "trooper-jump-unarmed.fbx"]] as const) {
        try { const fbx = await load(`/models/trooper/${file}`); if (fbx.animations[0]) clips[key] = sanitizeRootMotion(fbx.animations[0]); } catch { /* optional future clips */ }
      }
      const cloneModel = skeletonUtils.clone as (root: THREE.Object3D) => THREE.Object3D;
      if (!clips.idle || !clips.walk || !clips.jump) return null;
      return { model, clips, cloneModel };
    } catch (error) { console.warn("Rigged trooper unavailable; keeping procedural figures", error); return null; }
  })();
  return cached;
}

export function createTrooperInstance(assets: TrooperAssets, parent: THREE.Group, color: string) {
  const rigRoot = new THREE.Group();
  rigRoot.position.y = -TROOPER_GROUND_OFFSET;
  const model = assets.cloneModel(assets.model);
  const normalized = normalizeModel(model);
  model.scale.setScalar(normalized.scale);
  model.position.y = normalized.offsetY;
  if (detectFacing(model) > 0) model.rotation.y = Math.PI;
  rigRoot.add(model); parent.add(rigRoot);
  const mixer = new THREE.AnimationMixer(rigRoot);
  const materials: THREE.Material[] = [];
  model.traverse(o => {
    if (!(o instanceof THREE.Mesh)) return;
    o.castShadow = o.receiveShadow = true;
    const convert = (source: THREE.Material) => {
      const old = source as THREE.MeshPhongMaterial;
      const mat = new THREE.MeshStandardMaterial({ color, map: old.map, normalMap: old.normalMap, roughness: .42, metalness: .48 });
      materials.push(mat); return mat;
    };
    o.material = Array.isArray(o.material) ? o.material.map(convert) : convert(o.material);
  });
  const actions = new Map<string, THREE.AnimationAction>();
  const rightHand = model.getObjectByName("mixamorigRightHand") as THREE.Bone | undefined;
  const leftHand = model.getObjectByName("mixamorigLeftHand") as THREE.Bone | undefined;
  const shoulderRoot = model;
  for (const key of ["idle", "walk", "jump", "walkUnarmed", "jumpUnarmed"] as const) {
    const clip = assets.clips[key]; if (clip) actions.set(key, mixer.clipAction(clip, rigRoot));
  }
  let current = "idle";
  const initial = actions.get(current); initial?.play();
  mixer.update(0);
  model.position.y -= animatedModelMinY(model, rigRoot);
  rigRoot.updateMatrixWorld(true);
  model.position.y -= animatedModelMinY(model, rigRoot);
  rigRoot.updateMatrixWorld(true);
  const poser = createVehiclePoser(model, rigRoot);
  return {
    rigRoot,
    update(dt: number) { mixer.update(Math.min(.1, Math.max(0, dt))); rigRoot.updateMatrixWorld(true); if (rightHand && leftHand) rigRoot.traverse(o => { if (o.userData.trooperHandRifle) orientRifleToHands(o, rightHand, leftHand, undefined, shoulderRoot); }); },
    setState(state: "idle" | "walk" | "jump") {
      if (state === current) return;
      const next = actions.get(state); if (!next) return;
      const previous = actions.get(current);
      next.reset();
      if (state === "jump") { next.setLoop(THREE.LoopOnce, 1); next.clampWhenFinished = true; }
      else next.setLoop(THREE.LoopRepeat, Infinity);
      next.play(); previous?.crossFadeTo(next, .18, false); current = state;
    },
    setColor(nextColor: string) { for (const material of materials) if (material instanceof THREE.MeshStandardMaterial) material.color.set(nextColor); },
    attachRifle(rifle: THREE.Object3D) { if (!rightHand || !leftHand) return false; rifle.userData.trooperHandRifle = true; rightHand.add(rifle); rigRoot.updateMatrixWorld(true); orientRifleToHands(rifle, rightHand, leftHand, undefined, shoulderRoot); return true; },
    /** Seated Ghost/Rover pose; call after update(). Pass null to restore the animated standing pose. */
    setVehiclePose(kind: VehiclePoseKind | null) { poser?.apply(kind); },
    dispose() { mixer.stopAllAction(); mixer.uncacheRoot(rigRoot); for (const m of materials) m.dispose(); parent.remove(rigRoot); },
  };
}
