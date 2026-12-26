import assert from "node:assert/strict";
import test from "node:test";
import { PATROLS, seedPatrol, stepPatrol, type PatrolState } from "./patrol";
import { ROSTER } from "./roster";

const RED = new Set(["vance", "jax", "mira", "orin", "nova", "echo"]);
const BLUE = new Set(["rhee", "kael", "sol"]);

function travel(slug: string, seconds: number, dt = 1 / 60) {
  const def = PATROLS[slug];
  let state = seedPatrol(def, def.phase);
  let walked = 0;
  let maxFromHome = Math.hypot(state.x - def.home.x, state.z - def.home.z);
  let minX = state.x;
  let maxX = state.x;
  for (let t = 0; t < seconds; t += dt) {
    const prev = state;
    const stepped = stepPatrol(def, state, dt);
    state = stepped.state;
    walked += Math.hypot(state.x - prev.x, state.z - prev.z);
    maxFromHome = Math.max(maxFromHome, Math.hypot(state.x - def.home.x, state.z - def.home.z));
    minX = Math.min(minX, state.x);
    maxX = Math.max(maxX, state.x);
  }
  return { state, walked, maxFromHome, minX, maxX };
}

test("every roster bot has a patrol on its own side of the outpost", () => {
  assert.equal(Object.keys(PATROLS).length, ROSTER.length);
  for (const spot of ROSTER) {
    const def = PATROLS[spot.slug];
    assert.ok(def, spot.slug);
    assert.equal(def.base, spot.base);
    assert.equal(def.home.x, spot.x);
    assert.equal(def.home.z, spot.z);
    assert.ok(def.points.length >= 4);
    assert.ok(def.speed >= 1.8);
    for (const point of def.points) {
      const reach = Math.hypot(point.x - spot.x, point.z - spot.z);
      assert.ok(reach < 6.5, `${spot.slug} waypoint is ${reach.toFixed(2)} from home`);
      if (RED.has(spot.slug)) assert.ok(point.x < 0.5, `${spot.slug} crossed toward blue at x=${point.x}`);
      if (BLUE.has(spot.slug)) assert.ok(point.x > 4, `${spot.slug} crossed toward red at x=${point.x}`);
    }
  }
});

test("each bot covers visible ground within a few seconds and stays on side", () => {
  for (const spot of ROSTER) {
    const run = travel(spot.slug, 8);
    assert.ok(run.walked > 10, `${spot.slug} only walked ${run.walked.toFixed(2)}`);
    assert.ok(run.maxFromHome > 2.4, `${spot.slug} stayed within ${run.maxFromHome.toFixed(2)} of home`);
    if (RED.has(spot.slug)) assert.ok(run.maxX < 0.5, `${spot.slug} max x ${run.maxX}`);
    if (BLUE.has(spot.slug)) assert.ok(run.minX > 4, `${spot.slug} min x ${run.minX}`);
  }
});

test("rhee steps off the rock onto the canyon floor and the others keep their deck", () => {
  const rhee = PATROLS.rhee;
  assert.equal(rhee.deck(rhee.home.x, rhee.home.z), 1.82);
  const far = rhee.points.reduce((best, point) => {
    const reach = Math.hypot(point.x - rhee.home.x, point.z - rhee.home.z);
    return reach > best.reach ? { point, reach } : best;
  }, { point: rhee.points[0], reach: 0 });
  assert.ok(far.reach > 3.1);
  assert.ok(rhee.deck(far.point.x, far.point.z) < 0.05);
  for (const slug of ["vance", "jax", "mira", "orin", "nova", "echo", "kael", "sol"]) {
    const def = PATROLS[slug];
    const spot = ROSTER.find((item) => item.slug === slug)!;
    for (const point of def.points) assert.equal(def.deck(point.x, point.z), spot.deck);
  }
});

test("red patrols leave a gap so the outpost can hold every red bot", () => {
  const reds = ROSTER.filter((spot) => spot.base === "red");
  assert.ok(reds.length >= 5);
  for (let i = 0; i < reds.length; i++) {
    for (let j = i + 1; j < reds.length; j++) {
      const a = PATROLS[reds[i].slug];
      const b = PATROLS[reds[j].slug];
      let nearest = Infinity;
      for (const left of a.points) {
        for (const right of b.points) nearest = Math.min(nearest, Math.hypot(left.x - right.x, left.z - right.z));
      }
      assert.ok(nearest >= 2, `${a.slug} and ${b.slug} patrols come within ${nearest.toFixed(2)}`);
    }
  }
});

test("a patrol returns to its loop instead of drifting", () => {
  const def = PATROLS.vance;
  let state: PatrolState = seedPatrol(def, 0);
  let visits = 0;
  for (let i = 0; i < 60 * 40; i++) {
    const before = state.index;
    state = stepPatrol(def, state, 1 / 60).state;
    if (state.index !== before) visits += 1;
  }
  assert.ok(visits > def.points.length);
  const home = def.points[0];
  let nearest = Infinity;
  state = seedPatrol(def, 0);
  for (let i = 0; i < 60 * 30; i++) {
    state = stepPatrol(def, state, 1 / 60).state;
    nearest = Math.min(nearest, Math.hypot(state.x - home.x, state.z - home.z));
  }
  assert.ok(nearest < 0.2);
});
