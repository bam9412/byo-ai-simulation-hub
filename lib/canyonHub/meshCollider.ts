import * as THREE from "three";

export const WALKABLE_NORMAL_Y = 0.6;
/** Surfaces at least this upward (slopes up to ~63 deg) are ramps; horizontal probes must not treat them as walls. */
export const RAMP_NORMAL_Y = 0.45;
const MAX_STEP_UP = 0.72;
export const DEFAULT_PLAYER_RADIUS = 0.32;
const CELL_SIZE = 2.0;
const EPS = 1e-8;
const KNEE_HEIGHT = 0.55;
const CHEST_HEIGHT = 1.25;
const FLOOR_STEP_UP = 0.7;
const FLOOR_STEP_DOWN = 1.5;
const CEILING_CLEARANCE = 1.65;
const FEELER_ANGLES = [0, 0.55, -0.55, 1.1, -1.1] as const;
const RADIAL_ANGLES = [0, Math.PI * 0.25, Math.PI * 0.5, Math.PI * 0.75, Math.PI, -Math.PI * 0.75, -Math.PI * 0.5, -Math.PI * 0.25] as const;

export type RayHit = {
  t: number;
  x: number;
  y: number;
  z: number;
  nx: number;
  ny: number;
  nz: number;
};

export type RayFilter = "any" | "wall" | "floor" | "ceiling";

export type FloorSample = {
  y: number | null;
  walkable: boolean;
  steepBlocked: boolean;
  ny: number;
};

export type ResolveMoveResult = {
  x: number;
  z: number;
  floorY: number | null;
  blocked: boolean;
};

interface Tri {
  ax: number; ay: number; az: number;
  e1x: number; e1y: number; e1z: number;
  e2x: number; e2y: number; e2z: number;
  nx: number; ny: number; nz: number;
  minX: number; maxX: number;
  minY: number; maxY: number;
  minZ: number; maxZ: number;
}

function cellKey(cx: number, cz: number): number {
  return cx * 100003 + cz;
}

/**
 * Lightweight 2D-XZ spatial-hash triangle collider for static Three.js world meshes.
 * Queries are allocation-free (scratch hit objects + integer stamp deduplication)
 * so it runs smoothly at 60fps on mobile devices and builds cleanly under Turbopack.
 */
export class MeshCollider {
  private tris: Tri[] = [];
  private grid = new Map<number, number[]>();
  private visitedStamp = new Uint32Array(0);
  private queryStamp = 0;

  // Reusable scratch vectors for baking
  private readonly _v0 = new THREE.Vector3();
  private readonly _v1 = new THREE.Vector3();
  private readonly _v2 = new THREE.Vector3();

  // Reusable scratch hit for zero-allocation internal queries
  private readonly _scratchHit: RayHit = { t: 0, x: 0, y: 0, z: 0, nx: 0, ny: 0, nz: 0 };

  get triangleCount(): number {
    return this.tris.length;
  }

  clear(): void {
    this.tris.length = 0;
    this.grid.clear();
    this.visitedStamp = new Uint32Array(0);
    this.queryStamp = 0;
  }

  /** Register a single Three.js Mesh in world space. */
  addMesh(mesh: THREE.Mesh): void {
    const geom = mesh.geometry;
    if (!geom) return;
    const pos = geom.getAttribute("position");
    if (!pos || pos.count < 3) return;
    mesh.updateWorldMatrix(true, false);
    const mat = mesh.matrixWorld;
    const index = geom.getIndex();
    const count = index ? index.count : pos.count;

    for (let i = 0; i + 2 < count; i += 3) {
      const i0 = index ? index.getX(i) : i;
      const i1 = index ? index.getX(i + 1) : i + 1;
      const i2 = index ? index.getX(i + 2) : i + 2;
      this._v0.fromBufferAttribute(pos, i0).applyMatrix4(mat);
      this._v1.fromBufferAttribute(pos, i1).applyMatrix4(mat);
      this._v2.fromBufferAttribute(pos, i2).applyMatrix4(mat);

      const ax = this._v0.x, ay = this._v0.y, az = this._v0.z;
      const e1x = this._v1.x - ax, e1y = this._v1.y - ay, e1z = this._v1.z - az;
      const e2x = this._v2.x - ax, e2y = this._v2.y - ay, e2z = this._v2.z - az;

      const cx = e1y * e2z - e1z * e2y;
      const cy = e1z * e2x - e1x * e2z;
      const cz = e1x * e2y - e1y * e2x;
      const len = Math.hypot(cx, cy, cz);
      if (len < EPS) continue;

      const invLen = 1 / len;
      const tri: Tri = {
        ax, ay, az,
        e1x, e1y, e1z,
        e2x, e2y, e2z,
        nx: cx * invLen,
        ny: cy * invLen,
        nz: cz * invLen,
        minX: Math.min(ax, this._v1.x, this._v2.x),
        maxX: Math.max(ax, this._v1.x, this._v2.x),
        minY: Math.min(ay, this._v1.y, this._v2.y),
        maxY: Math.max(ay, this._v1.y, this._v2.y),
        minZ: Math.min(az, this._v1.z, this._v2.z),
        maxZ: Math.max(az, this._v1.z, this._v2.z),
      };

      const triIdx = this.tris.length;
      this.tris.push(tri);

      const cMinX = Math.floor(tri.minX / CELL_SIZE);
      const cMaxX = Math.floor(tri.maxX / CELL_SIZE);
      const cMinZ = Math.floor(tri.minZ / CELL_SIZE);
      const cMaxZ = Math.floor(tri.maxZ / CELL_SIZE);
      for (let gx = cMinX; gx <= cMaxX; gx++) {
        for (let gz = cMinZ; gz <= cMaxZ; gz++) {
          const k = cellKey(gx, gz);
          let bucket = this.grid.get(k);
          if (!bucket) {
            bucket = [];
            this.grid.set(k, bucket);
          }
          bucket.push(triIdx);
        }
      }
    }

    if (this.visitedStamp.length < this.tris.length) {
      this.visitedStamp = new Uint32Array(Math.max(this.tris.length, this.visitedStamp.length * 2, 256));
    }
  }

  /** Register all visible Meshes inside an Object3D hierarchy (e.g. a loaded GLB scene). */
  addObject(object: THREE.Object3D): void {
    object.updateMatrixWorld(true);
    object.traverse((child) => {
      if ((child as unknown as { isMesh?: boolean }).isMesh === true && child.visible) {
        this.addMesh(child as THREE.Mesh);
      }
    });
  }

  /**
   * Allocation-free raycast against registered triangles.
   * Normal is always oriented against the ray direction (two-sided collision so players
   * cannot clip through back faces of mountains or base walls).
   */
  raycast(
    ox: number, oy: number, oz: number,
    dx: number, dy: number, dz: number,
    maxDist: number,
    filter: RayFilter = "any",
    out: RayHit = this._scratchHit,
  ): RayHit | null {
    if (this.tris.length === 0 || maxDist <= 0) return null;

    let stamp = ++this.queryStamp;
    if (stamp === 0xffffffff) {
      this.visitedStamp.fill(0);
      stamp = this.queryStamp = 1;
    }

    const ex = ox + dx * maxDist;
    const ey = oy + dy * maxDist;
    const ez = oz + dz * maxDist;
    const rMinX = ox < ex ? ox : ex;
    const rMaxX = ox > ex ? ox : ex;
    const rMinY = oy < ey ? oy : ey;
    const rMaxY = oy > ey ? oy : ey;
    const rMinZ = oz < ez ? oz : ez;
    const rMaxZ = oz > ez ? oz : ez;

    const cMinX = Math.floor(rMinX / CELL_SIZE);
    const cMaxX = Math.floor(rMaxX / CELL_SIZE);
    const cMinZ = Math.floor(rMinZ / CELL_SIZE);
    const cMaxZ = Math.floor(rMaxZ / CELL_SIZE);

    let bestT = maxDist + 1;
    let hitTriIdx = -1;

    for (let gx = cMinX; gx <= cMaxX; gx++) {
      for (let gz = cMinZ; gz <= cMaxZ; gz++) {
        const bucket = this.grid.get(cellKey(gx, gz));
        if (!bucket) continue;
        for (let bi = 0; bi < bucket.length; bi++) {
          const ti = bucket[bi];
          if (this.visitedStamp[ti] === stamp) continue;
          this.visitedStamp[ti] = stamp;

          const tri = this.tris[ti];
          if (
            rMaxY < tri.minY || rMinY > tri.maxY ||
            rMaxX < tri.minX || rMinX > tri.maxX ||
            rMaxZ < tri.minZ || rMinZ > tri.maxZ
          ) continue;

          const absNy = tri.ny < 0 ? -tri.ny : tri.ny;
          if (filter === "wall" && absNy >= RAMP_NORMAL_Y) continue;
          if (filter === "floor" && absNy < WALKABLE_NORMAL_Y) continue;
          if (filter === "ceiling" && absNy < 0.35) continue;

          // Möller–Trumbore intersection (two-sided)
          const px = dy * tri.e2z - dz * tri.e2y;
          const py = dz * tri.e2x - dx * tri.e2z;
          const pz = dx * tri.e2y - dy * tri.e2x;
          const det = tri.e1x * px + tri.e1y * py + tri.e1z * pz;
          if (det > -EPS && det < EPS) continue;

          const invDet = 1 / det;
          const tx = ox - tri.ax;
          const ty = oy - tri.ay;
          const tz = oz - tri.az;
          const u = (tx * px + ty * py + tz * pz) * invDet;
          if (u < -1e-6 || u > 1 + 1e-6) continue;

          const qx = ty * tri.e1z - tz * tri.e1y;
          const qy = tz * tri.e1x - tx * tri.e1z;
          const qz = tx * tri.e1y - ty * tri.e1x;
          const v = (dx * qx + dy * qy + dz * qz) * invDet;
          if (v < -1e-6 || u + v > 1 + 1e-6) continue;

          const t = (tri.e2x * qx + tri.e2y * qy + tri.e2z * qz) * invDet;
          if (t >= 0 && t <= maxDist && t < bestT) {
            bestT = t;
            hitTriIdx = ti;
          }
        }
      }
    }

    if (hitTriIdx < 0) return null;
    const tri = this.tris[hitTriIdx];
    const dot = dx * tri.nx + dy * tri.ny + dz * tri.nz;
    const flip = dot > 0 ? -1 : 1;
    out.t = bestT;
    out.x = ox + dx * bestT;
    out.y = oy + dy * bestT;
    out.z = oz + dz * bestT;
    out.nx = tri.nx * flip;
    out.ny = tri.ny * flip;
    out.nz = tri.nz * flip;
    return out;
  }

  /**
   * Sample the highest walkable surface under (x, curY + 0.7) down to (curY - 1.5).
   * Also flags if the highest hit is a steep non-walkable slope (ny < 0.6) above curY + 0.15.
   */
  sampleFloor(x: number, z: number, curY: number): FloorSample {
    if (this.tris.length === 0) {
      return { y: null, walkable: false, steepBlocked: false, ny: 1 };
    }
    const startY = curY + FLOOR_STEP_UP;
    const maxDist = FLOOR_STEP_UP + FLOOR_STEP_DOWN;

    const anyHit = this.raycast(x, startY, z, 0, -1, 0, maxDist, "any");
    if (!anyHit) {
      return { y: null, walkable: false, steepBlocked: false, ny: 1 };
    }
    if (anyHit.ny >= RAMP_NORMAL_Y) {
      // Walkable floor or climbable ramp; a ramp rising faster than a step cannot be climbed.
      if (anyHit.ny < WALKABLE_NORMAL_Y && anyHit.y > curY + MAX_STEP_UP) {
        return { y: null, walkable: false, steepBlocked: true, ny: anyHit.ny };
      }
      return { y: anyHit.y, walkable: true, steepBlocked: false, ny: anyHit.ny };
    }

    // Highest hit was steep (mountain face, wall edge, roof lip).
    const steepY = anyHit.y;
    const steepNy = anyHit.ny;
    const floorHit = this.raycast(x, startY, z, 0, -1, 0, maxDist, "floor");
    if (steepY > curY + MAX_STEP_UP && (!floorHit || steepY > floorHit.y + 0.2)) {
      // Steep face rising well above the feet: cannot climb it.
      return { y: null, walkable: false, steepBlocked: true, ny: steepNy };
    }
    if (floorHit) {
      return { y: floorHit.y, walkable: true, steepBlocked: false, ny: floorHit.ny };
    }
    // Steep lip at or below foot level (roof edge, ridge edge): allow walking off and falling.
    return { y: null, walkable: false, steepBlocked: false, ny: steepNy };
  }

  /** Check whether a low ceiling / overhang blocks standing at (x, floorY, z). */
  hasCeilingBlock(x: number, z: number, floorY: number): boolean {
    if (this.tris.length === 0) return false;
    const startY = floorY + 0.45;
    const maxDist = CEILING_CLEARANCE - 0.45;
    return this.raycast(x, startY, z, 0, 1, 0, maxDist, "ceiling") !== null;
  }

  /**
   * Resolve horizontal movement with 2-iteration wall sliding at knee (y+0.55) and chest (y+1.25),
   * followed by radial depenetration, walkable floor snapping, steep-slope rejection, and ceiling clearance.
   */
  resolveMove(
    fromX: number,
    fromZ: number,
    toX: number,
    toZ: number,
    curY: number,
    radius = DEFAULT_PLAYER_RADIUS,
    fallbackFloor?: (x: number, z: number, y: number) => number,
  ): ResolveMoveResult {
    if (this.tris.length === 0) {
      const fy = fallbackFloor ? fallbackFloor(toX, toZ, curY) : null;
      return { x: toX, z: toZ, floorY: fy, blocked: false };
    }

    let cx = fromX;
    let cz = fromZ;
    let remX = toX - fromX;
    let remZ = toZ - fromZ;
    let blocked = false;
    const probeY0 = curY + KNEE_HEIGHT;
    const probeY1 = curY + CHEST_HEIGHT;

    for (let iter = 0; iter < 2; iter++) {
      const dist = Math.hypot(remX, remZ);
      if (dist < 1e-5) break;
      const ux = remX / dist;
      const uz = remZ / dist;

      let minFrac = 1;
      let hitNx = 0;
      let hitNz = 0;
      let gotHit = false;
      let pushX = 0;
      let pushZ = 0;

      for (let hi = 0; hi < 2; hi++) {
        const py = hi === 0 ? probeY0 : probeY1;
        for (let ai = 0; ai < FEELER_ANGLES.length; ai++) {
          const ang = FEELER_ANGLES[ai];
          const cosA = Math.cos(ang);
          const sinA = Math.sin(ang);
          const rx = ux * cosA - uz * sinA;
          const rz = ux * sinA + uz * cosA;
          const probeDist = dist * Math.max(0.25, cosA) + radius + 0.02;

          const hit = this.raycast(cx, py, cz, rx, 0, rz, probeDist, "wall");
          if (!hit) continue;

          const hLen = Math.hypot(hit.nx, hit.nz);
          if (hLen < 1e-5) continue;
          const hnx = hit.nx / hLen;
          const hnz = hit.nz / hLen;

          const approach = -(ux * hnx + uz * hnz);
          const rayIntoPlane = -(rx * hnx + rz * hnz);
          const dPlane = hit.t * (rayIntoPlane > 0.05 ? rayIntoPlane : 1);

          if (dPlane < radius) {
            const pen = radius - dPlane + 0.005;
            if (pen > Math.hypot(pushX, pushZ)) {
              pushX = hnx * pen;
              pushZ = hnz * pen;
            }
          }

          if (approach <= 1e-4) continue;
          const allowed = (dPlane - radius - 0.008) / (approach * dist);
          const frac = allowed < 0 ? 0 : allowed > 1 ? 1 : allowed;
          if (frac < minFrac) {
            minFrac = frac;
            hitNx = hnx;
            hitNz = hnz;
            gotHit = true;
          }
        }
      }

      if (!gotHit) {
        cx += remX + pushX;
        cz += remZ + pushZ;
        break;
      }

      blocked = true;
      cx += remX * minFrac + pushX;
      cz += remZ * minFrac + pushZ;

      const leftX = remX * (1 - minFrac);
      const leftZ = remZ * (1 - minFrac);
      const dot = leftX * hitNx + leftZ * hitNz;
      if (dot < 0) {
        remX = leftX - dot * hitNx;
        remZ = leftZ - dot * hitNz;
      } else {
        remX = leftX;
        remZ = leftZ;
      }
    }

    // Radial depenetration pass so corners never leak or trap
    for (let pass = 0; pass < 2; pass++) {
      let depX = 0;
      let depZ = 0;
      let maxPen = 0;
      for (let hi = 0; hi < 2; hi++) {
        const py = hi === 0 ? probeY0 : probeY1;
        for (let ai = 0; ai < RADIAL_ANGLES.length; ai++) {
          const ang = RADIAL_ANGLES[ai];
          const rx = Math.cos(ang);
          const rz = Math.sin(ang);
          const hit = this.raycast(cx, py, cz, rx, 0, rz, radius, "wall");
          if (!hit) continue;
          const hLen = Math.hypot(hit.nx, hit.nz);
          if (hLen < 1e-5) continue;
          const hnx = hit.nx / hLen;
          const hnz = hit.nz / hLen;
          const pen = radius - hit.t;
          if (pen > maxPen) {
            maxPen = pen;
            depX = hnx * (pen + 0.005);
            depZ = hnz * (pen + 0.005);
          }
        }
      }
      if (maxPen <= 0.002) break;
      cx += depX;
      cz += depZ;
      blocked = true;
    }

    // Walkable floor & steep-slope validation at destination
    const sample = this.sampleFloor(cx, cz, curY);
    if (sample.steepBlocked) {
      const prevSample = this.sampleFloor(fromX, fromZ, curY);
      const prevY = prevSample.y ?? (fallbackFloor ? fallbackFloor(fromX, fromZ, curY) : null);
      return { x: fromX, z: fromZ, floorY: prevY, blocked: true };
    }

    const fbY = fallbackFloor ? fallbackFloor(cx, cz, curY) : null;
    let floorY: number | null;
    if (sample.y !== null) {
      if (fbY !== null && fbY <= curY + FLOOR_STEP_UP && Math.abs(fbY - sample.y) < 0.35) {
        floorY = Math.max(sample.y, fbY);
      } else {
        floorY = sample.y;
      }
    } else {
      floorY = fbY;
    }

    // Ceiling / low-overhang clearance check
    // Check headroom from the height the player is actually at: when stepping off an edge the floor
    // below may be far down, and an overhang beneath the edge must not act like a wall.
    const checkY = Math.max(floorY ?? curY, curY - 0.4);
    if (this.hasCeilingBlock(cx, cz, checkY)) {
      const prevSample = this.sampleFloor(fromX, fromZ, curY);
      const prevY = prevSample.y ?? (fallbackFloor ? fallbackFloor(fromX, fromZ, curY) : null);
      return { x: fromX, z: fromZ, floorY: prevY, blocked: true };
    }

    return { x: cx, z: cz, floorY, blocked };
  }
}
