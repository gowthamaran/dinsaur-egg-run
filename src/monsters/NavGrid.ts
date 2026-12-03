import type { CollisionManager } from '../world/CollisionManager';

/**
 * Lightweight 1 m navigation grid built once from the collision world.
 * - Height per cell from walkable surfaces (handles ramps, bridges, slabs).
 * - Cells with tall obstacles (trees, walls, rocks), water, lava, the player
 *   base and the island edge are blocked.
 * - A clearance map lets large monsters avoid squeezing through narrow gaps.
 * - A* (8-way, no corner cutting) + line-of-sight smoothing; callers throttle repaths.
 */
export class NavGrid {
  readonly w: number;
  readonly h: number;
  readonly height: Float32Array;
  readonly walk: Uint8Array;
  readonly clearance: Uint8Array;
  private open = new Int32Array(0);
  private g = new Float32Array(0);
  private came = new Int32Array(0);
  private stamp = new Uint32Array(0);
  private closed = new Uint32Array(0);
  private run = 1;
  maxStep = 0.6;

  constructor(readonly ox: number, readonly oz: number, w: number, h: number) {
    this.w = w; this.h = h;
    const n = w * h;
    this.height = new Float32Array(n);
    this.walk = new Uint8Array(n);
    this.clearance = new Uint8Array(n);
    this.open = new Int32Array(n);
    this.g = new Float32Array(n);
    this.came = new Int32Array(n);
    this.stamp = new Uint32Array(n);
    this.closed = new Uint32Array(n);
  }

  build(world: CollisionManager, inIsland: (x: number, z: number) => boolean, blocked: (cx: number, cz: number) => boolean): void {
    const tmp: ReturnType<CollisionManager['query']> = [];
    for (let j = 0; j < this.h; j++) {
      for (let i = 0; i < this.w; i++) {
        const idx = j * this.w + i;
        const cx = this.ox + i, cz = this.oz + j;
        const x = cx + 0.5, z = cz + 0.5;
        let ok = inIsland(x, z) && inIsland(x + 2.5, z) && inIsland(x - 2.5, z) && inIsland(x, z + 2.5) && inIsland(x, z - 2.5);
        let gh = -Infinity;
        if (ok) {
          gh = world.groundHeight(x, z, 0.3, 40);
          if (!isFinite(gh) || gh < -0.6) ok = false;
        }
        if (ok && blocked(cx, cz)) ok = false;
        if (ok) {
          // Solid obstacle occupying the body space above this cell?
          const boxes = world.query(cx + 0.12, cz + 0.12, cx + 0.88, cz + 0.88, tmp);
          for (const b of boxes) {
            if (b.solid === false) continue;
            if (b.maxY > gh + this.maxStep && b.minY < gh + 2.2) { ok = false; break; }
          }
        }
        this.walk[idx] = ok ? 1 : 0;
        this.height[idx] = ok ? gh : -99;
      }
    }
    this.computeClearance();
  }

  private computeClearance(): void {
    const { w, h } = this;
    const INF = 9;
    for (let i = 0; i < w * h; i++) this.clearance[i] = this.walk[i] ? INF : 0;
    // Two-pass chamfer (chebyshev) distance transform.
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      const k = j * w + i;
      if (!this.clearance[k]) continue;
      let m = this.clearance[k];
      if (i > 0) m = Math.min(m, this.clearance[k - 1] + 1);
      if (j > 0) m = Math.min(m, this.clearance[k - w] + 1);
      if (i > 0 && j > 0) m = Math.min(m, this.clearance[k - w - 1] + 1);
      if (i < w - 1 && j > 0) m = Math.min(m, this.clearance[k - w + 1] + 1);
      if (i === 0 || j === 0) m = Math.min(m, 1);
      this.clearance[k] = m;
    }
    for (let j = h - 1; j >= 0; j--) for (let i = w - 1; i >= 0; i--) {
      const k = j * w + i;
      if (!this.clearance[k]) continue;
      let m = this.clearance[k];
      if (i < w - 1) m = Math.min(m, this.clearance[k + 1] + 1);
      if (j < h - 1) m = Math.min(m, this.clearance[k + w] + 1);
      if (i < w - 1 && j < h - 1) m = Math.min(m, this.clearance[k + w + 1] + 1);
      if (i > 0 && j < h - 1) m = Math.min(m, this.clearance[k + w - 1] + 1);
      if (i === w - 1 || j === h - 1) m = Math.min(m, 1);
      this.clearance[k] = m;
    }
  }

  index(x: number, z: number): number {
    const i = Math.floor(x) - this.ox, j = Math.floor(z) - this.oz;
    if (i < 0 || j < 0 || i >= this.w || j >= this.h) return -1;
    return j * this.w + i;
  }

  ok(idx: number, clear: number): boolean {
    return idx >= 0 && this.walk[idx] === 1 && this.clearance[idx] >= clear;
  }

  /** Nearest walkable cell centre (spiral search), or null. */
  nearest(x: number, z: number, clear: number, maxR = 8): { x: number; z: number } | null {
    const ci = Math.floor(x) - this.ox, cj = Math.floor(z) - this.oz;
    for (let r = 0; r <= maxR; r++) {
      let best: { x: number; z: number } | null = null, bd = Infinity;
      for (let dj = -r; dj <= r; dj++) for (let di = -r; di <= r; di++) {
        if (Math.max(Math.abs(di), Math.abs(dj)) !== r) continue;
        const i = ci + di, j = cj + dj;
        if (i < 0 || j < 0 || i >= this.w || j >= this.h) continue;
        const k = j * this.w + i;
        if (!this.ok(k, clear)) continue;
        const px = this.ox + i + 0.5, pz = this.oz + j + 0.5;
        const d = (px - x) ** 2 + (pz - z) ** 2;
        if (d < bd) { bd = d; best = { x: px, z: pz }; }
      }
      if (best) return best;
    }
    return null;
  }

  /** Is the straight segment walkable for an agent (sampled every 0.5 m)? */
  lineClear(ax: number, az: number, bx: number, bz: number, clear: number): boolean {
    const d = Math.hypot(bx - ax, bz - az);
    const n = Math.max(1, Math.ceil(d / 0.5));
    let prevH = this.height[this.index(ax, az)] ?? 0;
    for (let s = 1; s <= n; s++) {
      const t = s / n;
      const k = this.index(ax + (bx - ax) * t, az + (bz - az) * t);
      if (!this.ok(k, clear)) return false;
      const hh = this.height[k];
      if (Math.abs(hh - prevH) > this.maxStep) return false;
      prevH = hh;
    }
    return true;
  }

  /**
   * A* from (sx,sz) to (tx,tz). Returns smoothed waypoints (world xz, excluding
   * start) or null if unreachable within the expansion budget.
   */
  findPath(sx: number, sz: number, tx: number, tz: number, clear: number, budget = 4000): Array<{ x: number; z: number }> | null {
    const w = this.w;
    let s = this.index(sx, sz);
    let t = this.index(tx, tz);
    if (!this.ok(s, clear)) { const n = this.nearest(sx, sz, clear, 3); if (!n) return null; s = this.index(n.x, n.z); }
    if (!this.ok(t, clear)) { const n = this.nearest(tx, tz, clear, 4); if (!n) return null; t = this.index(n.x, n.z); }
    if (s === t) return [{ x: tx, z: tz }];
    this.run++;
    const run = this.run;
    const ti = t % w, tj = Math.floor(t / w);
    const hfun = (k: number) => {
      const dx = Math.abs((k % w) - ti), dz = Math.abs(Math.floor(k / w) - tj);
      return Math.max(dx, dz) + 0.4142 * Math.min(dx, dz);
    };
    // Binary heap on f = g + h
    const heap = this.open;
    const f = new Map<number, number>();
    let size = 0;
    const push = (k: number, fk: number) => {
      f.set(k, fk);
      let i = size++;
      heap[i] = k;
      while (i > 0) {
        const p = (i - 1) >> 1;
        if ((f.get(heap[p]) ?? 0) <= fk) break;
        heap[i] = heap[p]; heap[p] = k; i = p;
      }
    };
    const pop = (): number => {
      const top = heap[0];
      const last = heap[--size];
      let i = 0;
      const fl = f.get(last) ?? 0;
      for (;;) {
        const l = i * 2 + 1, r = l + 1;
        let m = i, fm = fl;
        if (l < size && (f.get(heap[l]) ?? 0) < fm) { m = l; fm = f.get(heap[l]) ?? 0; }
        if (r < size && (f.get(heap[r]) ?? 0) < fm) { m = r; }
        if (m === i) break;
        heap[i] = heap[m]; i = m;
      }
      heap[i] = last;
      return top;
    };
    this.stamp[s] = run; this.g[s] = 0; this.came[s] = -1;
    push(s, hfun(s));
    let found = false, iter = 0;
    const DIRS = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, 1.4142], [1, -1, 1.4142], [-1, 1, 1.4142], [-1, -1, 1.4142]];
    while (size > 0 && iter++ < budget) {
      const cur = pop();
      if (cur === t) { found = true; break; }
      if (this.closed[cur] === run) continue;
      this.closed[cur] = run;
      const ci = cur % w, cj = Math.floor(cur / w);
      const ch = this.height[cur];
      for (const [di, dj, cost] of DIRS) {
        const ni = ci + di, nj = cj + dj;
        if (ni < 0 || nj < 0 || ni >= w || nj >= this.h) continue;
        const nk = nj * w + ni;
        if (!this.ok(nk, clear) || this.closed[nk] === run) continue;
        if (Math.abs(this.height[nk] - ch) > this.maxStep) continue;
        // No diagonal corner cutting around obstacles.
        if (di && dj && (!this.ok(cj * w + ni, clear) || !this.ok(nj * w + ci, clear))) continue;
        const ng = this.g[cur] + cost;
        if (this.stamp[nk] === run && ng >= this.g[nk]) continue;
        this.stamp[nk] = run; this.g[nk] = ng; this.came[nk] = cur;
        push(nk, ng + hfun(nk));
      }
    }
    if (!found) return null;
    const cells: number[] = [];
    for (let k = t; k !== -1; k = this.came[k]) cells.push(k);
    cells.reverse();
    // String-pulling smoothing.
    const pts = cells.map((k) => ({ x: this.ox + (k % w) + 0.5, z: this.oz + Math.floor(k / w) + 0.5 }));
    const out: Array<{ x: number; z: number }> = [];
    let anchor = pts[0];
    for (let i = 1; i < pts.length; i++) {
      const next = pts[i + 1];
      if (next && this.lineClear(anchor.x, anchor.z, next.x, next.z, clear)) continue;
      out.push(pts[i]);
      anchor = pts[i];
    }
    if (out.length) out[out.length - 1] = this.ok(this.index(tx, tz), clear) ? { x: tx, z: tz } : out[out.length - 1];
    return out;
  }
}
