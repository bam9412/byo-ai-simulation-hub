import { ROSTER } from "./roster";

export type PatrolPoint = { x: number; z: number };

export type PatrolDef = {
  slug: string;
  base: "red" | "blue";
  /** World units per second along the loop. */
  speed: number;
  /** Seconds to stand and turn at each corner. */
  pause: number;
  /** 0–1 start fraction so the loops are not in step. */
  phase: number;
  home: { x: number; z: number; yaw: number };
  points: PatrolPoint[];
  /** Feet height at a world XZ. Rhee steps off the rock; everyone else stays on deck. */
  deck: (x: number, z: number) => number;
};

export type PatrolState = {
  /** Index of the waypoint currently being walked toward. */
  index: number;
  wait: number;
  yaw: number;
  x: number;
  z: number;
};

type LoopSpec = {
  speed: number;
  pause: number;
  phase: number;
  /** Offsets from the roster post, in world X then Z. */
  offsets: [number, number][];
  /** Ease from the roster deck down to the canyon floor away from the post. */
  slope?: boolean;
};

// Long axis is along the outpost (Z) so the walk reads from the overview camera
// while X stays on the home side of the outpost. Red posts are x < 0.
const LOOPS: Record<string, LoopSpec> = {
  vance: {
    speed: 2.7,
    pause: 1.15,
    phase: 0.08,
    offsets: [
      [0, 0],
      [1.6, 3.6],
      [0.5, 2.8],
      [-0.8, 2.4],
      [-0.4, -3.8],
      [1.8, -2.6],
    ],
  },
  jax: {
    speed: 2.95,
    pause: 1.05,
    phase: 0.41,
    offsets: [
      [0, 0],
      [-2.6, 2.4],
      [-4.8, 0.2],
      [-3.6, -3.0],
      [-1.2, -2.2],
    ],
  },
  mira: {
    speed: 2.5,
    pause: 1.25,
    phase: 0.63,
    offsets: [
      [0, 0],
      [2.0, 2.4],
      [1.0, 5.2],
      [-1.8, 3.4],
      [-1.4, -1.2],
    ],
  },
  orin: {
    speed: 2.9,
    pause: 1.05,
    phase: 0.27,
    offsets: [
      [0, 0],
      [1.4, 1.8],
      [-1.6, 1.4],
      [1.6, -2.2],
      [0.3, -3.0],
      [-2.0, -1.8],
    ],
  },
  nova: {
    speed: 2.65,
    pause: 1.12,
    phase: 0.52,
    offsets: [
      [0, 0],
      [1.5, -2.4],
      [0.4, -3.6],
      [-1.7, -1.4],
      [-1.4, 2.2],
      [1.7, 2.0],
    ],
  },
  // West lane of the red pad, clear of Nova to the east and Orin to the north.
  echo: {
    speed: 2.85,
    pause: 0.8,
    phase: 0.34,
    offsets: [
      [0, 0],
      [0.8, 2.8],
      [-0.5, 1.8],
      [-0.6, -1.2],
      [0.6, -2.8],
      [1.15, -0.6],
    ],
  },
  rhee: {
    speed: 2.6,
    pause: 1.2,
    phase: 0.78,
    slope: true,
    offsets: [
      [0, 0],
      [1.4, 2.0],
      [2.2, 4.4],
      [0.4, 5.8],
      [-1.0, 3.2],
    ],
  },
  // South blue courtyard: north of Rhee's rock and south of Kael's walk.
  sol: {
    speed: 2.8,
    pause: 0.75,
    phase: 0.22,
    offsets: [
      [0, 0],
      [-1.4, 2.6],
      [0.8, 2.2],
      [1.6, 0.4],
      [1.4, -2.2],
      [-0.8, -2.4],
      [-1.6, -0.6],
    ],
  },
  kael: {
    speed: 2.45,
    pause: 1.15,
    phase: 0.15,
    offsets: [
      [0, 0],
      [-1.4, 3.8],
      [-2.0, 0.6],
      [-0.4, -4.2],
      [1.2, -3.0],
      [1.0, 2.6],
    ],
  },
};

function slopeDeck(homeX: number, homeZ: number, high: number, low: number) {
  return (x: number, z: number) => {
    const distance = Math.hypot(x - homeX, z - homeZ);
    if (distance <= 0.55) return high;
    if (distance >= 3.1) return low;
    const k = (distance - 0.55) / (3.1 - 0.55);
    const s = k * k * (3 - 2 * k);
    return high + (low - high) * s;
  };
}

function build(): Record<string, PatrolDef> {
  const out: Record<string, PatrolDef> = {};
  for (const spot of ROSTER) {
    const loop = LOOPS[spot.slug];
    if (!loop) continue;
    out[spot.slug] = {
      slug: spot.slug,
      base: spot.base,
      speed: loop.speed,
      pause: loop.pause,
      phase: loop.phase,
      home: { x: spot.x, z: spot.z, yaw: spot.yaw },
      points: loop.offsets.map(([dx, dz]) => ({ x: spot.x + dx, z: spot.z + dz })),
      deck: loop.slope ? slopeDeck(spot.x, spot.z, spot.deck, 0.02) : () => spot.deck,
    };
  }
  return out;
}

export const PATROLS: Record<string, PatrolDef> = build();

export function dampYaw(current: number, target: number, dt: number, rate: number): number {
  let delta = target - current;
  const turn = Math.PI * 2;
  delta = ((delta + Math.PI) % turn + turn) % turn - Math.PI;
  const k = 1 - Math.exp(-rate * dt);
  return current + delta * k;
}

export function seedPatrol(def: PatrolDef, along: number): PatrolState {
  const points = def.points;
  const lengths: number[] = [];
  let total = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    lengths.push(len);
    total += len;
  }
  let remain = ((along % 1) + 1) % 1 * total;
  for (let i = 0; i < points.length; i++) {
    const len = lengths[i];
    if (remain > len && i < points.length - 1) {
      remain -= len;
      continue;
    }
    const a = points[i];
    const b = points[(i + 1) % points.length];
    const k = len > 0 ? Math.min(1, remain / len) : 0;
    return {
      index: (i + 1) % points.length,
      wait: 0,
      yaw: Math.atan2(b.x - a.x, b.z - a.z),
      x: a.x + (b.x - a.x) * k,
      z: a.z + (b.z - a.z) * k,
    };
  }
  const first = points[0];
  return { index: 0, wait: 0, yaw: def.home.yaw, x: first.x, z: first.z };
}

export function stepPatrol(def: PatrolDef, state: PatrolState, dt: number): { state: PatrolState; moving: boolean } {
  const dest = def.points[state.index] || def.points[0];
  const dx = dest.x - state.x;
  const dz = dest.z - state.z;
  const dist = Math.hypot(dx, dz);
  const face = dist > 0.04 ? Math.atan2(dx, dz) : state.yaw;
  const yaw = dampYaw(state.yaw, face, dt, 8);
  if (state.wait > 0) {
    return { moving: false, state: { ...state, yaw, wait: Math.max(0, state.wait - dt) } };
  }
  if (dist < 0.08) {
    const next = (state.index + 1) % def.points.length;
    return {
      moving: false,
      state: { x: dest.x, z: dest.z, yaw, index: next, wait: def.pause },
    };
  }
  const step = Math.min(dist, def.speed * dt);
  return {
    moving: true,
    state: {
      ...state,
      yaw,
      x: state.x + (dx / dist) * step,
      z: state.z + (dz / dist) * step,
    },
  };
}
