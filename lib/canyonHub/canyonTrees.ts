import * as THREE from "three";

export type TreeExclusion = { x: number; z: number; r: number };

export type CanyonTreeOptions = {
  getHeight: (x: number, z: number) => number;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  exclusions: TreeExclusion[];
  count?: number;
  seed?: number;
};

export type CanyonTreesResult = {
  group: THREE.Group;
  colliders: { x: number; z: number; r: number }[];
  dispose(): void;
};

// Seeded PRNG (Mulberry32)
function createMulberry32(seed: number): () => number {
  let s = seed | 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function createCanyonTrees(options: CanyonTreeOptions): CanyonTreesResult {
  const group = new THREE.Group();
  group.name = "CanyonTrees";

  const colliders: { x: number; z: number; r: number }[] = [];
  const geometriesToDispose: THREE.BufferGeometry[] = [];
  const materialsToDispose: THREE.Material[] = [];

  const count = options.count ?? 24;
  const seed = options.seed ?? 42118;
  const rng = createMulberry32(seed);

  const minX = options.minX;
  const maxX = options.maxX;
  const minZ = options.minZ;
  const maxZ = options.maxZ;
  const exclusions = options.exclusions;
  const getHeight = options.getHeight;

  // Shared Materials for arid canyon conifers
  const barkMaterial = new THREE.MeshStandardMaterial({
    color: 0x4e3b2b,
    roughness: 0.92,
    metalness: 0.05,
  });
  materialsToDispose.push(barkMaterial);

  const foliageColors = [0x334a2d, 0x3d5634, 0x2c4128, 0x485e3a];
  const foliageMaterials: THREE.MeshStandardMaterial[] = foliageColors.map((col) => {
    const mat = new THREE.MeshStandardMaterial({
      color: col,
      roughness: 0.88,
      metalness: 0.0,
      flatShading: true,
    });
    materialsToDispose.push(mat);
    return mat;
  });

  // Shared unit geometries. Every tree part is one of these, scaled per instance, so all
  // trees render as a handful of InstancedMesh draw calls instead of ~20 meshes per tree.
  const trunkGeomSource = new THREE.CylinderGeometry(0.35, 0.55, 3.5, 6);
  trunkGeomSource.translate(0, 1.75, 0);
  geometriesToDispose.push(trunkGeomSource);

  const limbGeomSource = new THREE.CylinderGeometry(0.08, 0.16, 1.8, 5);
  limbGeomSource.translate(0, 0.9, 0);
  geometriesToDispose.push(limbGeomSource);

  // Unit cone with its base at y=0 (instance scale sets radius/height).
  const coneGeomSource = new THREE.ConeGeometry(1, 1, 9, 1);
  coneGeomSource.translate(0, 0.5, 0);
  geometriesToDispose.push(coneGeomSource);

  const boughGeomSource = new THREE.ConeGeometry(1, 1, 6, 1);
  boughGeomSource.translate(0, 0.5, 0);
  geometriesToDispose.push(boughGeomSource);

  type PartInstance = { matrix: THREE.Matrix4; material: number };
  const trunkParts: PartInstance[] = [];
  const limbParts: PartInstance[] = [];
  const coneParts: PartInstance[] = [];
  const boughParts: PartInstance[] = [];
  const partPos = new THREE.Vector3(), partQuat = new THREE.Quaternion(), partScale = new THREE.Vector3(), partEuler = new THREE.Euler();
  const localMatrix = new THREE.Matrix4();

  // Helper to check exclusions and spacing
  const isValidPosition = (x: number, z: number, minDist: number): boolean => {
    // Check global exclusions
    for (let i = 0; i < exclusions.length; i++) {
      const exc = exclusions[i];
      const dx = x - exc.x;
      const dz = z - exc.z;
      if (Math.sqrt(dx * dx + dz * dz) <= exc.r) {
        return false;
      }
    }
    // Check distance to existing placed trees
    for (let i = 0; i < colliders.length; i++) {
      const col = colliders[i];
      const dx = x - col.x;
      const dz = z - col.z;
      if (Math.sqrt(dx * dx + dz * dz) < minDist) {
        return false;
      }
    }
    return true;
  };

  // Scatter placement: prefer perimeter and mid-edge zones over dead-center
  // We generate candidate points, grading them on distance from center (x=0, z=0 or middle of range)
  const centerX = (minX + maxX) * 0.5;
  const centerZ = (minZ + maxZ) * 0.5;
  const maxRadiusRange = Math.max(maxX - minX, maxZ - minZ) * 0.5;

  let placedCount = 0;
  let attempts = 0;
  const maxAttempts = count * 30;

  while (placedCount < count && attempts < maxAttempts) {
    attempts++;

    // Bias towards edges: generate radius using sqrt or power distribution
    const rNorm = 0.35 + 0.65 * Math.pow(rng(), 0.7); // weighted outward
    const theta = rng() * Math.PI * 2;
    const rangeX = (maxX - minX) * 0.48;
    const rangeZ = (maxZ - minZ) * 0.48;

    const x = centerX + Math.cos(theta) * rangeX * rNorm;
    const z = centerZ + Math.sin(theta) * rangeZ * rNorm;

    if (x < minX + 2 || x > maxX - 2 || z < minZ + 2 || z > maxZ - 2) {
      continue;
    }

    if (!isValidPosition(x, z, 5.5)) {
      continue;
    }

    // Valid spot found! Build tree.
    const terrainHeight = getHeight(x, z);
    const scale = 0.7 + rng() * 0.6; // heights ~4.5 to 9.5
    const treeGroup = new THREE.Object3D();
    treeGroup.position.set(x, terrainHeight - 0.15, z);
    treeGroup.rotation.y = rng() * Math.PI * 2;

    // Slight trunk lean
    treeGroup.rotation.x = (rng() - 0.5) * 0.12;
    treeGroup.rotation.z = (rng() - 0.5) * 0.12;

    treeGroup.scale.set(scale, scale, scale);
    treeGroup.updateMatrix();

    const push = (list: PartInstance[], material: number, px: number, py: number, pz: number, rx: number, ry: number, rz: number, sx: number, sy: number, sz: number) => {
      partPos.set(px, py, pz); partEuler.set(rx, ry, rz, "YXZ"); partQuat.setFromEuler(partEuler); partScale.set(sx, sy, sz);
      localMatrix.compose(partPos, partQuat, partScale);
      list.push({ matrix: new THREE.Matrix4().multiplyMatrices(treeGroup.matrix, localMatrix), material });
    };

    // 1. Trunk
    push(trunkParts, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1);

    // 2. Lower Bough Limbs (2-3 subtle angled limbs)
    const limbCount = 2 + Math.floor(rng() * 2);
    for (let l = 0; l < limbCount; l++) {
      const limbHeight = 0.8 + rng() * 1.2;
      const angle = (l / limbCount) * Math.PI * 2 + rng() * 0.5;
      const limbTilt = 0.4 + rng() * 0.3; // outward angle
      const limbStretch = 0.7 + rng() * 0.4;
      push(limbParts, 0, 0, limbHeight, 0, 0, angle, limbTilt, 0.7, limbStretch, 0.7);
    }

    // 3. Overlapping conifer tiers: 5-6 tall cones, each starting well inside the tier below so there are no air gaps.
    const tierCount = 5 + Math.floor(rng() * 2);
    const foliageBottom = Math.min(1.6, 3.5 * 0.28);
    const foliageTop = 3.5 + 1.6;
    const span = foliageTop - foliageBottom;
    const step = span / tierCount;
    for (let k = 0; k < tierCount; k++) {
      const prog = k / (tierCount - 1);
      const radius = 1.9 * (1.0 - prog * 0.72) * (0.92 + rng() * 0.16);
      const height = step * 2.1 + 0.6; // taller than the step between tiers => always overlaps the next tier
      const chosenMat = Math.floor(rng() * foliageMaterials.length);
      const coneX = (rng() - 0.5) * 0.12, coneZ = (rng() - 0.5) * 0.12;
      const coneRot = rng() * Math.PI * 2;
      push(coneParts, chosenMat, coneX, foliageBottom + k * step, coneZ, 0, coneRot, 0, radius, height, radius);
      // Side bough clusters around the lower half of each tier for a fuller, natural silhouette.
      if (k < tierCount - 1) {
        const boughs = 3;
        for (let b = 0; b < boughs; b++) {
          const boughMat = Math.floor(rng() * foliageMaterials.length);
          const ang = (b / boughs) * Math.PI * 2 + k * 0.9 + rng() * 0.4;
          // Original bough geometry: ConeGeometry(radius*0.42, radius*1.1) translated up by radius*0.55 then rotated.
          push(boughParts, boughMat, Math.sin(ang) * radius * 0.55, foliageBottom + k * step + height * 0.12, Math.cos(ang) * radius * 0.55, Math.PI / 2 - 0.35, ang, 0, radius * 0.42, radius * 1.1, radius * 0.42);
        }
      }
    }

    colliders.push({ x, z, r: 0.55 * scale });
    placedCount++;
  }

  const instanced: THREE.InstancedMesh[] = [];
  const buildInstances = (geometry: THREE.BufferGeometry, parts: PartInstance[], materialFor: (i: number) => THREE.Material, castShadow: boolean, name: string) => {
    const byMaterial = new Map<number, PartInstance[]>();
    for (const part of parts) { const list = byMaterial.get(part.material); if (list) list.push(part); else byMaterial.set(part.material, [part]); }
    for (const [materialIndex, list] of byMaterial) {
      const mesh = new THREE.InstancedMesh(geometry, materialFor(materialIndex), list.length);
      mesh.name = name;
      list.forEach((part, i) => mesh.setMatrixAt(i, part.matrix));
      mesh.instanceMatrix.needsUpdate = true;
      mesh.castShadow = castShadow;
      mesh.receiveShadow = true;
      mesh.computeBoundingSphere();
      group.add(mesh);
      instanced.push(mesh);
    }
  };
  buildInstances(trunkGeomSource, trunkParts, () => barkMaterial, true, "canyon-tree-trunks");
  // Thin limbs and small side boughs skip the shadow pass; trunks and main tiers still cast tree shadows.
  buildInstances(limbGeomSource, limbParts, () => barkMaterial, false, "canyon-tree-limbs");
  buildInstances(coneGeomSource, coneParts, i => foliageMaterials[i], true, "canyon-tree-tiers");
  buildInstances(boughGeomSource, boughParts, i => foliageMaterials[i], false, "canyon-tree-boughs");

  const dispose = (): void => {
    for (const mesh of instanced) mesh.dispose();
    instanced.length = 0;

    geometriesToDispose.forEach((g) => g.dispose());
    materialsToDispose.forEach((m) => m.dispose());
    group.clear();
  };

  return {
    group,
    colliders,
    dispose,
  };
}
