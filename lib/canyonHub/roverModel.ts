import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";

export interface RoverRig {
  root: THREE.Group;
  wheels: THREE.Object3D[];
  frontPivots: THREE.Object3D[];
  turret: THREE.Group;
  turretPitch: THREE.Group;
  barrels: THREE.Group;
  muzzle: THREE.Mesh;
  muzzlePoint: THREE.Object3D;
  loadSculptedModel: () => Promise<boolean>;
  dispose: () => void;
}

/**
 * True generic Rover silhouette from the sculpted rover.glb, re-surfaced offline into
 * /canyon-assets/rover_detailed.glb (parts split by geometry: weathered olive-drab hull,
 * rubber tires + alloy rims as separate spin/steer wheel nodes, gunmetal roll cage / brush guard,
 * tinted windshield, fabric seats, dark undercarriage) with the rover_hs_* PBR textures applied.
 * The crisp hard-surface rig (fallbackChassis) shows instantly until the detailed GLB finishes loading.
 */

export function createRover(): RoverRig {
  const root = new THREE.Group();
  root.name = "rover-root";
  const fallbackChassis = new THREE.Group();
  fallbackChassis.name = "rover-fallback-chassis";
  root.add(fallbackChassis);

  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];
  const textures: THREE.Texture[] = [];
  const wheels: THREE.Object3D[] = [];
  const frontPivots: THREE.Object3D[] = [];

  const trackGeo = <T extends THREE.BufferGeometry>(geo: T): T => {
    geometries.push(geo);
    return geo;
  };
  const trackMat = <T extends THREE.Material>(mat: T): T => {
    materials.push(mat);
    return mat;
  };
  const addMesh = (
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    parent: THREE.Object3D = fallbackChassis
  ): THREE.Mesh => {
    const mesh = new THREE.Mesh(geo, mat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  };

  // --- MATERIALS ---
  const texLoader = new THREE.TextureLoader();
  const loadTex = (file: string, color: boolean, rx = 1, ry = 1): THREE.Texture => {
    const t = texLoader.load("/canyon-assets/" + file);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(rx, ry);
    if (color) t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
    textures.push(t);
    return t;
  };
  const canLoad = typeof document !== "undefined";
  const T = (file: string, color: boolean, rx = 1, ry = 1) => (canLoad ? loadTex(file, color, rx, ry) : null);

  // Weathered olive-drab armored plating: panel seams, rivets, edge wear, dust.
  const hullMap = T("rover_hs_hull_diff.jpg", true, 1, 1);
  const hullBump = T("rover_hs_hull_bump.jpg", false, 1, 1);
  const hullRough = T("rover_hs_hull_rough.jpg", false, 1, 1);
  const hullMat = trackMat(new THREE.MeshStandardMaterial({
    color: 0xffffff, map: hullMap, bumpMap: hullBump, bumpScale: 0.9,
    roughnessMap: hullRough, roughness: 0.92, metalness: 0.34, envMapIntensity: 0.75,
  }));
  const hullDarkMat = trackMat(new THREE.MeshStandardMaterial({
    color: 0xb9bfae, map: hullMap, bumpMap: hullBump, bumpScale: 0.9,
    roughnessMap: hullRough, roughness: 0.95, metalness: 0.3, envMapIntensity: 0.7,
  }));
  // Brushed dark gunmetal / matte black steel for frame, roll cage, brush guard and turret.
  const gunMap = T("rover_hs_gunmetal_diff.jpg", true, 2, 2);
  const gunBump = T("rover_hs_gunmetal_bump.jpg", false, 2, 2);
  const chassisMat = trackMat(new THREE.MeshStandardMaterial({
    color: 0x8a9096, map: gunMap, bumpMap: gunBump, bumpScale: 0.35,
    roughness: 0.62, metalness: 0.62, envMapIntensity: 0.8,
  }));
  const gunmetalMat = trackMat(new THREE.MeshStandardMaterial({
    color: 0xa9b0b6, map: gunMap, bumpMap: gunBump, bumpScale: 0.4,
    roughness: 0.38, metalness: 0.82, envMapIntensity: 1.0,
  }));
  // Dark matte rubber with knobby tread.
  const tireMap = T("rover_hs_tire_diff.jpg", true, 7, 1);
  const tireBump = T("rover_hs_tire_bump.jpg", false, 7, 1);
  const tireMat = trackMat(new THREE.MeshStandardMaterial({
    color: 0xffffff, map: tireMap, bumpMap: tireBump, bumpScale: 1.6,
    roughness: 0.95, metalness: 0.02,
  }));
  const sidewallMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x1c1d1f, roughness: 0.88, metalness: 0.03 }));
  // Brushed alloy rims / lug hubs.
  const rimMap = T("rover_hs_rim_diff.jpg", true, 1, 1);
  const chromeMat = trackMat(new THREE.MeshStandardMaterial({
    color: 0xd0d5da, map: rimMap, roughness: 0.3, metalness: 0.9, envMapIntensity: 1.1,
  }));
  const lugMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x3a3f44, roughness: 0.42, metalness: 0.85 }));
  // Dark tactical fabric seats.
  const seatMap = T("rover_hs_seat_diff.jpg", true, 1.5, 1.5);
  const seatBump = T("rover_hs_seat_bump.jpg", false, 1.5, 1.5);
  const seatMat = trackMat(new THREE.MeshStandardMaterial({
    color: 0xffffff, map: seatMap, bumpMap: seatBump, bumpScale: 0.6, roughness: 0.9, metalness: 0.03,
  }));
  const glassMat = trackMat(new THREE.MeshPhysicalMaterial({
    color: 0x9fd4e4, transparent: true, opacity: 0.34, roughness: 0.06, metalness: 0.1,
    clearcoat: 1, clearcoatRoughness: 0.08, side: THREE.DoubleSide, depthWrite: false,
  }));
  const headlightMat = trackMat(new THREE.MeshStandardMaterial({
    color: 0xfffae0, emissive: 0xfff1b8, emissiveIntensity: 1.8, roughness: 0.08, metalness: 0.05,
  }));
  const headlightLensMat = trackMat(new THREE.MeshPhysicalMaterial({
    color: 0xfff8dc, transparent: true, opacity: 0.38, roughness: 0.04, metalness: 0,
    clearcoat: 1, depthWrite: false,
  }));
  const taillightMat = trackMat(new THREE.MeshStandardMaterial({
    color: 0x8c1a16, emissive: 0xff2a1e, emissiveIntensity: 0.9, roughness: 0.18, metalness: 0.1,
  }));
  const dashMat = trackMat(new THREE.MeshStandardMaterial({
    color: 0x0c1a14, emissive: 0x39d98a, emissiveIntensity: 0.55, roughness: 0.3,
  }));
  const redAccentMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xaa2824, roughness: 0.5, metalness: 0.35 }));
  const rubberTrimMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x141618, roughness: 0.92, metalness: 0.02 }));
  const muzzleMat = trackMat(new THREE.MeshBasicMaterial({ color: 0xffdf7a, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false }));

  const decalMat = (file: string) => {
    const map = canLoad ? (() => { const t = texLoader.load("/canyon-assets/" + file); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; textures.push(t); return t; })() : null;
    return trackMat(new THREE.MeshStandardMaterial({
      map, transparent: true, roughness: 0.7, metalness: 0.15, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    }));
  };
  const addDecal = (w: number, h: number, mat: THREE.Material, parent: THREE.Object3D = fallbackChassis) => {
    const m = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(w, h)), mat);
    m.receiveShadow = true;
    parent.add(m);
    return m;
  };

  // --- ROVER HARD-SURFACE CHASSIS (silhouette matched to the sculpted reference) ---
  // Forward is +Z (wedge nose / tusks at +Z, rear bed + turret at -Z)
  type P2 = [number, number];
  /** Extrude a closed (z, y) side profile across X, centered, with a small chamfer bevel. */
  const prism = (pts: P2[], width: number, bevel = 0.03): THREE.BufferGeometry => {
    const shape = new THREE.Shape();
    shape.moveTo(-pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) shape.lineTo(-pts[i][0], pts[i][1]);
    shape.closePath();
    const geo = new THREE.ExtrudeGeometry(shape, {
      depth: Math.max(0.01, width - bevel * 2), bevelEnabled: bevel > 0,
      bevelThickness: bevel, bevelSize: bevel, bevelSegments: 2, curveSegments: 4,
    });
    geo.translate(0, 0, -(width - bevel * 2) / 2);
    geo.rotateY(-Math.PI / 2);
    geo.computeVertexNormals();
    return geo;
  };
  /** Plan-view prism: closed (x, z) outline extruded vertically from y0 to y1 (chamfered). */
  const planPrism = (pts: P2[], y0: number, y1: number, bevel = 0.03): THREE.BufferGeometry => {
    const shape = new THREE.Shape();
    shape.moveTo(pts[0][0], -pts[0][1]);
    for (let i = 1; i < pts.length; i++) shape.lineTo(pts[i][0], -pts[i][1]);
    shape.closePath();
    const h = Math.max(0.01, y1 - y0 - bevel * 2);
    const geo = new THREE.ExtrudeGeometry(shape, {
      depth: h, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 2,
    });
    geo.rotateX(-Math.PI / 2);
    geo.translate(0, y0 + bevel, 0);
    geo.computeVertexNormals();
    return geo;
  };
  /** Round tube between two points. */
  const tube = (a: [number, number, number], b: [number, number, number], r: number, mat: THREE.Material, parent: THREE.Object3D = fallbackChassis, seg = 10) => {
    const va = new THREE.Vector3(...a), vb = new THREE.Vector3(...b);
    const dir = vb.clone().sub(va);
    const m = addMesh(trackGeo(new THREE.CylinderGeometry(r, r, dir.length(), seg)), mat, parent);
    m.position.copy(va).add(vb).multiplyScalar(0.5);
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize());
    return m;
  };
  const joint = (p: [number, number, number], r: number, mat: THREE.Material) => {
    const m = addMesh(trackGeo(new THREE.SphereGeometry(r, 10, 8)), mat);
    m.position.set(...p);
    return m;
  };

  // Lower armored tub / belly pan (narrower than the fenders, sits between the wheels).
  const tub = addMesh(trackGeo(prism([
    [-2.62, 0.66], [2.3, 0.66], [2.52, 0.84], [2.5, 1.1], [0.95, 1.2], [-2.66, 1.2], [-2.74, 0.96],
  ], 1.78, 0.04)), hullDarkMat);

  // Hood: long tapered wedge sloping down to the nose, narrower at the front (plan taper).
  const hood = addMesh(trackGeo(prism([
    [0.62, 1.12], [2.5, 0.98], [2.7, 1.12], [2.56, 1.34], [1.5, 1.76], [0.62, 1.98],
  ], 1.9, 0.04)), hullMat);
  // Taper the hood toward the nose by scaling isn't possible per-vertex easily; add angled cheek plates instead.
  for (const sx of [-1, 1]) {
    const cheek = addMesh(trackGeo(prism([
      [0.7, 1.2], [2.56, 1.0], [2.7, 1.16], [2.52, 1.36], [0.7, 1.94],
    ], 0.12, 0.02)), hullMat);
    cheek.position.x = sx * 0.93;
    cheek.rotation.y = sx * -0.07;
  }
  // Hood center ridge + twin recessed intake scoops.
  const ridge = addMesh(trackGeo(prism([[0.72, 1.95], [2.5, 1.34], [2.5, 1.4], [0.72, 2.02]], 0.2, 0.015)), hullDarkMat);
  for (const sx of [-0.5, 0.5]) {
    const scoop = addMesh(trackGeo(new THREE.BoxGeometry(0.46, 0.04, 0.62)), rubberTrimMat);
    scoop.position.set(sx, 1.8, 1.45);
    scoop.rotation.x = -0.27;
    for (let k = 0; k < 4; k++) {
      const slat = addMesh(trackGeo(new THREE.BoxGeometry(0.42, 0.025, 0.05)), gunmetalMat);
      const zz = 1.22 + k * 0.15;
      slat.position.set(sx, 1.815 + (1.45 - zz) * 0.28, zz);
      slat.rotation.x = -0.27;
    }
  }
  const hoodDecal = addDecal(1.2, 0.5, decalMat("rover_hs_decal_hood.png"));
  hoodDecal.rotation.x = -Math.PI / 2 - 0.27;
  hoodDecal.position.set(0, 1.79, 1.5);
  hoodDecal.scale.set(1, 0.8, 1);

  // Angled front fascia with recessed angular headlight pods.
  const fascia = addMesh(trackGeo(prism([[2.5, 0.92], [2.74, 1.0], [2.62, 1.36], [2.46, 1.4]], 1.78, 0.03)), hullDarkMat);
  for (const sx of [-1, 1]) {
    const pod = addMesh(trackGeo(prism([[2.5, 1.2], [2.72, 1.24], [2.72, 1.46], [2.5, 1.5]], 0.5, 0.02)), chassisMat);
    pod.position.x = sx * 0.6;
    const lamp = addMesh(trackGeo(new THREE.BoxGeometry(0.36, 0.15, 0.03)), headlightMat);
    lamp.position.set(sx * 0.6, 1.36, 2.735);
    const lens = addMesh(trackGeo(new THREE.BoxGeometry(0.4, 0.19, 0.02)), headlightLensMat);
    lens.position.set(sx * 0.6, 1.36, 2.75);
  }
  // Center grille between the headlight pods.
  const grille = addMesh(trackGeo(new THREE.BoxGeometry(0.5, 0.26, 0.03)), rubberTrimMat);
  grille.position.set(0, 1.33, 2.7);
  for (let k = 0; k < 3; k++) {
    const slat = addMesh(trackGeo(new THREE.BoxGeometry(0.46, 0.025, 0.02)), gunmetalMat);
    slat.position.set(0, 1.25 + k * 0.08, 2.72);
  }
  // Sloped front skid plate + red tow hooks.
  const skidF = addMesh(trackGeo(prism([[2.2, 0.6], [2.62, 0.78], [2.66, 0.98], [2.2, 0.82]], 1.5, 0.02)), chassisMat);
  for (const sx of [-0.5, 0.5]) {
    const hook = addMesh(trackGeo(new THREE.TorusGeometry(0.1, 0.032, 8, 14)), redAccentMat);
    hook.position.set(sx, 0.8, 2.66);
    hook.rotation.y = Math.PI / 2;
  }

  // Signature twin angled front bull-bar tusks + center winch bar.
  for (const sx of [-1, 1]) {
    tube([sx * 0.98, 0.72, 2.5], [sx * 1.02, 1.02, 2.92], 0.075, gunmetalMat);
    tube([sx * 1.02, 1.02, 2.92], [sx * 0.92, 1.56, 2.66], 0.06, gunmetalMat);
    tube([sx * 0.92, 1.56, 2.66], [sx * 0.86, 1.66, 2.36], 0.055, gunmetalMat);
    joint([sx * 1.02, 1.02, 2.92], 0.065, gunmetalMat);
    joint([sx * 0.92, 1.56, 2.66], 0.06, gunmetalMat);
    // lower tusk brace back to the fascia
    tube([sx * 0.62, 0.78, 2.56], [sx * 1.0, 0.98, 2.88], 0.045, gunmetalMat);
  }
  tube([-1.02, 1.02, 2.92], [1.02, 1.02, 2.92], 0.055, gunmetalMat);
  tube([-0.92, 1.56, 2.66], [0.92, 1.56, 2.66], 0.05, gunmetalMat);
  // Winch drum in the center of the bumper.
  const winch = addMesh(trackGeo(new THREE.CylinderGeometry(0.11, 0.11, 0.34, 12)), chassisMat);
  winch.rotation.z = Math.PI / 2;
  winch.position.set(0, 1.0, 2.78);
  const winchBox = addMesh(trackGeo(new RoundedBoxGeometry(0.5, 0.26, 0.22, 1, 0.03)), chassisMat);
  winchBox.position.set(0, 1.0, 2.62);

  // Wide flared angular fenders (trapezoidal arches) over each wheel.
  const frontArch: P2[] = [
    [0.92, 0.98], [1.0, 1.42], [1.3, 1.7], [2.08, 1.68], [2.42, 1.36], [2.46, 1.0],
    [2.3, 1.0], [2.26, 1.28], [2.0, 1.5], [1.38, 1.52], [1.16, 1.32], [1.1, 0.98],
  ];
  const rearArch: P2[] = [
    [-2.42, 1.0], [-2.36, 1.42], [-2.06, 1.76], [-1.26, 1.78], [-0.94, 1.46], [-0.86, 1.0],
    [-1.04, 1.0], [-1.1, 1.36], [-1.34, 1.58], [-1.98, 1.56], [-2.2, 1.32], [-2.24, 1.0],
  ];
  for (const sx of [-1, 1]) {
    for (const prof of [frontArch, rearArch]) {
      const f = addMesh(trackGeo(prism(prof, 0.62, 0.035)), hullMat);
      f.position.x = sx * 1.2;
      // Outer lip / flare edge.
      const lip = addMesh(trackGeo(prism(prof, 0.06, 0.015)), hullDarkMat);
      lip.position.x = sx * 1.52;
    }
    // Angled side armor skirt between the arches (flat panel carrying the decal).
    const skirt = addMesh(trackGeo(prism([
      [-0.9, 0.72], [0.96, 0.72], [1.0, 1.2], [0.86, 1.34], [-0.84, 1.34], [-0.94, 1.18],
    ], 0.12, 0.02)), hullDarkMat);
    skirt.position.x = sx * 0.95;
    // Low rocker sill / step rail under the open cab cutaway.
    tube([sx * 1.04, 0.66, -0.8], [sx * 1.04, 0.66, 0.9], 0.045, gunmetalMat);
    // Raised flat side armor plate between the fenders carrying the stencil (proud of the fender flares).
    const plate = addMesh(trackGeo(prism([[-0.86, 0.8], [0.84, 0.8], [0.86, 1.32], [-0.88, 1.32]], 0.1, 0.015)), hullMat);
    plate.position.x = sx * 1.5;
    const side = addDecal(1.56, 0.39, decalMat("rover_hs_decal_side.png"));
    side.position.set(sx * 1.566, 1.06, -0.02);
    side.rotation.y = sx > 0 ? Math.PI / 2 : -Math.PI / 2;
    if (sx < 0) side.scale.x = -1;
    // Side mirror on the A-pillar base.
    tube([sx * 0.98, 1.92, 0.62], [sx * 1.22, 2.0, 0.62], 0.02, chassisMat);
    const mirror = addMesh(trackGeo(new RoundedBoxGeometry(0.05, 0.18, 0.13, 1, 0.015)), chassisMat);
    mirror.position.set(sx * 1.24, 2.02, 0.62);
  }

  // Exposed suspension: coilovers + A-arms from the chassis to each wheel hub.
  for (const [wx, wz] of [[1.38, 1.68], [-1.38, 1.68], [1.38, -1.62], [-1.38, -1.62]] as const) {
    const sx = Math.sign(wx);
    tube([sx * 0.86, 1.2, wz + 0.12], [sx * 1.22, 0.66, wz], 0.035, gunmetalMat);
    const spring = addMesh(trackGeo(new THREE.CylinderGeometry(0.07, 0.07, 0.42, 8)), lugMat);
    spring.position.set(sx * 1.05, 0.95, wz + 0.06);
    spring.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(sx * 0.36, -0.54, -0.12).normalize());
    for (const dz of [-0.28, 0.28]) {
      tube([sx * 0.8, 0.7, wz + dz], [sx * 1.24, 0.6, wz], 0.03, chassisMat);
      tube([sx * 0.82, 1.08, wz + dz * 0.8], [sx * 1.22, 0.74, wz], 0.028, chassisMat);
    }
  }

  // Open cab: floor, seats, dash.
  const floor = addMesh(trackGeo(new THREE.BoxGeometry(1.76, 0.06, 1.5)), rubberTrimMat);
  floor.position.set(0, 1.2, -0.05);
  for (const sx of [-0.46, 0.46]) {
    const sb = addMesh(trackGeo(new RoundedBoxGeometry(0.62, 0.22, 0.62, 2, 0.05)), seatMat);
    sb.position.set(sx, 1.3, -0.12);
    const sback = addMesh(trackGeo(new RoundedBoxGeometry(0.62, 0.78, 0.16, 2, 0.05)), seatMat);
    sback.position.set(sx, 1.72, -0.46);
    sback.rotation.x = -0.2;
    const head = addMesh(trackGeo(new RoundedBoxGeometry(0.34, 0.2, 0.14, 2, 0.04)), seatMat);
    head.position.set(sx, 2.16, -0.56);
  }
  // Cab side bolsters (low, angled) leaving the cab sides cut away.
  for (const sx of [-1, 1]) {
    const bol = addMesh(trackGeo(prism([[-0.86, 1.18], [0.66, 1.18], [0.7, 1.5], [-0.5, 1.56], [-0.86, 1.46]], 0.14, 0.025)), hullMat);
    bol.position.x = sx * 0.9;
  }
  const cowl = addMesh(trackGeo(prism([[0.5, 1.2], [0.78, 1.2], [0.74, 1.98], [0.5, 1.98]], 1.84, 0.03)), hullMat);
  const dash = addMesh(trackGeo(new RoundedBoxGeometry(1.6, 0.24, 0.22, 1, 0.03)), chassisMat);
  dash.position.set(0, 1.72, 0.4);
  dash.rotation.x = -0.3;
  const dashScreen = addMesh(trackGeo(new THREE.PlaneGeometry(0.32, 0.12)), dashMat);
  dashScreen.position.set(-0.46, 1.74, 0.285);
  dashScreen.rotation.x = -0.3;
  for (const gx of [-0.12, 0.02]) {
    const gauge = addMesh(trackGeo(new THREE.CircleGeometry(0.04, 12)), dashMat);
    gauge.position.set(gx, 1.74, 0.286);
    gauge.rotation.x = -0.3;
  }
  tube([-0.46, 1.5, 0.36], [-0.46, 1.7, 0.16], 0.028, chassisMat);
  const steerWheel = addMesh(trackGeo(new THREE.TorusGeometry(0.17, 0.025, 8, 18)), rubberTrimMat);
  steerWheel.position.set(-0.46, 1.72, 0.14);
  steerWheel.rotation.x = -0.6;

  // Swept-back raked windshield with low-profile armored frame.
  const wsZ0 = 0.66, wsY0 = 1.96, wsZ1 = 0.1, wsY1 = 2.66;
  const wsLen = Math.hypot(wsZ1 - wsZ0, wsY1 - wsY0);
  const wsTilt = Math.atan2(wsZ0 - wsZ1, wsY1 - wsY0); // rotation.x so plane leans back
  const windshield = addMesh(trackGeo(new THREE.PlaneGeometry(1.74, wsLen)), glassMat);
  windshield.position.set(0, (wsY0 + wsY1) / 2, (wsZ0 + wsZ1) / 2);
  windshield.rotation.x = -wsTilt;
  for (const sx of [-1, 1]) {
    tube([sx * 0.92, wsY0 - 0.02, wsZ0 + 0.02], [sx * 0.86, wsY1 + 0.02, wsZ1 - 0.02], 0.055, chassisMat);
  }
  for (const [yy, zz] of [[wsY0, wsZ0], [wsY1, wsZ1]] as const) {
    const fr = addMesh(trackGeo(new THREE.BoxGeometry(1.86, 0.07, 0.07)), chassisMat);
    fr.position.set(0, yy, zz);
    fr.rotation.x = -wsTilt;
  }

  // Open tubular roll cage: swept-back top rails curving down into the rear bed (no solid roof).
  for (const sx of [-1, 1]) {
    const top1: [number, number, number] = [sx * 0.86, wsY1 + 0.02, wsZ1 - 0.02];
    const top2: [number, number, number] = [sx * 0.9, 2.74, -0.7];
    const top3: [number, number, number] = [sx * 0.94, 2.5, -1.12];
    const foot: [number, number, number] = [sx * 1.0, 1.72, -1.42];
    tube(top1, top2, 0.06, chassisMat);
    tube(top2, top3, 0.06, chassisMat);
    tube(top3, foot, 0.06, chassisMat);
    joint(top1, 0.065, chassisMat);
    joint(top2, 0.065, chassisMat);
    joint(top3, 0.065, chassisMat);
    // Rear cab hoop leg down to the cab floor behind the seats.
    tube([sx * 0.9, 2.72, -0.66], [sx * 0.92, 1.22, -0.8], 0.05, chassisMat);
  }
  tube([-0.88, 2.72, -0.66], [0.88, 2.72, -0.66], 0.055, chassisMat);
  tube([-0.86, wsY1 + 0.02, wsZ1 - 0.02], [0.86, wsY1 + 0.02, wsZ1 - 0.02], 0.05, chassisMat);

  // Rear bed: floor, chamfered side flanks tapering toward the rear, tailgate.
  const bedFloor = addMesh(trackGeo(new THREE.BoxGeometry(1.8, 0.08, 1.7)), hullDarkMat);
  bedFloor.position.set(0, 1.2, -1.72);
  for (const sx of [-1, 1]) {
    const flank = addMesh(trackGeo(prism([
      [-2.7, 1.18], [-0.92, 1.18], [-0.9, 1.84], [-2.4, 1.8], [-2.72, 1.6],
    ], 0.2, 0.03)), hullMat);
    flank.position.x = sx * 0.98;
    // Outer chamfer plate angled outward.
    const cham = addMesh(trackGeo(prism([[-2.66, 1.5], [-0.96, 1.56], [-0.96, 1.82], [-2.42, 1.78]], 0.06, 0.015)), hullDarkMat);
    cham.position.x = sx * 1.1;
  }
  const tailgate = addMesh(trackGeo(prism([[-2.78, 1.16], [-2.6, 1.16], [-2.58, 1.78], [-2.76, 1.72]], 2.1, 0.03)), hullDarkMat);
  const tail = addDecal(1.8, 0.42, decalMat("rover_hs_decal_tail.png"));
  tail.position.set(0, 1.47, -2.8);
  tail.rotation.y = Math.PI;
  for (const sx of [-0.86, 0.86]) {
    const tl = addMesh(trackGeo(new RoundedBoxGeometry(0.2, 0.12, 0.04, 1, 0.01)), taillightMat);
    tl.position.set(sx, 1.62, -2.8);
  }
  // Rugged rear bumper + tow hooks.
  const rearBump = addMesh(trackGeo(new RoundedBoxGeometry(2.2, 0.16, 0.18, 1, 0.04)), gunmetalMat);
  rearBump.position.set(0, 0.86, -2.78);
  for (const sx of [-0.7, 0.7]) {
    tube([sx, 0.86, -2.7], [sx, 0.86, -2.9], 0.04, gunmetalMat);
  }
  // Jerry can strapped to the right rear flank.
  const can = addMesh(trackGeo(new RoundedBoxGeometry(0.16, 0.42, 0.34, 1, 0.03)), hullMat);
  can.position.set(1.2, 1.5, -1.25);
  for (const cz of [-0.1, 0.1]) {
    const rb = addMesh(trackGeo(new THREE.BoxGeometry(0.02, 0.44, 0.03)), hullDarkMat);
    rb.position.set(1.29, 1.5, -1.25 + cz);
  }

  // Lower chassis frame rails.
  for (const sx of [-0.55, 0.55]) {
    const rail = addMesh(trackGeo(new THREE.BoxGeometry(0.12, 0.12, 4.2)), chassisMat);
    rail.position.set(sx, 0.6, -0.05);
  }

  // 4 oversized off-road wheels (front pivots steer, all 4 spin)
  const wheelGeo = trackGeo(new THREE.CylinderGeometry(0.68, 0.68, 0.56, 22));
  wheelGeo.rotateZ(Math.PI / 2);
  const rimGeo = trackGeo(new THREE.CylinderGeometry(0.34, 0.34, 0.59, 12));
  rimGeo.rotateZ(Math.PI / 2);
  const wheelCoords: [number, number, boolean][] = [
    [1.36, 1.68, true],
    [-1.36, 1.68, true],
    [1.36, -1.62, false],
    [-1.36, -1.62, false],
  ];
  for (const [wx, wz, isFront] of wheelCoords) {
    const pivot = new THREE.Group();
    pivot.position.set(wx, 0.68, wz);
    fallbackChassis.add(pivot);
    if (isFront) frontPivots.push(pivot);
    const spinGroup = new THREE.Group();
    pivot.add(spinGroup);
    addMesh(wheelGeo, tireMat, spinGroup);
    addMesh(rimGeo, chromeMat, spinGroup);
    // Sidewalls, outer alloy rim face, hub and lug nuts (spin with the wheel).
    const outer = wx > 0 ? 1 : -1;
    for (const s of [-1, 1]) {
      const sw = addMesh(trackGeo(new THREE.RingGeometry(0.35, 0.66, 24)), sidewallMat, spinGroup);
      sw.position.x = s * 0.282;
      sw.rotation.y = s > 0 ? Math.PI / 2 : -Math.PI / 2;
    }
    const rimFace = addMesh(trackGeo(new THREE.CylinderGeometry(0.35, 0.35, 0.04, 20)), chromeMat, spinGroup);
    rimFace.rotation.z = Math.PI / 2;
    rimFace.position.x = outer * 0.305;
    const rimRing = addMesh(trackGeo(new THREE.TorusGeometry(0.35, 0.025, 6, 24)), lugMat, spinGroup);
    rimRing.rotation.y = Math.PI / 2;
    rimRing.position.x = outer * 0.32;
    const hub = addMesh(trackGeo(new THREE.CylinderGeometry(0.1, 0.12, 0.08, 12)), lugMat, spinGroup);
    hub.rotation.z = Math.PI / 2;
    hub.position.x = outer * 0.33;
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * Math.PI * 2;
      const lug = addMesh(trackGeo(new THREE.CylinderGeometry(0.028, 0.028, 0.05, 6)), chromeMat, spinGroup);
      lug.rotation.z = Math.PI / 2;
      lug.position.set(outer * 0.335, Math.cos(a) * 0.21, Math.sin(a) * 0.21);
      const spoke = addMesh(trackGeo(new THREE.BoxGeometry(0.02, 0.2, 0.05)), lugMat, spinGroup);
      spoke.position.set(outer * 0.32, Math.cos(a + 0.52) * 0.21, Math.sin(a + 0.52) * 0.21);
      spoke.rotation.x = -(a + 0.52);
    }
    wheels.push(spinGroup);
  }

  // --- MOUNTED M41 LAAG TRI-BARREL ROTARY TURRET (always visible on rear flatbed!) ---
  const turretMount = new THREE.Group();
  turretMount.name = "rover-turret-mount";
  // Positioned squarely in the rear cargo bed
  turretMount.position.set(0, 1.60, -1.82);
  root.add(turretMount);

  const pedBase = addMesh(trackGeo(new THREE.CylinderGeometry(0.32, 0.44, 0.26, 14)), chassisMat, turretMount);
  pedBase.position.y = 0.13;
  const pedColumn = addMesh(trackGeo(new THREE.CylinderGeometry(0.16, 0.2, 0.92, 12)), chassisMat, turretMount);
  pedColumn.position.y = 0.68;

  // Rotating turret head (yaw around Y)
  const turret = new THREE.Group();
  turret.name = "rover-turret-yaw";
  turret.position.set(0, 1.16, 0);
  turretMount.add(turret);

  const yoke = addMesh(trackGeo(new RoundedBoxGeometry(0.56, 0.26, 0.48, 2, 0.04)), gunmetalMat, turret);
  yoke.position.set(0, 0.05, 0);

  // Pitching gun cradle (pitch around X)
  const turretPitch = new THREE.Group();
  turretPitch.name = "rover-turret-pitch";
  turretPitch.position.set(0, 0.22, 0);
  turret.add(turretPitch);

  // Armored gun shield plates flanking the rotary assembly
  const shieldMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x3b482e, roughness: 0.52, metalness: 0.38 }));
  for (const sx of [-0.46, 0.46]) {
    const sh = addMesh(trackGeo(new RoundedBoxGeometry(0.1, 0.56, 0.44, 2, 0.025)), shieldMat, turretPitch);
    sh.position.set(sx, 0.12, 0.22);
    sh.rotation.y = sx < 0 ? 0.18 : -0.18;
  }
  const topShield = addMesh(trackGeo(new RoundedBoxGeometry(0.88, 0.09, 0.38, 2, 0.02)), shieldMat, turretPitch);
  topShield.position.set(0, 0.42, 0.16);

  // Receiver housing + side ammo drum + twin gunner handles
  const receiver = addMesh(trackGeo(new RoundedBoxGeometry(0.52, 0.46, 0.96, 2, 0.05)), gunmetalMat, turretPitch);
  receiver.position.set(0, 0.1, 0.05);

  const ammoBox = addMesh(trackGeo(new RoundedBoxGeometry(0.36, 0.46, 0.58, 2, 0.04)), hullDarkMat, turretPitch);
  ammoBox.position.set(0.46, -0.02, -0.06);

  for (const sx of [-0.26, 0.26]) {
    const grip = addMesh(trackGeo(new THREE.CylinderGeometry(0.038, 0.038, 0.32, 8)), chromeMat, turretPitch);
    grip.position.set(sx, 0.02, -0.52);
    grip.rotation.x = 0.25;
  }

  // Spinning 3-barrel rotary cluster (rotates around local Z)
  const barrels = new THREE.Group();
  barrels.name = "rover-turret-barrels";
  barrels.position.set(0, 0.12, 0.52);
  turretPitch.add(barrels);

  const barrelGeo = trackGeo(new THREE.CylinderGeometry(0.052, 0.052, 1.95, 10));
  barrelGeo.rotateX(Math.PI / 2);
  for (const [bx, by] of [[0, 0.1], [0.09, -0.055], [-0.09, -0.055]] as const) {
    const bMesh = addMesh(barrelGeo, gunmetalMat, barrels);
    bMesh.position.set(bx, by, 0.92);
  }
  const clampGeo = trackGeo(new THREE.CylinderGeometry(0.18, 0.18, 0.12, 12));
  clampGeo.rotateX(Math.PI / 2);
  for (const cz of [0.35, 1.15, 1.72]) {
    const cl = addMesh(clampGeo, chassisMat, barrels);
    cl.position.set(0, 0, cz);
  }

  // Glowing muzzle flash + exact bolt spawn anchor at barrel tip
  const muzzleGeo = trackGeo(new THREE.ConeGeometry(0.24, 0.72, 10));
  muzzleGeo.rotateX(Math.PI / 2);
  const muzzle = new THREE.Mesh(muzzleGeo, muzzleMat);
  muzzle.position.set(0, 0.12, 2.62);
  muzzle.visible = false;
  turretPitch.add(muzzle);

  const muzzlePoint = new THREE.Object3D();
  muzzlePoint.position.set(0, 0.12, 2.52);
  turretPitch.add(muzzlePoint);

  // --- DETAIL ACCENTS mounted on the sculpted chassis (shown once the detailed GLB loads) ---
  const accents = new THREE.Group();
  accents.name = "rover-detailed-accents";
  accents.visible = false;
  root.add(accents);

  // Side OUTPOST + star + hazard-stripe stencils on the flat side panels between the wheel arches.
  for (const sx of [-1, 1]) {
    const side = addDecal(1.42, 0.355, decalMat("rover_hs_decal_side.png"), accents);
    side.position.set(sx * 1.262, 1.03, -0.05);
    side.rotation.y = sx > 0 ? Math.PI / 2 : -Math.PI / 2;
    if (sx < 0) side.scale.x = -1;
  }
  // Hood OUTPOST stencil lying on the sloped hood.
  const hoodStencil = addDecal(1.0, 0.44, decalMat("rover_hs_decal_hood.png"), accents);
  hoodStencil.rotation.x = -Math.PI / 2 - 0.2;
  hoodStencil.position.set(0, 2.0, 1.62);
  // Tailgate stencil.
  const tailDecal = addDecal(1.5, 0.36, decalMat("rover_hs_decal_tail.png"), accents);
  tailDecal.position.set(0, 1.5, -2.905);
  tailDecal.rotation.y = Math.PI;

  // Glowing headlights set in dark bezels on the front fascia.
  for (const sx of [-1, 1]) {
    const bezel = addMesh(trackGeo(new RoundedBoxGeometry(0.4, 0.2, 0.06, 1, 0.015)), rubberTrimMat, accents);
    bezel.position.set(sx * 0.76, 1.52, 2.8);
    const lamp = addMesh(trackGeo(new RoundedBoxGeometry(0.32, 0.13, 0.04, 1, 0.012)), headlightMat, accents);
    lamp.position.set(sx * 0.76, 1.52, 2.825);
    const lens = addMesh(trackGeo(new RoundedBoxGeometry(0.34, 0.15, 0.02, 1, 0.008)), headlightLensMat, accents);
    lens.position.set(sx * 0.76, 1.52, 2.85);
    // Red tail lights on the rear corners.
    const tl = addMesh(trackGeo(new RoundedBoxGeometry(0.22, 0.12, 0.04, 1, 0.01)), taillightMat, accents);
    tl.position.set(sx * 0.92, 1.62, -2.895);
    // Red front tow hooks under the brush guard.
    const hookBase = addMesh(trackGeo(new THREE.BoxGeometry(0.1, 0.1, 0.12)), redAccentMat, accents);
    hookBase.position.set(sx * 0.5, 0.66, 2.62);
    const hook = addMesh(trackGeo(new THREE.TorusGeometry(0.075, 0.026, 8, 14, Math.PI * 1.5)), redAccentMat, accents);
    hook.position.set(sx * 0.5, 0.6, 2.69);
    hook.rotation.y = Math.PI / 2;
  }

  // --- ASYNC LOADER FOR THE DETAILED SCULPTED (rover_detailed.glb) ---
  let sculptedGroup: THREE.Object3D | null = null;
  let loaded = false;
  let disposedRig = false;

  const glbMaterials = (): Record<string, THREE.Material> => ({
    hull: hullMat,
    tire: trackMat(new THREE.MeshStandardMaterial({
      color: 0xffffff, map: tireMap, bumpMap: tireBump, bumpScale: 1.6, roughness: 0.95, metalness: 0.02,
    })),
    rim: chromeMat,
    cage: trackMat(new THREE.MeshStandardMaterial({
      color: 0xa9b0b6, map: gunMap, bumpMap: gunBump, bumpScale: 0.4, roughness: 0.36, metalness: 0.72, envMapIntensity: 1.0,
    })),
    bumper: trackMat(new THREE.MeshStandardMaterial({
      color: 0xa9b0b6, map: gunMap, bumpMap: gunBump, bumpScale: 0.4, roughness: 0.36, metalness: 0.72, envMapIntensity: 1.0,
    })),
    chassis: chassisMat,
    seat: seatMat,
    glass: trackMat(new THREE.MeshPhysicalMaterial({
      color: 0x1b2830, roughness: 0.08, metalness: 0.35, clearcoat: 1, clearcoatRoughness: 0.06,
      envMapIntensity: 1.4, side: THREE.DoubleSide,
    })),
  });

  async function loadSculptedModel(): Promise<boolean> {
    if (loaded) return true;
    try {
      const loader = new GLTFLoader();
      const gltf = await loader.loadAsync("/canyon-assets/rover_detailed.glb");
      const model = gltf.scene;
      model.name = "rover-detailed-detailed-glb";
      if (disposedRig) return false;
      const mats = glbMaterials();
      const wheelParts = new Map<string, THREE.Mesh[]>();
      const wheelOffsets = new Map<string, THREE.Vector3>();
      model.updateMatrixWorld(true);
      const meshes: THREE.Mesh[] = [];
      model.traverse((obj) => { if (obj instanceof THREE.Mesh) meshes.push(obj); });
      for (const obj of meshes) {
        geometries.push(obj.geometry);
        obj.castShadow = true;
        obj.receiveShadow = true;
        const wm = /^wheel_([fr][lr])_(tire|rim)$/.exec(obj.name);
        if (wm) {
          obj.material = mats[wm[2]];
          const key = wm[1];
          if (!wheelParts.has(key)) {
            wheelParts.set(key, []);
            wheelOffsets.set(key, obj.getWorldPosition(new THREE.Vector3()));
          }
          wheelParts.get(key)!.push(obj);
        } else {
          obj.material = mats[obj.name] ?? hullMat;
        }
      }

      // Re-home the four sculpted wheels onto steering pivots + spin groups at their axle centers.
      const glbWheels: THREE.Object3D[] = [];
      const glbFront: THREE.Object3D[] = [];
      for (const [key, parts] of wheelParts) {
        const center = wheelOffsets.get(key)!;
        const pivot = new THREE.Group();
        pivot.name = "rover-glb-pivot-" + key;
        pivot.position.copy(center);
        const spin = new THREE.Group();
        spin.name = "rover-glb-wheel-" + key;
        pivot.add(spin);
        for (const part of parts) {
          part.position.set(0, 0, 0);
          part.quaternion.identity();
          part.scale.set(1, 1, 1);
          spin.add(part);
        }
        model.add(pivot);
        glbWheels.push(spin);
        if (key[0] === "f") glbFront.push(pivot);
      }

      sculptedGroup = model;
      root.add(model);
      fallbackChassis.visible = false;
      accents.visible = true;
      if (glbWheels.length === 4) {
        wheels.length = 0;
        wheels.push(...glbWheels);
        frontPivots.length = 0;
        frontPivots.push(...glbFront);
      }
      loaded = true;
      return true;
    } catch {
      return false;
    }
  }

  function dispose(): void {
    disposedRig = true;
    for (const g of geometries) g.dispose();
    geometries.length = 0;
    for (const m of materials) m.dispose();
    materials.length = 0;
    for (const t of textures) t.dispose();
    textures.length = 0;
    root.clear();
  }

  return {
    root,
    wheels,
    frontPivots,
    turret,
    turretPitch,
    barrels,
    muzzle,
    muzzlePoint,
    loadSculptedModel,
    dispose,
  };
}
