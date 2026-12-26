import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { MeshCollider } from "./meshCollider";
import {
  BASES, baseWorld, baseLocal, terrainHeight, BASE_FLOOR_Y, BASE_ROOF_Y, BASE_ROOM, BASE_DOOR_RAMPS, BASE_ROOF_RAMP, baseRoofRampTop,
} from "./terrain";
import {
  GHOST_FOOTPRINT, ROVER_FOOTPRINT, footprintCircles, resolveVehicleMeshMove, vehicleSupportHeight, vehicleGroundPose,
} from "./vehicleCollision";

type B = typeof BASES[number];

/** Procedural Red/Blue base colliders matching buildCanyonWorld (walls, doorways, floor slab, door ramps, roof, roof ramps). */
function buildBaseCollider(): MeshCollider {
  const mc = new MeshCollider();
  const meshes: THREE.Mesh[] = [];
  for (const b of BASES) {
    const group = new THREE.Group(); group.position.set(b.x, 0, b.z); group.rotation.y = b.team === "red" ? 0 : Math.PI;
    const addPart = (geo: THREE.BufferGeometry, lx: number, py: number, lz: number, rx = 0) => { const m = new THREE.Mesh(geo); m.position.set(lx, py, lz); m.rotation.x = rx; group.add(m); meshes.push(m); };
    const outerX = b.bodyHalfX, outerZ = b.bodyHalfZ, innerX = BASE_ROOM.halfX, innerZ = BASE_ROOM.frontLZ, wallT = outerX - innerX;
    const floorY = BASE_FLOOR_Y, ceilY = BASE_ROOF_Y - 0.55, wallH = ceilY - floorY, wallMidY = floorY + wallH / 2;
    addPart(new THREE.BoxGeometry(outerX * 2, floorY + 0.8, outerZ * 2), 0, (floorY - 0.8) / 2, 0);
    for (const side of [-1, 1]) {
      addPart(new THREE.BoxGeometry(wallT, wallH, outerZ * 2), side * (innerX + wallT / 2), wallMidY, 0);
      for (const bz of [-4.2, 4.2]) addPart(new THREE.BoxGeometry(1.15, wallH * 0.92, 2.2), side * (outerX + 0.42), floorY + wallH * 0.44, bz);
      for (const cz of [-5.2, 5.2]) addPart(new THREE.BoxGeometry(0.42, wallH, 0.42), side * (innerX - 0.28), wallMidY, cz);
    }
    const fd = BASE_ROOM.frontDoorHalfX, frontSegW = outerX - fd, doorTopY = floorY + 3.85, frontHeaderH = ceilY - doorTopY;
    for (const side of [-1, 1]) {
      addPart(new THREE.BoxGeometry(frontSegW, wallH, wallT), side * (fd + frontSegW / 2), wallMidY, innerZ + wallT / 2);
      const m = new THREE.Mesh(new THREE.BoxGeometry(2.6, wallH + 0.45, 2.1)); m.position.set(side * (fd + 2.3), floorY + (wallH + 0.45) / 2 - 0.1, outerZ + 0.78); m.rotation.x = 0.22; group.add(m); meshes.push(m);
    }
    addPart(new THREE.BoxGeometry(fd * 2 + 0.3, frontHeaderH, wallT), 0, doorTopY + frontHeaderH / 2, innerZ + wallT / 2);
    const rd = BASE_ROOM.rearDoorHalfX, rearSegW = outerX - rd;
    for (const side of [-1, 1]) addPart(new THREE.BoxGeometry(rearSegW, wallH, wallT), side * (rd + rearSegW / 2), wallMidY, -(innerZ + wallT / 2));
    addPart(new THREE.BoxGeometry(rd * 2 + 0.3, frontHeaderH, wallT), 0, doorTopY + frontHeaderH / 2, -(innerZ + wallT / 2));
    const dr = BASE_DOOR_RAMPS;
    for (const [isFront, halfW, topLZ, botLZ] of [[true, dr.halfWidth, dr.topLZ, dr.bottomLZ], [false, dr.rearHalfWidth, dr.rearTopLZ, dr.rearBottomLZ]] as const) {
      const run = Math.abs(botLZ - topLZ), midLZ = (topLZ + botLZ) / 2, wBot = baseWorld(b, 0, botLZ), yBot = terrainHeight(wBot.x, wBot.z) - 0.04;
      const rise = floorY - yBot, len = Math.hypot(run, rise), ang = Math.atan2(rise, run) * (isFront ? 1 : -1);
      addPart(new THREE.BoxGeometry(halfW * 2 + 0.2, 0.28, len + 0.18), 0, (floorY + yBot) / 2 - 0.12, midLZ, ang);
    }
    addPart(new THREE.BoxGeometry(outerX * 2 + 0.3, 0.55, outerZ * 2 + 0.3), 0, BASE_ROOF_Y - 0.275, 0);
    group.updateMatrixWorld(true);
    const rr = BASE_ROOF_RAMP;
    for (const c of rr.centers) {
      const w0 = baseWorld(b, c, rr.bottomLZ), y0 = terrainHeight(w0.x, w0.z) - 0.05, y1 = BASE_ROOF_Y;
      const run = rr.topLZ - rr.bottomLZ, rise = y1 - y0, len = Math.hypot(run, rise), angle = Math.atan2(rise, run);
      const rg = new THREE.Group();
      const deck = new THREE.Mesh(new THREE.BoxGeometry(rr.halfWidth * 2, rr.thickness, len + 0.25)); deck.rotation.x = -angle; deck.position.set(0, -Math.cos(angle) * rr.thickness / 2, 0); rg.add(deck);
      for (const t of [0.25, 0.55, 0.85]) {
        const lz = rr.bottomLZ + run * t, top = baseRoofRampTop(b, lz, c) - rr.thickness;
        const w = baseWorld(b, c, lz), g = terrainHeight(w.x, w.z) - 0.4;
        if (top - g < 0.25) continue;
        const post = new THREE.Mesh(new THREE.BoxGeometry(rr.halfWidth * 1.75, top - g, 0.55)); post.position.set(0, (top + g) / 2 - (y0 + y1) / 2, (lz - (rr.bottomLZ + rr.topLZ) / 2)); rg.add(post);
      }
      const mid = baseWorld(b, c, (rr.bottomLZ + rr.topLZ) / 2);
      rg.position.set(mid.x, (y0 + y1) / 2, mid.z); rg.rotation.y = b.team === "red" ? 0 : Math.PI;
      rg.updateMatrixWorld(true);
      rg.traverse(o => { if (o instanceof THREE.Mesh) meshes.push(o); });
    }
  }
  for (const m of meshes) mc.addMesh(m);
  return mc;
}

const bases = buildBaseCollider();
const supportAt = (x: number, z: number, py: number) => vehicleSupportHeight(x, z, py, bases);

/** Drive a vehicle straight along a base-local direction; returns end local coords, height, and whether it stopped. */
function driveLocal(b: B, start: { lx: number; lz: number }, dir: { lx: number; lz: number }, yawLocal: number, fp: typeof GHOST_FOOTPRINT, steps = 400) {
  let p = baseWorld(b, start.lx, start.lz);
  let y = vehicleSupportHeight(p.x, p.z, terrainHeight(p.x, p.z), bases);
  const yaw = b.team === "red" ? yawLocal : yawLocal + Math.PI;
  const d0 = baseWorld(b, dir.lx, dir.lz), o0 = baseWorld(b, 0, 0);
  const dx = d0.x - o0.x, dz = d0.z - o0.z;
  let stuck = 0, stopped = false, maxY = y;
  const heights: { lz: number; y: number }[] = [];
  for (let i = 0; i < steps; i++) {
    const cand = { x: p.x + dx * 0.1, z: p.z + dz * 0.1 };
    const r = resolveVehicleMeshMove(bases, p, cand, yaw, y, fp, supportAt);
    const moved = Math.hypot(r.x - p.x, r.z - p.z);
    p = { x: r.x, z: r.z };
    y = vehicleSupportHeight(p.x, p.z, y, bases);
    maxY = Math.max(maxY, y);
    const l = baseLocal(b, p.x, p.z);
    heights.push({ lz: l.lz, y });
    if (moved < 0.01) stuck++; else stuck = 0;
    if (stuck > 3) { stopped = true; break; }
  }
  return { end: baseLocal(b, p.x, p.z), y, maxY, stopped, heights };
}

test("vehicle footprints cover the hull with small circles", () => {
  const cs = footprintCircles(0, 0, 0, GHOST_FOOTPRINT);
  assert.ok(cs.length >= 9);
  const maxZ = Math.max(...cs.map(c => c.z + c.r)), maxX = Math.max(...cs.map(c => c.x + c.r));
  assert.ok(Math.abs(maxZ - GHOST_FOOTPRINT.halfLength) < 1e-6);
  assert.ok(Math.abs(maxX - GHOST_FOOTPRINT.halfWidth) < 1e-6);
  // Ghost is narrower than the base doorways (rear half width 2.5).
  assert.ok(GHOST_FOOTPRINT.halfWidth < BASE_ROOM.rearDoorHalfX - 0.5);
});

for (const b of BASES) {
  for (const [name, fp] of [["Ghost", GHOST_FOOTPRINT], ["Rover", ROVER_FOOTPRINT]] as const) {
    test(name + " rides up the " + b.team + " base roof ramps onto the roof deck", () => {
      for (const c of BASE_ROOF_RAMP.centers) {
        const r = driveLocal(b, { lx: c, lz: -20 }, { lx: 0, lz: 1 }, 0, fp);
        const mid = r.heights.find(h => h.lz > -12.5 && h.lz < -11.5);
        assert.ok(mid && mid.y > 2.0, "mid-ramp height should rise, got " + JSON.stringify(mid));
        assert.ok(r.maxY > BASE_ROOF_Y - 0.1, "should reach roof height, maxY " + r.maxY.toFixed(2));
        assert.ok(r.end.lz > -7.0, "should drive onto the roof deck, end lz " + r.end.lz.toFixed(2));
      }
    });
    test(name + " drives through the " + b.team + " base front and rear doorways", () => {
      for (const dir of [1, -1]) {
        const r = driveLocal(b, { lx: 0, lz: dir * 16 }, { lx: 0, lz: -dir }, dir === 1 ? Math.PI : 0, fp, 300);
        assert.ok(dir * r.end.lz < -8, "should exit the far doorway, end lz " + r.end.lz.toFixed(2));
      }
    });
    test(name + " is stopped by the solid " + b.team + " base side wall", () => {
      const r = driveLocal(b, { lx: -16, lz: 0 }, { lx: 1, lz: 0 }, Math.PI / 2, fp, 200);
      assert.ok(r.stopped, "side wall should stop the vehicle");
      assert.ok(r.end.lx < -b.bodyHalfX, "should stop outside the wall, lx " + r.end.lx.toFixed(2));
    });
  }
}

test("vehicles tilt nose-up while climbing a roof ramp", () => {
  const b = BASES[0];
  const w = baseWorld(b, -6.8, -12);
  const pose = vehicleGroundPose(w.x, w.z, 0, 2.7, GHOST_FOOTPRINT, bases);
  assert.ok(pose.pitch > 0.3, "pitch " + pose.pitch.toFixed(2));
});

test("vehicles are blocked by a steep mountain-like cliff wall", () => {
  const mc = new MeshCollider();
  const wall = new THREE.Mesh(new THREE.BoxGeometry(40, 12, 2));
  wall.position.set(0, 6, -30);
  wall.updateMatrixWorld(true);
  mc.addMesh(wall);
  for (const fp of [GHOST_FOOTPRINT, ROVER_FOOTPRINT]) {
    let p = { x: 0, z: -20 }, y = 0, stopped = false;
    for (let i = 0; i < 200; i++) {
      const cand = { x: p.x, z: p.z - 0.12 };
      const r = resolveVehicleMeshMove(mc, p, cand, Math.PI, y, fp);
      const moved = Math.hypot(r.x - p.x, r.z - p.z);
      p = { x: r.x, z: r.z };
      if (moved < 0.005) { stopped = true; break; }
    }
    assert.ok(stopped, "cliff should stop the vehicle");
    assert.ok(p.z > -29 + fp.halfLength - 0.1, "vehicle front should stop at the cliff face, z " + p.z.toFixed(2));
    assert.ok(p.z < -24, "vehicle should reach the cliff, z " + p.z.toFixed(2));
  }
});
