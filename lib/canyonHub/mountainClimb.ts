/**
 * Climbable canyon hillsides: rocky talus fans and stepped sandstone benches built against the
 * mountain feet, so players can walk up the lower slopes and scramble/jump up the benches onto the
 * natural ledges partway up the canyon mountains (classic the canyon hill climbing).
 *
 * Each route is a height profile along one outward axis (u, pointing from the valley into the
 * mountain) across a lateral span (v), with rocky buttress sides that flare out toward the valley.
 * The same profile drives the rendered mesh (CanyonWorld3D) and the walkable height (getWalkableHeight).
 */

export type ClimbPoint = readonly [u: number, y: number];
export type ClimbRoute = {
  id: string;
  axis: "x" | "z";
  /** +1 when u grows with the axis coordinate, -1 when the mountain lies toward negative coordinates. */
  sign: 1 | -1;
  /** Lateral center. */
  center: number;
  /** Lateral half width of the walkable top. */
  halfWidth: number;
  /** Extra width of the rocky buttress sides at the valley toe (they narrow toward the mountain). */
  flare: number;
  /** Bench lip height; rises up to this are scrambled/hopped rather than walked. */
  lip: number;
  /** Height profile from the valley toe (u0) to where it meets the mountain ledge (u1). */
  profile: readonly ClimbPoint[];
};

export const CLIMB_ROUTES: readonly ClimbRoute[] = [
  // South rim: talus fan up to the broad y~7 sandstone bench.
  { id: "south-bench", axis: "z", sign: 1, center: 0, halfWidth: 3.4, flare: 2.2, lip: 0.8,
    profile: [[40.5, 0], [43.6, 1.5], [45.0, 2.5], [46.0, 3.3], [46.2, 4.35], [47.2, 5.1], [47.4, 6.15], [48.4, 6.8], [49.0, 7.0]] },
  // South-west rim: rocky slope onto the y~6.5 bench.
  { id: "south-west-bench", axis: "z", sign: 1, center: -39, halfWidth: 3.0, flare: 1.8, lip: 0.8,
    profile: [[41.8, 0], [44.6, 1.5], [45.8, 2.5], [46.5, 3.1], [46.7, 4.15], [47.6, 4.8], [47.8, 5.85], [48.7, 6.6], [49.1, 6.9]] },
  // North rim: long talus slope that steepens into a scramble near the y~7 bench.
  { id: "north-bench", axis: "z", sign: -1, center: -32.5, halfWidth: 2.8, flare: 2.0, lip: 0.8,
    profile: [[38.8, 0], [41.6, 1.6], [42.8, 2.6], [43.6, 3.4], [43.8, 4.45], [44.5, 5.3], [44.7, 6.35], [45.4, 7.0], [45.8, 7.2]] },
  // North-east rim: benched climb onto the y~7 shelf.
  { id: "north-east-bench", axis: "z", sign: -1, center: 22.5, halfWidth: 2.4, flare: 1.6, lip: 0.8,
    profile: [[42.8, 0], [45.4, 1.5], [46.6, 2.5], [47.2, 3.2], [47.4, 4.25], [48.1, 4.9], [48.3, 5.95], [49.0, 6.9], [49.4, 7.2]] },
  // East rim: talus and benches up to the y~7 ledge.
  { id: "east-bench", axis: "x", sign: 1, center: -22, halfWidth: 2.2, flare: 1.6, lip: 0.8,
    profile: [[54.0, 0], [57.0, 1.6], [58.4, 2.6], [59.2, 3.4], [59.4, 4.45], [60.2, 5.1], [60.4, 6.15], [61.2, 7.1], [61.8, 7.4]] },
  // West rim (south of the cliff ridge trail): talus up to the y~8 ledge.
  { id: "west-bench", axis: "x", sign: -1, center: 29.5, halfWidth: 2.6, flare: 1.8, lip: 0.8,
    profile: [[49.8, 0], [52.6, 1.6], [53.8, 2.6], [54.5, 3.4], [54.7, 4.45], [55.4, 5.3], [55.6, 6.35], [56.5, 7.7], [57.0, 8.1]] },
] as const;

const clamp01 = (t: number) => Math.max(0, Math.min(1, t));
const smooth = (t: number) => { const c = clamp01(t); return c * c * (3 - 2 * c); };

export function climbRouteCoords(r: ClimbRoute, x: number, z: number): { u: number; v: number } {
  return r.axis === "z" ? { u: z * r.sign, v: x } : { u: x * r.sign, v: z };
}
export function climbRouteWorld(r: ClimbRoute, u: number, v: number): { x: number; z: number } {
  return r.axis === "z" ? { x: v, z: u * r.sign } : { x: u * r.sign, z: v };
}

/** Top height of the route profile at outward distance u (terrain-relative), before lateral shaping. */
export function climbProfileAt(r: ClimbRoute, u: number): number {
  const p = r.profile;
  if (u <= p[0][0]) return p[0][1];
  if (u >= p[p.length - 1][0]) return p[p.length - 1][1];
  for (let i = 0; i < p.length - 1; i++) {
    const [u0, y0] = p[i], [u1, y1] = p[i + 1];
    if (u > u1) continue;
    const t = (u - u0) / (u1 - u0);
    // Bench lips (short, tall rises) stay crisp; long runs ease in and out.
    const lip = u1 - u0 <= r.lip && y1 - y0 > 0.6;
    return y0 + (y1 - y0) * (lip ? t : smooth(t));
  }
  return p[p.length - 1][1];
}

/** Lateral half width of the walkable top, slightly wider toward the valley. */
function topHalfWidth(r: ClimbRoute, u: number): number {
  const u0 = r.profile[0][0], u1 = r.profile[r.profile.length - 1][0];
  return r.halfWidth + 0.6 * (1 - clamp01((u - u0) / (u1 - u0)));
}
/** Outer edge of the rocky buttress side at u. */
export function climbOuterHalfWidth(r: ClimbRoute, u: number): number {
  const u0 = r.profile[0][0], u1 = r.profile[r.profile.length - 1][0];
  return topHalfWidth(r, u) + 0.5 + r.flare * (1 - clamp01((u - u0) / (u1 - u0)));
}

/** Small rocky unevenness on the slopes (kept tiny so feet track it smoothly). */
function roughness(x: number, z: number): number {
  return Math.sin(x * 1.7 + z * 1.1) * 0.035 + Math.sin(x * 3.1 - z * 2.3) * 0.02;
}

/**
 * Surface height of a climb route at (x, z) above the valley floor, or null outside its footprint.
 * Callers add terrainHeight(x, z).
 */
export function climbRouteHeight(r: ClimbRoute, x: number, z: number): number | null {
  const { u, v } = climbRouteCoords(r, x, z);
  const u0 = r.profile[0][0], u1 = r.profile[r.profile.length - 1][0];
  if (u < u0 || u > u1) return null;
  const dv = Math.abs(v - r.center);
  const top = topHalfWidth(r, u), outer = climbOuterHalfWidth(r, u);
  if (dv > outer) return null;
  const h = climbProfileAt(r, u);
  if (dv <= top) return Math.max(0, h + roughness(x, z) * Math.min(1, h));
  // Buttress sides fall from the top edge down to the valley floor.
  const t = (dv - top) / (outer - top);
  const rough = Math.sin(u * 2.3 + v * 1.9) * 0.12 * t * (1 - t) * 4;
  return Math.max(0, h * (1 - Math.pow(t, 1.3)) - 0.02 + rough * Math.min(1, h));
}

/** Highest climb-route surface at (x, z) above the valley floor, or null if none. */
export function mountainClimbHeight(x: number, z: number): number | null {
  let best: number | null = null;
  for (const r of CLIMB_ROUTES) {
    const h = climbRouteHeight(r, x, z);
    if (h !== null && (best === null || h > best)) best = h;
  }
  return best;
}

/** Route whose walkable top (not buttress side) contains (x, z), if any. */
export function climbRouteTopAt(x: number, z: number): ClimbRoute | null {
  for (const r of CLIMB_ROUTES) {
    const { u, v } = climbRouteCoords(r, x, z);
    const u0 = r.profile[0][0], u1 = r.profile[r.profile.length - 1][0];
    if (u >= u0 && u <= u1 && Math.abs(v - r.center) <= topHalfWidth(r, u)) return r;
  }
  return null;
}

/** Upward slope (rise over run) of the climb surface at (x, z) along the route axis, signed toward +u. */
export function climbSlopeAt(x: number, z: number): { route: ClimbRoute; grade: number } | null {
  const r = climbRouteTopAt(x, z);
  if (!r) return null;
  const e = 0.25;
  const a = climbRouteCoords(r, x, z);
  const p0 = climbRouteWorld(r, a.u - e, a.v), p1 = climbRouteWorld(r, a.u + e, a.v);
  const h0 = climbRouteHeight(r, p0.x, p0.z) ?? 0;
  const h1 = climbRouteHeight(r, p1.x, p1.z) ?? 0;
  return { route: r, grade: (h1 - h0) / (2 * e) };
}
