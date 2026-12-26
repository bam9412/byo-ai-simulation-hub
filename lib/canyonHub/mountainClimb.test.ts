import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MOUNTAIN_LAYOUT, getWalkableHeight, terrainHeight, resolveCanyonWallCollision, baseRoofRampAt, BASES, baseWorld, BASE_ROOF_RAMP } from "./terrain";
import { CLIMB_ROUTES, climbRouteWorld, climbRouteHeight, mountainClimbHeight, climbOuterHalfWidth } from "./mountainClimb";
import { MeshCollider } from "./meshCollider";
import { stepPlayer, stepVertical, resolveWalkableHeight, applyClimbSlope, DEFAULT_BOUNDS } from "./movement";

const bounds = { ...DEFAULT_BOUNDS, obstacles: [] };
const dt = 1 / 60;

async function loadWorld(withTalus: boolean) {
  (globalThis as unknown as { self: unknown }).self = globalThis;
  const loader = new GLTFLoader();
  const dir = path.join(process.cwd(), "public", "models", "canyon");
  const models: Record<string, THREE.Group> = {};
  for (const id of ["mountain-1", "mountain-2", "mountain-3", "ridge-cave-1"]) {
    const buf = fs.readFileSync(path.join(dir, id + ".glb"));
    const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
    models[id] = (await new Promise<{ scene: THREE.Group }>((res, rej) => loader.parse(ab, "", res as never, rej))).scene;
  }
  const root = new THREE.Group();
  const place = (id: string, x: number, z: number, scale: number, rot: number) => {
    const m = models[id].clone(true); m.scale.setScalar(scale); m.rotation.y = rot; m.position.set(x, 0, z);
    m.updateMatrixWorld(true); const b = new THREE.Box3().setFromObject(m); m.position.y = -b.min.y; m.updateMatrixWorld(true); root.add(m);
  };
  for (const m of MOUNTAIN_LAYOUT) place(m.id, m.x, m.z, m.scale, m.yaw);
  place("ridge-cave-1", 61, 32, 12, -Math.PI / 2);
  if (withTalus) for (const mesh of buildTalus()) root.add(mesh);
  root.updateMatrixWorld(true);
  const collider = new MeshCollider();
  collider.addObject(root);
  return collider;
}

/** Same mesh construction as CanyonWorld3D's climbable talus/bench builder. */
function buildTalus(): THREE.Mesh[] {
  const out: THREE.Mesh[] = [];
  for (const r of CLIMB_ROUTES) {
    const u0 = r.profile[0][0], u1 = r.profile[r.profile.length - 1][0];
    const nu = Math.ceil((u1 - u0) / 0.22), nv = 22;
    const verts: number[] = [], idx: number[] = []; const grid: number[][] = [];
    for (let iu = 0; iu <= nu; iu++) {
      const u = u0 + (u1 - u0) * iu / nu, outer = climbOuterHalfWidth(r, u); const row: number[] = [];
      for (let iv = 0; iv <= nv; iv++) {
        const v = r.center - outer + 2 * outer * iv / nv; const w = climbRouteWorld(r, u, v);
        const g = terrainHeight(w.x, w.z); const h = climbRouteHeight(r, w.x, w.z) ?? 0;
        const edge = iv === 0 || iv === nv; row.push(verts.length / 3); verts.push(w.x, edge ? g - 0.3 : g + h + 0.015, w.z);
      }
      grid.push(row);
    }
    for (let iu = 0; iu < nu; iu++) for (let iv = 0; iv < nv; iv++) { const a = grid[iu][iv], b = grid[iu + 1][iv], c = grid[iu][iv + 1], d = grid[iu + 1][iv + 1]; idx.push(a, c, b, c, d, b); }
    const skirt = (row: number) => { for (let iv = 0; iv < nv; iv++) { const a = grid[row][iv], b = grid[row][iv + 1]; const base = verts.length / 3; for (const k of [a, b]) verts.push(verts[k * 3], terrainHeight(verts[k * 3], verts[k * 3 + 2]) - 0.4, verts[k * 3 + 2]); idx.push(a, base, b, b, base, base + 1); } };
    skirt(0);
    const geo = new THREE.BufferGeometry(); geo.setAttribute("position", new THREE.Float32BufferAttribute(verts, 3)); geo.setIndex(idx); geo.computeVertexNormals();
    const m = new THREE.Mesh(geo); m.name = "climb-" + r.id; m.updateMatrixWorld(true); out.push(m);
  }
  return out;
}

type Sim = { p: { x: number; z: number }; y: number; maxY: number; minY: number };
function simulate(collider: MeshCollider, start: { x: number; z: number }, input: { x: number; z: number }, seconds: number, jumpEvery = 0, state?: Sim): Sim {
  let p = state ? { ...state.p } : { ...start };
  let v = { y: state ? state.y : resolveWalkableHeight(start.x, start.z, 0, collider), velocity: 0, grounded: true };
  let maxY = v.y, minY = v.y;
  for (let i = 0; i < seconds / dt; i++) {
    const before = p;
    p = stepPlayer(p, input, dt, bounds, { playerY: v.y, collider });
    p = applyClimbSlope(before, p, input, dt, v.y, v.grounded);
    const target = resolveWalkableHeight(p.x, p.z, v.y, collider);
    v = stepVertical(v, dt, target, jumpEvery > 0 && i % Math.round(jumpEvery / dt) === 0);
    maxY = Math.max(maxY, v.y); minY = Math.min(minY, v.y);
  }
  return { p, y: v.y, maxY, minY };
}

test("mountain climb routes rise smoothly from the valley floor to the canyon ledges", () => {
  assert.ok(CLIMB_ROUTES.length >= 4, "climb routes on the canyon rims");
  for (const r of CLIMB_ROUTES) {
    const u0 = r.profile[0][0], u1 = r.profile[r.profile.length - 1][0];
    const toe = climbRouteWorld(r, u0 + 0.05, r.center);
    const toeH = mountainClimbHeight(toe.x, toe.z)! + terrainHeight(toe.x, toe.z);
    assert.ok(Math.abs(toeH - terrainHeight(toe.x, toe.z)) < 0.15, r.id + " starts at ground level");
    let prev = -Infinity, maxRise = 0;
    for (let u = u0; u <= u1; u += 0.1) {
      const w = climbRouteWorld(r, u, r.center);
      const h = terrainHeight(w.x, w.z) + (climbRouteHeight(r, w.x, w.z) ?? 0);
      if (prev !== -Infinity) { assert.ok(h >= prev - 0.03, r.id + " never dips on the way up"); maxRise = Math.max(maxRise, h - prev); }
      prev = h;
    }
    assert.ok(prev > 6, r.id + " reaches the ledge height");
    assert.ok(maxRise < 1.25, r.id + " bench lips are hoppable with a jump");
    // Lower slopes are gentle enough to walk: small rise per 0.1 until about 2.5 high.
    for (let u = u0; u <= u1; u += 0.1) {
      const w = climbRouteWorld(r, u, r.center), w2 = climbRouteWorld(r, u + 0.1, r.center);
      const h = terrainHeight(w.x, w.z) + (climbRouteHeight(r, w.x, w.z) ?? 0);
      const h2 = terrainHeight(w2.x, w2.z) + (climbRouteHeight(r, w2.x, w2.z) ?? 0);
      if (h < 2.3 && h2 < 2.3) assert.ok(h2 - h < 0.2, r.id + " lower slope is walkable");
    }
  }
});

test("players walk up the lower mountain slopes and jump-climb the benches onto the ledges", async () => {
  const collider = await loadWorld(true);
  for (const r of CLIMB_ROUTES) {
    const start = climbRouteWorld(r, r.profile[0][0] - 4, r.center);
    const dir = r.axis === "z" ? { x: 0, z: r.sign } : { x: r.sign, z: 0 };
    const walk = simulate(collider, start, dir, 8, 0);
    assert.ok(walk.y > 2.2 && walk.y < 4.2, r.id + " walking climbs the lower slope to the first bench (y=" + walk.y.toFixed(2) + ")");
    const climb = simulate(collider, start, dir, 4.5, 0.7);
    assert.ok(climb.maxY > 5.8, r.id + " jump-climbing reaches the mountain ledge (max y=" + climb.maxY.toFixed(2) + ")");
    assert.ok(climb.maxY > walk.y + 2.5, r.id + " jumping gains the higher benches");
    // Never falls through the world.
    assert.ok(climb.minY > -1 && walk.minY > -1, r.id + " stays above the canyon floor");
    // Outer rim boundary still holds.
    assert.ok(Math.abs(climb.p.x) <= DEFAULT_BOUNDS.maxX && Math.abs(climb.p.z) <= DEFAULT_BOUNDS.maxZ, r.id + " stays inside the outer bounds");
    // Walk back down to the valley.
    const down = simulate(collider, start, { x: -dir.x, z: -dir.z }, 7, 0, climb);
    assert.ok(down.y < 0.6, r.id + " can walk back down to the valley (y=" + down.y.toFixed(2) + ")");
  }
});

test("standing still on a steep bench face slides gently back instead of sticking", async () => {
  const collider = await loadWorld(true);
  const r = CLIMB_ROUTES.find(q => q.id === "west-bench")!;
  const start = climbRouteWorld(r, r.profile[0][0] - 4, r.center);
  const up = simulate(collider, start, { x: -1, z: 0 }, 2.9, 0.7);
  const stand = simulate(collider, start, { x: 0, z: 0 }, 2, 0, up);
  assert.ok(stand.p.x > up.p.x + 0.2, `slides back down the steep face (up ${up.p.x.toFixed(2)},${up.p.z.toFixed(2)}@${up.y.toFixed(2)} -> stand ${stand.p.x.toFixed(2)},${stand.p.z.toFixed(2)}@${stand.y.toFixed(2)})`);
  assert.ok(stand.y < up.y, "slide lowers the player");
  assert.ok(up.p.x - stand.p.x > -1.5, "slide is gentle");
});

test("outer rim boundary and base roof ramp underpass behaviour are unchanged", () => {
  assert.equal(resolveCanyonWallCollision({ x: 65, z: 0 }, { x: 69, z: 0 }).x, 65.4);
  assert.equal(resolveCanyonWallCollision({ x: 0, z: 51 }, { x: 0, z: 56 }).z, 51.4);
  assert.deepEqual(DEFAULT_BOUNDS, { minX: -66, maxX: 66, minZ: -52, maxZ: 52 });
  for (const b of BASES) {
    for (const c of BASE_ROOF_RAMP.centers) {
      const under = baseWorld(b, c, BASE_ROOF_RAMP.bottomLZ + 1.2);
      const ramp = baseRoofRampAt(under.x, under.z);
      assert.ok(ramp, b.team + " roof ramp footprint");
      if (ramp && ramp.top > terrainHeight(under.x, under.z) + 0.8) {
        assert.ok(Math.abs(getWalkableHeight(under.x, under.z, terrainHeight(under.x, under.z)) - terrainHeight(under.x, under.z)) < 0.05, b.team + " stays on the ground under the raised ramp");
      }
    }
  }
  // The open valley floor is untouched by the climb routes.
  for (const [x, z] of [[0, 0], [10, -10], [-20, 20], [25, 25]] as const) assert.equal(mountainClimbHeight(x, z), null);
});
