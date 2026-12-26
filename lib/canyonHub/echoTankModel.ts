import * as THREE from "three";

export type EchoTankModel = {
  root: THREE.Group;
  turretPivot: THREE.Group;
  barrelPivot: THREE.Group;
  treadTextures: { tex: THREE.CanvasTexture; side: number }[];
  dispose(): void;
};

export function createEchoTankModel(): EchoTankModel {
  const root = new THREE.Group();
  root.name = "EchoTank_Root";

  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];
  const treadTextures: { tex: THREE.CanvasTexture; side: number }[] = [];

  // Color Palette
  const cPrimary = 0x3b5d82; // Blue-steel armor
  const cDarkTrim = 0x2b4461; // Darker structural trim
  const cAccent = 0x4c749e; // Highlight plates
  const cGunmetal = 0x1f252c; // Mechanicals, treads, wheels
  const cRubber = 0x181c20; // Tread belts
  const cGlowWhite = 0xfffaed;
  const cGlowCyan = 0x00ffff;
  const cGlowRed = 0xff2222;

  // Materials
  const matPrimary = new THREE.MeshStandardMaterial({
    color: cPrimary,
    roughness: 0.35,
    metalness: 0.8,
  });
  materials.push(matPrimary);

  const matDarkTrim = new THREE.MeshStandardMaterial({
    color: cDarkTrim,
    roughness: 0.5,
    metalness: 0.7,
  });
  materials.push(matDarkTrim);

  const matAccent = new THREE.MeshStandardMaterial({
    color: cAccent,
    roughness: 0.3,
    metalness: 0.85,
  });
  materials.push(matAccent);

  const matGunmetal = new THREE.MeshStandardMaterial({
    color: cGunmetal,
    roughness: 0.6,
    metalness: 0.9,
  });
  materials.push(matGunmetal);

  const matRubber = new THREE.MeshStandardMaterial({
    color: cRubber,
    roughness: 0.85,
    metalness: 0.1,
  });
  materials.push(matRubber);

  const matHeadlight = new THREE.MeshBasicMaterial({ color: cGlowWhite });
  materials.push(matHeadlight);

  const matCyanLens = new THREE.MeshBasicMaterial({ color: cGlowCyan });
  materials.push(matCyanLens);

  const matRedTail = new THREE.MeshBasicMaterial({ color: cGlowRed });
  materials.push(matRedTail);

  // Helper to register meshes
  function addMesh(
    geo: THREE.BufferGeometry,
    mat: THREE.Material | THREE.Material[],
    parent: THREE.Object3D = root
  ): THREE.Mesh {
    geometries.push(geo);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  }

  // ==========================================
  // 1. MAIN HULL (Solid, Watertight)
  // ==========================================
  const hullGroup = new THREE.Group();
  root.add(hullGroup);

  // Central lower hull box (underbelly & core)
  const lowerHullGeo = new THREE.BoxGeometry(2.4, 0.6, 4.2);
  lowerHullGeo.translate(0, 0.5, 0);
  addMesh(lowerHullGeo, matDarkTrim, hullGroup);

  // Upper sloped armored hull deck
  const upperHullGeo = new THREE.BoxGeometry(2.5, 0.5, 3.8);
  upperHullGeo.translate(0, 0.95, -0.1);
  addMesh(upperHullGeo, matPrimary, hullGroup);

  // Front sloped glacis plate (solid wedge covering front)
  const glacisGeo = new THREE.BoxGeometry(2.5, 0.9, 1.4);
  glacisGeo.rotateX(Math.PI / 6);
  glacisGeo.translate(0, 0.75, 1.85);
  addMesh(glacisGeo, matPrimary, hullGroup);

  // Underbelly solid protective plate (ensures bottom is closed at y=0)
  const underbellyGeo = new THREE.BoxGeometry(2.5, 0.1, 4.4);
  underbellyGeo.translate(0, 0.05, 0);
  addMesh(underbellyGeo, matGunmetal, hullGroup);

  // Driver cockpit canopy hatch
  const cockpitGeo = new THREE.BoxGeometry(1.1, 0.35, 1.2);
  cockpitGeo.translate(0, 1.32, 0.6);
  addMesh(cockpitGeo, matAccent, hullGroup);

  // Cockpit view slit (dark glass)
  const viewSlitGeo = new THREE.BoxGeometry(0.8, 0.08, 0.1);
  const matGlass = new THREE.MeshStandardMaterial({
    color: 0x112233,
    roughness: 0.1,
    metalness: 0.9,
  });
  materials.push(matGlass);
  const viewSlitMesh = new THREE.Mesh(viewSlitGeo, matGlass);
  viewSlitMesh.position.set(0, 1.35, 1.22);
  viewSlitMesh.castShadow = true;
  viewSlitMesh.receiveShadow = true;
  hullGroup.add(viewSlitMesh);

  // Twin front headlights
  const hlGeo = new THREE.BoxGeometry(0.3, 0.15, 0.1);
  const hlLeft = new THREE.Mesh(hlGeo, matHeadlight);
  hlLeft.position.set(-0.9, 0.85, 2.42);
  hlLeft.castShadow = false;
  hullGroup.add(hlLeft);

  const hlRight = hlLeft.clone();
  hlRight.position.x = 0.9;
  hullGroup.add(hlRight);

  // Beveled side armor skirts
  const skirtGeo = new THREE.BoxGeometry(0.2, 0.7, 4.4);
  const leftSkirt = new THREE.Mesh(skirtGeo, matAccent);
  leftSkirt.position.set(-1.35, 0.75, 0);
  leftSkirt.castShadow = true;
  leftSkirt.receiveShadow = true;
  hullGroup.add(leftSkirt);

  const rightSkirt = leftSkirt.clone();
  rightSkirt.position.x = 1.35;
  hullGroup.add(rightSkirt);

  // Rear engine deck & slatted grilles
  const engineDeckGeo = new THREE.BoxGeometry(2.3, 0.3, 1.6);
  engineDeckGeo.translate(0, 1.1, -1.3);
  addMesh(engineDeckGeo, matDarkTrim, hullGroup);

  // Rear exhaust pipes (two cylinders sticking out back)
  const exhaustGeo = new THREE.CylinderGeometry(0.15, 0.15, 0.6, 12);
  exhaustGeo.rotateX(Math.PI / 2);
  const exLeft = new THREE.Mesh(exhaustGeo, matGunmetal);
  exLeft.position.set(-0.6, 0.9, -2.15);
  exLeft.castShadow = true;
  exLeft.receiveShadow = true;
  hullGroup.add(exLeft);

  const exRight = exLeft.clone();
  exRight.position.x = 0.6;
  hullGroup.add(exRight);

  // Rear tail lights (red)
  const tailGeo = new THREE.BoxGeometry(0.25, 0.1, 0.08);
  const tailLeft = new THREE.Mesh(tailGeo, matRedTail);
  tailLeft.position.set(-1.0, 0.8, -2.15);
  hullGroup.add(tailLeft);
  const tailRight = tailLeft.clone();
  tailRight.position.x = 1.0;
  hullGroup.add(tailRight);


  // ==========================================
  // 2. FOUR ARTICULATED TREAD PODS
  // ==========================================
  // We create a procedural CanvasTexture for the rubber track loop
  function createTreadTexture(): THREE.CanvasTexture {
    const canvas = document.createElement("canvas");
    canvas.width = 128;
    canvas.height = 128;
    const ctx = canvas.getContext("2d");
    if (ctx) {
      // Base rubber dark
      ctx.fillStyle = "#1c2126";
      ctx.fillRect(0, 0, 128, 128);

      // Tread cleats (transverse ribs)
      ctx.fillStyle = "#2d353d";
      const count = 8;
      const h = 128 / count;
      for (let i = 0; i < count; i++) {
        ctx.fillRect(4, i * h + 2, 120, h * 0.5);
        ctx.fillStyle = "#12161a";
        ctx.fillRect(4, i * h + 2 + h * 0.5, 120, h * 0.5);
        ctx.fillStyle = "#2d353d";
      }

      // Center guide teeth
      ctx.fillStyle = "#3d4852";
      ctx.fillRect(52, 0, 24, 128);
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(1, 4);
    return tex;
  }

  const podPositions = [
    { x: -1.48, z: 1.65, side: -1 },  // Front Left
    { x: 1.48, z: 1.65, side: 1 },    // Front Right
    { x: -1.48, z: -1.65, side: -1 }, // Rear Left
    { x: 1.48, z: -1.65, side: 1 },   // Rear Right
  ];

  podPositions.forEach((pos) => {
    const podGroup = new THREE.Group();
    podGroup.position.set(pos.x, 0, pos.z);
    root.add(podGroup);

    // Solid Armored Fender / Top Guard
    const fenderGeo = new THREE.BoxGeometry(0.75, 0.35, 2.3);
    fenderGeo.translate(0, 0.75, 0);
    addMesh(fenderGeo, matPrimary, podGroup);

    // Armored Outer Side Housing
    const sideHousingGeo = new THREE.BoxGeometry(0.12, 0.7, 2.3);
    sideHousingGeo.translate(pos.side * 0.35, 0.35, 0);
    addMesh(sideHousingGeo, matDarkTrim, podGroup);

    // Inner Suspension Arm connecting solidly to hull
    const suspArmGeo = new THREE.BoxGeometry(0.5, 0.25, 0.6);
    suspArmGeo.translate(-pos.side * 0.25, 0.5, 0);
    addMesh(suspArmGeo, matGunmetal, podGroup);

    // 4 Road Wheels + Front/Rear Drive Sprockets inside pod
    const wheelGeo = new THREE.CylinderGeometry(0.28, 0.28, 0.3, 16);
    wheelGeo.rotateZ(Math.PI / 2);

    const wheelZOffsets = [-0.8, -0.2, 0.4, 1.0];
    wheelZOffsets.forEach((wz) => {
      const wheel = new THREE.Mesh(wheelGeo, matGunmetal);
      wheel.position.set(0, 0.35, wz);
      wheel.castShadow = true;
      wheel.receiveShadow = true;
      podGroup.add(wheel);
    });

    // Wrapped Solid Track Loop (textured rectangle acting as continuous tread)
    const trackGeo = new THREE.BoxGeometry(0.72, 0.05, 2.26);
    const tex = createTreadTexture();
    treadTextures.push({ tex, side: pos.side });

    const trackMat = new THREE.MeshStandardMaterial({
      map: tex,
      roughness: 0.8,
      metalness: 0.2,
    });
    materials.push(trackMat);

    // Top track run
    const topTrack = new THREE.Mesh(trackGeo, trackMat);
    topTrack.position.set(0, 0.68, 0);
    topTrack.castShadow = true;
    topTrack.receiveShadow = true;
    podGroup.add(topTrack);

    // Bottom track run
    const botTrack = new THREE.Mesh(trackGeo, trackMat);
    botTrack.position.set(0, 0.05, 0);
    botTrack.castShadow = true;
    botTrack.receiveShadow = true;
    podGroup.add(botTrack);
  });


  // ==========================================
  // 3. SOLID WATERTIGHT ARMORED TURRET
  // ==========================================
  const turretPivot = new THREE.Group();
  turretPivot.name = "Echo_TurretPivot";
  turretPivot.position.set(0, 1.35, -0.35);
  root.add(turretPivot);

  // Completely closed multi-faceted turret base/body
  const turretBaseGeo = new THREE.BoxGeometry(2.0, 0.7, 2.2);
  turretBaseGeo.translate(0, 0.35, 0);
  addMesh(turretBaseGeo, matPrimary, turretPivot);

  // Turret upper wedge armor cap (beveled profile)
  const turretCapGeo = new THREE.BoxGeometry(1.6, 0.5, 1.8);
  turretCapGeo.translate(0, 0.85, -0.1);
  addMesh(turretCapGeo, matAccent, turretPivot);

  // Commander Cupola Hatch on top
  const cupolaGeo = new THREE.CylinderGeometry(0.4, 0.45, 0.35, 16);
  cupolaGeo.translate(0, 1.25, -0.3);
  addMesh(cupolaGeo, matDarkTrim, turretPivot);

  // Cupola hatch lid detail
  const cupolaLidGeo = new THREE.CylinderGeometry(0.42, 0.42, 0.08, 16);
  cupolaLidGeo.translate(0, 1.44, -0.3);
  addMesh(cupolaLidGeo, matPrimary, turretPivot);

  // Optical Sensor / Targeting Pod on right side of turret
  const sensorPodGeo = new THREE.BoxGeometry(0.35, 0.3, 0.5);
  sensorPodGeo.translate(1.05, 0.65, 0.2);
  addMesh(sensorPodGeo, matGunmetal, turretPivot);

  // Glowing Cyan Sensor Lens
  const lensGeo = new THREE.CylinderGeometry(0.1, 0.1, 0.08, 12);
  lensGeo.rotateZ(Math.PI / 2);
  const lensMesh = new THREE.Mesh(lensGeo, matCyanLens);
  lensMesh.position.set(1.24, 0.65, 0.2);
  turretPivot.add(lensMesh);

  // Radio Antenna Whip (slender tall cylinder)
  const antennaGeo = new THREE.CylinderGeometry(0.02, 0.04, 2.2, 8);
  antennaGeo.translate(0, 1.1, 0);
  const antennaMesh = new THREE.Mesh(antennaGeo, matGunmetal);
  antennaMesh.position.set(-0.7, 1.4, -0.8);
  antennaMesh.castShadow = true;
  turretPivot.add(antennaMesh);


  // ==========================================
  // 4. MAIN CANNON & BARREL PIVOT
  // ==========================================
  const barrelPivot = new THREE.Group();
  barrelPivot.name = "Echo_BarrelPivot";
  barrelPivot.position.set(0, 0.65, 0.9);
  turretPivot.add(barrelPivot);

  // Thick reinforced gun mantlet housing
  const mantletGeo = new THREE.BoxGeometry(0.9, 0.7, 0.8);
  mantletGeo.translate(0, 0, 0);
  addMesh(mantletGeo, matDarkTrim, barrelPivot);

  // Main Cannon Breech / Collar
  const breechGeo = new THREE.CylinderGeometry(0.35, 0.38, 0.9, 16);
  breechGeo.rotateX(Math.PI / 2);
  breechGeo.translate(0, 0, 0.4);
  addMesh(breechGeo, matGunmetal, barrelPivot);

  // Long tapered 90mm main cannon barrel extending along local +Z
  const mainBarrelGeo = new THREE.CylinderGeometry(0.22, 0.26, 2.8, 16);
  mainBarrelGeo.rotateX(Math.PI / 2);
  mainBarrelGeo.translate(0, 0, 2.0);
  addMesh(mainBarrelGeo, matPrimary, barrelPivot);

  // Barrel thermal sleeve collar
  const sleeveGeo = new THREE.CylinderGeometry(0.28, 0.28, 1.2, 16);
  sleeveGeo.rotateX(Math.PI / 2);
  sleeveGeo.translate(0, 0, 1.6);
  addMesh(sleeveGeo, matDarkTrim, barrelPivot);

  // Detailed slotted muzzle brake at the tip
  const muzzleGeo = new THREE.CylinderGeometry(0.27, 0.27, 0.45, 16);
  muzzleGeo.rotateX(Math.PI / 2);
  muzzleGeo.translate(0, 0, 3.55);
  addMesh(muzzleGeo, matGunmetal, barrelPivot);

  // Coaxial machine gun barrel beside main cannon
  const coaxGeo = new THREE.CylinderGeometry(0.06, 0.06, 2.2, 8);
  coaxGeo.rotateX(Math.PI / 2);
  coaxGeo.translate(0.3, 0.1, 1.4);
  addMesh(coaxGeo, matGunmetal, barrelPivot);


  // ==========================================
  // DISPOSE METHOD
  // ==========================================
  const dispose = (): void => {
    geometries.forEach((g) => g.dispose());
    materials.forEach((m) => m.dispose());
    treadTextures.forEach((t) => t.tex.dispose());

    // Recursively remove and clear children from root
    root.traverse((child) => {
      if ((child as THREE.Mesh).geometry) {
        (child as THREE.Mesh).geometry.dispose();
      }
    });
    root.clear();
  };

  return {
    root,
    turretPivot,
    barrelPivot,
    treadTextures,
    dispose,
  };
}
