import { describe, it } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { MeshCollider } from "./meshCollider";
import { BASES, BASE_ROOM, baseLocal, baseWorld, terrainHeight } from "./terrain";
import { BOT_RADIUS, createBotNav, insideAnyCircle, pushOutOfBases, stepBot, type BotMoveWorld, type Circle, type Vec2 } from "./botObstacles";

function makeBox(w: number, h: number, d: number, x: number, y: number, z: number): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d));
  m.position.set(x, y, z);
  m.updateMatrixWorld(true);
  return m;
}

type Sim = { pos: Vec2; path: Vec2[]; minTargetDist: number };
function simulate(start: Vec2, target: Vec2, world: BotMoveWorld, seconds: number, speed = 0.72, seed = 0): Sim {
  const nav = createBotNav(seed);
  let pos = { ...start };
  const path: Vec2[] = [pos];
  let minTargetDist = Math.hypot(target.x - pos.x, target.z - pos.z);
  const dt = 1 / 60;
  for (let t = 0; t < seconds; t += dt) {
    const r = stepBot(pos, target, dt, speed, nav, world);
    pos = { x: r.x, z: r.z };
    path.push(pos);
    minTargetDist = Math.min(minTargetDist, Math.hypot(target.x - pos.x, target.z - pos.z));
  }
  return { pos, path, minTargetDist };
}

const rocks: Circle[] = [
  { x: -10, z: -14, r: 1.8 * 1.05 }, { x: 12, z: -16, r: 2.0 * 1.05 }, { x: -14, z: 20, r: 1.7 * 1.05 }, { x: 20, z: 18, r: 2.1 * 1.05 },
];
const trees: Circle[] = [
  { x: 0, z: 30, r: 0.55 * 0.8 }, { x: 6, z: -28, r: 0.55 * 1.2 }, { x: -40, z: -30, r: 0.55 },
];

describe("bot obstacle collision", () => {
  it("bots cannot walk through valley rocks", () => {
    for (const rock of rocks) {
      for (const ang of [0, 0.7, 1.9, 3.3, 4.8]) {
        const start = { x: rock.x + Math.cos(ang) * (rock.r + 5), z: rock.z + Math.sin(ang) * (rock.r + 5) };
        const target = { x: rock.x - Math.cos(ang) * (rock.r + 5), z: rock.z - Math.sin(ang) * (rock.r + 5) };
        const sim = simulate(start, target, { obstacles: rocks, y: 0 }, 30);
        for (const p of sim.path) assert.ok(!insideAnyCircle(p, [rock], BOT_RADIUS), `bot entered rock at ${p.x},${p.z}`);
      }
    }
  });

  it("bots cannot walk through tree trunks", () => {
    for (const tree of trees) {
      for (const ang of [0.3, 2.2, 4.1]) {
        const start = { x: tree.x + Math.cos(ang) * 4, z: tree.z + Math.sin(ang) * 4 };
        const target = { x: tree.x - Math.cos(ang) * 4, z: tree.z - Math.sin(ang) * 4 };
        const sim = simulate(start, target, { obstacles: trees, y: 0 }, 20);
        for (const p of sim.path) assert.ok(!insideAnyCircle(p, [tree], BOT_RADIUS), `bot entered tree at ${p.x},${p.z}`);
      }
    }
  });

  it("bots steer around a rock between them and the target instead of getting stuck", () => {
    for (const rock of rocks) {
      const start = { x: rock.x - rock.r - 5, z: rock.z };
      const target = { x: rock.x + rock.r + 5, z: rock.z };
      for (const seed of [0, 1]) {
        const sim = simulate(start, target, { obstacles: rocks, y: 0 }, 40, 0.72, seed);
        assert.ok(sim.minTargetDist < 0.5, `seed ${seed}: closest approach to target was ${sim.minTargetDist}`);
        for (const p of sim.path) assert.ok(!insideAnyCircle(p, rocks, BOT_RADIUS));
      }
    }
  });

  it("bots steer around a tree and a tight rock/tree cluster", () => {
    const cluster: Circle[] = [{ x: 0, z: 0, r: 2 }, { x: 3.2, z: 2.4, r: 0.6 }, { x: 3.0, z: -2.6, r: 0.6 }, { x: -1, z: 4, r: 0.5 }];
    const sim = simulate({ x: -7, z: 0.2 }, { x: 8, z: 0 }, { obstacles: cluster, y: 0 }, 45);
    assert.ok(sim.minTargetDist < 0.5, `closest approach ${sim.minTargetDist}`);
    for (const p of sim.path) assert.ok(!insideAnyCircle(p, cluster, BOT_RADIUS));
  });

  it("bots cannot walk through base walls (mesh collider) and go around to the doorway", () => {
    const b = BASES[0];
    const collider = new MeshCollider();
    // West side wall of the base: outer face at local -bodyHalfX.
    const c = baseWorld(b, -b.bodyHalfX + 0.45, 0);
    const wall = makeBox(0.9, 4.5, b.bodyHalfZ * 2, c.x, 2.5, c.z);
    // baseWorld may be rotated; align the box with the base yaw by checking local axes.
    const a = baseWorld(b, 0, 0), e = baseWorld(b, 1, 0);
    wall.rotation.y = Math.atan2(-(e.z - a.z), e.x - a.x);
    wall.updateMatrixWorld(true);
    collider.addMesh(wall);
    const start = baseWorld(b, -b.bodyHalfX - 4, 0);
    const target = baseWorld(b, -b.bodyHalfX + 4, 0);
    const world: BotMoveWorld = { obstacles: [], collider, y: terrainHeight(start.x, start.z) };
    const sim = simulate(start, target, world, 60);
    for (const p of sim.path) {
      const l = baseLocal(b, p.x, p.z);
      const insideWallSlab = l.lx > -b.bodyHalfX - BOT_RADIUS + 0.05 && l.lx < -b.bodyHalfX + 0.9 + BOT_RADIUS - 0.05 && Math.abs(l.lz) < b.bodyHalfZ;
      assert.ok(!insideWallSlab, `bot inside west wall at local ${l.lx},${l.lz}`);
    }
  });

  it("bots cannot walk through base walls via the analytic base collision", () => {
    for (const b of BASES) {
      // Approach the back wall (-lz side) from outside, straight in.
      const start = baseWorld(b, 3, -b.bodyHalfZ - 5);
      const target = baseWorld(b, 3, 0);
      const sim = simulate(start, target, { obstacles: [], y: terrainHeight(start.x, start.z) }, 30);
      for (const p of sim.path) {
        const l = baseLocal(b, p.x, p.z);
        const inBody = Math.abs(l.lx) < b.bodyHalfX - 0.05 && Math.abs(l.lz) < b.bodyHalfZ - 0.05;
        // Bots stay outside bases entirely (they route around), so any point inside the footprint is a clip.
        if (inBody) assert.ok(false, `bot inside back wall of ${b.team} base at local ${l.lx},${l.lz}`);
      }
    }
  });

  it("bots still walk straight to a clear target", () => {
    const sim = simulate({ x: 0, z: 0 }, { x: 5, z: 3 }, { obstacles: [], y: 0 }, 15);
    assert.ok(Math.hypot(sim.pos.x - 5, sim.pos.z - 3) < 0.2);
  });
});


describe("bots route around bases", () => {
  const W = (b: typeof BASES[number], lx: number, lz: number) => baseWorld(b, lx, lz);
  it("bots walk around Red and Blue bases (including back roof ramps) to a target on the far side", () => {
    const cases: [number, number, number, number][] = [[-14, 0, 14, 0], [0, -13, 0, 13], [-13, -4, 13, 3], [1, -19, -6, 12], [3, -20, -3, 12], [8, -17, -8, 12]];
    for (const b of BASES) for (const [sx, sz, tx, tz] of cases) {
      const start = W(b, sx, sz), target = W(b, tx, tz);
      const sim = simulate(start, target, { obstacles: [], y: 0 }, 120);
      assert.ok(sim.minTargetDist < 0.5, b.team + " " + [sx, sz, tx, tz] + ": closest " + sim.minTargetDist.toFixed(2));
      for (const p of sim.path) {
        assert.ok(!pushOutOfBases(p, BOT_RADIUS - 0.05).hit, b.team + " bot entered base keep-out at " + p.x.toFixed(2) + "," + p.z.toFixed(2));
        const l = baseLocal(b, p.x, p.z);
        assert.ok(!(Math.abs(l.lx) < b.bodyHalfX && Math.abs(l.lz) < b.bodyHalfZ), "bot inside base footprint");
      }
    }
  });

  it("no bot home position starts inside a base keep-out zone", async () => {
    const { hubStations } = await import("./stations");
    for (const st of hubStations().filter(s => s.kind === "bot")) {
      assert.ok(!pushOutOfBases({ x: st.x, z: st.z }, BOT_RADIUS).hit, st.slug + " starts inside base keep-out");
    }
  });

  it("wander targets are never placed inside bases or roof ramps", async () => {
    const { safeWanderPoint } = await import("./wander");
    for (const b of BASES) {
      const home = { x: b.x + 14, z: b.z - 12, level: "ground" as const, base: b.team, slug: "mira" };
      for (let i = 0; i < 200; i++) {
        const p = safeWanderPoint(home, { x: b.x + (Math.random() - 0.5) * 30, z: b.z + (Math.random() - 0.5) * 30 }, [], 30);
        assert.ok(!pushOutOfBases(p, BOT_RADIUS + 0.25).hit, "wander target inside base " + JSON.stringify(p));
      }
    }
  });
});
