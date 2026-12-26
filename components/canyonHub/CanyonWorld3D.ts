import { mergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { ROSTER } from "../../lib/roster";
import { stationBySlug, type Station } from "../../lib/canyonHub/stations";
import { setOrbitalDeckOpen, BASES, MOUNTAIN_LAYOUT, ROOF_Y, terrainHeight, ridgeHeight, RIDGE_PATH, RIDGE_RAMP_PROFILE, GROUND_CAVE, BASE_FLOOR_Y, BASE_ROOF_Y, BASE_ROOM, BASE_DOOR_RAMPS, BASE_ROOF_DECK, BASE_ROOF_RAMP, CLIFF_RIDGE, baseWorld, baseRoofRampTop, cliffRidgeRampTop, type BaseDef } from "../../lib/canyonHub/terrain";
import { CLIMB_ROUTES, climbRouteCoords, climbRouteWorld, climbRouteHeight, climbOuterHalfWidth } from "../../lib/canyonHub/mountainClimb";
import { TROOPER_GROUND_OFFSET } from "../../lib/canyonHub/trooperModel";
import { createCanyonTrees } from "../../lib/canyonHub/canyonTrees";
import { createRover } from "../../lib/canyonHub/roverModel";
import { createGhost } from "../../lib/canyonHub/ghostModel";
import { GHOST_SPAWN, GHOST_HOVER_HEIGHT } from "../../lib/canyonHub/ghostVehicle";
import { DEFAULT_WORKSTATION_SCREEN_URL, FALLBACK_WORKSTATION_SCREEN_URL } from "../../lib/canyonHub/workstationScreen";
import { createSideDisplays, type MapDot } from "../../lib/canyonHub/workstationDisplays";
import type { MeshCollider } from "../../lib/canyonHub/meshCollider";
import type { WorldThemeId } from "../../lib/canyonHub/worldTheme";
import {
  buildOrbitalPerimeterAndPromenade,
  createOrbitalTextures,
  loadOrbitalProps,
  type OrbitalPerimeterHandle,
  type OrbitalPropsHandle,
} from "../../lib/canyonHub/orbitalWorld3D";

export function createPilotFigure(color: string) {
  const root = new THREE.Group();
  const armor = new THREE.MeshStandardMaterial({ color, metalness: .58, roughness: .34 });
  const visorMat = new THREE.MeshStandardMaterial({ color: "#80dcf0", metalness: .92, roughness: .12, emissive: "#164c62", emissiveIntensity: .42 });
  const dark = new THREE.MeshStandardMaterial({ color: "#202b34", metalness: .76, roughness: .26 });
  const accent = new THREE.MeshStandardMaterial({color,metalness:.5,emissive:color,emissiveIntensity:.24});
  const part=(g:THREE.BufferGeometry,m:THREE.Material,x:number,y:number,z:number,scale?:[number,number,number])=>{const o=new THREE.Mesh(g,m);o.position.set(x,y,z);if(scale)o.scale.set(...scale);o.castShadow=true;o.receiveShadow=true;root.add(o);return o;};
  part(new THREE.CylinderGeometry(.24,.31,.2,8),dark,0,.72,0);
  part(new THREE.CylinderGeometry(.2,.29,.34,8),armor,0,.91,0); // tapered pelvis
  part(new THREE.BoxGeometry(.59,.62,.39),armor,0,1.25,0,[1,.9,1]);
  part(new THREE.BoxGeometry(.48,.2,.41),dark,0,.98,-.01);
  part(new THREE.BoxGeometry(.39,.22,.34),armor,0,1.62,0); // collar guard
  part(new THREE.BoxGeometry(.43,.48,.28),dark,0,1.26,.3); // dorsal power pack
  part(new THREE.BoxGeometry(.55,.09,.3),accent,0,1.4,.36);
  part(new THREE.SphereGeometry(.3,12,10),armor,0,1.9,0,[.94,1.04,.94]);
  part(new THREE.BoxGeometry(.39,.13,.11),dark,0,1.77,-.22); // jaw guard
  part(new THREE.BoxGeometry(.47,.16,.12),visorMat,0,1.94,-.255); // forward -Z visor
  part(new THREE.BoxGeometry(.5,.075,.1),armor,0,2.045,-.235); // brow ridge
  const limbs=new THREE.Group();root.add(limbs);
  const armPivots:THREE.Group[]=[];
  for(const side of [-1,1]){
    const arm=new THREE.Group();arm.position.set(side*.38,1.49,0);limbs.add(arm);armPivots.push(arm);
    partLocal(arm,new THREE.DodecahedronGeometry(.22,1),armor,side*.12,.02,0,[1.15,.7,1.05]);
    partLocal(arm,new THREE.CapsuleGeometry(.115,.32,4,8),armor,side*.15,-.25,-.015);
    partLocal(arm,new THREE.SphereGeometry(.105,8,6),dark,side*.16,-.49,-.02);
    partLocal(arm,new THREE.CapsuleGeometry(.12,.31,4,8),armor,side*.16,-.68,-.1,[1,1,.9]);
    partLocal(arm,new THREE.BoxGeometry(.2,.16,.19),dark,side*.16,-.91,-.14);
  }
  const legPivots:THREE.Group[]=[];
  for(const side of [-1,1]){
    const leg=new THREE.Group();leg.position.set(side*.19,.72,0);limbs.add(leg);legPivots.push(leg);
    partLocal(leg,new THREE.CapsuleGeometry(.14,.3,4,8),armor,0,-.25,0,[1.05,1,1]);
    partLocal(leg,new THREE.BoxGeometry(.29,.19,.32),dark,0,-.48,-.09);
    const shin=new THREE.CapsuleGeometry(.12,.32,4,8);partLocal(leg,shin,armor,0,-.72,.015,[1,1,.9]);
    partLocal(leg,new THREE.BoxGeometry(.29,.16,.42),dark,0,-.98,-.06);
  }
  function partLocal(parent:THREE.Group,g:THREE.BufferGeometry,m:THREE.Material,x:number,y:number,z:number,scale?:[number,number,number]){const o=new THREE.Mesh(g,m);o.position.set(x,y,z);if(scale)o.scale.set(...scale);o.castShadow=true;o.receiveShadow=true;parent.add(o);return o;}
  // Rifle sits across the chest in the same forward (-Z) direction as the visor.
  const rifle=part(new THREE.BoxGeometry(.14,.16,.7),dark,.29,1.24,-.39);rifle.rotation.z=-.08;
  part(new THREE.CylinderGeometry(.035,.035,.42,8),dark,.29,1.24,-.9).rotation.x=-Math.PI/2;
  let airborneAt = -Infinity;
  const animate=(time:number,moving:boolean,airborne=false)=>{const swing=moving?Math.sin(time*10)*.48:0;if(airborne)airborneAt=time;const landing=airborne?0:Math.max(0,1-(time-airborneAt)/.24);const tuck=airborne?.72:landing*.72;armPivots[0].rotation.x=airborne?-.9:swing-landing*.25;armPivots[1].rotation.x=airborne?-.9:-swing-landing*.25;legPivots[0].rotation.x=airborne?-tuck:-swing+landing*.18;legPivots[1].rotation.x=airborne?-tuck:swing+landing*.18;};
  return { root, armor, visorMat, torso: root, limbs, armPivots, legPivots, animate, dispose() { const disposed=new Set<THREE.BufferGeometry>();root.traverse(o=>{if(o instanceof THREE.Mesh&&!disposed.has(o.geometry)){o.geometry.dispose();disposed.add(o.geometry);}});armor.dispose();visorMat.dispose();dark.dispose();accent.dispose(); } };
}

export function createRifle(color: string) {
  const root = new THREE.Group();
  root.name = "AR-5_AssaultRifle";
  const bodyMat = new THREE.MeshStandardMaterial({ color: "#2d353b", metalness: 0.74, roughness: 0.34 });
  const polymerMat = new THREE.MeshStandardMaterial({ color: "#1a1f24", metalness: 0.25, roughness: 0.78 });
  const trimMat = new THREE.MeshStandardMaterial({ color: "#5f6a73", metalness: 0.82, roughness: 0.28 });
  const accent = new THREE.MeshStandardMaterial({ color, metalness: 0.45, emissive: color, emissiveIntensity: 0.55 });
  const screenMat = new THREE.MeshStandardMaterial({ color: "#4be8ff", emissive: "#28d6f5", emissiveIntensity: 1.4, roughness: 0.2 });
  const flashMat = new THREE.MeshBasicMaterial({ color: "#ffd86a", transparent: true, opacity: 0.92 });
  const mats = [bodyMat, polymerMat, trimMat, accent, screenMat, flashMat];
  const part = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number, rx = 0) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    if (rx) m.rotation.x = rx;
    m.castShadow = true;
    root.add(m);
    return m;
  };
  // Main sculpted receiver core
  part(new THREE.BoxGeometry(0.11, 0.145, 0.56), bodyMat, 0, 0.015, -0.06);
  // Iconic sloped AR-5 upper cowling / electronics shroud
  part(new THREE.BoxGeometry(0.102, 0.065, 0.40), trimMat, 0, 0.10, -0.14);
  part(new THREE.BoxGeometry(0.095, 0.055, 0.18), trimMat, 0, 0.088, -0.39, 0.26);
  // Glowing cyan ammo counter display angled toward shooter
  part(new THREE.BoxGeometry(0.058, 0.032, 0.065), screenMat, 0, 0.132, 0.03, -0.45);
  // Side team accent stripes along upper receiver
  part(new THREE.BoxGeometry(0.118, 0.022, 0.28), accent, 0, 0.045, -0.12);
  // Ribbed forward handguard / foregrip extending to meet the left support hand cleanly
  part(new THREE.BoxGeometry(0.106, 0.075, 0.30), polymerMat, 0, -0.042, -0.31);
  for (let i = 0; i < 4; i++) {
    part(new THREE.BoxGeometry(0.114, 0.016, 0.024), trimMat, 0, -0.042, -0.20 - i * 0.068);
  }
  // Angled ergonomic pistol grip centered at (0, -0.17, 0.03) inside the right hand palm + trigger guard
  part(new THREE.BoxGeometry(0.068, 0.21, 0.092), polymerMat, 0, -0.155, 0.03, 0.22);
  part(new THREE.BoxGeometry(0.062, 0.02, 0.11), polymerMat, 0, -0.095, -0.05);
  // Bullpup buttstock & rear magazine tucked cleanly toward the right shoulder
  part(new THREE.BoxGeometry(0.098, 0.155, 0.26), bodyMat, 0, -0.005, 0.31);
  part(new THREE.BoxGeometry(0.104, 0.165, 0.045), polymerMat, 0, -0.01, 0.44);
  part(new THREE.BoxGeometry(0.066, 0.16, 0.085), polymerMat, 0, -0.12, 0.27, -0.12);
  // Recessed barrel shroud, steel barrel, flashlight under-lug, and muzzle brake
  part(new THREE.CylinderGeometry(0.026, 0.028, 0.34, 10), trimMat, 0, 0.022, -0.52, -Math.PI / 2);
  part(new THREE.CylinderGeometry(0.036, 0.036, 0.08, 8), polymerMat, 0, 0.022, -0.68, -Math.PI / 2);
  part(new THREE.CylinderGeometry(0.018, 0.018, 0.16, 8), polymerMat, 0, -0.032, -0.50, -Math.PI / 2);
  const muzzle = part(new THREE.SphereGeometry(0.095, 8, 6), flashMat, 0, 0.022, -0.76);
  muzzle.castShadow = false;
  muzzle.visible = false;
  return {
    root,
    muzzle,
    dispose() {
      root.traverse(o => { if (o instanceof THREE.Mesh) o.geometry.dispose(); });
      for (const m of mats) m.dispose();
    },
  };
}

/** Local PBR textures and deliberately simple geometry keep the hub self contained. */
export function buildCanyonWorld(scene: THREE.Scene, stations: Station[], renderer: THREE.WebGLRenderer, theme: WorldThemeId = "canyon") {
  const isOrbital = theme === "orbital";
  setOrbitalDeckOpen(isOrbital);
  const orbitalTex = isOrbital ? createOrbitalTextures(renderer) : null;
  const sharedGeometry = new Map<string, THREE.BufferGeometry>();
  const box = (w:number,h:number,d:number) => { const key=`box:${w}:${h}:${d}`; let g=sharedGeometry.get(key); if(!g){g=new THREE.BoxGeometry(w,h,d);sharedGeometry.set(key,g);} return g; };
  const dodeca = (r:number,detail:number) => { const key=`dodeca:${r}:${detail}`;let g=sharedGeometry.get(key);if(!g){g=new THREE.DodecahedronGeometry(r,detail);sharedGeometry.set(key,g);}return g; };
  const loader = new THREE.TextureLoader();
  const textures: THREE.Texture[] = [];
  const texture = (file: string, repeat: number, color = false) => {
    const t = loader.load(`/canyon-assets/${file}`, undefined, undefined, () => {
      // A neutral canvas fallback keeps missing local assets from breaking the world.
      const c = document.createElement("canvas"); c.width = c.height = 8;
      const x = c.getContext("2d"); if (x) { x.fillStyle = "#777"; x.fillRect(0, 0, 8, 8); }
      t.image = c as unknown as HTMLImageElement; t.needsUpdate = true;
    });
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat, repeat);
    if (color) t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = Math.min(renderer.capabilities.getMaxAnisotropy(), window.innerWidth < 500 ? 4 : 8);
    textures.push(t); return t;
  };
  const sandMap = isOrbital ? undefined : texture("sand_01_diff_1k.jpg", 26, true), sandNormal = isOrbital ? undefined : texture("sand_01_nor_gl_1k.jpg", 26), sandRough = isOrbital ? undefined : texture("sand_01_rough_1k.jpg", 26);
  const cliffMap = isOrbital ? undefined : texture("cliff_side_diff_1k.jpg", 3, true), cliffNormal = isOrbital ? undefined : texture("cliff_side_nor_gl_1k.jpg", 3), cliffRough = isOrbital ? undefined : texture("cliff_side_rough_1k.jpg", 3);
  const concreteMap = isOrbital ? undefined : texture("concrete_wall_006_diff_1k.jpg", 2, true), concreteNormal = isOrbital ? undefined : texture("concrete_wall_006_nor_gl_1k.jpg", 2), concreteRough = isOrbital ? undefined : texture("concrete_wall_006_rough_1k.jpg", 2);
  const metalMap = isOrbital ? undefined : texture("painted_metal_shutter_diff_1k.jpg", 1, true), metalNormal = isOrbital ? undefined : texture("painted_metal_shutter_nor_gl_1k.jpg", 1), metalRough = isOrbital ? undefined : texture("painted_metal_shutter_rough_1k.jpg", 1);
  const mat = (color: string, map?: THREE.Texture, normalMap?: THREE.Texture, roughnessMap?: THREE.Texture, extra: Partial<THREE.MeshStandardMaterialParameters> = {}) => new THREE.MeshStandardMaterial({ color, map, normalMap, roughnessMap, roughness: 0.86, ...extra });
  const sand = isOrbital && orbitalTex
    ? mat("#a6b9ce", orbitalTex.deckMap, undefined, orbitalTex.deckRough, { bumpMap: orbitalTex.deckBump, bumpScale: 0.04, roughness: 0.52, metalness: 0.38 })
    : mat("#d4b584", sandMap, sandNormal, sandRough);
  const concrete = isOrbital && orbitalTex
    ? mat("#dce5ef", orbitalTex.hullMap, undefined, undefined, { bumpMap: orbitalTex.hullBump, bumpScale: 0.03, roughness: 0.38, metalness: 0.36 })
    : mat("#b8a894", concreteMap, concreteNormal, concreteRough);
  const metal = isOrbital && orbitalTex
    ? mat("#52647a", orbitalTex.metalMap, undefined, undefined, { bumpMap: orbitalTex.metalBump, bumpScale: 0.03, roughness: 0.36, metalness: 0.68 })
    : mat("#777b77", metalMap, metalNormal, metalRough, { metalness: 0.68 });
  const rock = isOrbital && orbitalTex
    ? ["#cbd5e1", "#94a3b8", "#64748b", "#dce5ef"].map(c => mat(c, orbitalTex.hullMap, undefined, undefined, { bumpMap: orbitalTex.hullBump, bumpScale: 0.03, roughness: 0.4, metalness: 0.48 }))
    : ["#a75e43", "#955039", "#713d32", "#bd7952"].map(c => mat(c, cliffMap, cliffNormal, cliffRough));
  const rampRock = rock[3].clone(); rampRock.side = THREE.DoubleSide;
  const meshes: THREE.Mesh[] = [];
  const baseShells: THREE.Mesh[] = [];
  const baseDecorations: THREE.Mesh[][] = [];
  const cliffMeshes: THREE.Mesh[] = [];
  const colliderMeshes: THREE.Mesh[] = [];
  const terminalMeshes: THREE.Mesh[] = [];
  const terminalLabels: THREE.Sprite[] = [];
  const add = (geo: THREE.BufferGeometry, material: THREE.Material, x: number, y: number, z: number, scale?: [number, number, number]) => {
    const m = new THREE.Mesh(geo, material); m.position.set(x, y, z); if (scale) m.scale.set(...scale); m.castShadow = true; m.receiveShadow = true; scene.add(m); meshes.push(m); return m;
  };
  const floorGeo = new THREE.PlaneGeometry(260, 210, 132, 108); floorGeo.rotateX(-Math.PI / 2);
  const pos = floorGeo.attributes.position;
  for (let i = 0; i < pos.count; i++) { const x = pos.getX(i), z = pos.getZ(i); pos.setY(i, terrainHeight(x, z) + .05); }
  floorGeo.computeVertexNormals(); add(floorGeo, sand, 0, -0.05, 0);
  // Rocky sandstone ramp from the valley floor up to ridge-cave-1's upper cave mouth (west face, z ~23).
  // In Orbital mode, build a clean architectural titanium service ramp into the upper Maintenance Bay instead of sculpted rock.
  if (isOrbital) {
    const r = RIDGE_PATH, prof = RIDGE_RAMP_PROFILE;
    const topAt = (x: number) => { const f = Math.max(0, Math.min(prof.length - 1, x - r.startX)); const i = Math.min(prof.length - 2, Math.floor(f)); return prof[i] + (prof[i + 1] - prof[i]) * (f - i); };
    const x0 = r.startX - 0.3, x1 = r.mouthX + 0.15;
    const y0 = topAt(x0), y1 = topAt(x1);
    const run = x1 - x0, rise = y1 - y0, len = Math.hypot(run, rise), ang = Math.atan2(rise, run);
    const rampDeckMat = mat("#8fa3b8", orbitalTex?.deckMap, undefined, orbitalTex?.deckRough, { bumpMap: orbitalTex?.deckBump, bumpScale: 0.03, roughness: 0.46, metalness: 0.44 });
    const railGlowMat = new THREE.MeshStandardMaterial({ color: "#67e8f9", emissive: "#22d3ee", emissiveIntensity: 1.35, roughness: 0.25 });
    const rampDeck = add(box(len + 0.2, 0.32, r.halfWidth * 2 + 0.24), rampDeckMat, (x0 + x1) / 2, (y0 + y1) / 2 - 0.16, r.centerZ);
    rampDeck.rotation.z = ang;
    rampDeck.name = "orbital-maintenance-bay-ramp";
    colliderMeshes.push(rampDeck);
    for (const frac of [0.3, 0.62, 0.92]) {
      const sx = x0 + run * frac;
      const topY = topAt(sx) - 0.28;
      const gY = terrainHeight(sx, r.centerZ) - 0.3;
      if (topY - gY > 0.25) {
        const col = add(box(0.42, topY - gY, r.halfWidth * 1.65), metal, sx, (topY + gY) / 2, r.centerZ);
        colliderMeshes.push(col);
      }
    }
    for (const side of [-1, 1]) {
      const rz = r.centerZ + side * (r.halfWidth + 0.08);
      const rail = add(box(len + 0.15, 0.1, 0.1), metal, (x0 + x1) / 2, (y0 + y1) / 2 + 0.85, rz);
      rail.rotation.z = ang; rail.castShadow = false;
      const strip = add(box(len + 0.15, 0.12, 0.12), railGlowMat, (x0 + x1) / 2, (y0 + y1) / 2 + 0.1, rz);
      strip.rotation.z = ang; strip.castShadow = false;
      for (let k = 0; k <= 4; k++) {
        const px = x0 + run * (k / 4);
        const py = topAt(px);
        const post = add(box(0.1, 0.9, 0.1), metal, px, py + 0.45, rz);
        post.castShadow = false;
      }
    }
  } else {
    {
      const r = RIDGE_PATH, prof = RIDGE_RAMP_PROFILE;
      const topAt = (x: number) => { const f = Math.max(0, Math.min(prof.length - 1, x - r.startX)); const i = Math.min(prof.length - 2, Math.floor(f)); return prof[i] + (prof[i + 1] - prof[i]) * (f - i); };
      const x0 = r.startX - 0.3, x1 = r.mouthX + 0.15, outer = r.halfWidth + 1.5;
      const nx = 36, nz = 18;
      const verts: number[] = [], idx: number[] = [];
      const cols = nz + 1;
      for (let ix = 0; ix <= nx; ix++) {
        const x = x0 + (x1 - x0) * ix / nx, top = topAt(x);
        for (let iz = 0; iz <= nz; iz++) {
          const z = r.centerZ - outer + 2 * outer * iz / nz, dz = Math.abs(z - r.centerZ), g = terrainHeight(x, z) - 0.08;
          let y: number;
          if (dz <= r.halfWidth) y = top + Math.sin(x * 2.3 + z * 1.7) * 0.025;
          else {
            const t = Math.min(1, (dz - r.halfWidth) / (outer - r.halfWidth));
            const rough = (Math.sin(x * 1.9 + z * 2.7) * 0.5 + Math.sin(x * 3.7 - z * 1.3) * 0.3) * t * (1 - t) * 1.6;
            y = top + (g - top) * Math.pow(t, 0.8) + rough;
          }
          verts.push(x, Math.max(y, g), z);
        }
      }
      for (let ix = 0; ix < nx; ix++) for (let iz = 0; iz < nz; iz++) { const a = ix * cols + iz, b = a + cols; idx.push(a, a + 1, b, a + 1, b + 1, b); }
      const skirt = (ids: number[]) => { for (let k = 0; k < ids.length - 1; k++) { const a = ids[k], b = ids[k + 1]; const base = verts.length / 3; verts.push(verts[a * 3], terrainHeight(verts[a * 3], verts[a * 3 + 2]) - 0.4, verts[a * 3 + 2], verts[b * 3], terrainHeight(verts[b * 3], verts[b * 3 + 2]) - 0.4, verts[b * 3 + 2]); idx.push(a, b, base, b, base + 1, base); } };
      skirt(Array.from({ length: nx + 1 }, (_, ix) => ix * cols));
      skirt(Array.from({ length: nx + 1 }, (_, ix) => ix * cols + nz));
      skirt(Array.from({ length: nz + 1 }, (_, iz) => iz));
      const geo = new THREE.BufferGeometry(); geo.setAttribute("position", new THREE.Float32BufferAttribute(verts, 3)); geo.setIndex(idx); geo.computeVertexNormals();
      const rampMesh = add(geo, rock[1], 0, 0, 0); rampMesh.name = "ridge-cave-rock-ramp";
      rampMesh.material = rampRock;
      colliderMeshes.push(rampMesh);
      if (isOrbital) {
        // Sleek cyan guide strips along the Maintenance Bay ramp catwalk edges
        const railGlowMat = new THREE.MeshStandardMaterial({ color: "#67e8f9", emissive: "#22d3ee", emissiveIntensity: 1.35, roughness: 0.25 });
        for (const side of [-1, 1]) {
          const len = Math.hypot(x1 - x0, topAt(x1) - topAt(x0));
          const ang = Math.atan2(topAt(x1) - topAt(x0), x1 - x0);
          const rail = add(box(len, 0.14, 0.14), railGlowMat, (x0 + x1) / 2, (topAt(x0) + topAt(x1)) / 2 + 0.14, r.centerZ + side * (r.halfWidth + 0.12));
          rail.rotation.z = ang;
          rail.castShadow = false;
        }
      } else {
        for (const [bx, bz, bs] of [[21.5, 20.6, 0.9], [24, 25.6, 1.1], [26.8, 20.4, 1.2], [28.6, 25.7, 0.9], [22.8, 25.3, 0.6]] as const) {
          const b = add(dodeca(bs, 1), rock[2], bx, terrainHeight(bx, bz) + bs * 0.45, bz, [1.2, 0.8, 1]); b.rotation.y = bx * 0.7;
          colliderMeshes.push(b);
        }
      }
    }
  }
  // Shallow winding creek (or glowing orbital coolant conduit channel in Orbital theme).
  const creekPoints = [[-39,-10],[-29,-8],[-20,-11],[-11,-7],[-2,-9],[8,-5],[18,-7],[28,-2],[39,0]].map(([x,z]) => new THREE.Vector3(x, terrainHeight(x,z)+.025, z));
  const creekCurve = new THREE.CatmullRomCurve3(creekPoints);
  const creekVertices: number[] = [], creekIndices: number[] = [];
  for (let i = 0; i <= 100; i++) {
    const t = i / 100, p = creekCurve.getPoint(t), tangent = creekCurve.getTangent(t), nx = -tangent.z, nz = tangent.x;
    for (const side of [-1, 1]) creekVertices.push(p.x + nx * .52 * side, terrainHeight(p.x + nx * .52 * side, p.z + nz * .52 * side) + .025, p.z + nz * .52 * side);
    if (i < 100) { const a = i * 2; creekIndices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  }
  const creekGeo = new THREE.BufferGeometry(); creekGeo.setAttribute("position", new THREE.Float32BufferAttribute(creekVertices, 3)); creekGeo.setIndex(creekIndices); creekGeo.computeVertexNormals();
  const creekMat = isOrbital
    ? new THREE.MeshStandardMaterial({ color: "#38bdf8", emissive: "#0ea5e9", emissiveIntensity: 0.9, transparent: true, opacity: .62, roughness: .18, metalness: .32, depthWrite: false })
    : new THREE.MeshStandardMaterial({ color: "#568c91", transparent: true, opacity: .48, roughness: .24, metalness: .08, depthWrite: false });
  const creek = add(creekGeo, creekMat, 0, 0, 0); creek.name = isOrbital ? "orbital-coolant-conduit" : "shallow-valley-creek";
  // Ground-level sandstone cave set into the west mountain face (rock face x ~ -32.2 at z -27):
  // a dark arched cave mouth on the rock face, framed by sandstone buttresses and an arch of boulders.
  // In Orbital theme, buildOrbitalPerimeterAndPromenade builds the illuminated Maintenance Bay / Server Core here.
  const caveDark = new THREE.MeshStandardMaterial({ color: "#120d0b", roughness: 1, side: THREE.DoubleSide });
  if (!isOrbital) {
    const g = GROUND_CAVE, caveZ = g.centerZ, radius = 2.05, height = 3.6;
    const base = terrainHeight(g.mouthX, caveZ);
    // Dark mouth: arched panel just in front of the mountain face, plus a short dark rim so it reads as recessed.
    const mouthGeo = new THREE.CircleGeometry(radius, 20, 0, Math.PI); mouthGeo.scale(1, height / radius, 1); mouthGeo.rotateY(-Math.PI / 2);
    const mouth = add(mouthGeo, caveDark, -57.72, base, caveZ); mouth.name = "ground-cave-mouth";
    const rimGeo = new THREE.CylinderGeometry(radius, radius, 0.5, 20, 1, true, Math.PI / 2, Math.PI);
    rimGeo.rotateZ(Math.PI / 2); rimGeo.rotateX(Math.PI / 2); rimGeo.scale(1, height / radius, 1);
    add(rimGeo, caveDark, -57.72 + 0.25, base, caveZ);
    // Sandstone buttresses flanking the mouth and boulders arching over it, in front of the dark mouth.
    for (const side of [-1, 1]) {
      const bz = caveZ + side * (radius + 0.5);
      const post = add(dodeca(1.4, 1), rock[3], -57.55, terrainHeight(-57.55, bz) + 1.3, bz, [0.95, 1.35, 0.85]); post.rotation.y = side * 0.4;
      const foot = add(dodeca(0.8, 1), rock[0], -57.0, terrainHeight(-57.0, bz) + 0.32, bz + side * 0.3, [1.1, 0.75, 1]); foot.rotation.y = side * 1.1;
      colliderMeshes.push(post, foot);
    }
    for (const [dz, dy, sc, ry] of [[-1.3, 3.45, 1.1, 0.3], [0, 3.95, 1.25, 1.2], [1.3, 3.45, 1.1, 2.1]] as const) {
      const cap = add(dodeca(sc, 1), rock[dz === 0 ? 3 : 0], -57.55, base + dy, caveZ + dz, [0.9, 0.75, 1.05]); cap.rotation.z = dz * 0.18; cap.rotation.y = ry;
      colliderMeshes.push(cap);
    }
  }
  if (!isOrbital) {
    for (const side of [-1, 1]) {
      const vertices: number[] = [], indices: number[] = [];
      for (let zi = 0; zi <= 64; zi++) for (let xi = 0; xi <= 15; xi++) { const z = -32 + zi, x = side * (39 + xi); vertices.push(x, ridgeHeight(x, z) ?? terrainHeight(x, z), z); }
      for (let zi = 0; zi < 64; zi++) for (let xi = 0; xi < 15; xi++) { const a = zi * 16 + xi, b = a + 16; indices.push(a,b,a+1,b,b+1,a+1); }
      const geo = new THREE.BufferGeometry(); geo.setAttribute("position", new THREE.Float32BufferAttribute(vertices, 3)); geo.setIndex(indices); geo.computeVertexNormals(); cliffMeshes.push(add(geo, sand, 0, 0, 0));
    }
    // Staggered, tilted rock strata make the canyon walls read as eroded cliffs.
    for (const side of [-1, 1]) for (let tier = 0; tier < 3; tier++) for (let z = -20; z <= 20; z += 4.2) {
      const gap = z < -15 && Math.abs(z) > 17;
      const h = 4.2 + tier * 1.7 + Math.sin(z * 1.4 + tier) * .8;
      const x = side * (34 + tier * 2.3 + Math.sin(z * .55 + tier) * .9);
      const b = add(box(5.1, 1, 5.3), rock[(Math.abs(Math.floor(z + tier * 3)) + tier) % rock.length], x, h / 2 + tier * 3.0 - .3, z, [1.25, h, 1.05]); cliffMeshes.push(b);
      b.rotation.y = Math.sin(z + tier) * .09; b.rotation.z = side * Math.sin(z * .7) * .035; if (gap) b.visible = false;
    }
  }
  // Big, walk-around the canyon-style concrete fortresses (18.4 x 15.2, roof at y=5.6)
  // with spacious textured interiors, wide front & rear entrances, sloped buttresses, parapets, flags, and lights.
  const baseLights: THREE.PointLight[] = [];
  for (const [i, b] of BASES.entries()) {
    const decorationStart = meshes.length;
    const { x, z, team } = b;
    const yaw = team === "red" ? 0 : Math.PI;
    const tint = isOrbital
      ? (team === "red" ? "#e11d48" : "#2563eb")
      : (team === "red" ? "#c23834" : "#3478c4");
    const glow = new THREE.MeshStandardMaterial({ color: tint, emissive: tint, emissiveIntensity: isOrbital ? 1.85 : 1.5, metalness: 0.28, roughness: 0.3 });
    const cyanAccent = isOrbital
      ? new THREE.MeshStandardMaterial({ color: "#67e8f9", emissive: "#22d3ee", emissiveIntensity: 1.5, metalness: 0.25, roughness: 0.28 })
      : null;
    const baseDark = isOrbital && orbitalTex
      ? mat("#475569", orbitalTex.metalMap, undefined, undefined, { bumpMap: orbitalTex.metalBump, bumpScale: 0.03, metalness: 0.68, roughness: 0.34 })
      : mat("#4a4f54", metalMap, metalNormal, metalRough, { metalness: 0.58, roughness: 0.42 });
    const baseWallMat = isOrbital && orbitalTex
      ? mat("#e2e8f0", orbitalTex.hullMap, undefined, undefined, { bumpMap: orbitalTex.hullBump, bumpScale: 0.03, roughness: 0.34, metalness: 0.36 })
      : mat("#9e9382", concreteMap, concreteNormal, concreteRough, { roughness: 0.84, metalness: 0.08 });
    const baseFloorMat = isOrbital && orbitalTex
      ? mat("#bfd0e2", orbitalTex.deckMap, undefined, orbitalTex.deckRough, { bumpMap: orbitalTex.deckBump, bumpScale: 0.03, roughness: 0.44, metalness: 0.38 })
      : mat("#7b756b", concreteMap, concreteNormal, concreteRough, { roughness: 0.88, metalness: 0.06 });
    const stripMat = isOrbital
      ? new THREE.MeshStandardMaterial({ color: "#ecfeff", emissive: "#7dd3fc", emissiveIntensity: 1.55, roughness: 0.25 })
      : new THREE.MeshStandardMaterial({ color: "#f6e7c8", emissive: "#ffd59c", emissiveIntensity: 0.9, roughness: 0.4 });
    const group = new THREE.Group();
    group.name = isOrbital
      ? (team === "red" ? "port-command-module" : "starboard-lab-module")
      : (team + "-blood-outpost-base");
    group.position.set(x, 0, z);
    group.rotation.y = yaw;
    scene.add(group);

    const addPart = (geo: THREE.BufferGeometry, material: THREE.Material, lx: number, py: number, lz: number, collide = true, rx = 0, ry = 0, rz = 0) => {
      const m = new THREE.Mesh(geo, material);
      m.position.set(lx, py, lz);
      if (rx || ry || rz) m.rotation.set(rx, ry, rz);
      m.castShadow = true;
      m.receiveShadow = true;
      group.add(m);
      meshes.push(m);
      if (collide) colliderMeshes.push(m);
      return m;
    };

    const outerX = b.bodyHalfX; // 9.2
    const outerZ = b.bodyHalfZ; // 7.6
    const innerX = BASE_ROOM.halfX; // 8.3
    const innerZ = BASE_ROOM.frontLZ; // 6.7
    const wallT = outerX - innerX; // 0.9
    const floorY = BASE_FLOOR_Y; // 0.55
    const ceilY = BASE_ROOF_Y - 0.55; // 5.05
    const wallH = ceilY - floorY; // 4.5
    const wallMidY = floorY + wallH / 2;

    // 1. Solid concrete foundation slab (extends below terrain so never floats)
    const floorSlab = addPart(new THREE.BoxGeometry(outerX * 2, floorY + 0.8, outerZ * 2), baseFloorMat, 0, (floorY - 0.8) / 2, 0, true);
    baseShells.push(floorSlab);

    // 2. Side walls (left & right, full depth)
    for (const side of [-1, 1]) {
      addPart(new THREE.BoxGeometry(wallT, wallH, outerZ * 2), baseWallMat, side * (innerX + wallT / 2), wallMidY, 0, true);
      // Exterior sloped concrete armor buttresses on left & right walls
      for (const bz of [-4.2, 4.2]) {
        addPart(new THREE.BoxGeometry(1.15, wallH * 0.92, 2.2), baseWallMat, side * (outerX + 0.42), floorY + wallH * 0.44, bz, true, 0, 0, -side * 0.14);
      }
      // Interior steel support columns near corners (cleanly out of walk paths)
      for (const cz of [-5.2, 5.2]) {
        addPart(new THREE.BoxGeometry(0.42, wallH, 0.42), baseDark, side * (innerX - 0.28), wallMidY, cz, true);
      }
      // Glowing exterior team trim along sides
      addPart(new THREE.BoxGeometry(0.14, 0.36, outerZ * 1.6), glow, side * (outerX + 0.06), BASE_ROOF_Y - 0.85, 0, false);
      if (cyanAccent) {
        addPart(new THREE.BoxGeometry(0.12, 0.16, outerZ * 1.7), cyanAccent, side * (outerX + 0.06), BASE_ROOF_Y - 1.32, 0, false);
      }
    }

    // 3. Front wall (+lz) with wide unobstructed doorway (|lx| <= 2.7)
    const fd = BASE_ROOM.frontDoorHalfX; // 2.7
    const frontSegW = outerX - fd; // 6.5
    const doorTopY = floorY + 3.85; // 4.4
    const frontHeaderH = ceilY - doorTopY;
    for (const side of [-1, 1]) {
      addPart(new THREE.BoxGeometry(frontSegW, wallH, wallT), baseWallMat, side * (fd + frontSegW / 2), wallMidY, innerZ + wallT / 2, true);
      // Iconic the canyon sloped concrete front buttresses flanking the doorway
      addPart(new THREE.BoxGeometry(2.6, wallH + 0.45, 2.1), baseWallMat, side * (fd + 2.3), floorY + (wallH + 0.45) / 2 - 0.1, outerZ + 0.78, true, 0.22, 0, 0);
      // Steel blast-door jambs
      addPart(new THREE.BoxGeometry(0.24, doorTopY - floorY, wallT + 0.2), baseDark, side * (fd + 0.06), (floorY + doorTopY) / 2, innerZ + wallT / 2, false);
      // Glowing team trim beside front doorway
      addPart(new THREE.BoxGeometry(3.2, 0.32, 0.14), glow, side * (fd + 2.3), BASE_ROOF_Y - 0.9, outerZ + 0.95, false);
    }
    // Front doorway lintel & glowing team header
    addPart(new THREE.BoxGeometry(fd * 2 + 0.3, frontHeaderH, wallT), baseWallMat, 0, doorTopY + frontHeaderH / 2, innerZ + wallT / 2, true);
    addPart(new THREE.BoxGeometry(fd * 2 + 0.4, 0.26, wallT + 0.24), baseDark, 0, doorTopY, innerZ + wallT / 2, false);
    addPart(new THREE.BoxGeometry(fd * 1.8, 0.24, 0.16), glow, 0, doorTopY + 0.32, outerZ + 0.08, false);

    // 4. Rear wall (-lz) with wide unobstructed doorway (|lx| <= 2.5)
    const rd = BASE_ROOM.rearDoorHalfX; // 2.5
    const rearSegW = outerX - rd; // 6.7
    for (const side of [-1, 1]) {
      addPart(new THREE.BoxGeometry(rearSegW, wallH, wallT), baseWallMat, side * (rd + rearSegW / 2), wallMidY, -(innerZ + wallT / 2), true);
      addPart(new THREE.BoxGeometry(0.24, doorTopY - floorY, wallT + 0.2), baseDark, side * (rd + 0.06), (floorY + doorTopY) / 2, -(innerZ + wallT / 2), false);
    }
    addPart(new THREE.BoxGeometry(rd * 2 + 0.3, frontHeaderH, wallT), baseWallMat, 0, doorTopY + frontHeaderH / 2, -(innerZ + wallT / 2), true);
    addPart(new THREE.BoxGeometry(rd * 2 + 0.4, 0.26, wallT + 0.24), baseDark, 0, doorTopY, -(innerZ + wallT / 2), false);
    addPart(new THREE.BoxGeometry(rd * 1.8, 0.22, 0.16), glow, 0, doorTopY + 0.32, -(outerZ + 0.08), false);

    // 5. Smooth concrete entry ramps outside both front and rear doorways
    const dr = BASE_DOOR_RAMPS;
    for (const [isFront, halfW, topLZ, botLZ] of [
      [true, dr.halfWidth, dr.topLZ, dr.bottomLZ],
      [false, dr.rearHalfWidth, dr.rearTopLZ, dr.rearBottomLZ],
    ] as const) {
      const run = Math.abs(botLZ - topLZ);
      const midLZ = (topLZ + botLZ) / 2;
      const wBot = baseWorld(b, 0, botLZ);
      const yBot = terrainHeight(wBot.x, wBot.z) - 0.04;
      const rise = floorY - yBot;
      const len = Math.hypot(run, rise);
      const ang = Math.atan2(rise, run) * (isFront ? 1 : -1);
      addPart(new THREE.BoxGeometry(halfW * 2 + 0.2, 0.28, len + 0.18), baseFloorMat, 0, (floorY + yBot) / 2 - 0.12, midLZ, true, ang, 0, 0);
    }

    // 6. Big flat walkable rooftop deck (18.4 x 15.2 at y = BASE_ROOF_Y = 5.6)
    const roofSlab = addPart(new THREE.BoxGeometry(outerX * 2 + 0.3, 0.55, outerZ * 2 + 0.3), baseWallMat, 0, BASE_ROOF_Y - 0.275, 0, true);
    baseShells.push(roofSlab);

    // 7. Rooftop waist-high concrete parapet walls & corner lookout pillars (open at ramp tops & front lookout notch)
    const pH = b.parapet; // 1.05
    const pY = BASE_ROOF_Y + pH / 2;
    const pT = 0.45;
    for (const side of [-1, 1]) {
      const segW = outerX - 2.3;
      addPart(new THREE.BoxGeometry(segW, pH, pT), baseWallMat, side * (2.3 + segW / 2), pY, outerZ - pT / 2, false);
      const sideSegL = outerZ - 2.0;
      addPart(new THREE.BoxGeometry(pT, pH, sideSegL), baseWallMat, side * (outerX - pT / 2), pY, 2.0 + sideSegL / 2, false);
      addPart(new THREE.BoxGeometry(pT, pH, sideSegL), baseWallMat, side * (outerX - pT / 2), pY, -(2.0 + sideSegL / 2), false);
      for (const cz of [-1, 1]) {
        addPart(new THREE.BoxGeometry(1.1, pH + 0.45, 1.1), baseDark, side * (outerX - 0.55), BASE_ROOF_Y + (pH + 0.45) / 2, cz * (outerZ - 0.55), false);
      }
    }
    addPart(new THREE.BoxGeometry(9.2, pH, pT), baseWallMat, 0, pY, -(outerZ - pT / 2), false);

    // 8. Rooftop team flag pole, waving banner, comms antenna, and glowing beacon
    addPart(new THREE.CylinderGeometry(0.08, 0.12, 4.2, 8), baseDark, -5.8, BASE_ROOF_Y + 2.1, 3.6, false);
    const flagMat = new THREE.MeshStandardMaterial({ color: tint, side: THREE.DoubleSide, roughness: 0.72, emissive: tint, emissiveIntensity: 0.18 });
    addPart(new THREE.PlaneGeometry(2.6, 1.45), flagMat, -4.45, BASE_ROOF_Y + 3.45, 3.6, false);
    addPart(new THREE.CylinderGeometry(0.07, 0.13, 3.4, 8), baseDark, 5.8, BASE_ROOF_Y + 1.7, -3.4, false);
    addPart(new THREE.SphereGeometry(0.28, 12, 10), glow, 5.8, BASE_ROOF_Y + 3.55, -3.4, false);
    const beaconWorld = baseWorld(b, 5.8, -3.4);
    const beaconLight = new THREE.PointLight(tint, 6.5, 14);
    beaconLight.position.set(beaconWorld.x, BASE_ROOF_Y + 3.7, beaconWorld.z);
    scene.add(beaconLight);
    baseLights.push(beaconLight);

    // 9. Recessed ceiling light strips + interior fill lights so the big hall feels bright and inviting
    for (const sx of [-4.2, 0, 4.2]) {
      addPart(new THREE.BoxGeometry(0.26, 0.08, 8.6), stripMat, sx, ceilY - 0.05, 0, false);
    }
    if (cyanAccent) {
      addPart(new THREE.BoxGeometry(fd * 1.6, 0.12, 0.14), cyanAccent, 0, doorTopY + 0.56, outerZ + 0.08, false);
      addPart(new THREE.BoxGeometry(rd * 1.6, 0.12, 0.14), cyanAccent, 0, doorTopY + 0.56, -(outerZ + 0.08), false);
    }
    for (const [lx, lz] of [[-4.0, 0], [4.0, 0]] as const) {
      const w = baseWorld(b, lx, lz);
      const fill = new THREE.PointLight(isOrbital ? 0xeaf6ff : 0xffe0b8, isOrbital ? 8.0 : 5.2, isOrbital ? 20 : 16, 1.3);
      fill.position.set(w.x, ceilY - 0.4, w.z);
      scene.add(fill);
      baseLights.push(fill);
    }

    baseDecorations[i] = meshes.slice(decorationStart);
  }

  const visorMat = mat("#d7b46d", undefined, undefined, undefined, { metalness: .8, roughness: .19, emissive: "#34230a" });
  const botGroups = new Map<string, { root: THREE.Group; legs: THREE.Group; turret?: THREE.Group; figure?: ReturnType<typeof createPilotFigure> }>();
  stations.filter(s => s.kind === "bot").forEach(s => {
    const spot = ROSTER.find(b => b.id === s.id);
    const botColor = spot?.color3d || (s.base === "red" ? "#c4453f" : "#4c8fd3");
    const accentColor = botColor;
    const feetY = s.y;
    const accent = mat(accentColor, undefined, undefined, undefined, { metalness: .45, emissive: accentColor, emissiveIntensity: .16 });
    const root = new THREE.Group(); root.position.set(s.x, feetY, s.z); scene.add(root);
    const botAdd = (geo: THREE.BufferGeometry, material: THREE.Material, x: number, y: number, z: number) => { const m = new THREE.Mesh(geo, material); m.position.set(x,y,z); m.castShadow=true; m.receiveShadow=true; root.add(m); meshes.push(m); return m; };
    const botPad = botAdd(new THREE.CylinderGeometry(1, 1.08, .1, 12), accent, 0, .05, 0); botPad.name = "bot-procedural-pad";
    const legs = new THREE.Group(); root.add(legs);
    if (spot?.vehicle === "tank") {
      // Rendered by the solid procedural Scorpion tank in echoPatrol.ts; keep invisible anchor for hit shields/HUD.
      botPad.visible = false;
      botGroups.set(s.id, { root, legs });
    } else {
      const figure=createPilotFigure(botColor);
      root.add(figure.root); figure.root.position.y = TROOPER_GROUND_OFFSET;
      figure.root.traverse(o=>{if(o instanceof THREE.Mesh){o.castShadow=true;o.receiveShadow=true;meshes.push(o);}});
      botGroups.set(s.id,{root,legs:figure.limbs,figure});
    }
  });
  const addTerminal = (x:number,z:number,tint:string,label:string,y:number) => {
    const start = meshes.length;
    const frame=mat("#303b43",undefined,undefined,undefined,{metalness:.78,roughness:.28});
    const top=mat("#55636a",undefined,undefined,undefined,{metalness:.72,roughness:.32});
    const glow=mat(tint,undefined,undefined,undefined,{emissive:tint,emissiveIntensity:1.8,metalness:.35});
    add(box(1.9,.14,.95),top,x,y+.92,z);
    add(box(.14,.9,.14),frame,x-.78,y+.45,z-.32); add(box(.14,.9,.14),frame,x+.78,y+.45,z-.32);
    add(box(.14,.9,.14),frame,x-.78,y+.45,z+.32); add(box(.14,.9,.14),frame,x+.78,y+.45,z+.32);
    add(box(.48,.12,.5),frame,x,y+.18,z);
    const screen=add(box(1.05,.72,.09),frame,x,y+1.48,z-.28); screen.rotation.x=-.2;
    const glass=add(box(.9,.56,.025),glow,x,y+1.49,z-.34); glass.rotation.x=-.2;
    add(box(.68,.035,.24),frame,x,y+1.04,z-.15);
    for(let i=0;i<5;i++) add(box(.1,.025,.12),glow,x-.25+i*.125,y+1.065,z-.16);
    add(box(.25,.42,.48),frame,x+.96,y+.36,z+.18); add(box(.12,.12,.08),glow,x+1.1,y+.55,z+.18);
    add(box(1.4,.16,.12),glow,x,y+2.02,z-.22);
    const canvas=document.createElement("canvas");canvas.width=512;canvas.height=128;const ctx=canvas.getContext("2d");if(ctx){ctx.fillStyle="#101b24dd";ctx.fillRect(0,0,512,128);ctx.fillStyle=tint;ctx.font="bold 54px system-ui";ctx.textAlign="center";ctx.fillText(label,256,82);}const texture=new THREE.CanvasTexture(canvas);textures.push(texture);const sprite=new THREE.Sprite(new THREE.SpriteMaterial({map:texture,transparent:true,depthTest:false}));sprite.position.set(x,y+2.45,z);sprite.scale.set(2.2,.55,1);scene.add(sprite); terminalLabels.push(sprite);
    terminalMeshes.push(...meshes.slice(start));
  };
  addTerminal(BASES[0].x,BASES[0].z,isOrbital ? "#fb7185" : "#ffb947",isOrbital ? "PORT CMD · SETTINGS" : "RED BASE · SETTINGS",BASE_FLOOR_Y);
  addTerminal(BASES[1].x,BASES[1].z,isOrbital ? "#67e8f9" : "#64dcff",isOrbital ? "STBD LAB · SOL" : "BLUE BASE · SOL",BASE_FLOOR_Y);
  // Concrete/metal roof ramps up the back of both GLB bases (which hid the old procedural ramps), with side rails.
  const rampConcrete = isOrbital && orbitalTex
    ? mat("#cbd5e1", orbitalTex.deckMap, undefined, undefined, { bumpMap: orbitalTex.deckBump, bumpScale: 0.03, roughness: 0.4, metalness: 0.46 })
    : mat("#8c8274", concreteMap, concreteNormal, concreteRough);
  const rampMetal = isOrbital && orbitalTex
    ? mat("#475569", orbitalTex.metalMap, undefined, undefined, { metalness: 0.72, roughness: 0.34 })
    : mat("#8d9296", metalMap, metalNormal, metalRough, { metalness: 0.45, roughness: 0.45 });
  const addRamp = (b: BaseDef, index: number) => {
    const rr = BASE_ROOF_RAMP, yaw = b.team === "red" ? 0 : Math.PI;
    for (const [ri, centerLX] of rr.centers.entries()) {
      const w0 = baseWorld(b, centerLX, rr.bottomLZ);
      const y0 = terrainHeight(w0.x, w0.z) - 0.05, y1 = BASE_ROOF_Y;
      const run = rr.topLZ - rr.bottomLZ, rise = y1 - y0, len = Math.hypot(run, rise), angle = Math.atan2(rise, run);
      const group = new THREE.Group(); group.name = b.team + "-base-roof-ramp-" + ri;
      const mid = baseWorld(b, centerLX, (rr.bottomLZ + rr.topLZ) / 2);
      const deck = new THREE.Mesh(new THREE.BoxGeometry(rr.halfWidth * 2, rr.thickness, len + 0.25), rampConcrete);
      deck.rotation.x = -angle; deck.position.set(0, -Math.cos(angle) * rr.thickness / 2, 0);
      group.add(deck);
      for (const t of [0.25, 0.55, 0.85]) {
        const lz = rr.bottomLZ + run * t, top = baseRoofRampTop(b, lz, centerLX) - rr.thickness;
        const w = baseWorld(b, centerLX, lz), g = terrainHeight(w.x, w.z) - 0.4;
        if (top - g < 0.25) continue;
        const post = new THREE.Mesh(new THREE.BoxGeometry(rr.halfWidth * 1.75, top - g, 0.55), rampConcrete);
        post.position.set(0, (top + g) / 2 - (y0 + y1) / 2, (lz - (rr.bottomLZ + rr.topLZ) / 2));
        group.add(post);
      }
      for (const side of [-1, 1]) {
        const rail = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.11, len + 0.2), rampMetal);
        rail.rotation.x = -angle; rail.position.set(side * (rr.halfWidth - 0.07), 0.95, 0); group.add(rail);
        const kick = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, len + 0.2), rampMetal);
        kick.rotation.x = -angle; kick.position.set(side * (rr.halfWidth - 0.07), 0.2, 0); group.add(kick);
        for (let k = 0; k <= 5; k++) {
          const t = k / 5, lz = rr.bottomLZ + run * t;
          const post = new THREE.Mesh(new THREE.BoxGeometry(0.1, 1.0, 0.1), rampMetal);
          post.position.set(side * (rr.halfWidth - 0.07), (y0 + (y1 - y0) * t) - (y0 + y1) / 2 + 0.5, (lz - (rr.bottomLZ + rr.topLZ) / 2));
          group.add(post);
        }
      }
      group.position.set(mid.x, (y0 + y1) / 2, mid.z); group.rotation.y = yaw;
      group.traverse(o => { if (o instanceof THREE.Mesh) { o.castShadow = true; o.receiveShadow = true; meshes.push(o); colliderMeshes.push(o); } });
      scene.add(group);
    }
    void index;
  };
  BASES.forEach(addRamp);

  // Sandstone cliff ridge trail along the west mountain wall (Canyon only; Orbital uses the front-window walkway).
  if (isOrbital) {
    // west ridge catwalk omitted in Orbital mode
  } else {
    {
      const c = CLIFF_RIDGE;
      const cx = (c.outerX + c.innerX) / 2, width = c.innerX - c.outerX;
      const trailRock = isOrbital && orbitalTex
        ? mat("#cbd5e1", orbitalTex.deckMap, undefined, undefined, { roughness: 0.4, metalness: 0.5 })
        : mat("#c08a5c", cliffMap, cliffNormal, cliffRough);
      const trailTop = isOrbital ? trailRock : mat("#d2a474", cliffMap, cliffNormal, cliffRough);
      const z0 = c.rampEndZ, z1 = c.northZ;
      const topAt = (z: number) => z >= c.southZ ? cliffRidgeRampTop(cx, z) : c.y;
      const verts: number[] = [], idx: number[] = [], cols: number[] = [];
      const nz = 68, nx = 6;
      const tint = (y: number, x: number, z: number) => {
        if (isOrbital) {
          const panel = Math.sin(z * 1.4) * 0.5 + 0.5;
          return new THREE.Color("#94a3b8").lerp(new THREE.Color("#dbeafe"), 0.45 + panel * 0.35);
        }
        const band = Math.sin(y * 2.6 + Math.sin(z * 0.35) * 0.8) * 0.5 + 0.5;
        const n = Math.sin(x * 1.7 + z * 0.9) * 0.5 + 0.5;
        const col = new THREE.Color("#8f4f36").lerp(new THREE.Color("#d9a873"), 0.35 + band * 0.45).lerp(new THREE.Color("#e6c79a"), n * 0.25);
        return col;
      };
      for (let iz = 0; iz <= nz; iz++) {
        const z = z0 + (z1 - z0) * iz / nz, top = topAt(z);
        for (let ix = 0; ix <= nx; ix++) {
          const x = c.outerX + width * ix / nx;
          const edge = ix === 0 || ix === nx ? -0.04 : 0;
          verts.push(x, top + edge, z); const col = tint(top, x, z); cols.push(col.r, col.g, col.b);
        }
      }
      const stride = nx + 1;
      for (let iz = 0; iz < nz; iz++) for (let ix = 0; ix < nx; ix++) { const a = iz * stride + ix, b = a + stride; idx.push(a, b, a + 1, a + 1, b, b + 1); }
      // Vertical faces: valley side (inner), cliff side (outer), north end, south toe.
      const wall = (pick: (k: number) => number, count: number, flip: boolean) => {
        for (let k = 0; k < count - 1; k++) {
          const a = pick(k), b = pick(k + 1), base = verts.length / 3;
          const ya = terrainHeight(verts[a * 3], verts[a * 3 + 2]) - 0.35, yb = terrainHeight(verts[b * 3], verts[b * 3 + 2]) - 0.35;
          verts.push(verts[a * 3], ya, verts[a * 3 + 2], verts[b * 3], yb, verts[b * 3 + 2]);
          for (const yy of [ya, yb]) { const col = tint(yy + 1.2, verts[a * 3], verts[a * 3 + 2]).multiplyScalar(0.82); cols.push(col.r, col.g, col.b); }
          if (flip) idx.push(a, b, base, b, base + 1, base); else idx.push(a, base, b, b, base, base + 1);
        }
      };
      wall(k => k * stride + nx, nz + 1, false);
      wall(k => k * stride, nz + 1, true);
      wall(k => nz * stride + k, nx + 1, true);
      wall(k => k, nx + 1, false);
      const geo = new THREE.BufferGeometry(); geo.setAttribute("position", new THREE.Float32BufferAttribute(verts, 3)); geo.setAttribute("color", new THREE.Float32BufferAttribute(cols, 3)); geo.setIndex(idx); geo.computeVertexNormals();
      trailRock.vertexColors = true;
      trailRock.side = THREE.DoubleSide; // top faces wind downward; without this the trail top vanishes when standing on it
      const trail = add(geo, trailRock, 0, 0, 0); trail.name = "west-cliff-ridge-trail";
      colliderMeshes.push(trail);
      void trailTop;
      // Low parapet stones along the valley edge of the deck (sleek metal guard blocks in Orbital theme).
      for (let z = c.northZ + 1; z <= c.southZ - 0.5; z += 2.6) {
        if (isOrbital) {
          const railBlock = add(box(0.32, 0.58, 1.45), metal, c.innerX - 0.2, c.y + 0.29, z);
          railBlock.castShadow = false;
          colliderMeshes.push(railBlock);
        } else {
          const stone = add(dodeca(0.55, 1), rock[(Math.round(z) % 3 + 3) % 3], c.innerX - 0.25, c.y + 0.22, z, [1.3, 0.7, 1.5]); stone.rotation.y = z; stone.castShadow = false;
          colliderMeshes.push(stone);
        }
      }
      if (!isOrbital) {
        for (const [bx, bz, bs] of [[c.innerX + 0.9, c.rampEndZ + 0.6, 0.8], [c.outerX - 0.8, c.rampEndZ - 0.4, 1.0], [c.innerX + 0.6, c.northZ - 0.9, 0.9]] as const) {
          const b = add(dodeca(bs, 1), rock[1], bx, terrainHeight(bx, bz) + bs * 0.4, bz, [1.1, 0.8, 1]); b.rotation.y = bx;
          colliderMeshes.push(b);
        }
      }
    }
  }
  // Tactical cover (sandstone boulders in Canyon, sleek armored cargo/barrier blocks in Orbital).
  const worldObstacles: { x: number; z: number; r: number }[] = [];
  const valleyBoulders: readonly [number, number, number, number][] = [
    [-10, -14, 1.8, 0.4], [12, -16, 2.0, 1.1], [-14, 20, 1.7, 2.2], [20, 18, 2.1, 0.7],
    [-44, -18, 2.4, 1.6], [44, 14, 2.5, 2.5], [0, -34, 2.6, 0.9], [4, 34, 2.4, 1.9],
    [-38, 32, 2.2, 0.3], [40, -30, 2.3, 1.4], [-48, 24, 2.0, 2.8], [48, -22, 2.1, 0.5],
  ];
  const orbitalBarrierGlow = isOrbital ? new THREE.MeshStandardMaterial({ color: "#67e8f9", emissive: "#22d3ee", emissiveIntensity: 1.25, roughness: 0.25 }) : null;
  for (const [bx, bz, br, rot] of valleyBoulders) {
    if (isOrbital) {
      const h = 1.45 + (br - 1.7) * 0.42;
      const bm = add(box(br * 1.45, h, br * 0.95), rock[Math.abs(Math.round(bx + bz)) % rock.length], bx, terrainHeight(bx, bz) + h / 2, bz);
      bm.rotation.y = rot;
      if (orbitalBarrierGlow) {
        const capStrip = add(box(br * 1.48, 0.1, br * 0.98), orbitalBarrierGlow, bx, terrainHeight(bx, bz) + h - 0.16, bz);
        capStrip.rotation.y = rot;
        capStrip.castShadow = false;
      }
    } else {
      const bm = add(dodeca(br, 1), rock[Math.abs(Math.round(bx + bz)) % rock.length], bx, terrainHeight(bx, bz) + br * 0.42, bz, [1.2, 0.72, 1.05]);
      bm.rotation.y = rot;
    }
    worldObstacles.push({ x: bx, z: bz, r: br * 1.05 });
  }

  // Realistic arid canyon pine & juniper trees (replaced by sleek orbital light pylons in Orbital theme).
  const treeExclusions = [
    { x: 0, z: 0, r: 10 }, // player spawn & center sightline
    { x: BASES[0].x, z: BASES[0].z, r: 21 }, // Red Base + ramps
    { x: BASES[1].x, z: BASES[1].z, r: 21 }, // Blue Base + ramps
    { x: 10, z: 14, r: 7 }, // Rover pad
    { x: GHOST_SPAWN.x, z: GHOST_SPAWN.z, r: 7 }, // Hover Ghost pad
    { x: -22, z: 26, r: 8 }, // Echo start
    { x: RIDGE_PATH.mouthX, z: RIDGE_PATH.centerZ, r: 14 }, // upper cave ramp
    { x: GROUND_CAVE.mouthX, z: GROUND_CAVE.centerZ, r: 10 }, // ground cave
    { x: -58, z: 0, r: 14 }, // west cliff ridge
    // Keep Echo's patrol ring open
    { x: 20, z: 0, r: 7 }, { x: -20, z: 0, r: 7 }, { x: 0, z: 24, r: 7 }, { x: 0, z: -24, r: 7 },
    ...stations.filter(st => st.kind === "bot").map(st => ({ x: st.x, z: st.z, r: 5.5 })),
    ...valleyBoulders.map(([bx, bz, br]) => ({ x: bx, z: bz, r: br + 3 })),
  ];
  const canyonTrees = isOrbital ? null : createCanyonTrees({
    getHeight: terrainHeight,
    minX: -61,
    maxX: 61,
    minZ: -47,
    maxZ: 47,
    exclusions: treeExclusions,
    count: 26,
    seed: 42118,
  });
  if (canyonTrees) {
    scene.add(canyonTrees.group);
    for (const tc of canyonTrees.colliders) worldObstacles.push(tc);
  }
  const orbitalPerimeter: OrbitalPerimeterHandle | null = isOrbital && orbitalTex
    ? buildOrbitalPerimeterAndPromenade(scene, stations, orbitalTex)
    : null;
  if (orbitalPerimeter) {
    colliderMeshes.push(...orbitalPerimeter.colliderMeshes);
    worldObstacles.push(...orbitalPerimeter.worldObstacles);
  }

  // Rover-style 4x4 recon vehicle parked in the open east-central valley
  const rover = createRover();
  rover.root.position.set(10, terrainHeight(10, 14), 14);
  rover.root.rotation.y = -Math.PI * 0.72;
  scene.add(rover.root);

  // Climbable canyon hillsides (Canyon only). Orbital Station leaves the deck open to the bulkheads.
  if (isOrbital) {
    // no perimeter stair mounds in Orbital mode
  } else {
    {
      const talusMat = isOrbital && orbitalTex
        ? mat("#e2e8f0", orbitalTex.deckMap, undefined, undefined, { bumpMap: orbitalTex.deckBump, bumpScale: 0.03, roughness: 0.42, metalness: 0.45 })
        : mat("#ffffff", cliffMap, cliffNormal, cliffRough);
      talusMat.vertexColors = true;
      talusMat.side = THREE.DoubleSide;
      const talusColor = (x: number, y: number, z: number, side: boolean) => {
        if (isOrbital) {
          const panel = Math.sin(x * 1.1 + z * 1.1) * 0.5 + 0.5;
          const c = new THREE.Color("#94a3b8").lerp(new THREE.Color("#dbeafe"), 0.4 + panel * 0.35);
          if (side) c.multiplyScalar(0.84);
          return c;
        }
        const strata = Math.sin(y * 1.9 + Math.sin(x * 0.23 + z * 0.19) * 1.6) * 0.5 + 0.5;
        const n = Math.sin(x * 0.83 + z * 0.61) * Math.sin(z * 0.47 - x * 0.29) * 0.5 + 0.5;
        const c = new THREE.Color("#8a5238").lerp(new THREE.Color("#c08a58"), 0.35 + strata * 0.4).lerp(new THREE.Color("#d8b27e"), n * 0.3);
        // Dusty scree near the valley floor, slightly darker weathered rock on the buttress sides.
        c.lerp(new THREE.Color("#b99a70"), Math.max(0, 1 - y / 1.6) * 0.35);
        if (side) c.multiplyScalar(0.86);
        return c;
      };
      for (const r of CLIMB_ROUTES) {
        const u0 = r.profile[0][0], u1 = r.profile[r.profile.length - 1][0];
        const nu = Math.ceil((u1 - u0) / 0.22), nv = 22;
        const verts: number[] = [], cols: number[] = [], idx: number[] = [];
        const grid: number[][] = [];
        for (let iu = 0; iu <= nu; iu++) {
          const u = u0 + (u1 - u0) * iu / nu, outer = climbOuterHalfWidth(r, u);
          const row: number[] = [];
          for (let iv = 0; iv <= nv; iv++) {
            const v = r.center - outer + 2 * outer * iv / nv;
            const w = climbRouteWorld(r, u, v);
            const g = terrainHeight(w.x, w.z);
            const h = climbRouteHeight(r, w.x, w.z) ?? 0;
            const edge = iv === 0 || iv === nv;
            const y = edge ? g - 0.3 : g + h + 0.015;
            row.push(verts.length / 3);
            verts.push(w.x, y, w.z);
            const lat = Math.abs(v - r.center) > r.halfWidth + 0.3;
            const c = talusColor(w.x, g + h, w.z, lat); cols.push(c.r, c.g, c.b);
          }
          grid.push(row);
        }
        for (let iu = 0; iu < nu; iu++) for (let iv = 0; iv < nv; iv++) {
          const a = grid[iu][iv], b = grid[iu + 1][iv], c = grid[iu][iv + 1], d = grid[iu + 1][iv + 1];
          idx.push(a, c, b, c, d, b);
        }
        // Close the valley toe and the mountain end down into the ground.
        const skirt = (row: number, flip: boolean) => {
          for (let iv = 0; iv < nv; iv++) {
            const a = grid[row][iv], b = grid[row][iv + 1];
            const base = verts.length / 3;
            for (const k of [a, b]) { verts.push(verts[k * 3], terrainHeight(verts[k * 3], verts[k * 3 + 2]) - 0.4, verts[k * 3 + 2]); const c = talusColor(verts[k * 3], verts[k * 3 + 1], verts[k * 3 + 2], true); cols.push(c.r, c.g, c.b); }
            if (flip) idx.push(a, b, base, b, base + 1, base); else idx.push(a, base, b, b, base, base + 1);
          }
        };
        // No skirt at the mountain end: a vertical end face there acted as a wall stopping players walking back down off the ledge.
        skirt(0, false);
        const geo = new THREE.BufferGeometry();
        geo.setAttribute("position", new THREE.Float32BufferAttribute(verts, 3));
        geo.setAttribute("color", new THREE.Float32BufferAttribute(cols, 3));
        geo.setIndex(idx); geo.computeVertexNormals();
        const mesh = add(geo, talusMat, 0, 0, 0); mesh.name = "climb-" + r.id;
        colliderMeshes.push(mesh);
        // Scattered scree stones along the buttress feet (visual only, omitted in clean Orbital station).
        if (!isOrbital) {
          for (let k = 0; k < 7; k++) {
            const u = u0 + 0.6 + (u1 - u0 - 1.2) * ((k * 0.37 + r.center * 0.013) % 1);
            const sideSign = k % 2 ? 1 : -1;
            const v = r.center + sideSign * (climbOuterHalfWidth(r, u) + 0.35 + (k % 3) * 0.25);
            const w = climbRouteWorld(r, u, v);
            const s = 0.22 + (k % 4) * 0.09;
            const stone = add(dodeca(s, 0), rock[(k + 1) % rock.length], w.x, terrainHeight(w.x, w.z) + s * 0.35, w.z, [1.25, 0.7, 1]);
            stone.rotation.y = k * 1.3; stone.castShadow = false;
          }
        }
        void climbRouteCoords;
      }
    }
  }
  // Hover HX-2 Ghost hover vehicle parked on the opposite (south-west) side of the valley.
  const ghost = createGhost();
  ghost.root.position.set(GHOST_SPAWN.x, terrainHeight(GHOST_SPAWN.x, GHOST_SPAWN.z) + GHOST_HOVER_HEIGHT, GHOST_SPAWN.z);
  ghost.root.rotation.y = GHOST_SPAWN.yaw;
  scene.add(ghost.root);

  return {
    botGroups, baseShells, baseDecorations, cliffMeshes, colliderMeshes, terminalMeshes, terminalLabels,
    worldObstacles, rover, ghost, theme,
    update(time: number) {
      creekMat.opacity = (isOrbital ? .58 : .42) + Math.sin(time * (isOrbital ? 2.4 : 1.7)) * (isOrbital ? .09 : .045);
      creek.position.y = Math.sin(time * 1.2) * .012;
      orbitalPerimeter?.update(time);
    },
    dispose() {
      if (canyonTrees) { scene.remove(canyonTrees.group); canyonTrees.dispose(); }
      orbitalPerimeter?.dispose();
      for (const l of baseLights) scene.remove(l);
      scene.remove(rover.root); rover.dispose();
      scene.remove(ghost.root); ghost.dispose();
      const disposed = new Set<THREE.BufferGeometry>();
      for (const m of meshes) { if(!disposed.has(m.geometry)){m.geometry.dispose();disposed.add(m.geometry);} if (Array.isArray(m.material)) m.material.forEach(v => v.dispose()); else m.material.dispose(); }
      const extraTex = orbitalTex ? orbitalTex.textures : [];
      [...textures, ...extraTex, sand, concrete, metal, ...rock, rampRock, visorMat, caveDark].forEach(t => t.dispose());
    },
  };
}


/**
 * base-2.glb has no standing doorway: a rock wall closes the front of the raised room (local z ~0.9..1.8)
 * between the front porch and the interior, leaving only crawl gaps at floor level. Remove the triangles of
 * that wall inside a centered doorway so players can walk from the porch into the room and reach the workstation.
 */
const BASE_DOORWAY_CUT = { halfX: 1.15, minLZ: 0.55, maxLZ: 2.0, minY: 2.56, maxY: 4.3 } as const;
export function cutBaseDoorway(model: THREE.Object3D, baseX: number, baseZ: number, blue: boolean): void {
  const c = BASE_DOORWAY_CUT;
  const v = new THREE.Vector3();
  model.updateMatrixWorld(true);
  model.traverse(o => {
    if ((o as unknown as { isMesh?: boolean }).isMesh !== true) return;
    const mesh = o as THREE.Mesh;
    const src = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone();
    const pos = src.getAttribute("position");
    const keep: number[] = [];
    let removed = 0;
    for (let i = 0; i + 2 < pos.count; i += 3) {
      let lx = 0, lz = 0, y = 0;
      const ys: number[] = [];
      const verts: { x: number; z: number; y: number }[] = [];
      for (let k = 0; k < 3; k++) {
        v.fromBufferAttribute(pos, i + k).applyMatrix4(o.matrixWorld);
        const vx = blue ? baseX - v.x : v.x - baseX;
        const vz = blue ? baseZ - v.z : v.z - baseZ;
        lx += vx / 3; lz += vz / 3; y += v.y / 3; ys.push(v.y); verts.push({ x: vx, z: vz, y: v.y });
      }
      const flatFloor = Math.max(...ys) - Math.min(...ys) < 0.08 && y < 2.7;
      void lx; void lz; void y;
      const inDoor = verts.every(q => Math.abs(q.x) <= c.halfX && q.z >= c.minLZ && q.z <= c.maxLZ && q.y >= c.minY && q.y <= c.maxY) && !flatFloor;
      if (inDoor) { removed++; continue; }
      keep.push(i, i + 1, i + 2);
    }
    if (!removed) return;
    const out = new THREE.BufferGeometry();
    for (const name of Object.keys(src.attributes)) {
      const attr = src.getAttribute(name) as THREE.BufferAttribute;
      const size = attr.itemSize, arr = new Float32Array(keep.length * size);
      keep.forEach((vi, j) => { for (let k = 0; k < size; k++) arr[j * size + k] = attr.array[vi * size + k]; });
      out.setAttribute(name, new THREE.BufferAttribute(arr, size));
    }
    mesh.geometry = out;
  });
}

export async function loadCanyonModels(scene: THREE.Scene, world: ReturnType<typeof buildCanyonWorld>, stations: Station[], collider?: MeshCollider, initialScreenUrl = DEFAULT_WORKSTATION_SCREEN_URL, theme: WorldThemeId = "canyon") {
  const isOrbital = theme === "orbital";
  let echoModel: THREE.Object3D | null = null;
  let orbitalProps: OrbitalPropsHandle | null = null;
  const loader = new GLTFLoader();
  const texLoader = new THREE.TextureLoader();
  const added: THREE.Object3D[] = [];
  const ownedMaterials: THREE.Material[] = [];
  const procedural = new Map<string, { map: THREE.CanvasTexture; bump: THREE.CanvasTexture; rough: THREE.CanvasTexture }>();
  const procMaps = (kind: string) => {
    let cached = procedural.get(kind); if (cached) return cached;
    const make = (mode: "color" | "bump" | "rough") => {
      const canvas = document.createElement("canvas"); canvas.width = canvas.height = kind === "rock" ? 1024 : 256;
      const ctx = canvas.getContext("2d")!;
      if (kind === "rock") {
        // Realistic southwestern sandstone/basalt canyon rock: tileable value noise, irregular
        // sedimentary strata, vertical erosion streaks and fractures, mineral staining, lichen and dust.
        const S = 1024;
        const hash = (x: number, y: number, seed: number) => { let h = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1442695041); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967295; };
        const vnoise = (x: number, y: number, px: number, py: number, seed: number) => {
          const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi;
          const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
          const w = (a: number, p: number) => ((a % p) + p) % p;
          const a = hash(w(xi, px), w(yi, py), seed), b = hash(w(xi + 1, px), w(yi, py), seed), c = hash(w(xi, px), w(yi + 1, py), seed), d = hash(w(xi + 1, px), w(yi + 1, py), seed);
          return (a + (b - a) * sx) * (1 - sy) + (c + (d - c) * sx) * sy;
        };
        const fbm = (x: number, y: number, base: number, oct: number, seed: number) => { let sum = 0, amp = 0.5, f = base, norm = 0; for (let o = 0; o < oct; o++) { sum += amp * vnoise(x * f, y * f, f, f, seed + o * 17); norm += amp; amp *= 0.5; f *= 2; } return sum / norm; };
        // Layer table: cumulative irregular thicknesses, each with its own tone.
        const layers: { top: number; tone: number; hard: number }[] = [];
        { let y = 0, i = 0; while (y < 1) { const t = 0.035 + hash(i, 3, 91) * 0.11; y += t; layers.push({ top: y, tone: hash(i, 7, 53), hard: hash(i, 11, 29) }); i++; } }
        const img = ctx.createImageData(S, S), d = img.data;
        const height = new Float32Array(S * S);
        for (let py = 0; py < S; py++) for (let px = 0; px < S; px++) {
          const u = px / S, v = py / S;
          const warp = (fbm(u * 3, v * 3, 3, 4, 5) - 0.5) * 0.06 + (fbm(u * 9, v * 9, 9, 3, 8) - 0.5) * 0.015;
          let lv = v + warp; lv -= Math.floor(lv);
          let li = 0; while (li < layers.length - 1 && lv > layers[li].top) li++;
          const L = layers[li], prevTop = li === 0 ? 0 : layers[li - 1].top;
          const within = (lv - prevTop) / Math.max(1e-4, L.top - prevTop);
          const seam = Math.min(within, 1 - within);
          const bedding = Math.min(1, seam / 0.12); // 0 at layer boundaries
          const grain = fbm(u * 64, v * 64, 64, 3, 21);
          const blotch = fbm(u * 5, v * 5, 5, 4, 33);
          // Vertical erosion streaks and desert varnish run down from harder ledges.
          const streak = fbm(u * 28, v * 2.2, 28, 3, 47);
          const streakMask = Math.pow(Math.max(0, streak - 0.48) / 0.52, 1.4);
          // Thin vertical fractures/joints.
          const joint = fbm(u * 14, v * 1.5, 14, 2, 63);
          const crack = Math.max(0, 1 - Math.abs(joint - 0.5) / 0.018);
          // Palette: warm sandstone, ochre, terracotta, pale cream, and occasional basalt-grey bands.
          const palette = [[0.62, 0.36, 0.24], [0.74, 0.49, 0.31], [0.55, 0.31, 0.23], [0.80, 0.62, 0.42], [0.68, 0.42, 0.29], [0.50, 0.45, 0.40], [0.77, 0.56, 0.36]];
          const P = palette[Math.floor(L.tone * palette.length) % palette.length];
          let r = P[0], g = P[1], b = P[2];
          const shade = 0.86 + grain * 0.2 + (blotch - 0.5) * 0.16;
          r *= shade; g *= shade; b *= shade;
          // Bedding seams are slightly darker and recessed.
          const seamDark = 0.82 + 0.18 * bedding; r *= seamDark; g *= seamDark; b *= seamDark;
          // Streaks: dark varnish on some, pale mineral wash on others.
          const pale = hash(li, 5, 77) > 0.55;
          if (pale) { r += streakMask * 0.10; g += streakMask * 0.09; b += streakMask * 0.06; } else { r *= 1 - streakMask * 0.28; g *= 1 - streakMask * 0.30; b *= 1 - streakMask * 0.26; }
          r *= 1 - crack * 0.35; g *= 1 - crack * 0.35; b *= 1 - crack * 0.32;
          // Lichen / dusty patches: muted grey-green and pale dust, sparse.
          const lich = fbm(u * 11, v * 11, 11, 3, 85);
          if (lich > 0.66) { const k = Math.min(1, (lich - 0.66) / 0.12) * 0.35; r += (0.50 - r) * k; g += (0.52 - g) * k; b += (0.38 - b) * k; }
          const idx = (py * S + px);
          d[idx * 4] = Math.max(0, Math.min(255, r * 255)); d[idx * 4 + 1] = Math.max(0, Math.min(255, g * 255)); d[idx * 4 + 2] = Math.max(0, Math.min(255, b * 255)); d[idx * 4 + 3] = 255;
          height[idx] = bedding * (0.35 + L.hard * 0.3) + grain * 0.25 + blotch * 0.15 - crack * 0.45 - streakMask * 0.06 + within * 0.05;
        }
        if (mode === "color") ctx.putImageData(img, 0, 0);
        else {
          const out = ctx.createImageData(S, S), o = out.data;
          for (let py = 0; py < S; py++) for (let px = 0; px < S; px++) {
            const idx = py * S + px; let val: number;
            if (mode === "bump") val = 0.5 + height[idx] * 0.55;
            else { // roughness: harder ledges slightly smoother, dusty/lichen patches rougher
              val = 0.80 + (0.5 - height[idx]) * 0.18 + (fbm(px / S * 7, py / S * 7, 7, 2, 99) - 0.5) * 0.12;
            }
            const c = Math.max(0, Math.min(255, val * 255));
            o[idx * 4] = o[idx * 4 + 1] = o[idx * 4 + 2] = c; o[idx * 4 + 3] = 255;
          }
          ctx.putImageData(out, 0, 0);
        }
      } else if (kind === "metal") {
        ctx.fillStyle = mode === "color" ? "#303941" : mode === "bump" ? "#858585" : "#777"; ctx.fillRect(0, 0, 256, 256);
        for (let y = 8; y < 256; y += 64) for (let x = 8; x < 256; x += 64) { ctx.strokeStyle = mode === "color" ? "#53616a" : "#aaa"; ctx.lineWidth = 3; ctx.strokeRect(x, y, 56, 56); ctx.fillStyle = mode === "color" ? "#181e24" : "#555"; for (const [dx,dy] of [[4,4],[52,4],[4,52],[52,52]]) { ctx.beginPath();ctx.arc(x+dx,y+dy,2,0,Math.PI*2);ctx.fill(); } }
      } else { ctx.fillStyle = mode === "color" ? "#252c30" : mode === "bump" ? "#888" : "#555"; ctx.fillRect(0,0,256,256); }
      return new THREE.CanvasTexture(canvas);
    };
    cached = { map: make("color"), bump: make("bump"), rough: make("rough") }; cached.map.colorSpace = THREE.SRGBColorSpace; cached.map.wrapS = cached.map.wrapT = cached.bump.wrapS = cached.bump.wrapT = cached.rough.wrapS = cached.rough.wrapT = THREE.RepeatWrapping; cached.map.repeat.set(2,2); cached.bump.repeat.set(2,2); cached.rough.repeat.set(2,2); procedural.set(kind,cached); return cached;
  };
  // Multi-tone sandstone: height strata (sun-bleached caps, ochre bands, terracotta, shadowed lower rock) in world space,
  // plus low-frequency noise so neighbouring faces differ. Multiplies the material tint through vertex colors.
  const rockShade = (material: THREE.MeshStandardMaterial, geometry: THREE.BufferGeometry) => {
    material.onBeforeCompile = shader => {
      shader.vertexShader = shader.vertexShader
        .replace("#include <common>", "#include <common>\nvarying float vCanyonY; varying vec3 vCanyonPos; varying vec3 vCanyonNrm;")
        .replace("#include <worldpos_vertex>", "#include <worldpos_vertex>\n{ vec4 canyonWorld = modelMatrix * vec4(transformed, 1.0); vCanyonY = canyonWorld.y; vCanyonPos = canyonWorld.xyz; vCanyonNrm = normalize(mat3(modelMatrix) * objectNormal); }");
      shader.fragmentShader = shader.fragmentShader
        .replace("#include <common>", "#include <common>\nvarying float vCanyonY; varying vec3 vCanyonPos; varying vec3 vCanyonNrm;")
        // World-space triplanar projection: cliff faces no longer smear the texture vertically.
        .replace("#include <map_fragment>", `#ifdef USE_MAP
{
  vec3 tn = pow(abs(normalize(vCanyonNrm)), vec3(4.0)); tn /= (tn.x + tn.y + tn.z);
  vec3 p = vCanyonPos / 11.0;
  vec4 cx = texture2D(map, p.zy), cy = texture2D(map, p.xz), cz = texture2D(map, p.xy);
  diffuseColor *= cx * tn.x + cy * tn.y + cz * tn.z;
}
#endif`)
        .replace("#include <roughnessmap_fragment>", `float roughnessFactor = roughness;
#ifdef USE_ROUGHNESSMAP
{
  vec3 tn = pow(abs(normalize(vCanyonNrm)), vec3(4.0)); tn /= (tn.x + tn.y + tn.z);
  vec3 p = vCanyonPos / 11.0;
  vec4 cx = texture2D(roughnessMap, p.zy), cy = texture2D(roughnessMap, p.xz), cz = texture2D(roughnessMap, p.xy);
  roughnessFactor *= (cx * tn.x + cy * tn.y + cz * tn.z).g;
}
#endif`)
        .replace("#include <normal_fragment_maps>", `#ifdef USE_BUMPMAP
{
  // Triplanar bump: perturb the shading normal from the height (bump) texture gradient.
  vec3 wn = normalize(vCanyonNrm);
  vec3 tn = pow(abs(wn), vec3(4.0)); tn /= (tn.x + tn.y + tn.z);
  vec3 p = vCanyonPos / 11.0;
  float e = 1.5 / 1024.0;
  float hx0 = texture2D(bumpMap, p.zy - vec2(e, 0.0)).x, hx1 = texture2D(bumpMap, p.zy + vec2(e, 0.0)).x;
  float hy0 = texture2D(bumpMap, p.xz - vec2(e, 0.0)).x, hy1 = texture2D(bumpMap, p.xz + vec2(e, 0.0)).x;
  float hz0 = texture2D(bumpMap, p.xy - vec2(e, 0.0)).x, hz1 = texture2D(bumpMap, p.xy + vec2(e, 0.0)).x;
  float vx0 = texture2D(bumpMap, p.zy - vec2(0.0, e)).x, vx1 = texture2D(bumpMap, p.zy + vec2(0.0, e)).x;
  float vy0 = texture2D(bumpMap, p.xz - vec2(0.0, e)).x, vy1 = texture2D(bumpMap, p.xz + vec2(0.0, e)).x;
  float vz0 = texture2D(bumpMap, p.xy - vec2(0.0, e)).x, vz1 = texture2D(bumpMap, p.xy + vec2(0.0, e)).x;
  vec3 grad = vec3(0.0, vx0 - vx1, hx0 - hx1) * tn.x + vec3(hy0 - hy1, 0.0, vy0 - vy1) * tn.y + vec3(hz0 - hz1, vz0 - vz1, 0.0) * tn.z;
  grad -= wn * dot(grad, wn);
  normal = normalize(normal + mat3(viewMatrix) * grad * bumpScale * 9.0);
}
#endif`)
        .replace("#include <color_fragment>", `#include <color_fragment>
{
  // Natural strata: irregular, gently warped sedimentary bands with soft transitions (no uniform stripes),
  // low-frequency rock variation, dusty talus tint at the base and sun-bleached upper rock.
  float warp = sin(vCanyonPos.x * 0.11 + vCanyonPos.z * 0.09) * 1.3 + sin(vCanyonPos.x * 0.31 - vCanyonPos.z * 0.27) * 0.5;
  float ly = vCanyonY * 0.42 + warp;
  float strata = sin(ly) * 0.6 + sin(ly * 2.37 + 1.7) * 0.3 + sin(ly * 0.53 + 0.4) * 0.4;
  float band = smoothstep(-0.9, 0.9, strata);
  float n = sin(vCanyonPos.x * 0.07 + 1.3) * sin(vCanyonPos.z * 0.06 - 0.7) * 0.5 + sin(vCanyonPos.x * 0.19 + vCanyonPos.z * 0.13 + vCanyonY * 0.05) * 0.5;
  vec3 deep = vec3(0.80, 0.66, 0.60), terra = vec3(0.98, 0.86, 0.78), ochre = vec3(1.06, 0.98, 0.84), pale = vec3(1.12, 1.07, 0.96);
  vec3 tone = mix(deep, terra, smoothstep(0.0, 0.45, band));
  tone = mix(tone, ochre, smoothstep(0.4, 0.75, band));
  tone = mix(tone, pale, smoothstep(0.75, 1.0, band) * smoothstep(8.0, 18.0, vCanyonY));
  tone *= 0.95 + 0.08 * n;
  // Weathered dust / talus at the mountain feet.
  vec3 dust = vec3(1.02, 0.94, 0.80);
  tone = mix(tone * dust, tone, smoothstep(0.2, 3.2, vCanyonY));
  tone *= mix(0.86, 1.0, smoothstep(-0.5, 2.5, vCanyonY));
  diffuseColor.rgb *= tone;
}`);
    };
    material.customProgramCacheKey = () => "canyon-rock-triplanar-v2";
    void geometry;
  };
  const load = (id: string) => new Promise<THREE.Group>((resolve, reject) => loader.load(`/models/canyon/${id}.glb`, gltf => resolve(gltf.scene), undefined, reject));
  const place = (model: THREE.Group, id: string, x: number, z: number, scale: number, tint: string, rotate = 0) => {
    model.scale.setScalar(scale); model.rotation.y = rotate;
    model.position.set(x, 0, z);
    model.updateMatrixWorld(true);
    const bounds = new THREE.Box3().setFromObject(model);
    model.position.y = -bounds.min.y;
    model.traverse(o => {
      if (!(o instanceof THREE.Mesh)) return;
      if (id === "echo") { o.geometry = mergeVertices(o.geometry, 1e-4); o.geometry.computeVertexNormals(); }
      else if (!o.geometry.getAttribute("normal")) o.geometry.computeVertexNormals();
      const source = Array.isArray(o.material) ? o.material[0] : o.material;
      const kind = id.startsWith("mountain-") || id === "ridge-cave-1" ? "rock" : id === "workstation-2" ? "console" : "metal";
      const maps = procMaps(kind);
      const geometry = o.geometry;
      if (!geometry.getAttribute("uv")) {
        const p = geometry.getAttribute("position"), uv = new Float32Array(p.count * 2), bounds = new THREE.Box3().setFromBufferAttribute(p as THREE.BufferAttribute), size = bounds.getSize(new THREE.Vector3());
        for (let i = 0; i < p.count; i++) { uv[i*2] = size.x ? (p.getX(i)-bounds.min.x)/size.x : 0; uv[i*2+1] = size.z ? (p.getZ(i)-bounds.min.z)/size.z : (p.getY(i)-bounds.min.y)/(size.y||1); }
        geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uv,2));
      }
      const isRock = kind === "rock", isBase = id === "base-2", isEcho = id === "echo";
      // Bases and Echo: weathered tactical concrete/armor and deep blue-steel with balanced PBR shading.
      const material = new THREE.MeshStandardMaterial({ color: isBase ? "#b3a48c" : tint, metalness: isRock ? .04 : kind === "console" ? .78 : isBase ? .15 : isEcho ? .28 : .68, roughness: isRock ? .88 : isBase ? .78 : isEcho ? .55 : .48, map: isEcho ? null : isBase ? null : maps.map, normalMap: isBase ? undefined : undefined, bumpMap: isBase ? undefined : maps.bump, bumpScale: isRock ? .12 : .035, roughnessMap: isEcho ? null : isBase ? null : maps.rough, emissive: id === "workstation-2" ? "#063d4a" : isEcho ? "#102334" : isBase ? "#231f1a" : tint, emissiveIntensity: id === "workstation-2" ? .28 : isEcho ? .08 : isBase ? .04 : 0 });
      if (isBase) material.side = THREE.DoubleSide; // interior room walls/ceiling must be visible from inside
      if (isEcho) { material.flatShading = false; material.side = THREE.DoubleSide; material.roughness = 0.42; material.metalness = 0.42; } // crisp armor facets instead of soft smooth clay
      if (isBase) material.envMapIntensity = 0.65;
      else if (isEcho) material.envMapIntensity = 0.72;
      if (isRock && rockShade) rockShade(material, geometry);
      ownedMaterials.push(material); o.material = material; o.castShadow = true; o.receiveShadow = true;
    });
    if (id === "base-2") cutBaseDoorway(model, x, z, Math.abs(rotate) > 1);
    scene.add(model); added.push(model);
    if (id === "echo") echoModel = model;
  // Echo patrols, so her collision is a moving circle in CanyonHub3D instead of baked static triangles.
  if (collider && (id === "base-2" || id.startsWith("mountain-") || id === "ridge-cave-1")) {
      collider.addObject(model);
      // Tag the baked meshes so the third-person camera probe can use the fast mesh collider instead of Three.js raycasts.
      model.traverse(o => { if (o instanceof THREE.Mesh && o.visible) o.userData.outpostColliderBaked = true; });
    }
    return model;
  };
  const tryLoad = async (id: string, x: number, z: number, scale: number, tint: string, rotate = 0) => { try { return place(await load(id), id, x, z, scale, tint, rotate); } catch { return null; } };
  // Distinct sandstone hues per mountain instance: warm ochre, terracotta, sun-bleached tan, deeper canyon shadow.
  const mountainTints = ["#c48a55", "#a85c3c", "#d8ad7c", "#8e5238", "#b97848", "#c9986a", "#9c5a40"];
  const s = (id: string) => stationBySlug(stations, id) ?? stations.find(v => v.id === id);
  // Big the canyon concrete fortresses are built directly in buildCanyonWorld() with full PBR concrete textures
  // and exact walkability/collision sync (replacing the cramped base-2.glb shell).
  // Detailed sculpted Rover (rover_detailed.glb) replaces the hard-surface fallback once loaded.
  void world.rover.loadSculptedModel();
  // Echo uses the 100% solid procedural Scorpion tank (lib/canyonHub/echoTankModel.ts) instead of the hollow GLB.
  if (isOrbital) {
    // Load the 3 staged local orbital GLB props (holo console, radar array, satellite probe).
    orbitalProps = await loadOrbitalProps(scene, collider);
  } else {
    let mountainSuccess = false;
    for (const [mi, m] of MOUNTAIN_LAYOUT.entries()) if (await tryLoad(m.id, m.x, m.z, m.scale, mountainTints[(mi * 3) % mountainTints.length], m.yaw)) mountainSuccess = true;
    if (mountainSuccess) for (const mesh of world.cliffMeshes) mesh.visible = false;
    // Climbable talus slopes and benches share the mountains' realistic triplanar sandstone material.
    if (mountainSuccess) {
      const rockMaps = procMaps("rock");
      scene.traverse(o => {
        if (!(o instanceof THREE.Mesh) || !o.name.startsWith("climb-")) return;
        const m = new THREE.MeshStandardMaterial({ color: "#c9a27a", map: rockMaps.map, bumpMap: rockMaps.bump, bumpScale: 0.12, roughnessMap: rockMaps.rough, roughness: 0.9, metalness: 0.03, vertexColors: true, side: THREE.DoubleSide });
        rockShade(m, o.geometry); ownedMaterials.push(m); o.material = m;
      });
    }
    await tryLoad("ridge-cave-1", 61, 32, 12, "#ae7650", -Math.PI / 2);
  }
  const workstations = [{ station: s("settings") }, { station: s("secret-door") }];
  const screenMaterials: THREE.MeshStandardMaterial[] = [];
  // Centre screens per base, so the default screen can be a team-tinted command console.
  const centerScreens: { mat: THREE.MeshStandardMaterial; team: "red" | "blue" }[] = [];
  const WS_CENTER_ASPECT = 0.705 / 0.375;
  const screenLoader = new THREE.TextureLoader();
  let activeScreenTexture: THREE.Texture | null = null;
  let screenLoadToken = 0;
  let disposed = false;

  const applyCoverAspect = (tex: THREE.Texture, planeAspect = WS_CENTER_ASPECT) => {
    const img = tex.image as { width?: number; height?: number } | undefined;
    if (!img?.width || !img?.height) return;
    const imgAspect = img.width / img.height;
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    if (imgAspect > planeAspect) {
      const rx = planeAspect / imgAspect;
      tex.repeat.set(rx, 1);
      tex.offset.set((1 - rx) / 2, 0);
    } else if (imgAspect < planeAspect) {
      const ry = imgAspect / planeAspect;
      tex.repeat.set(1, ry);
      tex.offset.set(0, (1 - ry) / 2);
    } else {
      tex.repeat.set(1, 1);
      tex.offset.set(0, 0);
    }
    tex.needsUpdate = true;
  };

  const applyConsoleDefault = () => {
    if (activeScreenTexture) { activeScreenTexture.dispose(); activeScreenTexture = null; }
    for (const { mat, team } of centerScreens) {
      const tex = sideDisplays ? sideDisplays.forTeam(team).console.map : null;
      mat.map = tex;
      mat.emissiveMap = tex;
      if (tex) {
        mat.color.set("#ffffff");
        mat.emissive.set("#ffffff");
        mat.emissiveIntensity = 0.8;
      } else {
        mat.color.set("#35dff2");
        mat.emissive.set("#19c7e4");
        mat.emissiveIntensity = 1.6;
      }
      mat.needsUpdate = true;
    }
  };

  const applyScreenTexture = (tex: THREE.Texture | null) => {
    if (!tex) { applyConsoleDefault(); return; }
    if (activeScreenTexture && activeScreenTexture !== tex) activeScreenTexture.dispose();
    activeScreenTexture = tex;
    for (const mat of screenMaterials) {
      mat.map = tex;
      mat.emissiveMap = tex;
      mat.color.set("#ffffff");
      mat.emissive.set("#ffffff");
      mat.emissiveIntensity = 0.72;
      mat.needsUpdate = true;
    }
  };

  const isDefaultScreenUrl = (u: string) => !u || u === DEFAULT_WORKSTATION_SCREEN_URL || u === FALLBACK_WORKSTATION_SCREEN_URL;

  const setWorkstationScreen = (url: string) => {
    const token = ++screenLoadToken;
    // Default wallpaper -> procedural team command console on the centre monitor.
    if (isDefaultScreenUrl(url?.trim() ?? "")) {
      applyConsoleDefault();
      return;
    }
    const candidates = [url, DEFAULT_WORKSTATION_SCREEN_URL, FALLBACK_WORKSTATION_SCREEN_URL].filter(
      (u, idx, arr) => Boolean(u) && arr.indexOf(u) === idx,
    );
    const tryIndex = (idx: number) => {
      if (disposed || token !== screenLoadToken) return;
      if (idx >= candidates.length) {
        applyScreenTexture(null);
        return;
      }
      screenLoader.load(
        candidates[idx],
        tex => {
          if (disposed || token !== screenLoadToken) {
            tex.dispose();
            return;
          }
          tex.colorSpace = THREE.SRGBColorSpace;
          tex.minFilter = THREE.LinearFilter;
          tex.magFilter = THREE.LinearFilter;
          applyCoverAspect(tex);
          applyScreenTexture(tex);
        },
        undefined,
        () => tryIndex(idx + 1),
      );
    };
    tryIndex(0);
  };


  // ---- Detailed workstation console: box-projected UVs + PBR maps (the GLB has no UVs) ----
  const wsTextures: THREE.Texture[] = [];
  const wsTex = (file: string, color: boolean) => { const t = texLoader.load('/canyon-assets/' + file); wsTextures.push(t); t.wrapS = t.wrapT = THREE.RepeatWrapping; if (color) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t; };
  let workstationMaterial: THREE.MeshStandardMaterial | null = null;
  const getWorkstationMaterial = () => {
    if (workstationMaterial) return workstationMaterial;
    workstationMaterial = new THREE.MeshStandardMaterial({
      color: isOrbital ? "#dbeafe" : "#ffffff", map: wsTex('workstation_diff.jpg', true), normalMap: wsTex('workstation_nor_gl.jpg', false),
      roughnessMap: wsTex('workstation_rough.jpg', false), roughness: isOrbital ? 0.52 : 1.0, metalness: isOrbital ? 0.62 : 0.48, envMapIntensity: isOrbital ? 0.95 : 0.7,
    });
    workstationMaterial.normalScale = new THREE.Vector2(0.9, 0.9);
    ownedMaterials.push(workstationMaterial);
    return workstationMaterial;
  };
  const boxProjectUVs = (geometry: THREE.BufferGeometry, scale: number) => {
    const pos = geometry.getAttribute("position") as THREE.BufferAttribute;
    let nor = geometry.getAttribute("normal") as THREE.BufferAttribute | undefined;
    if (!nor) { geometry.computeVertexNormals(); nor = geometry.getAttribute("normal") as THREE.BufferAttribute; }
    const uv = new Float32Array(pos.count * 2);
    for (let i = 0; i < pos.count; i++) {
      const ax = Math.abs(nor.getX(i)), ay = Math.abs(nor.getY(i)), az = Math.abs(nor.getZ(i));
      let u: number, v: number;
      if (ay >= ax && ay >= az) { u = pos.getX(i); v = pos.getZ(i); }
      else if (az >= ax) { u = pos.getX(i); v = pos.getY(i); }
      else { u = pos.getZ(i); v = pos.getY(i); }
      uv[i * 2] = u * scale; uv[i * 2 + 1] = v * scale;
    }
    geometry.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  };
  const detailWorkstation = (model: THREE.Object3D) => {
    const mat = getWorkstationMaterial();
    model.traverse(o => {
      if (!(o instanceof THREE.Mesh)) return;
      boxProjectUVs(o.geometry, 0.62);
      o.material = mat;
    });
  };
  const makeKeyboardTexture = () => {
    const c = document.createElement("canvas"); c.width = 512; c.height = 256;
    const ctx = c.getContext("2d")!;
    ctx.fillStyle = "#15181b"; ctx.fillRect(0, 0, 512, 256);
    ctx.strokeStyle = "#3a4046"; ctx.lineWidth = 6; ctx.strokeRect(3, 3, 506, 250);
    // key grid with backlight tint
    const rows = 4, cols = 14, kw = 28, kh = 30, gx = 8, gy = 10;
    const x0 = 22, y0 = 30;
    for (let r = 0; r < rows; r++) for (let col = 0; col < cols; col++) {
      if (r === 3 && col >= 4 && col <= 9) continue;
      const x = x0 + col * (kw + gx), y = y0 + r * (kh + gy);
      const hue = (r + col) % 7 === 0 ? "#3d2a16" : "#232a2e";
      ctx.fillStyle = "#0a0c0d"; ctx.fillRect(x + 2, y + 3, kw, kh);
      ctx.fillStyle = hue; ctx.fillRect(x, y, kw, kh);
      ctx.fillStyle = "rgba(255,170,70,0.55)"; ctx.fillRect(x + 5, y + kh - 7, kw - 10, 3);
      ctx.fillStyle = "rgba(255,255,255,0.10)"; ctx.fillRect(x, y, kw, 3);
    }
    // space bar
    ctx.fillStyle = "#232a2e"; ctx.fillRect(x0 + 4 * (kw + gx), y0 + 3 * (kh + gy), 6 * (kw + gx) - gx, kh);
    ctx.fillStyle = "rgba(80,220,255,0.55)"; ctx.fillRect(x0 + 4 * (kw + gx) + 8, y0 + 3 * (kh + gy) + kh - 7, 6 * (kw + gx) - gx - 16, 3);
    // status LEDs + small side display
    const leds = ["#ff3b30", "#ffb000", "#3dff6a", "#3dff6a", "#39c6ff"];
    leds.forEach((col, i) => { ctx.fillStyle = col; ctx.beginPath(); ctx.arc(40 + i * 26, 16, 6, 0, Math.PI * 2); ctx.fill(); });
    ctx.fillStyle = "#062a22"; ctx.fillRect(330, 8, 160, 18); ctx.fillStyle = "#4dffb0"; ctx.font = "bold 13px monospace"; ctx.fillText("SYS OK // ONLINE", 338, 22);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
    return t;
  };

  // Side displays (shared by both bases), animated at ~6 FPS from live scene state.
  const sideDisplays = createSideDisplays([
    { x: BASES[0].x, z: BASES[0].z, label: "RED BASE", kind: "red" },
    { x: BASES[1].x, z: BASES[1].z, label: "BLUE BASE", kind: "blue" },
    { x: GROUND_CAVE.mouthX, z: GROUND_CAVE.centerZ, label: "CAVE", kind: "cave" },
    { x: 61, z: 32, label: "RIDGE CAVE", kind: "cave" },
    { x: 10, z: 14, label: "ROVER", kind: "rover" },
  ]);
  if (sideDisplays) sideDisplays.update(0, [], true);
  const stationInfo = stations.map(st => ({ id: st.id, base: st.base, kind: st.kind }));
  const updateWorkstationDisplays = (time: number, player?: { x: number; z: number }, remotes?: { x: number; z: number }[]) => {
    orbitalProps?.update(time);
    if (!sideDisplays) return;
    const dots: MapDot[] = [];
    for (const st of stationInfo) {
      if (st.kind !== "bot") continue;
      const g = world.botGroups.get(st.id);
      if (!g) continue;
      dots.push({ x: g.root.position.x, z: g.root.position.z, color: st.base === "red" ? "#ff4a3d" : st.base === "blue" ? "#3f8cff" : "#d0d0d0", kind: "bot" });
    }
    if (player) dots.push({ x: player.x, z: player.z, color: "#7dffa8", kind: "player" });
    if (remotes) for (const r of remotes) dots.push({ x: r.x, z: r.z, color: "#ffe066", kind: "remote" });
    sideDisplays.update(time, dots);
  };

  // Side monitors of workstation-2.glb are angled ~33 degrees inward and slightly curved, so each side screen is a
  // conformed grid mesh sampled from the monitor surface (GLB local space) and offset 0.0035 outward to avoid z-fighting.
const WS_SIDE_LEFT_POS = [-0.78124,0.23581,0.06277,-0.76748,0.23551,0.04986,-0.75176,0.23553,0.03996,-0.73588,0.23558,0.03032,-0.72006,0.23562,0.02059,-0.7042,0.23566,0.0109,-0.68818,0.23573,0.00148,-0.67222,0.23579,-0.00804,-0.65647,0.23582,-0.01789,-0.64076,0.23584,-0.02779,-0.62495,0.23587,-0.03755,-0.60893,0.23595,-0.04697,-0.59283,0.23603,-0.05627,-0.57672,0.23611,-0.06557,-0.56046,0.23622,-0.07462,-0.78435,0.25517,0.05796,-0.7698,0.255,0.04627,-0.75394,0.25504,0.0366,-0.73786,0.25512,0.02726,-0.72172,0.25521,0.01801,-0.70557,0.2553,0.00879,-0.68953,0.25538,-0.00061,-0.67352,0.25544,-0.01005,-0.6575,0.25551,-0.01949,-0.64152,0.25558,-0.02897,-0.6254,0.25566,-0.03825,-0.60927,0.25575,-0.04749,-0.59315,0.25584,-0.05677,-0.57698,0.25594,-0.06596,-0.5607,0.25605,-0.07499,-0.78438,0.27503,0.05792,-0.76987,0.27485,0.04616,-0.75403,0.27489,0.03645,-0.73786,0.27498,0.02726,-0.72167,0.27508,0.01809,-0.70554,0.27517,0.00883,-0.68952,0.27524,-0.0006,-0.6735,0.27531,-0.01002,-0.65744,0.27539,-0.01938,-0.64144,0.27546,-0.02884,-0.6255,0.27551,-0.0384,-0.60947,0.27558,-0.04781,-0.59333,0.27568,-0.05705,-0.57705,0.27579,-0.06608,-0.56075,0.27591,-0.07507,-0.78442,0.29488,0.05785,-0.76953,0.29477,0.04669,-0.75363,0.29482,0.03707,-0.73765,0.29488,0.02759,-0.72155,0.29497,0.01828,-0.70543,0.29505,0.009,-0.68939,0.29513,-0.0004,-0.67333,0.29521,-0.00975,-0.65726,0.29528,-0.0191,-0.64126,0.29535,-0.02856,-0.62533,0.29541,-0.03813,-0.60936,0.29547,-0.04764,-0.59311,0.29558,-0.05671,-0.57676,0.2957,-0.06563,-0.56041,0.29583,-0.07454,-0.78429,0.31477,0.05806,-0.76908,0.31471,0.04738,-0.75312,0.31477,0.03786,-0.73715,0.31483,0.02835,-0.72123,0.31488,0.01877,-0.70527,0.31494,0.00924,-0.68921,0.31502,-0.00012,-0.67314,0.3151,-0.00947,-0.65707,0.31518,-0.01882,-0.64108,0.31524,-0.02828,-0.62512,0.3153,-0.03781,-0.60891,0.31541,-0.04694,-0.59261,0.31552,-0.05593,-0.5763,0.31564,-0.06492,-0.55996,0.31576,-0.07385,-0.78406,0.33467,0.05842,-0.76857,0.33465,0.04816,-0.75265,0.33471,0.03859,-0.73681,0.33475,0.02889,-0.72098,0.33479,0.01916,-0.70504,0.33485,0.0096,-0.68901,0.33492,0.0002,-0.67296,0.33499,-0.00918,-0.65689,0.33507,-0.01854,-0.64088,0.33514,-0.02798,-0.6247,0.33524,-0.03716,-0.6084,0.33536,-0.04615,-0.59209,0.33547,-0.05514,-0.57579,0.33559,-0.06413,-0.55949,0.33571,-0.07312,-0.78371,0.35459,0.05896,-0.76822,0.35458,0.0487,-0.75241,0.35461,0.03895,-0.73661,0.35465,0.0292,-0.72074,0.35469,0.01953,-0.70479,0.35475,0.00999,-0.68878,0.35482,0.00054,-0.67274,0.35489,-0.00885,-0.6567,0.35497,-0.01824,-0.64061,0.35505,-0.02755,-0.62432,0.35516,-0.03657,-0.60803,0.35528,-0.04559,-0.59174,0.35539,-0.0546,-0.57545,0.35551,-0.06361,-0.55916,0.35562,-0.07262,-0.78351,0.37449,0.05926,-0.76802,0.37447,0.04902,-0.75221,0.37451,0.03926,-0.7364,0.37455,0.02951,-0.72049,0.3746,0.01992,-0.70454,0.37466,0.01039,-0.68858,0.37472,0.00087,-0.67257,0.37479,-0.00858,-0.65657,0.37485,-0.01804,-0.64063,0.37491,-0.02759,-0.62447,0.375,-0.03681,-0.60819,0.37512,-0.04583,-0.59191,0.37523,-0.05485,-0.57563,0.37534,-0.06387,-0.55927,0.37547,-0.07278,-0.78343,0.39437,0.05939,-0.7678,0.39438,0.04936,-0.75201,0.39441,0.03957,-0.73617,0.39445,0.02987,-0.72024,0.3945,0.0203,-0.70434,0.39455,0.01068,-0.68844,0.3946,0.00107,-0.67244,0.39467,-0.00839,-0.65647,0.39473,-0.01789,-0.64055,0.39479,-0.02747,-0.62459,0.39485,-0.03699,-0.60838,0.39495,-0.04613,-0.5921,0.39506,-0.05515,-0.57571,0.39519,-0.06401,-0.55913,0.39536,-0.07256,-0.78332,0.41425,0.05955,-0.76758,0.41428,0.0497,-0.75181,0.41431,0.03989,-0.73596,0.41435,0.03019,-0.72009,0.41439,0.02054,-0.70421,0.41444,0.01088,-0.68832,0.41449,0.00127,-0.67233,0.41456,-0.00821,-0.65639,0.41461,-0.01776,-0.64046,0.41467,-0.02733,-0.62453,0.41472,-0.0369,-0.60854,0.41479,-0.04637,-0.59216,0.41492,-0.05524,-0.57556,0.41508,-0.06378,-0.55895,0.41525,-0.07229,-0.78318,0.43414,0.05977,-0.76743,0.43416,0.04993,-0.75175,0.43418,0.03997,-0.7359,0.43422,0.03029,-0.71996,0.43428,0.02073,-0.70408,0.43433,0.01108,-0.68819,0.43437,0.00146,-0.67222,0.43444,-0.00805,-0.6563,0.43449,-0.01762,-0.64037,0.43455,-0.02719,-0.62442,0.4346,-0.03673,-0.60845,0.43467,-0.04623,-0.5922,0.43478,-0.05531,-0.5756,0.43494,-0.06383,-0.55898,0.43511,-0.07233,-0.78305,0.45402,0.05997,-0.76738,0.45404,0.05001,-0.75181,0.45403,0.03988,-0.73592,0.45408,0.03026,-0.71995,0.45415,0.02076,-0.70399,0.45421,0.01124,-0.68807,0.45426,0.00165,-0.67213,0.45432,-0.0079,-0.65617,0.45438,-0.01743,-0.6402,0.45444,-0.02692,-0.62422,0.4545,-0.03641,-0.60822,0.45457,-0.04588,-0.5922,0.45464,-0.0553,-0.57578,0.45478,-0.06412,-0.55915,0.45495,-0.07261,-0.78294,0.47391,0.06014,-0.76745,0.47389,0.04989,-0.75186,0.47389,0.0398,-0.73593,0.47394,0.03023,-0.71995,0.47401,0.02075,-0.70391,0.47408,0.01136,-0.68786,0.47416,0.00197,-0.67193,0.47421,-0.0076,-0.65596,0.47428,-0.0171,-0.63998,0.47434,-0.02659,-0.62399,0.4744,-0.03606,-0.60799,0.47447,-0.04552,-0.59199,0.47454,-0.05498,-0.5759,0.47462,-0.06429,-0.5592,0.4748,-0.07267,-0.78144,0.49402,0.06246,-0.76695,0.49384,0.05066,-0.75178,0.49377,0.03994,-0.73573,0.49384,0.03055,-0.7196,0.49393,0.02129,-0.70347,0.49402,0.01203,-0.68747,0.49409,0.00257,-0.67163,0.49413,-0.00713,-0.65574,0.49418,-0.01676,-0.63976,0.49424,-0.02625,-0.62376,0.49431,-0.03571,-0.60775,0.49438,-0.04514,-0.59172,0.49445,-0.05457,-0.57563,0.49453,-0.06388,-0.55901,0.4947,-0.07238,-0.77428,0.51506,0.07353,-0.76513,0.514,0.05348,-0.75128,0.51371,0.0407,-0.73536,0.51377,0.03111,-0.71914,0.51387,0.022,-0.70302,0.51396,0.01273,-0.6871,0.51401,0.00314,-0.67123,0.51406,-0.00652,-0.65529,0.51411,-0.01606,-0.63934,0.51417,-0.02561,-0.6234,0.51423,-0.03515,-0.6074,0.5143,-0.0446,-0.59136,0.51437,-0.05401,-0.57514,0.51447,-0.06313,-0.55844,0.51466,-0.07151];
const WS_SIDE_LEFT_UV = [0.0,0.0,0.0714,0.0,0.1429,0.0,0.2143,0.0,0.2857,0.0,0.3571,0.0,0.4286,0.0,0.5,0.0,0.5714,0.0,0.6429,0.0,0.7143,0.0,0.7857,0.0,0.8571,0.0,0.9286,0.0,1.0,0.0,0.0,0.0714,0.0714,0.0714,0.1429,0.0714,0.2143,0.0714,0.2857,0.0714,0.3571,0.0714,0.4286,0.0714,0.5,0.0714,0.5714,0.0714,0.6429,0.0714,0.7143,0.0714,0.7857,0.0714,0.8571,0.0714,0.9286,0.0714,1.0,0.0714,0.0,0.1429,0.0714,0.1429,0.1429,0.1429,0.2143,0.1429,0.2857,0.1429,0.3571,0.1429,0.4286,0.1429,0.5,0.1429,0.5714,0.1429,0.6429,0.1429,0.7143,0.1429,0.7857,0.1429,0.8571,0.1429,0.9286,0.1429,1.0,0.1429,0.0,0.2143,0.0714,0.2143,0.1429,0.2143,0.2143,0.2143,0.2857,0.2143,0.3571,0.2143,0.4286,0.2143,0.5,0.2143,0.5714,0.2143,0.6429,0.2143,0.7143,0.2143,0.7857,0.2143,0.8571,0.2143,0.9286,0.2143,1.0,0.2143,0.0,0.2857,0.0714,0.2857,0.1429,0.2857,0.2143,0.2857,0.2857,0.2857,0.3571,0.2857,0.4286,0.2857,0.5,0.2857,0.5714,0.2857,0.6429,0.2857,0.7143,0.2857,0.7857,0.2857,0.8571,0.2857,0.9286,0.2857,1.0,0.2857,0.0,0.3571,0.0714,0.3571,0.1429,0.3571,0.2143,0.3571,0.2857,0.3571,0.3571,0.3571,0.4286,0.3571,0.5,0.3571,0.5714,0.3571,0.6429,0.3571,0.7143,0.3571,0.7857,0.3571,0.8571,0.3571,0.9286,0.3571,1.0,0.3571,0.0,0.4286,0.0714,0.4286,0.1429,0.4286,0.2143,0.4286,0.2857,0.4286,0.3571,0.4286,0.4286,0.4286,0.5,0.4286,0.5714,0.4286,0.6429,0.4286,0.7143,0.4286,0.7857,0.4286,0.8571,0.4286,0.9286,0.4286,1.0,0.4286,0.0,0.5,0.0714,0.5,0.1429,0.5,0.2143,0.5,0.2857,0.5,0.3571,0.5,0.4286,0.5,0.5,0.5,0.5714,0.5,0.6429,0.5,0.7143,0.5,0.7857,0.5,0.8571,0.5,0.9286,0.5,1.0,0.5,0.0,0.5714,0.0714,0.5714,0.1429,0.5714,0.2143,0.5714,0.2857,0.5714,0.3571,0.5714,0.4286,0.5714,0.5,0.5714,0.5714,0.5714,0.6429,0.5714,0.7143,0.5714,0.7857,0.5714,0.8571,0.5714,0.9286,0.5714,1.0,0.5714,0.0,0.6429,0.0714,0.6429,0.1429,0.6429,0.2143,0.6429,0.2857,0.6429,0.3571,0.6429,0.4286,0.6429,0.5,0.6429,0.5714,0.6429,0.6429,0.6429,0.7143,0.6429,0.7857,0.6429,0.8571,0.6429,0.9286,0.6429,1.0,0.6429,0.0,0.7143,0.0714,0.7143,0.1429,0.7143,0.2143,0.7143,0.2857,0.7143,0.3571,0.7143,0.4286,0.7143,0.5,0.7143,0.5714,0.7143,0.6429,0.7143,0.7143,0.7143,0.7857,0.7143,0.8571,0.7143,0.9286,0.7143,1.0,0.7143,0.0,0.7857,0.0714,0.7857,0.1429,0.7857,0.2143,0.7857,0.2857,0.7857,0.3571,0.7857,0.4286,0.7857,0.5,0.7857,0.5714,0.7857,0.6429,0.7857,0.7143,0.7857,0.7857,0.7857,0.8571,0.7857,0.9286,0.7857,1.0,0.7857,0.0,0.8571,0.0714,0.8571,0.1429,0.8571,0.2143,0.8571,0.2857,0.8571,0.3571,0.8571,0.4286,0.8571,0.5,0.8571,0.5714,0.8571,0.6429,0.8571,0.7143,0.8571,0.7857,0.8571,0.8571,0.8571,0.9286,0.8571,1.0,0.8571,0.0,0.9286,0.0714,0.9286,0.1429,0.9286,0.2143,0.9286,0.2857,0.9286,0.3571,0.9286,0.4286,0.9286,0.5,0.9286,0.5714,0.9286,0.6429,0.9286,0.7143,0.9286,0.7857,0.9286,0.8571,0.9286,0.9286,0.9286,1.0,0.9286,0.0,1.0,0.0714,1.0,0.1429,1.0,0.2143,1.0,0.2857,1.0,0.3571,1.0,0.4286,1.0,0.5,1.0,0.5714,1.0,0.6429,1.0,0.7143,1.0,0.7857,1.0,0.8571,1.0,0.9286,1.0,1.0,1.0];
const WS_SIDE_LEFT_IDX = [0,1,15,1,16,15,1,2,16,2,17,16,2,3,17,3,18,17,3,4,18,4,19,18,4,5,19,5,20,19,5,6,20,6,21,20,6,7,21,7,22,21,7,8,22,8,23,22,8,9,23,9,24,23,9,10,24,10,25,24,10,11,25,11,26,25,11,12,26,12,27,26,12,13,27,13,28,27,13,14,28,14,29,28,15,16,30,16,31,30,16,17,31,17,32,31,17,18,32,18,33,32,18,19,33,19,34,33,19,20,34,20,35,34,20,21,35,21,36,35,21,22,36,22,37,36,22,23,37,23,38,37,23,24,38,24,39,38,24,25,39,25,40,39,25,26,40,26,41,40,26,27,41,27,42,41,27,28,42,28,43,42,28,29,43,29,44,43,30,31,45,31,46,45,31,32,46,32,47,46,32,33,47,33,48,47,33,34,48,34,49,48,34,35,49,35,50,49,35,36,50,36,51,50,36,37,51,37,52,51,37,38,52,38,53,52,38,39,53,39,54,53,39,40,54,40,55,54,40,41,55,41,56,55,41,42,56,42,57,56,42,43,57,43,58,57,43,44,58,44,59,58,45,46,60,46,61,60,46,47,61,47,62,61,47,48,62,48,63,62,48,49,63,49,64,63,49,50,64,50,65,64,50,51,65,51,66,65,51,52,66,52,67,66,52,53,67,53,68,67,53,54,68,54,69,68,54,55,69,55,70,69,55,56,70,56,71,70,56,57,71,57,72,71,57,58,72,58,73,72,58,59,73,59,74,73,60,61,75,61,76,75,61,62,76,62,77,76,62,63,77,63,78,77,63,64,78,64,79,78,64,65,79,65,80,79,65,66,80,66,81,80,66,67,81,67,82,81,67,68,82,68,83,82,68,69,83,69,84,83,69,70,84,70,85,84,70,71,85,71,86,85,71,72,86,72,87,86,72,73,87,73,88,87,73,74,88,74,89,88,75,76,90,76,91,90,76,77,91,77,92,91,77,78,92,78,93,92,78,79,93,79,94,93,79,80,94,80,95,94,80,81,95,81,96,95,81,82,96,82,97,96,82,83,97,83,98,97,83,84,98,84,99,98,84,85,99,85,100,99,85,86,100,86,101,100,86,87,101,87,102,101,87,88,102,88,103,102,88,89,103,89,104,103,90,91,105,91,106,105,91,92,106,92,107,106,92,93,107,93,108,107,93,94,108,94,109,108,94,95,109,95,110,109,95,96,110,96,111,110,96,97,111,97,112,111,97,98,112,98,113,112,98,99,113,99,114,113,99,100,114,100,115,114,100,101,115,101,116,115,101,102,116,102,117,116,102,103,117,103,118,117,103,104,118,104,119,118,105,106,120,106,121,120,106,107,121,107,122,121,107,108,122,108,123,122,108,109,123,109,124,123,109,110,124,110,125,124,110,111,125,111,126,125,111,112,126,112,127,126,112,113,127,113,128,127,113,114,128,114,129,128,114,115,129,115,130,129,115,116,130,116,131,130,116,117,131,117,132,131,117,118,132,118,133,132,118,119,133,119,134,133,120,121,135,121,136,135,121,122,136,122,137,136,122,123,137,123,138,137,123,124,138,124,139,138,124,125,139,125,140,139,125,126,140,126,141,140,126,127,141,127,142,141,127,128,142,128,143,142,128,129,143,129,144,143,129,130,144,130,145,144,130,131,145,131,146,145,131,132,146,132,147,146,132,133,147,133,148,147,133,134,148,134,149,148,135,136,150,136,151,150,136,137,151,137,152,151,137,138,152,138,153,152,138,139,153,139,154,153,139,140,154,140,155,154,140,141,155,141,156,155,141,142,156,142,157,156,142,143,157,143,158,157,143,144,158,144,159,158,144,145,159,145,160,159,145,146,160,146,161,160,146,147,161,147,162,161,147,148,162,148,163,162,148,149,163,149,164,163,150,151,165,151,166,165,151,152,166,152,167,166,152,153,167,153,168,167,153,154,168,154,169,168,154,155,169,155,170,169,155,156,170,156,171,170,156,157,171,157,172,171,157,158,172,158,173,172,158,159,173,159,174,173,159,160,174,160,175,174,160,161,175,161,176,175,161,162,176,162,177,176,162,163,177,163,178,177,163,164,178,164,179,178,165,166,180,166,181,180,166,167,181,167,182,181,167,168,182,168,183,182,168,169,183,169,184,183,169,170,184,170,185,184,170,171,185,171,186,185,171,172,186,172,187,186,172,173,187,173,188,187,173,174,188,174,189,188,174,175,189,175,190,189,175,176,190,176,191,190,176,177,191,177,192,191,177,178,192,178,193,192,178,179,193,179,194,193,180,181,195,181,196,195,181,182,196,182,197,196,182,183,197,183,198,197,183,184,198,184,199,198,184,185,199,185,200,199,185,186,200,186,201,200,186,187,201,187,202,201,187,188,202,188,203,202,188,189,203,189,204,203,189,190,204,190,205,204,190,191,205,191,206,205,191,192,206,192,207,206,192,193,207,193,208,207,193,194,208,194,209,208,195,196,210,196,211,210,196,197,211,197,212,211,197,198,212,198,213,212,198,199,213,199,214,213,199,200,214,200,215,214,200,201,215,201,216,215,201,202,216,202,217,216,202,203,217,203,218,217,203,204,218,204,219,218,204,205,219,205,220,219,205,206,220,206,221,220,206,207,221,207,222,221,207,208,222,208,223,222,208,209,223,209,224,223];
const WS_SIDE_RIGHT_POS = [0.5252,0.24131,-0.09283,0.5433,0.24113,-0.084,0.56033,0.2411,-0.07351,0.57733,0.24108,-0.06296,0.59433,0.24106,-0.05243,0.61137,0.24103,-0.04195,0.62844,0.241,-0.03152,0.64551,0.24096,-0.02109,0.6626,0.24093,-0.01069,0.67983,0.24087,-0.00051,0.6972,0.2408,0.00946,0.7146,0.24072,0.01937,0.73201,0.24064,0.02928,0.7495,0.24054,0.03905,0.76726,0.24041,0.04841,0.5261,0.26102,-0.09423,0.54334,0.26097,-0.08407,0.5604,0.26094,-0.07361,0.57749,0.2609,-0.06322,0.5946,0.26086,-0.05285,0.61165,0.26083,-0.04239,0.62869,0.2608,-0.03191,0.64577,0.26077,-0.0215,0.663,0.26071,-0.01131,0.68028,0.26065,-0.0012,0.69756,0.26059,0.0089,0.71488,0.26052,0.01894,0.7323,0.26044,0.02882,0.74999,0.26032,0.03829,0.76781,0.26018,0.04755,0.52616,0.28086,-0.09432,0.54327,0.28082,-0.08396,0.56032,0.28079,-0.0735,0.57748,0.28074,-0.06321,0.59471,0.28069,-0.05303,0.61179,0.28065,-0.0426,0.62886,0.28062,-0.03217,0.64595,0.28058,-0.02178,0.6632,0.28053,-0.01162,0.68049,0.28046,-0.00154,0.69779,0.2804,0.00854,0.71508,0.28033,0.01862,0.73264,0.28023,0.02829,0.75048,0.28009,0.03752,0.76825,0.27996,0.04685,0.526,0.30072,-0.09408,0.54319,0.30067,-0.08383,0.56025,0.30064,-0.07338,0.57748,0.30058,-0.06321,0.59479,0.30052,-0.05315,0.61189,0.30048,-0.04277,0.62897,0.30045,-0.03235,0.64605,0.30041,-0.02193,0.66322,0.30037,-0.01166,0.68045,0.30031,-0.00148,0.69773,0.30025,0.00862,0.71503,0.30018,0.0187,0.73273,0.30006,0.02815,0.75067,0.29991,0.03722,0.76861,0.29975,0.0463,0.5258,0.32059,-0.09377,0.5431,0.32053,-0.08369,0.56019,0.32049,-0.0733,0.57749,0.32043,-0.06322,0.59483,0.32035,-0.05321,0.61201,0.32031,-0.04296,0.62909,0.32027,-0.03253,0.64616,0.32024,-0.02211,0.66328,0.3202,-0.01176,0.6805,0.32014,-0.00155,0.69772,0.32009,0.00864,0.71501,0.32003,0.01873,0.73281,0.31989,0.02802,0.75078,0.31973,0.03705,0.76872,0.31958,0.04612,0.52562,0.34046,-0.09349,0.54297,0.34039,-0.0835,0.56016,0.34034,-0.07326,0.57752,0.34026,-0.06328,0.59495,0.34018,-0.0534,0.61218,0.34012,-0.04323,0.62922,0.3401,-0.03274,0.64628,0.34006,-0.0223,0.66337,0.34003,-0.01189,0.68056,0.33998,-0.00165,0.69778,0.33992,0.00854,0.71516,0.33985,0.01849,0.73296,0.33971,0.02779,0.75093,0.33955,0.03681,0.76875,0.33941,0.04607,0.52544,0.36033,-0.09321,0.5428,0.36025,-0.08324,0.56022,0.36017,-0.07335,0.57766,0.36008,-0.06349,0.59509,0.36,-0.05362,0.61238,0.35994,-0.04353,0.6294,0.35991,-0.03303,0.64643,0.35988,-0.02254,0.66348,0.35985,-0.01207,0.68063,0.35981,-0.00177,0.69803,0.35973,0.00815,0.71557,0.35963,0.01785,0.73316,0.35952,0.02747,0.75109,0.35937,0.03656,0.76869,0.35926,0.04617,0.52525,0.38019,-0.09292,0.54266,0.38011,-0.08302,0.56026,0.38001,-0.07341,0.57775,0.37991,-0.06364,0.59523,0.37982,-0.05384,0.61256,0.37975,-0.04382,0.6296,0.37972,-0.03334,0.64664,0.3797,-0.02286,0.66369,0.37967,-0.01239,0.68088,0.37962,-0.00215,0.69843,0.37952,0.00752,0.71599,0.37941,0.0172,0.73353,0.37932,0.0269,0.75124,0.37919,0.03632,0.76856,0.37912,0.04637,0.52507,0.40006,-0.09264,0.5426,0.39996,-0.08292,0.56027,0.39985,-0.07343,0.57777,0.39975,-0.06367,0.59527,0.39966,-0.0539,0.61277,0.39957,-0.04415,0.62989,0.39953,-0.03379,0.64695,0.39949,-0.02334,0.66401,0.39946,-0.01289,0.68118,0.39942,-0.00263,0.69874,0.39931,0.00705,0.71631,0.39921,0.01669,0.73388,0.39911,0.02634,0.75142,0.39901,0.03604,0.76863,0.39896,0.04626,0.52489,0.41993,-0.09236,0.5426,0.41981,-0.08292,0.56029,0.41969,-0.07346,0.57779,0.41959,-0.06369,0.59535,0.41949,-0.05404,0.61299,0.41938,-0.04449,0.63017,0.41933,-0.03424,0.64726,0.41929,-0.02383,0.66433,0.41926,-0.0134,0.68148,0.41922,-0.00309,0.69902,0.41912,0.0066,0.71659,0.41901,0.01626,0.73413,0.41892,0.02596,0.75165,0.41882,0.03568,0.76894,0.41875,0.04577,0.52478,0.43979,-0.09219,0.5426,0.43965,-0.08293,0.56031,0.43952,-0.07349,0.57784,0.43943,-0.06378,0.59552,0.43931,-0.05429,0.61319,0.43919,-0.04481,0.63044,0.43913,-0.03466,0.64753,0.4391,-0.02425,0.66461,0.43906,-0.01383,0.68177,0.43902,-0.00354,0.69927,0.43892,0.00621,0.7168,0.43883,0.01592,0.73434,0.43873,0.02563,0.75187,0.43863,0.03534,0.76921,0.43856,0.04535,0.52474,0.45963,-0.09213,0.54262,0.45949,-0.08296,0.56034,0.45936,-0.07354,0.57798,0.45925,-0.064,0.59564,0.45913,-0.05449,0.61326,0.45902,-0.04491,0.63043,0.45898,-0.03464,0.64747,0.45895,-0.02417,0.66462,0.4589,-0.01386,0.68205,0.45882,-0.00399,0.69956,0.45873,0.00576,0.71706,0.45863,0.01552,0.73457,0.45854,0.02527,0.75208,0.45844,0.035,0.76943,0.45837,0.045,0.52474,0.47947,-0.09213,0.54272,0.47931,-0.08312,0.56037,0.4792,-0.07359,0.57799,0.47909,-0.06401,0.59562,0.47898,-0.05446,0.61315,0.47888,-0.04475,0.63024,0.47884,-0.03435,0.64745,0.47879,-0.02414,0.66489,0.47871,-0.01428,0.68237,0.47862,-0.00448,0.69988,0.47852,0.00526,0.71738,0.47843,0.01501,0.73489,0.47833,0.02477,0.75239,0.47824,0.03453,0.76979,0.47816,0.04444,0.52473,0.49932,-0.09212,0.5428,0.49914,-0.08324,0.56039,0.49904,-0.07363,0.57798,0.49893,-0.064,0.59559,0.49882,-0.05442,0.61301,0.49874,-0.04453,0.6303,0.49868,-0.03444,0.64775,0.49859,-0.0246,0.6652,0.4985,-0.01477,0.68268,0.49841,-0.00498,0.70019,0.49832,0.00477,0.7177,0.49822,0.01451,0.73521,0.49813,0.02426,0.75266,0.49804,0.03411,0.77007,0.49796,0.044,0.5245,0.51919,-0.09175,0.54266,0.51901,-0.08303,0.5602,0.51891,-0.07332,0.57771,0.51881,-0.06359,0.5951,0.51873,-0.05366,0.61268,0.51863,-0.04402,0.63024,0.51853,-0.03435,0.64769,0.51844,-0.02451,0.66519,0.51835,-0.01475,0.68279,0.51824,-0.00515,0.70026,0.51815,0.00466,0.71764,0.51808,0.01462,0.73492,0.51801,0.02472,0.75211,0.51796,0.03496,0.76796,0.5181,0.0473];
const WS_SIDE_RIGHT_UV = [0.0,0.0,0.0714,0.0,0.1429,0.0,0.2143,0.0,0.2857,0.0,0.3571,0.0,0.4286,0.0,0.5,0.0,0.5714,0.0,0.6429,0.0,0.7143,0.0,0.7857,0.0,0.8571,0.0,0.9286,0.0,1.0,0.0,0.0,0.0714,0.0714,0.0714,0.1429,0.0714,0.2143,0.0714,0.2857,0.0714,0.3571,0.0714,0.4286,0.0714,0.5,0.0714,0.5714,0.0714,0.6429,0.0714,0.7143,0.0714,0.7857,0.0714,0.8571,0.0714,0.9286,0.0714,1.0,0.0714,0.0,0.1429,0.0714,0.1429,0.1429,0.1429,0.2143,0.1429,0.2857,0.1429,0.3571,0.1429,0.4286,0.1429,0.5,0.1429,0.5714,0.1429,0.6429,0.1429,0.7143,0.1429,0.7857,0.1429,0.8571,0.1429,0.9286,0.1429,1.0,0.1429,0.0,0.2143,0.0714,0.2143,0.1429,0.2143,0.2143,0.2143,0.2857,0.2143,0.3571,0.2143,0.4286,0.2143,0.5,0.2143,0.5714,0.2143,0.6429,0.2143,0.7143,0.2143,0.7857,0.2143,0.8571,0.2143,0.9286,0.2143,1.0,0.2143,0.0,0.2857,0.0714,0.2857,0.1429,0.2857,0.2143,0.2857,0.2857,0.2857,0.3571,0.2857,0.4286,0.2857,0.5,0.2857,0.5714,0.2857,0.6429,0.2857,0.7143,0.2857,0.7857,0.2857,0.8571,0.2857,0.9286,0.2857,1.0,0.2857,0.0,0.3571,0.0714,0.3571,0.1429,0.3571,0.2143,0.3571,0.2857,0.3571,0.3571,0.3571,0.4286,0.3571,0.5,0.3571,0.5714,0.3571,0.6429,0.3571,0.7143,0.3571,0.7857,0.3571,0.8571,0.3571,0.9286,0.3571,1.0,0.3571,0.0,0.4286,0.0714,0.4286,0.1429,0.4286,0.2143,0.4286,0.2857,0.4286,0.3571,0.4286,0.4286,0.4286,0.5,0.4286,0.5714,0.4286,0.6429,0.4286,0.7143,0.4286,0.7857,0.4286,0.8571,0.4286,0.9286,0.4286,1.0,0.4286,0.0,0.5,0.0714,0.5,0.1429,0.5,0.2143,0.5,0.2857,0.5,0.3571,0.5,0.4286,0.5,0.5,0.5,0.5714,0.5,0.6429,0.5,0.7143,0.5,0.7857,0.5,0.8571,0.5,0.9286,0.5,1.0,0.5,0.0,0.5714,0.0714,0.5714,0.1429,0.5714,0.2143,0.5714,0.2857,0.5714,0.3571,0.5714,0.4286,0.5714,0.5,0.5714,0.5714,0.5714,0.6429,0.5714,0.7143,0.5714,0.7857,0.5714,0.8571,0.5714,0.9286,0.5714,1.0,0.5714,0.0,0.6429,0.0714,0.6429,0.1429,0.6429,0.2143,0.6429,0.2857,0.6429,0.3571,0.6429,0.4286,0.6429,0.5,0.6429,0.5714,0.6429,0.6429,0.6429,0.7143,0.6429,0.7857,0.6429,0.8571,0.6429,0.9286,0.6429,1.0,0.6429,0.0,0.7143,0.0714,0.7143,0.1429,0.7143,0.2143,0.7143,0.2857,0.7143,0.3571,0.7143,0.4286,0.7143,0.5,0.7143,0.5714,0.7143,0.6429,0.7143,0.7143,0.7143,0.7857,0.7143,0.8571,0.7143,0.9286,0.7143,1.0,0.7143,0.0,0.7857,0.0714,0.7857,0.1429,0.7857,0.2143,0.7857,0.2857,0.7857,0.3571,0.7857,0.4286,0.7857,0.5,0.7857,0.5714,0.7857,0.6429,0.7857,0.7143,0.7857,0.7857,0.7857,0.8571,0.7857,0.9286,0.7857,1.0,0.7857,0.0,0.8571,0.0714,0.8571,0.1429,0.8571,0.2143,0.8571,0.2857,0.8571,0.3571,0.8571,0.4286,0.8571,0.5,0.8571,0.5714,0.8571,0.6429,0.8571,0.7143,0.8571,0.7857,0.8571,0.8571,0.8571,0.9286,0.8571,1.0,0.8571,0.0,0.9286,0.0714,0.9286,0.1429,0.9286,0.2143,0.9286,0.2857,0.9286,0.3571,0.9286,0.4286,0.9286,0.5,0.9286,0.5714,0.9286,0.6429,0.9286,0.7143,0.9286,0.7857,0.9286,0.8571,0.9286,0.9286,0.9286,1.0,0.9286,0.0,1.0,0.0714,1.0,0.1429,1.0,0.2143,1.0,0.2857,1.0,0.3571,1.0,0.4286,1.0,0.5,1.0,0.5714,1.0,0.6429,1.0,0.7143,1.0,0.7857,1.0,0.8571,1.0,0.9286,1.0,1.0,1.0];
const WS_SIDE_RIGHT_IDX = [0,1,15,1,16,15,1,2,16,2,17,16,2,3,17,3,18,17,3,4,18,4,19,18,4,5,19,5,20,19,5,6,20,6,21,20,6,7,21,7,22,21,7,8,22,8,23,22,8,9,23,9,24,23,9,10,24,10,25,24,10,11,25,11,26,25,11,12,26,12,27,26,12,13,27,13,28,27,13,14,28,14,29,28,15,16,30,16,31,30,16,17,31,17,32,31,17,18,32,18,33,32,18,19,33,19,34,33,19,20,34,20,35,34,20,21,35,21,36,35,21,22,36,22,37,36,22,23,37,23,38,37,23,24,38,24,39,38,24,25,39,25,40,39,25,26,40,26,41,40,26,27,41,27,42,41,27,28,42,28,43,42,28,29,43,29,44,43,30,31,45,31,46,45,31,32,46,32,47,46,32,33,47,33,48,47,33,34,48,34,49,48,34,35,49,35,50,49,35,36,50,36,51,50,36,37,51,37,52,51,37,38,52,38,53,52,38,39,53,39,54,53,39,40,54,40,55,54,40,41,55,41,56,55,41,42,56,42,57,56,42,43,57,43,58,57,43,44,58,44,59,58,45,46,60,46,61,60,46,47,61,47,62,61,47,48,62,48,63,62,48,49,63,49,64,63,49,50,64,50,65,64,50,51,65,51,66,65,51,52,66,52,67,66,52,53,67,53,68,67,53,54,68,54,69,68,54,55,69,55,70,69,55,56,70,56,71,70,56,57,71,57,72,71,57,58,72,58,73,72,58,59,73,59,74,73,60,61,75,61,76,75,61,62,76,62,77,76,62,63,77,63,78,77,63,64,78,64,79,78,64,65,79,65,80,79,65,66,80,66,81,80,66,67,81,67,82,81,67,68,82,68,83,82,68,69,83,69,84,83,69,70,84,70,85,84,70,71,85,71,86,85,71,72,86,72,87,86,72,73,87,73,88,87,73,74,88,74,89,88,75,76,90,76,91,90,76,77,91,77,92,91,77,78,92,78,93,92,78,79,93,79,94,93,79,80,94,80,95,94,80,81,95,81,96,95,81,82,96,82,97,96,82,83,97,83,98,97,83,84,98,84,99,98,84,85,99,85,100,99,85,86,100,86,101,100,86,87,101,87,102,101,87,88,102,88,103,102,88,89,103,89,104,103,90,91,105,91,106,105,91,92,106,92,107,106,92,93,107,93,108,107,93,94,108,94,109,108,94,95,109,95,110,109,95,96,110,96,111,110,96,97,111,97,112,111,97,98,112,98,113,112,98,99,113,99,114,113,99,100,114,100,115,114,100,101,115,101,116,115,101,102,116,102,117,116,102,103,117,103,118,117,103,104,118,104,119,118,105,106,120,106,121,120,106,107,121,107,122,121,107,108,122,108,123,122,108,109,123,109,124,123,109,110,124,110,125,124,110,111,125,111,126,125,111,112,126,112,127,126,112,113,127,113,128,127,113,114,128,114,129,128,114,115,129,115,130,129,115,116,130,116,131,130,116,117,131,117,132,131,117,118,132,118,133,132,118,119,133,119,134,133,120,121,135,121,136,135,121,122,136,122,137,136,122,123,137,123,138,137,123,124,138,124,139,138,124,125,139,125,140,139,125,126,140,126,141,140,126,127,141,127,142,141,127,128,142,128,143,142,128,129,143,129,144,143,129,130,144,130,145,144,130,131,145,131,146,145,131,132,146,132,147,146,132,133,147,133,148,147,133,134,148,134,149,148,135,136,150,136,151,150,136,137,151,137,152,151,137,138,152,138,153,152,138,139,153,139,154,153,139,140,154,140,155,154,140,141,155,141,156,155,141,142,156,142,157,156,142,143,157,143,158,157,143,144,158,144,159,158,144,145,159,145,160,159,145,146,160,146,161,160,146,147,161,147,162,161,147,148,162,148,163,162,148,149,163,149,164,163,150,151,165,151,166,165,151,152,166,152,167,166,152,153,167,153,168,167,153,154,168,154,169,168,154,155,169,155,170,169,155,156,170,156,171,170,156,157,171,157,172,171,157,158,172,158,173,172,158,159,173,159,174,173,159,160,174,160,175,174,160,161,175,161,176,175,161,162,176,162,177,176,162,163,177,163,178,177,163,164,178,164,179,178,165,166,180,166,181,180,166,167,181,167,182,181,167,168,182,168,183,182,168,169,183,169,184,183,169,170,184,170,185,184,170,171,185,171,186,185,171,172,186,172,187,186,172,173,187,173,188,187,173,174,188,174,189,188,174,175,189,175,190,189,175,176,190,176,191,190,176,177,191,177,192,191,177,178,192,178,193,192,178,179,193,179,194,193,180,181,195,181,196,195,181,182,196,182,197,196,182,183,197,183,198,197,183,184,198,184,199,198,184,185,199,185,200,199,185,186,200,186,201,200,186,187,201,187,202,201,187,188,202,188,203,202,188,189,203,189,204,203,189,190,204,190,205,204,190,191,205,191,206,205,191,192,206,192,207,206,192,193,207,193,208,207,193,194,208,194,209,208,195,196,210,196,211,210,196,197,211,197,212,211,197,198,212,198,213,212,198,199,213,199,214,213,199,200,214,200,215,214,200,201,215,201,216,215,201,202,216,202,217,216,202,203,217,203,218,217,203,204,218,204,219,218,204,205,219,205,220,219,205,206,220,206,221,220,206,207,221,207,222,221,207,208,222,208,223,222,208,209,223,209,224,223];
  const makeSideScreenGeometry = (pos: number[], uv: number[], idx: number[]) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  };

  // Screen layout in workstation-2.glb local space (front faces local +z), measured from the mesh:
  // centre monitor recess x -0.360..0.375, y 0.205..0.600 at z -0.201; side monitors are angled ~33 degrees inward.
  // y raised 0.4025 -> 0.4095: the screen sat slightly low, leaving a dark gap under the top bezel lip.
  const WS_CENTER = { x: 0.0075, y: 0.4095, z: -0.1965, w: 0.705, h: 0.375 };
  const WS_SIDE = {
    left: { pos: [-0.6764, 0.3711, -0.0145] as [number, number, number], normal: [0.5411, 0.0891, 0.8362] as [number, number, number] },
    right: { pos: [0.6496, 0.3762, -0.0284] as [number, number, number], normal: [-0.5383, 0.0757, 0.8394] as [number, number, number] },
    w: 0.262, h: 0.272,
  };
  let keyboardTexture: THREE.CanvasTexture | null = null;
  let workstationSuccesses = 0;
  for (const { station: workstation } of workstations) if (workstation && await tryLoad("workstation-2", workstation.x, workstation.z, 1.5, "#46545a", workstation.x < 0 ? 0 : Math.PI)) {
    const wsModel = added[added.length - 1];
    wsModel.position.y += BASE_FLOOR_Y;
    wsModel.name = workstation.x < 0 ? "workstation-red" : "workstation-blue";
    detailWorkstation(wsModel);
    workstationSuccesses++;
    // Centre monitor: customizable image, fitted inside the centre bezel (children use GLB local space; model scale 1.5).
    const screenMaterial = new THREE.MeshStandardMaterial({ color: "#35dff2", emissive: "#19c7e4", emissiveIntensity: 1.6, metalness: .08, roughness: .24 });
    ownedMaterials.push(screenMaterial);
    const wsTeam: "red" | "blue" = workstation.x < 0 ? "red" : "blue";
    screenMaterials.push(screenMaterial);
    centerScreens.push({ mat: screenMaterial, team: wsTeam });
    const screen = new THREE.Mesh(new THREE.PlaneGeometry(WS_CENTER.w, WS_CENTER.h), screenMaterial);
    screen.name = "workstation-center-screen";
    screen.position.set(WS_CENTER.x, WS_CENTER.y, WS_CENTER.z); screen.renderOrder = 2; wsModel.add(screen);
    // Side monitors: left = tactical radar, right = Outpost Hub mini-map.
    if (sideDisplays) {
      for (const side of ["left", "right"] as const) {
        const def = WS_SIDE[side];
        const sideScreen = new THREE.Mesh(side === "left" ? makeSideScreenGeometry(WS_SIDE_LEFT_POS, WS_SIDE_LEFT_UV, WS_SIDE_LEFT_IDX) : makeSideScreenGeometry(WS_SIDE_RIGHT_POS, WS_SIDE_RIGHT_UV, WS_SIDE_RIGHT_IDX), side === "left" ? sideDisplays.forTeam(wsTeam).radar : sideDisplays.forTeam(wsTeam).minimap);
        sideScreen.name = "workstation-" + side + "-screen";
        sideScreen.renderOrder = 2; wsModel.add(sideScreen);
      }
    }
    // Backlit keyboard / control deck on the desk surface.
    if (typeof document !== "undefined") {
      if (!keyboardTexture) keyboardTexture = makeKeyboardTexture();
      const keyMat = new THREE.MeshStandardMaterial({ map: keyboardTexture, emissive: "#ffffff", emissiveMap: keyboardTexture, emissiveIntensity: 0.35, roughness: 0.55, metalness: 0.2 });
      ownedMaterials.push(keyMat);
      const keyboard = new THREE.Mesh(new THREE.PlaneGeometry(0.86, 0.27), keyMat);
      keyboard.name = "workstation-keyboard";
      keyboard.rotation.x = -Math.PI / 2;
      keyboard.position.set(0, 0.041, 0.17);
      wsModel.add(keyboard);
    }
  }
  if (screenMaterials.length > 0) setWorkstationScreen(initialScreenUrl);
  if (workstationSuccesses === workstations.filter(w => w.station).length) for (const terminal of world.terminalMeshes) terminal.visible = false;
  if (workstationSuccesses === workstations.filter(w => w.station).length) for (const label of world.terminalLabels) label.visible = false;
  return {
    echo: echoModel as THREE.Object3D | null,
    setWorkstationScreen,
    updateWorkstationDisplays,
    dispose() {
      disposed = true;
      orbitalProps?.dispose();
      orbitalProps = null;
      if (activeScreenTexture) { activeScreenTexture.dispose(); activeScreenTexture = null; }
      for (const object of added) { object.traverse(o => { if (o instanceof THREE.Mesh) o.geometry.dispose(); }); object.removeFromParent(); }
      for (const material of ownedMaterials) material.dispose();
      for (const maps of procedural.values()) { maps.map.dispose(); maps.bump.dispose(); maps.rough.dispose(); }
      sideDisplays?.dispose();
      keyboardTexture?.dispose();
      for (const t of wsTextures) t.dispose();
      wsTextures.length = 0;
    },
  };
}
