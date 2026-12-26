import * as THREE from "three";

/**
 * Seated vehicle poses for the rigged Mixamo trooper (Pilot) used by the local player.
 * Model space inside the rig: the character faces -Z, its left side is -X, feet at rigRoot y = 0.
 */
export type VehiclePoseKind = "ghost" | "rover";

/** Where the Pilot's feet-origin (rigRoot) sits, in each vehicle's local space (+Z forward). */
export const GHOST_PILOT_SEAT = { x: 0, y: 0.03, z: -0.6 }; // on the Ghost body (follows bob / bank / pitch)
export const ROVER_DRIVER_SEAT = { x: 0.46, y: 0.58, z: -0.22 }; // left (driver) seat of the

type V3 = [number, number, number];
interface PoseSpec {
  thighL: V3; shinL: V3; footL: V3;
  thighR: V3; shinR: V3; footR: V3;
  spine: [number, number, number]; // extra bend (rad) about X for Spine, Spine1, Spine2; + leans forward
  neck: number;
  arms?: { upperL: V3; foreL: V3; upperR: V3; foreR: V3 };
  hands?: { left: V3; right: V3; poleL: V3; poleR: V3 }; // targets in rigRoot space
}

const POSES: Record<VehiclePoseKind, PoseSpec> = {
  ghost: {
    thighL: [-0.5, -0.3, -0.81], shinL: [-0.1, -0.9, 0.42], footL: [0, -0.3, -0.95],
    thighR: [0.5, -0.3, -0.81], shinR: [0.1, -0.9, 0.42], footR: [0, -0.3, -0.95],
    spine: [0.1, 0.12, 0.1], neck: -0.2,
    hands: { left: [-0.7, 0.93, -0.34], right: [0.7, 0.93, -0.34], poleL: [-1, -0.7, 0.3], poleR: [1, -0.7, 0.3] },
  },
  rover: {
    thighL: [-0.06, -0.1, -0.99], shinL: [0, -0.9, -0.44], footL: [0, -0.55, -0.84],
    thighR: [0.06, -0.1, -0.99], shinR: [0, -0.9, -0.44], footR: [0, -0.55, -0.84],
    spine: [0.03, 0.03, 0.02], neck: -0.04,
    hands: { left: [-0.2, 1.22, -0.58], right: [0.2, 1.22, -0.58], poleL: [-1, -0.6, 0.1], poleR: [1, -0.6, 0.1] },
  },
};

const BONES = [
  "Hips", "Spine", "Spine1", "Spine2", "Neck", "Head",
  "LeftArm", "LeftForeArm", "LeftHand", "RightArm", "RightForeArm", "RightHand",
  "LeftUpLeg", "LeftLeg", "LeftFoot", "RightUpLeg", "RightLeg", "RightFoot",
] as const;
type BoneName = typeof BONES[number];

const tmpA = new THREE.Vector3(), tmpB = new THREE.Vector3(), tmpC = new THREE.Vector3(), tmpD = new THREE.Vector3();
const qA = new THREE.Quaternion(), qB = new THREE.Quaternion();

export function createVehiclePoser(model: THREE.Object3D, rigRoot: THREE.Object3D) {
  const bones = {} as Record<BoneName, THREE.Bone>;
  for (const n of BONES) {
    const b = model.getObjectByName("mixamorig" + n) as THREE.Bone | undefined;
    if (!b) return null;
    bones[n] = b;
  }
  const toeL = model.getObjectByName("mixamorigLeftToeBase") ?? bones.LeftFoot;
  const toeR = model.getObjectByName("mixamorigRightToeBase") ?? bones.RightFoot;
  let saved: Partial<Record<BoneName, THREE.Quaternion>> | null = null;
  let active: VehiclePoseKind | null = null;

  // Rotate bone (world space) so the direction bone -> child turns to worldDir.
  const aim = (bone: THREE.Bone, child: THREE.Object3D, worldDir: THREE.Vector3) => {
    bone.updateWorldMatrix(true, true);
    const from = child.getWorldPosition(tmpA).sub(bone.getWorldPosition(tmpB)).normalize();
    const to = tmpC.copy(worldDir).normalize();
    qA.setFromUnitVectors(from, to);
    bone.getWorldQuaternion(qB);
    qA.multiply(qB);
    bone.parent!.getWorldQuaternion(qB);
    bone.quaternion.copy(qB.invert().multiply(qA));
    bone.updateWorldMatrix(false, true);
  };
  const rigDirToWorld = (d: V3, out: THREE.Vector3) => {
    out.set(d[0], d[1], d[2]);
    rigRoot.getWorldQuaternion(qB);
    return out.applyQuaternion(qB);
  };
  const bend = (bone: THREE.Bone, angle: number) => {
    if (!angle) return;
    rigRoot.getWorldQuaternion(qA);
    const axisWorld = tmpD.set(1, 0, 0).applyQuaternion(qA);
    bone.parent!.getWorldQuaternion(qB);
    axisWorld.applyQuaternion(qB.invert()).normalize();
    bone.quaternion.premultiply(qA.setFromAxisAngle(axisWorld, angle));
    bone.updateWorldMatrix(false, true);
  };
  const twoBoneIK = (upper: THREE.Bone, fore: THREE.Bone, hand: THREE.Bone, targetRig: V3, poleRig: V3) => {
    rigRoot.updateMatrixWorld(true);
    const s = upper.getWorldPosition(new THREE.Vector3());
    const e = fore.getWorldPosition(new THREE.Vector3());
    const w = hand.getWorldPosition(new THREE.Vector3());
    const t = rigRoot.localToWorld(new THREE.Vector3(targetRig[0], targetRig[1], targetRig[2]));
    const l1 = s.distanceTo(e), l2 = e.distanceTo(w);
    const toT = t.clone().sub(s);
    let d = toT.length();
    d = Math.min(Math.max(d, Math.abs(l1 - l2) + 1e-3), l1 + l2 - 1e-3);
    const dir = toT.normalize();
    const pole = rigDirToWorld(poleRig, new THREE.Vector3());
    pole.addScaledVector(dir, -pole.dot(dir));
    if (pole.lengthSq() < 1e-6) pole.set(0, -1, 0);
    pole.normalize();
    const a = Math.acos(THREE.MathUtils.clamp((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -1, 1));
    const elbow = s.clone().addScaledVector(dir, Math.cos(a) * l1).addScaledVector(pole, Math.sin(a) * l1);
    aim(upper, fore, elbow.sub(s));
    const eNow = fore.getWorldPosition(new THREE.Vector3());
    aim(fore, hand, t.clone().sub(eNow));
  };

  const applyPose = (kind: VehiclePoseKind) => {
    const p = POSES[kind];
    rigRoot.updateMatrixWorld(true);
    aim(bones.LeftUpLeg, bones.LeftLeg, rigDirToWorld(p.thighL, new THREE.Vector3()));
    aim(bones.LeftLeg, bones.LeftFoot, rigDirToWorld(p.shinL, new THREE.Vector3()));
    aim(bones.LeftFoot, toeL, rigDirToWorld(p.footL, new THREE.Vector3()));
    aim(bones.RightUpLeg, bones.RightLeg, rigDirToWorld(p.thighR, new THREE.Vector3()));
    aim(bones.RightLeg, bones.RightFoot, rigDirToWorld(p.shinR, new THREE.Vector3()));
    aim(bones.RightFoot, toeR, rigDirToWorld(p.footR, new THREE.Vector3()));
    bend(bones.Spine, p.spine[0]); bend(bones.Spine1, p.spine[1]); bend(bones.Spine2, p.spine[2]); bend(bones.Neck, p.neck);
    if (p.arms) {
      aim(bones.LeftArm, bones.LeftForeArm, rigDirToWorld(p.arms.upperL, new THREE.Vector3()));
      aim(bones.LeftForeArm, bones.LeftHand, rigDirToWorld(p.arms.foreL, new THREE.Vector3()));
      aim(bones.RightArm, bones.RightForeArm, rigDirToWorld(p.arms.upperR, new THREE.Vector3()));
      aim(bones.RightForeArm, bones.RightHand, rigDirToWorld(p.arms.foreR, new THREE.Vector3()));
    }
    if (p.hands) {
      twoBoneIK(bones.LeftArm, bones.LeftForeArm, bones.LeftHand, p.hands.left, p.hands.poleL);
      twoBoneIK(bones.RightArm, bones.RightForeArm, bones.RightHand, p.hands.right, p.hands.poleR);
    }
  };

  return {
    get active() { return active; },
    /** Call right after the mixer update each frame. Pass null to stand back up. */
    apply(kind: VehiclePoseKind | null) {
      if (kind) {
        if (!saved) { saved = {}; for (const n of BONES) saved[n] = bones[n].quaternion.clone(); }
        applyPose(kind);
        active = kind;
      } else if (saved) {
        for (const n of BONES) if (saved[n]) bones[n].quaternion.copy(saved[n]!);
        saved = null; active = null;
        rigRoot.updateMatrixWorld(true);
      }
    },
    boneRigPosition(name: BoneName) { rigRoot.updateMatrixWorld(true); return rigRoot.worldToLocal(bones[name].getWorldPosition(new THREE.Vector3())); },
  };
}
export type VehiclePoser = NonNullable<ReturnType<typeof createVehiclePoser>>;
