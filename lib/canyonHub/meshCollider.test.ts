import { describe, it } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { MeshCollider, DEFAULT_PLAYER_RADIUS } from "./meshCollider";

function makeBox(w: number, h: number, d: number, x: number, y: number, z: number, rotX = 0, rotZ = 0): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d));
  m.position.set(x, y, z);
  m.rotation.set(rotX, 0, rotZ);
  m.updateMatrixWorld(true);
  return m;
}

describe("MeshCollider", () => {
  it("falls back gracefully when empty", () => {
    const collider = new MeshCollider();
    assert.equal(collider.triangleCount, 0);
    const res = collider.resolveMove(0, 0, 2, 1, 0, DEFAULT_PLAYER_RADIUS, () => 0.25);
    assert.equal(res.x, 2);
    assert.equal(res.z, 1);
    assert.equal(res.floorY, 0.25);
    assert.equal(res.blocked, false);
  });

  it("blocks direct penetration into a vertical wall and slides smoothly along it", () => {
    const collider = new MeshCollider();
    // Vertical wall along X = 2 (thickness 0.4, so west face is at x = 1.8)
    collider.addMesh(makeBox(0.4, 4, 10, 2, 2, 0));

    // Direct walk into the wall
    const direct = collider.resolveMove(0.5, 0, 3.0, 0, 0);
    assert.equal(direct.blocked, true);
    assert.ok(direct.x <= 1.8 - DEFAULT_PLAYER_RADIUS + 0.05, `expected x <= 1.3, got ${direct.x}`);

    // Diagonal walk into wall: should stop at wall X and slide along +Z
    const slide = collider.resolveMove(1.0, 0, 2.5, 2.0, 0);
    assert.equal(slide.blocked, true);
    assert.ok(slide.x <= 1.8 - DEFAULT_PLAYER_RADIUS + 0.05, `expected x <= 1.3, got ${slide.x}`);
    assert.ok(slide.z > 1.2, `expected smooth Z slide > 1.2, got ${slide.z}`);
  });

  it("prevents clipping through an inside 90-degree corner", () => {
    const collider = new MeshCollider();
    // Wall A at x = 2 (west face at 1.8) and Wall B at z = 2 (north face at 1.8)
    collider.addMesh(makeBox(0.4, 4, 10, 2, 2, 0));
    collider.addMesh(makeBox(10, 4, 0.4, 0, 2, 2));

    let x = 0.5, z = 0.5;
    for (let step = 0; step < 15; step++) {
      const res = collider.resolveMove(x, z, x + 0.4, z + 0.4, 0);
      x = res.x;
      z = res.z;
    }
    assert.ok(x <= 1.8 - DEFAULT_PLAYER_RADIUS + 0.06, `clipped wall A: x=${x}`);
    assert.ok(z <= 1.8 - DEFAULT_PLAYER_RADIUS + 0.06, `clipped wall B: z=${z}`);
  });

  it("allows climbing a walkable ramp and snaps floorY upward", () => {
    const collider = new MeshCollider();
    // Gentle ramp rising along +Z: slope angle ~22 deg (cos(22 deg) ~ 0.927 >= 0.6)
    const angle = 0.38; // ~21.8 deg
    const ramp = makeBox(4, 0.2, 8, 0, 1.5, 4, -angle, 0);
    collider.addMesh(ramp);

    // Start near bottom of ramp where top surface is ~0.05..0.5
    let y = 0.2;
    let z = 0.5;
    for (let i = 0; i < 12; i++) {
      const res = collider.resolveMove(0, z, 0, z + 0.4, y, DEFAULT_PLAYER_RADIUS, () => 0);
      assert.ok(res.z > z + 0.2, `ramp blocked climb at step ${i}, z=${z} -> ${res.z}`);
      z = res.z;
      if (res.floorY !== null) y = res.floorY;
    }
    assert.ok(y > 1.5, `expected climbed y > 1.5, got ${y}`);
  });

  it("rejects walking up a steep mountain face (ny < 0.6)", () => {
    const collider = new MeshCollider();
    // Steep 65-degree mountain face (cos(65 deg) ~ 0.42 < 0.6)
    const steepAngle = (65 * Math.PI) / 180;
    const mountain = makeBox(10, 0.4, 8, 0, 3.0, 2.0, -steepAngle, 0);
    collider.addMesh(mountain);

    let z = -1.5;
    for (let i = 0; i < 12; i++) {
      const res = collider.resolveMove(0, z, 0, z + 0.4, 0, DEFAULT_PLAYER_RADIUS, () => 0);
      z = res.z;
    }
    assert.ok(z < 1.0, `player walked through steep mountain face to z=${z}`);
  });

  it("allows walking through a tall doorway and blocks under a low ceiling overhang", () => {
    const collider = new MeshCollider();
    // Floor at y = 0
    collider.addMesh(makeBox(10, 0.2, 10, 0, -0.1, 0));
    // Tall doorway header at y = 2.6 (bottom face at 2.4 > 1.65 clearance)
    collider.addMesh(makeBox(4, 0.4, 0.5, 0, 2.6, 2));
    // Low ceiling overhang at x = 0, z = -2 with bottom face at y = 1.42 (above chest probe 1.25, below 1.65 clearance)
    collider.addMesh(makeBox(4, 0.2, 1.0, 0, 1.52, -2));

    const throughDoor = collider.resolveMove(0, 1.2, 0, 2.0, 0);
    assert.equal(throughDoor.blocked, false);
    assert.ok(Math.abs(throughDoor.z - 2.0) < 0.05);

    const underLow = collider.resolveMove(0, -1.0, 0, -2.0, 0);
    assert.equal(underLow.blocked, true);
    assert.ok(Math.abs(underLow.z - (-1.0)) < 0.05);
  });
});

// Real base-2.glb collision: doorway entry and roof edges.
async function loadBaseCollider(): Promise<MeshCollider> {
  const { GLTFLoader } = await import("three/examples/jsm/loaders/GLTFLoader.js");
  const fs = await import("node:fs");
  const { BASES } = await import("./terrain");
  const { cutBaseDoorway } = await import("../../components/canyonHub/CanyonWorld3D");
  const col = new MeshCollider();
  for (const [i, b] of BASES.entries()) {
    const buf = fs.readFileSync("public/models/canyon/base-2.glb");
    const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
    const scene = await new Promise<THREE.Group>((res, rej) => new GLTFLoader().parse(ab, "", g => res(g.scene), rej));
    scene.scale.setScalar(8.4); scene.rotation.y = i ? Math.PI : 0; scene.position.set(b.x, 0, b.z);
    scene.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(scene); scene.position.y = -box.min.y; scene.updateMatrixWorld(true);
    cutBaseDoorway(scene, b.x, b.z, i === 1);
    col.addObject(scene);
  }
  return col;
}

describe("base-2 mesh collision", () => {
  it("walks up a side ramp, across the porch, and through the doorway to the workstation in both bases", async () => {
    const { BASES, getWalkableHeight } = await import("./terrain");
    const col = await loadBaseCollider();
    for (const b of BASES) {
      const blue = b.team === "blue";
      const W = (lx: number, lz: number) => blue ? { x: b.x - lx, z: b.z - lz } : { x: b.x + lx, z: b.z + lz };
      const local = (p: { x: number; z: number }) => blue ? { lx: b.x - p.x, lz: b.z - p.z } : { lx: p.x - b.x, lz: p.z - b.z };
      for (const rampLX of [-3.1, 3.05]) {
        let p = W(rampLX, 6.4), y = 0.1;
        const route: [number, number][] = [[rampLX, 2.6], [0, 2.4], [0, 0]];
        for (const [tlx, tlz] of route) {
          const t = W(tlx, tlz);
          for (let i = 0; i < 120; i++) {
            const dx = t.x - p.x, dz = t.z - p.z, d = Math.hypot(dx, dz);
            if (d < 0.06) break;
            const st = Math.min(0.1, d);
            const r = col.resolveMove(p.x, p.z, p.x + dx / d * st, p.z + dz / d * st, y, DEFAULT_PLAYER_RADIUS, getWalkableHeight);
            p = { x: r.x, z: r.z };
            const s = col.sampleFloor(p.x, p.z, y);
            y = s.y !== null ? s.y : getWalkableHeight(p.x, p.z, y);
          }
        }
        const end = local(p);
        assert.ok(Math.hypot(end.lx, end.lz) < 0.6, b.team + " ramp " + rampLX + ": expected to reach workstation, ended at " + end.lx.toFixed(2) + "," + end.lz.toFixed(2));
        assert.ok(Math.abs(y - 2.47) < 0.15, b.team + " stands on room floor, y=" + y.toFixed(2));
      }
    }
  });

  it("lets the player walk off the roof edge in every direction instead of hitting an invisible wall", async () => {
    const { BASES, getWalkableHeight } = await import("./terrain");
    const col = await loadBaseCollider();
    for (const b of BASES) {
      const blue = b.team === "blue";
      const W = (lx: number, lz: number) => blue ? { x: b.x - lx, z: b.z - lz } : { x: b.x + lx, z: b.z + lz };
      const cases: [string, number, number, number, number][] = [["+x", 5.5, -3.0, 1, 0], ["-x", -6.0, -2.5, -1, 0], ["back", 2.0, -3.6, 0, -1], ["front", 5.0, -0.4, 0, 1]];
      for (const [name, lx, lz, dlx, dlz] of cases) {
        let p = W(lx, lz), y = 4.86;
        const d = W(lx + dlx, lz + dlz);
        const dx = (d.x - p.x) * 0.12, dz = (d.z - p.z) * 0.12;
        let blockedSteps = 0;
        for (let i = 0; i < 60; i++) {
          const r = col.resolveMove(p.x, p.z, p.x + dx, p.z + dz, y, DEFAULT_PLAYER_RADIUS, getWalkableHeight);
          if (r.blocked && Math.hypot(r.x - p.x, r.z - p.z) < 0.01) blockedSteps++;
          p = { x: r.x, z: r.z };
          const s = col.sampleFloor(p.x, p.z, y);
          const ny = s.y !== null ? s.y : getWalkableHeight(p.x, p.z, y);
          y = ny < y - 0.35 ? Math.max(ny, y - 0.6) : ny;
        }
        assert.ok(y < 1.0, b.team + " roof " + name + ": should drop to the ground, y=" + y.toFixed(2));
        assert.ok(blockedSteps < 30, b.team + " roof " + name + ": invisible wall, blocked " + blockedSteps + " steps");
      }
    }
  });
});

describe("west cliff ridge trail", () => {
  it("stands on the solid visible top of the ridge, level with the rendered surface", async () => {
    const g = globalThis as unknown as { document?: unknown; window?: unknown };
    g.document ??= { createElementNS: () => ({ style: {}, addEventListener() {}, removeEventListener() {} }), createElement: () => ({ width: 0, height: 0, style: {}, getContext: () => null }) };
    g.window ??= { innerWidth: 1200 };
    const { buildCanyonWorld } = await import("../../components/canyonHub/CanyonWorld3D");
    const { CLIFF_RIDGE, getWalkableHeight } = await import("./terrain");
    const renderer = { capabilities: { getMaxAnisotropy: () => 4 } } as unknown as THREE.WebGLRenderer;
    const world = buildCanyonWorld(new THREE.Scene(), [], renderer);
    const trail = world.colliderMeshes.find(m => m.name === "west-cliff-ridge-trail");
    assert.ok(trail, "ridge trail mesh exists");
    assert.equal((trail!.material as THREE.Material).side, THREE.DoubleSide, "ridge top is visible from above");
    const col = new MeshCollider();
    for (const m of world.colliderMeshes) col.addMesh(m);
    const cx = (CLIFF_RIDGE.outerX + CLIFF_RIDGE.innerX) / 2;
    for (const z of [8, 0, -6, -12]) {
      const top = col.raycast(cx, 12, z, 0, -1, 0, 20, "any");
      const s = col.sampleFloor(cx, z, CLIFF_RIDGE.y + 0.1);
      assert.ok(top && Math.abs(top.y - CLIFF_RIDGE.y) < 0.05, "rendered top at z " + z);
      assert.ok(s.y !== null && Math.abs(s.y - top!.y) < 0.05, "feet rest on the rendered top at z " + z);
      assert.ok(Math.abs(getWalkableHeight(cx, z, CLIFF_RIDGE.y) - top!.y) < 0.05);
    }
    let x: number = cx, z = 9, y: number = CLIFF_RIDGE.y;
    for (let i = 0; i < 120; i++) {
      const r = col.resolveMove(x, z, x, z - 0.12, y, DEFAULT_PLAYER_RADIUS, getWalkableHeight);
      x = r.x; z = r.z;
      const s = col.sampleFloor(x, z, y);
      y = s.y ?? getWalkableHeight(x, z, y);
      assert.ok(Math.abs(y - CLIFF_RIDGE.y) < 0.08, "stays on ridge top, y=" + y.toFixed(2) + " z=" + z.toFixed(2));
    }
    assert.ok(z < -4, "walked along the ridge, z=" + z.toFixed(2));
  });
});

describe("base roof ramps: walking underneath", () => {
  async function loadWorld() {
    const g = globalThis as unknown as { document?: unknown; window?: unknown };
    g.document ??= { createElementNS: () => ({ style: {}, addEventListener() {}, removeEventListener() {} }), createElement: () => ({ width: 0, height: 0, style: {}, getContext: () => null }) };
    g.window ??= { innerWidth: 1200 };
    const { buildCanyonWorld } = await import("../../components/canyonHub/CanyonWorld3D");
    const T = await import("./terrain");
    const M = await import("./movement");
    const renderer = { capabilities: { getMaxAnisotropy: () => 4 } } as unknown as THREE.WebGLRenderer;
    const world = buildCanyonWorld(new THREE.Scene(), [], renderer);
    const col = new MeshCollider();
    for (const m of world.colliderMeshes) col.addMesh(m);
    type St = { y: number; velocity: number; grounded: boolean };
    /** Walk in base-local direction (dlx, dlz) with the real 3D movement + floor resolution. */
    const walk = (b: (typeof T.BASES)[number], from: [number, number], dir: [number, number], steps: number, y0?: number, jumpAt = -1) => {
      const w = T.baseWorld(b, from[0], from[1]);
      let p = { x: w.x, z: w.z };
      let st: St = { y: y0 ?? T.terrainHeight(w.x, w.z), velocity: 0, grounded: true };
      const dw = T.baseWorld(b, from[0] + dir[0], from[1] + dir[1]);
      const input = { x: dw.x - w.x, z: dw.z - w.z };
      const path: { lx: number; lz: number; y: number; grounded: boolean }[] = [];
      for (let i = 0; i < steps; i++) {
        p = M.stepPlayer(p, input, 1 / 60, { ...M.DEFAULT_BOUNDS, obstacles: [] }, { playerY: st.y, collider: col });
        const ty = M.resolveWalkableHeight(p.x, p.z, st.y, col);
        st = M.stepVertical(st, 1 / 60, ty, i === jumpAt);
        const l = T.baseLocal(b, p.x, p.z);
        path.push({ lx: l.lx, lz: l.lz, y: st.y, grounded: st.grounded });
      }
      return path;
    };
    return { T, M, col, walk };
  }
  const centers = [-6.8, 6.8];

  it("walks under the tall end of a base ramp from ground level without snapping up", async () => {
    const { T, M, col, walk } = await loadWorld();
    for (const b of T.BASES) for (const c of centers) {
      for (const lz of [-8.4, -9.6, -10.2]) {
        const w = T.baseWorld(b, c, lz);
        const ground = T.terrainHeight(w.x, w.z);
        assert.ok(T.baseRoofRampTop(b, lz, c) > ground + 3, "tall part of the ramp");
        assert.ok(Math.abs(T.getWalkableHeight(w.x, w.z, ground) - ground) < 1e-9, b.team + " analytic floor under ramp stays ground");
        assert.ok(Math.abs(M.resolveWalkableHeight(w.x, w.z, ground, col) - ground) < 0.2, b.team + " mesh floor under ramp stays ground");
      }
      // Cross underneath from one side to the other.
      const path = walk(b, [c + 3.2, -10.2], [-1, 0], 70);
      const end = path[path.length - 1];
      assert.ok(end.lx < c - 2.5, b.team + " crossed under the ramp, lx=" + end.lx.toFixed(2));
      for (const s of path) assert.ok(s.y < T.terrainHeight(b.x, b.z) + 0.3, b.team + " stayed on the ground under the ramp, y=" + s.y.toFixed(2));
      // From the tall end toward the low end, stay on the ground until a support pillar or low headroom stops us.
      const along = walk(b, [c, -9.6], [0, -1], 90);
      for (const s of along) assert.ok(s.y < 0.3, b.team + " under-ramp walk toward low end stayed grounded, y=" + s.y.toFixed(2));
      assert.ok(along[along.length - 1].lz < -10.5, b.team + " walked along underneath the ramp");
    }
  });

  it("walks up a base ramp from its low entrance smoothly to the roof", async () => {
    const { T, walk } = await loadWorld();
    for (const b of T.BASES) for (const c of centers) {
      const path = walk(b, [c, -18.2], [0, 1], 130);
      let prev = -Infinity;
      for (const s of path) { assert.ok(s.y >= prev - 0.08, b.team + " climb never dips"); prev = Math.max(prev, s.y); }
      const end = path[path.length - 1];
      assert.ok(end.lz > -7.4 && Math.abs(end.y - T.BASE_ROOF_Y) < 0.05, b.team + " reached roof, y=" + end.y.toFixed(2));
    }
  });

  it("walks down from the roof onto the ramp and descends smoothly", async () => {
    const { T, walk } = await loadWorld();
    for (const b of T.BASES) for (const c of centers) {
      const path = walk(b, [c, -5.0], [0, -1], 170, T.BASE_ROOF_Y);
      let prev = T.BASE_ROOF_Y;
      for (const s of path) { assert.ok(s.y <= prev + 0.08, b.team + " descent never jumps up"); assert.ok(prev - s.y < 0.4, b.team + " descent has no sudden drop"); prev = s.y; }
      const end = path[path.length - 1];
      assert.ok(end.lz < -17 && end.y < 0.1, b.team + " reached the valley floor, lz=" + end.lz.toFixed(2) + " y=" + end.y.toFixed(2));
    }
  });

  it("blocks walking into the low side of the ramp without snapping to the top", async () => {
    const { T, walk } = await loadWorld();
    for (const b of T.BASES) for (const c of centers) {
      for (const lz of [-15.8, -15.0]) {
        const path = walk(b, [c - 3.2, lz], [1, 0], 60);
        const end = path[path.length - 1];
        assert.ok(end.lx <= c - T.BASE_ROOF_RAMP.halfWidth + 0.05, b.team + " low side of ramp blocks, lx=" + end.lx.toFixed(2));
        for (const s of path) assert.ok(s.y < 0.3, b.team + " not snapped onto low ramp, y=" + s.y.toFixed(2));
      }
    }
  });

  it("lands on the ramp when jumping high enough onto it, and lands back on the ground under the tall end", async () => {
    const { T, M, col, walk } = await loadWorld();
    for (const b of T.BASES) for (const c of centers) {
      // Falling from above the ramp surface onto a mid section.
      const lz = -12.0, w = T.baseWorld(b, c, lz);
      const top = T.baseRoofRampTop(b, lz, c);
      let y = top + 1.2, st = { y, velocity: 0, grounded: false };
      for (let i = 0; i < 60; i++) { const ty = M.resolveWalkableHeight(w.x, w.z, st.y, col); st = M.stepVertical(st, 1 / 60, ty, false); }
      assert.ok(Math.abs(st.y - top) < 0.1 && st.grounded, b.team + " fell onto ramp top " + top.toFixed(2) + ", y=" + st.y.toFixed(2));
      // Airborne just above the surface (feet clear it) counts as landing on it.
      assert.ok(Math.abs(M.resolveWalkableHeight(w.x, w.z, top - 0.5, col) - top) < 0.1);
      // Jumping in place under the tall end comes back down to the ground.
      const under = walk(b, [c, -9.8], [0, 0], 80, undefined, 0);
      assert.ok(Math.max(...under.map(s => s.y)) > 1.0, "jump rose");
      const end = under[under.length - 1];
      assert.ok(end.grounded && end.y < 0.3, b.team + " landed back on the ground under the ramp, y=" + end.y.toFixed(2));
      void y;
    }
  });
});
