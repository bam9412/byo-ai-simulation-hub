import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { animatedModelMinY, chooseTrooperState, detectFacing, normalizeModel, orientRifleToHands, sanitizeRootMotion, TROOPER_GROUND_OFFSET } from "./trooperModel";

test("Mixamo rig offset matches the shared procedural figure root offset", () => {
  assert.equal(TROOPER_GROUND_OFFSET, .34);
});

test("hand rifle aligns its barrel toward the support hand and compensates bone scale", () => {
  const root = new THREE.Group(), right = new THREE.Bone(), left = new THREE.Bone(), rifle = new THREE.Group();
  right.name = "mixamorigRightHand"; left.name = "mixamorigLeftHand"; right.scale.setScalar(2); left.position.set(-.3, 1.8, .6); root.add(right); right.add(left, rifle);
  root.updateMatrixWorld(true);
  const result = orientRifleToHands(rifle, right, left);
  rifle.updateWorldMatrix(true, false);
  const barrel = new THREE.Vector3(0, 0, -1).transformDirection(rifle.matrixWorld);
  const handDirection = result.leftWorld.clone().sub(result.rightWorld).normalize();
  assert.ok(barrel.dot(handDirection) > .999);
  assert.ok(Math.abs(rifle.scale.x - .488) < 1e-8);
  assert.ok(rifle.localToWorld(new THREE.Vector3(0, -.2, .03)).distanceTo(result.rightWorld) < .2);
  assert.ok(Math.abs(rifle.getWorldScale(new THREE.Vector3()).x - .976) < 1e-8);
});

test("finds shoulder bones across rig branches and aims forward", () => {
  const root = new THREE.Group(), spine = new THREE.Bone(), leftShoulder = new THREE.Bone(), rightShoulder = new THREE.Bone();
  const right = new THREE.Bone(), left = new THREE.Bone(), rifle = new THREE.Group();
  spine.name = "mixamorigSpine2"; leftShoulder.name = "mixamorigLeftShoulder"; rightShoulder.name = "mixamorigRightShoulder";
  right.name = "mixamorigRightHand"; left.name = "mixamorigLeftHand";
  root.add(spine); spine.add(leftShoulder, rightShoulder, right); right.add(left, rifle);
  leftShoulder.position.x = -.5; rightShoulder.position.x = .5; left.position.set(-0.15, 0, -0.6);
  root.updateMatrixWorld(true);
  const result = orientRifleToHands(rifle, right, left);
  rifle.updateWorldMatrix(true, false);
  const barrel = new THREE.Vector3(0, 0, -1).transformDirection(rifle.matrixWorld);
  const handDirection = result.leftWorld.clone().sub(result.rightWorld).normalize();
  assert.ok(barrel.dot(handDirection) > .99);
  assert.ok(barrel.dot(new THREE.Vector3(0, 0, -1)) > .70);
});

test("rifles use each trooper's own shoulders in a shared scene at every yaw", () => {
  const scene = new THREE.Scene();
  const yawAngles = [0, Math.PI / 2, Math.PI, -Math.PI / 2];
  const instances = yawAngles.map((yaw, index) => {
    const host = new THREE.Group(); host.rotation.y = yaw; scene.add(host);
    const model = new THREE.Group(); host.add(model);
    const spine = new THREE.Bone(), leftShoulder = new THREE.Bone(), rightShoulder = new THREE.Bone();
    const right = new THREE.Bone(), left = new THREE.Bone(), rifle = new THREE.Group();
    spine.name = "mixamorigSpine2"; leftShoulder.name = "mixamorigLeftShoulder"; rightShoulder.name = "mixamorigRightShoulder";
    right.name = "mixamorigRightHand"; left.name = "mixamorigLeftHand";
    model.add(spine); spine.add(leftShoulder, rightShoulder, right); right.add(left, rifle);
    leftShoulder.position.x = -.5; rightShoulder.position.x = .5; left.position.set(-0.15, 0, -0.6);
    const update = () => { scene.updateMatrixWorld(true); orientRifleToHands(rifle, right, left, undefined, model); };
    update();
    return { host, model, rifle, right, left, update, index };
  });
  for (const instance of instances) {
    instance.update();
    instance.rifle.updateWorldMatrix(true, false);
    const barrel = new THREE.Vector3(0, 0, -1).transformDirection(instance.rifle.matrixWorld);
    const upright = new THREE.Vector3(0, 1, 0).transformDirection(instance.rifle.matrixWorld);
    const ownForward = new THREE.Vector3(0, 0, -1).applyQuaternion(instance.host.getWorldQuaternion(new THREE.Quaternion()));
    const handDirection = instance.left.getWorldPosition(new THREE.Vector3()).sub(instance.right.getWorldPosition(new THREE.Vector3())).normalize();
    assert.ok(barrel.dot(handDirection) > .99, `trooper ${instance.index} barrel points toward support hand`);
    assert.ok(barrel.dot(ownForward) > .70, `trooper ${instance.index} meets the minimum forward-aim gate`);
    assert.ok(upright.y > .85, `trooper ${instance.index} rifle stays upright at its own yaw`);
  }
});

test("sanitizes hips horizontal root motion without changing vertical motion or source", () => {
  const source = new THREE.AnimationClip("walk", 1, [new THREE.VectorKeyframeTrack("mixamorigHips.position", [0, 1], [1, 2, 3, 9, 4, 8])]);
  const cleaned = sanitizeRootMotion(source);
  assert.deepEqual(Array.from(cleaned.tracks[0].values), [1, 2, 3, 1, 4, 3]);
  assert.deepEqual(Array.from(source.tracks[0].values), [1, 2, 3, 9, 4, 8]);
});

test("normalizes skinned bounds to target height and grounded local offset", () => {
  const root = new THREE.Group(), bone = new THREE.Bone(), geometry = new THREE.BoxGeometry(1, 2, 1);
  geometry.setAttribute("skinIndex", new THREE.Uint16BufferAttribute(Array(geometry.attributes.position.count * 4).fill(0), 4));
  geometry.setAttribute("skinWeight", new THREE.Float32BufferAttribute(Array.from({ length: geometry.attributes.position.count * 4 }, (_, i) => i % 4 === 0 ? 1 : 0), 4));
  const mesh = new THREE.SkinnedMesh(geometry, new THREE.MeshBasicMaterial());
  root.add(bone, mesh); mesh.bind(new THREE.Skeleton([bone])); mesh.position.y = 3; root.updateMatrixWorld(true);
  mesh.computeBoundingBox = () => { mesh.boundingBox = new THREE.Box3(new THREE.Vector3(-.5, -1, -.5), new THREE.Vector3(.5, 1, .5)); };
  const result = normalizeModel(root, 1.9);
  assert.ok(Math.abs(result.scale - .95) < 1e-8);
  assert.ok(Math.abs(result.offsetY + 1.9) < 1e-8);
});

test("measures posed skinned vertices in rig-root space", () => {
  const rig = new THREE.Group(); rig.position.y = -.34;
  const model = new THREE.Group(); model.position.y = .34; rig.add(model);
  const bone = new THREE.Bone(); model.add(bone);
  const geometry = new THREE.BoxGeometry(1, 2, 1);
  geometry.setAttribute("skinIndex", new THREE.Uint16BufferAttribute(Array(geometry.attributes.position.count * 4).fill(0), 4));
  geometry.setAttribute("skinWeight", new THREE.Float32BufferAttribute(Array.from({ length: geometry.attributes.position.count * 4 }, (_, i) => i % 4 === 0 ? 1 : 0), 4));
  const mesh = new THREE.SkinnedMesh(geometry, new THREE.MeshBasicMaterial()); model.add(mesh); mesh.bind(new THREE.Skeleton([bone]));
  assert.ok(Math.abs(animatedModelMinY(model, rig) + .66) < 1e-6);
});

test("selects jump over walk and idle based on movement state", () => {
  assert.equal(chooseTrooperState(false, false), "idle");
  assert.equal(chooseTrooperState(true, false), "walk");
  assert.equal(chooseTrooperState(false, true), "jump");
});

test("detects the rig's forward direction from toe and hip bones", () => {
  const root = new THREE.Group(), hips = new THREE.Bone(), left = new THREE.Bone(), right = new THREE.Bone();
  hips.name = "mixamorigHips"; left.name = "mixamorigLeftToeBase"; right.name = "mixamorigRightToeBase";
  left.position.z = right.position.z = 1; root.add(hips, left, right);
  assert.equal(detectFacing(root), 1);
  left.position.z = right.position.z = -1;
  assert.equal(detectFacing(root), -1);
});
