import * as THREE from 'three';

/**
 * All art in Phase 1 is generated procedurally at load time (pixel textures,
 * voxel meshes), so the download stays tiny and every asset is original.
 * AssetManager owns shared textures/materials and disposes them on teardown.
 */
export class AssetManager {
  private textures = new Map<string, THREE.Texture>();
  private materials = new Map<string, THREE.Material>();

  texture(key: string, size: number, paint: (ctx: CanvasRenderingContext2D, size: number) => void): THREE.Texture {
    const hit = this.textures.get(key);
    if (hit) return hit;
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    const ctx = canvas.getContext('2d')!;
    paint(ctx, size);
    const tex = new THREE.CanvasTexture(canvas);
    tex.magFilter = THREE.NearestFilter;
    tex.minFilter = THREE.NearestMipmapNearestFilter;
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    this.textures.set(key, tex);
    return tex;
  }

  material<T extends THREE.Material>(key: string, make: () => T): T {
    const hit = this.materials.get(key);
    if (hit) return hit as T;
    const m = make();
    this.materials.set(key, m);
    return m;
  }

  dispose(): void {
    this.textures.forEach((t) => t.dispose());
    this.materials.forEach((m) => m.dispose());
    this.textures.clear();
    this.materials.clear();
  }
}

/** Deterministic hash noise in [0,1). */
export function hash2(x: number, y: number, seed = 0): number {
  let h = (x * 374761393 + y * 668265263 + seed * 982451653) | 0;
  h = (h ^ (h >>> 13)) * 1274126177;
  h = h ^ (h >>> 16);
  return ((h >>> 0) % 10000) / 10000;
}

export function shade(hex: number, f: number): string {
  const r = Math.min(255, Math.max(0, Math.round(((hex >> 16) & 255) * f)));
  const g = Math.min(255, Math.max(0, Math.round(((hex >> 8) & 255) * f)));
  const b = Math.min(255, Math.max(0, Math.round((hex & 255) * f)));
  return `rgb(${r},${g},${b})`;
}

/** Fill a pixel rect with a color plus subtle per-pixel variation. */
export function fillNoise(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, color: number, amount = 0.07, seed = 1): void {
  for (let j = 0; j < h; j++) {
    for (let i = 0; i < w; i++) {
      const n = hash2(x + i, y + j, seed);
      ctx.fillStyle = shade(color, 1 - amount + n * amount * 2);
      ctx.fillRect(x + i, y + j, 1, 1);
    }
  }
}

export function px(ctx: CanvasRenderingContext2D, x: number, y: number, color: number | string, w = 1, h = 1): void {
  ctx.fillStyle = typeof color === 'number' ? `#${color.toString(16).padStart(6, '0')}` : color;
  ctx.fillRect(x, y, w, h);
}

export interface Rect { x: number; y: number; w: number; h: number }

/**
 * Simple shelf packer for building a per-character texture atlas.
 * Each box face gets its own pixel region so textures stay crisp.
 */
export class AtlasBuilder {
  readonly canvas: HTMLCanvasElement;
  readonly ctx: CanvasRenderingContext2D;
  private cx = 0;
  private cy = 0;
  private shelfH = 0;
  private colorCache = new Map<string, Rect>();

  constructor(readonly size = 256) {
    this.canvas = document.createElement('canvas');
    this.canvas.width = this.canvas.height = size;
    this.ctx = this.canvas.getContext('2d')!;
  }

  alloc(w: number, h: number): Rect {
    if (this.cx + w > this.size) {
      this.cx = 0;
      this.cy += this.shelfH + 1;
      this.shelfH = 0;
    }
    if (this.cy + h > this.size) throw new Error('Atlas full');
    const r = { x: this.cx, y: this.cy, w, h };
    this.cx += w + 1;
    this.shelfH = Math.max(this.shelfH, h);
    return r;
  }

  /** Small noisy region for a flat color, cached. */
  color(hex: number, amount = 0.06): Rect {
    const k = `${hex}:${amount}`;
    const hit = this.colorCache.get(k);
    if (hit) return hit;
    const r = this.alloc(4, 4);
    fillNoise(this.ctx, r.x, r.y, 4, 4, hex, amount, hex & 255);
    this.colorCache.set(k, r);
    return r;
  }

  texture(): THREE.CanvasTexture {
    const t = new THREE.CanvasTexture(this.canvas);
    t.magFilter = THREE.NearestFilter;
    t.minFilter = THREE.NearestFilter;
    t.generateMipmaps = false;
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }
}

export type FaceRects = [Rect, Rect, Rect, Rect, Rect, Rect]; // +x,-x,+y,-y,+z,-z

/**
 * Box geometry with per-face atlas UVs. Inset by half a texel to avoid bleeding.
 */
export function atlasBox(w: number, h: number, d: number, faces: FaceRects, atlasSize: number, cx = 0, cy = 0, cz = 0): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d);
  const uv = g.attributes.uv as THREE.BufferAttribute;
  for (let f = 0; f < 6; f++) {
    const r = faces[f];
    const e = 0.02;
    const u0 = (r.x + e) / atlasSize, u1 = (r.x + r.w - e) / atlasSize;
    const v0 = 1 - (r.y + r.h - e) / atlasSize, v1 = 1 - (r.y + e) / atlasSize;
    for (let i = 0; i < 4; i++) {
      const idx = f * 4 + i;
      const u = uv.getX(idx), v = uv.getY(idx);
      uv.setXY(idx, u0 + (u1 - u0) * u, v0 + (v1 - v0) * v);
    }
  }
  if (cx || cy || cz) g.translate(cx, cy, cz);
  return g;
}

export function sameFaces(r: Rect): FaceRects {
  return [r, r, r, r, r, r];
}
