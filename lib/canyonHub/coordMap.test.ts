import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import {
  LANDMARKS, clampClassicToFloor, clampGridToFloor, classicToHub, classicWalkable, dirFromYaw, gridToHub, gridWalkable,
  hubToClassic, hubToGrid, mapPoint, mapShot, mapYaw, yawFromHub, yawToHub, type CoordSpace,
} from "./coordMap";

const near = (a: number, b: number, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${a} !~ ${b}`);

describe("coordMap", () => {
  it("maps Red Base, center and Blue Base exactly between all spaces", () => {
    const spaces: CoordSpace[] = ["hub", "classic", "grid"];
    for (let i = 0; i < 3; i++) {
      for (const from of spaces) for (const to of spaces) {
        const p = mapPoint(LANDMARKS[from][i].x, LANDMARKS[from][i].z, from, to);
        near(p.x, LANDMARKS[to][i].x); near(p.z, LANDMARKS[to][i].z);
      }
    }
  });

  it("round trips hub->classic->hub and hub->grid->hub", () => {
    for (const [x, z] of [[-10, 5], [0, 0], [10, -5], [40, 30], [-55, -40]]) {
      const c = hubToClassic(x, z), hc = classicToHub(c.x, c.z);
      near(hc.x, x); near(hc.z, z);
      const g = hubToGrid(x, z), hg = gridToHub(g.x, g.z);
      near(hg.x, x); near(hg.z, z);
    }
  });

  it("puts hub players on the correct side: red on the left, blue on the right", () => {
    assert.ok(hubToGrid(-32, 7).x < hubToGrid(32, -8).x);
    assert.ok(hubToClassic(-32, 7).x < 0 && hubToClassic(32, -8).x > 0);
  });

  it("converts headings so the facing direction maps consistently, and round trips", () => {
    for (const space of ["classic", "grid"] as CoordSpace[]) {
      for (const yaw of [0, 0.7, -2.1, Math.PI / 2, Math.PI, -Math.PI / 2]) {
        const f = dirFromYaw(yaw, "hub");
        const tip = mapPoint(f.dx, f.dz, "hub", space), org = mapPoint(0, 0, "hub", space);
        const mapped = dirFromYaw(yawFromHub(yaw, space), space);
        const vx = tip.x - org.x, vz = tip.z - org.z, vl = Math.hypot(vx, vz);
        near(mapped.dx, vx / vl, 1e-9); near(mapped.dz, vz / vl, 1e-9);
        const back = yawToHub(yawFromHub(yaw, space), space);
        near(Math.atan2(Math.sin(back - yaw), Math.cos(back - yaw)), 0, 1e-9);
      }
    }
    // hub yaw 0 faces -Z; classic yaw PI faces -Z; with no x-shear in classic, they correspond.
    near(Math.abs(yawFromHub(0, "classic")), 0, 1e-9);
  });

  it("keeps shot directions unit length and round trips origins", () => {
    const shot = { id: "s1", ox: -10, oy: 1.2, oz: 5, dx: 0.6, dy: 0.1, dz: -0.79, t: 123 };
    for (const space of ["classic", "grid"] as CoordSpace[]) {
      const s = mapShot(shot, "hub", space);
      near(Math.hypot(s.dx, s.dy, s.dz), 1, 1e-9);
      assert.equal(s.id, "s1"); assert.equal(s.oy, 1.2);
      const b = mapShot(s, space, "hub");
      near(b.ox, shot.ox, 1e-9); near(b.oz, shot.oz, 1e-9);
      const l = Math.hypot(shot.dx, shot.dy, shot.dz);
      near(b.dx, shot.dx / l, 1e-9); near(b.dz, shot.dz / l, 1e-9);
    }
  });

  it("clamps blocked grid positions to the nearest walkable floor tile", () => {
    const w = 48, h = 32, cells = new Uint8Array(w * h);
    for (let x = 0; x < w; x++) { cells[x] = 1; cells[x + (h - 1) * w] = 1; }
    for (let z = 0; z < h; z++) { cells[z * w] = 1; cells[w - 1 + z * w] = 1; }
    cells[20 + 15 * w] = 1;
    const open = clampGridToFloor({ w, h, cells }, 10.5, 10.5);
    near(open.x, 10.5); near(open.z, 10.5);
    const wall = clampGridToFloor({ w, h, cells }, 20.5, 15.5);
    assert.ok(gridWalkable({ w, h, cells }, wall.x, wall.z));
    assert.ok(Math.hypot(wall.x - 20.5, wall.z - 15.5) < 2);
    const outside = clampGridToFloor({ w, h, cells }, -5, 100);
    assert.ok(gridWalkable({ w, h, cells }, outside.x, outside.z));
  });

  it("clamps blocked Classic board positions out of bunkers and bounds", () => {
    assert.ok(classicWalkable(0, 0));
    const inBunker = clampClassicToFloor(-14.5, 0);
    assert.ok(classicWalkable(inBunker.x, inBunker.z));
    const far = clampClassicToFloor(200, 200);
    assert.ok(classicWalkable(far.x, far.z));
    const jeep = clampClassicToFloor(1.6, 5.4);
    assert.ok(classicWalkable(jeep.x, jeep.z));
  });
});
