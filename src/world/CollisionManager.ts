/**
 * Lightweight static collision world made of axis-aligned boxes and ramps.
 * Uses a uniform XZ spatial hash so queries stay cheap as the world grows.
 */
export interface AABB {
  minX: number; minY: number; minZ: number;
  maxX: number; maxY: number; maxZ: number;
  /** If false the box is only a walkable surface / camera blocker, not a wall. */
  solid?: boolean;
  tag?: string;
}

export interface Ramp {
  minX: number; maxX: number; minZ: number; maxZ: number;
  /** Axis along which the ramp rises and direction (+1 rises toward +axis). */
  axis: 'x' | 'z';
  dir: 1 | -1;
  y0: number; // height at low end
  y1: number; // height at high end
}

export interface Volume {
  minX: number; minY: number; minZ: number;
  maxX: number; maxY: number; maxZ: number;
  tag: string;
}

const CELL = 4;

export class CollisionManager {
  boxes: AABB[] = [];
  ramps: Ramp[] = [];
  volumes: Volume[] = [];
  private grid = new Map<number, number[]>();
  private stamp = 0;
  private stamps: number[] = [];

  private key(cx: number, cz: number): number {
    return (cx + 512) * 4096 + (cz + 512);
  }

  addBox(b: AABB): void {
    const idx = this.boxes.length;
    this.boxes.push(b);
    this.stamps.push(0);
    const x0 = Math.floor(b.minX / CELL), x1 = Math.floor(b.maxX / CELL);
    const z0 = Math.floor(b.minZ / CELL), z1 = Math.floor(b.maxZ / CELL);
    for (let x = x0; x <= x1; x++) {
      for (let z = z0; z <= z1; z++) {
        const k = this.key(x, z);
        let arr = this.grid.get(k);
        if (!arr) { arr = []; this.grid.set(k, arr); }
        arr.push(idx);
      }
    }
  }

  addRamp(r: Ramp): void { this.ramps.push(r); }
  addVolume(v: Volume): void { this.volumes.push(v); }

  /** Boxes whose XZ footprint touches the rectangle. */
  query(minX: number, minZ: number, maxX: number, maxZ: number, out: AABB[] = []): AABB[] {
    out.length = 0;
    this.stamp++;
    const x0 = Math.floor(minX / CELL), x1 = Math.floor(maxX / CELL);
    const z0 = Math.floor(minZ / CELL), z1 = Math.floor(maxZ / CELL);
    for (let x = x0; x <= x1; x++) {
      for (let z = z0; z <= z1; z++) {
        const arr = this.grid.get(this.key(x, z));
        if (!arr) continue;
        for (const i of arr) {
          if (this.stamps[i] === this.stamp) continue;
          this.stamps[i] = this.stamp;
          const b = this.boxes[i];
          if (b.maxX < minX || b.minX > maxX || b.maxZ < minZ || b.minZ > maxZ) continue;
          out.push(b);
        }
      }
    }
    return out;
  }

  rampHeight(r: Ramp, x: number, z: number): number | null {
    if (x < r.minX || x > r.maxX || z < r.minZ || z > r.maxZ) return null;
    let t = r.axis === 'x' ? (x - r.minX) / (r.maxX - r.minX) : (z - r.minZ) / (r.maxZ - r.minZ);
    if (r.dir < 0) t = 1 - t;
    return r.y0 + (r.y1 - r.y0) * t;
  }

  private tmp: AABB[] = [];

  /**
   * Highest walkable surface under a circle whose top is at or below maxTop.
   * Returns -Infinity when nothing is below.
   */
  groundHeight(x: number, z: number, radius: number, maxTop: number): number {
    let best = -Infinity;
    const r = radius;
    const boxes = this.query(x - r, z - r, x + r, z + r, this.tmp);
    for (const b of boxes) {
      if (b.maxY > maxTop) continue;
      if (!circleOverlapsRect(x, z, r, b)) continue;
      if (b.maxY > best) best = b.maxY;
    }
    for (const rp of this.ramps) {
      // Sample the ramp under the centre and a little ahead on each axis for smoothness.
      const h = this.rampHeight(rp, clamp(x, rp.minX, rp.maxX), clamp(z, rp.minZ, rp.maxZ));
      if (h === null) continue;
      if (x < rp.minX - r * 0.5 || x > rp.maxX + r * 0.5 || z < rp.minZ - r * 0.5 || z > rp.maxZ + r * 0.5) continue;
      const hc = this.rampHeight(rp, x, z);
      const hh = hc ?? h;
      if (hh <= maxTop && hh > best) best = hh;
    }
    return best;
  }

  /**
   * Push a vertical cylinder out of solid boxes in the XZ plane.
   * Boxes whose top is below `stepTop` are ignored (they are stepped onto).
   */
  resolveCylinder(pos: { x: number; y: number; z: number }, radius: number, height: number, stepTop: number): { hit: boolean; nx: number; nz: number } {
    let hit = false;
    let nx = 0, nz = 0;
    for (let iter = 0; iter < 4; iter++) {
      let moved = false;
      const boxes = this.query(pos.x - radius, pos.z - radius, pos.x + radius, pos.z + radius, this.tmp);
      for (const b of boxes) {
        if (b.solid === false) continue;
        if (b.maxY <= stepTop) continue;
        if (b.minY >= pos.y + height) continue;
        const cx = clamp(pos.x, b.minX, b.maxX);
        const cz = clamp(pos.z, b.minZ, b.maxZ);
        let dx = pos.x - cx, dz = pos.z - cz;
        const d2 = dx * dx + dz * dz;
        if (d2 >= radius * radius) continue;
        let d = Math.sqrt(d2);
        if (d < 1e-5) {
          // Centre inside the box: push out along the shallowest axis.
          const pxl = pos.x - b.minX, pxr = b.maxX - pos.x, pzl = pos.z - b.minZ, pzr = b.maxZ - pos.z;
          const m = Math.min(pxl, pxr, pzl, pzr);
          if (m === pxl) { dx = -1; dz = 0; d = -pxl; }
          else if (m === pxr) { dx = 1; dz = 0; d = -pxr; }
          else if (m === pzl) { dx = 0; dz = -1; d = -pzl; }
          else { dx = 0; dz = 1; d = -pzr; }
          const push = radius - d;
          pos.x += dx * push; pos.z += dz * push;
          nx += dx; nz += dz;
        } else {
          const push = radius - d;
          dx /= d; dz /= d;
          pos.x += dx * push; pos.z += dz * push;
          nx += dx; nz += dz;
        }
        hit = true;
        moved = true;
      }
      if (!moved) break;
    }
    const l = Math.hypot(nx, nz) || 1;
    return { hit, nx: nx / l, nz: nz / l };
  }

  /** Lowest ceiling above y (bottom of a box overlapping the cylinder). */
  ceilingHeight(x: number, z: number, radius: number, y: number, height: number): number {
    let best = Infinity;
    const r = radius * 0.8;
    const boxes = this.query(x - r, z - r, x + r, z + r, this.tmp);
    for (const b of boxes) {
      if (b.solid === false) continue;
      if (b.minY < y + height * 0.5) continue;
      if (!circleOverlapsRect(x, z, r, b)) continue;
      if (b.minY < best) best = b.minY;
    }
    return best;
  }

  /** Ray cast against boxes. Returns distance to first hit or Infinity. */
  raycast(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, maxDist: number): number {
    const ex = ox + dx * maxDist, ez = oz + dz * maxDist;
    const boxes = this.query(Math.min(ox, ex), Math.min(oz, ez), Math.max(ox, ex), Math.max(oz, ez), this.tmp);
    let best = Infinity;
    for (const b of boxes) {
      const t = rayAABB(ox, oy, oz, dx, dy, dz, b);
      if (t !== null && t < best && t <= maxDist) best = t;
    }
    for (const rp of this.ramps) {
      // Approximate ramps with a few marched samples (they are low and wide).
      for (let s = 0.25; s < maxDist; s += 0.25) {
        const px = ox + dx * s, py = oy + dy * s, pz = oz + dz * s;
        const h = this.rampHeight(rp, px, pz);
        if (h !== null && py < h) { if (s < best) best = s; break; }
      }
    }
    return best;
  }

  volumeAt(x: number, y: number, z: number, tag: string): Volume | null {
    for (const v of this.volumes) {
      if (v.tag !== tag) continue;
      if (x >= v.minX && x <= v.maxX && y >= v.minY && y <= v.maxY && z >= v.minZ && z <= v.maxZ) return v;
    }
    return null;
  }
}

export function clamp(v: number, a: number, b: number): number {
  return v < a ? a : v > b ? b : v;
}

export function circleOverlapsRect(x: number, z: number, r: number, b: { minX: number; maxX: number; minZ: number; maxZ: number }): boolean {
  const cx = clamp(x, b.minX, b.maxX);
  const cz = clamp(z, b.minZ, b.maxZ);
  const dx = x - cx, dz = z - cz;
  return dx * dx + dz * dz < r * r;
}

export function rayAABB(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, b: AABB): number | null {
  let tmin = -Infinity, tmax = Infinity;
  const axes: Array<[number, number, number, number]> = [
    [ox, dx, b.minX, b.maxX], [oy, dy, b.minY, b.maxY], [oz, dz, b.minZ, b.maxZ],
  ];
  for (const [o, d, mn, mx] of axes) {
    if (Math.abs(d) < 1e-8) {
      if (o < mn || o > mx) return null;
    } else {
      let t1 = (mn - o) / d, t2 = (mx - o) / d;
      if (t1 > t2) { const t = t1; t1 = t2; t2 = t; }
      if (t1 > tmin) tmin = t1;
      if (t2 < tmax) tmax = t2;
      if (tmin > tmax) return null;
    }
  }
  if (tmax < 0) return null;
  return tmin >= 0 ? tmin : null; // ignore rays starting inside a box
}
