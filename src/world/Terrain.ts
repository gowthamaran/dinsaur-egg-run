import * as THREE from 'three';
import { hash2, shade } from '../core/AssetManager';
import type { CollisionManager } from './CollisionManager';

/** Original 16px block textures, packed in one 128×64 atlas (8×4 tiles). */
export type BlockType = 'grass' | 'dirt' | 'stone' | 'planks' | 'log' | 'leaves' | 'sand' | 'straw' | 'brick' | 'cactus' | 'mossy' | 'darkStone';

const TILE = 16;
const ATLAS_W = 128, ATLAS_H = 64;
type TileName = 'grassTop' | 'grassSide' | 'dirt' | 'stone' | 'planks' | 'logSide' | 'logTop' | 'leaves' | 'sand' | 'straw' | 'brick' | 'cactusSide' | 'cactusTop' | 'mossy' | 'darkStone' | 'strawTop';
const TILE_POS: Record<TileName, [number, number]> = {
  grassTop: [0, 0], grassSide: [1, 0], dirt: [2, 0], stone: [3, 0], planks: [4, 0], logSide: [5, 0], logTop: [6, 0], leaves: [7, 0],
  sand: [0, 1], straw: [1, 1], brick: [2, 1], cactusSide: [3, 1], cactusTop: [4, 1], mossy: [5, 1], darkStone: [6, 1], strawTop: [7, 1],
};
const BLOCK_FACES: Record<BlockType, [TileName, TileName, TileName]> = {
  // side, top, bottom
  grass: ['grassSide', 'grassTop', 'dirt'],
  dirt: ['dirt', 'dirt', 'dirt'],
  stone: ['stone', 'stone', 'stone'],
  planks: ['planks', 'planks', 'planks'],
  log: ['logSide', 'logTop', 'logTop'],
  leaves: ['leaves', 'leaves', 'leaves'],
  sand: ['sand', 'sand', 'sand'],
  straw: ['straw', 'strawTop', 'strawTop'],
  brick: ['brick', 'stone', 'stone'],
  cactus: ['cactusSide', 'cactusTop', 'cactusTop'],
  mossy: ['mossy', 'grassTop', 'stone'],
  darkStone: ['darkStone', 'darkStone', 'darkStone'],
};

function paintAtlas(): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = ATLAS_W; c.height = ATLAS_H;
  const ctx = c.getContext('2d')!;
  const tile = (name: TileName, fn: (x: number, y: number, n: number) => number) => {
    const [tx, ty] = TILE_POS[name];
    for (let y = 0; y < TILE; y++) for (let x = 0; x < TILE; x++) {
      const n = hash2(x + tx * 16, y + ty * 16, 3);
      const col = fn(x, y, n);
      ctx.fillStyle = shade(col, 1);
      ctx.fillRect(tx * TILE + x, ty * TILE + y, 1, 1);
    }
  };
  const v = (base: number, n: number, amt = 0.12) => mul(base, 1 - amt + n * amt * 2);
  tile('grassTop', (x, y, n) => (n > 0.9 ? 0x8ae05a : n < 0.08 ? 0x4a9a32 : v(0x6cc24a, n, 0.08)));
  tile('grassSide', (x, y, n) => {
    const edge = 3 + Math.floor(hash2(x, 99, 1) * 3);
    if (y < edge) return v(0x6cc24a, n, 0.08);
    if (y === edge && hash2(x, 7, 2) > 0.5) return 0x58a83a;
    return n > 0.88 ? 0x7a5636 : v(0x96683e, n, 0.1);
  });
  tile('dirt', (x, y, n) => (n > 0.88 ? 0x7a5636 : n < 0.06 ? 0xb08050 : v(0x96683e, n, 0.1)));
  tile('stone', (x, y, n) => {
    const crack = (x + y * 3) % 11 === 0 && n > 0.4;
    return crack ? 0x7a7a80 : v(0x9a9aa2, n, 0.1);
  });
  tile('planks', (x, y, n) => {
    const row = Math.floor(y / 4);
    if (y % 4 === 3) return 0x8a6236;
    if ((x + row * 5) % 16 === 0) return 0x8a6236;
    return v(0xc8945a, n, 0.08);
  });
  tile('logSide', (x, y, n) => (x % 4 === 0 ? 0x5a3c22 : v(0x7a5232, n, 0.12)));
  tile('logTop', (x, y) => {
    const d = Math.max(Math.abs(x - 7.5), Math.abs(y - 7.5));
    return d > 6.5 ? 0x5a3c22 : Math.floor(d) % 2 ? 0xc8a066 : 0xb08a52;
  });
  tile('leaves', (x, y, n) => (n > 0.82 ? 0x2e7a2a : n < 0.12 ? 0x6ad04a : v(0x48a838, n, 0.1)));
  tile('sand', (x, y, n) => (n > 0.9 ? 0xd8b878 : v(0xf0d898, n, 0.06)));
  tile('straw', (x, y, n) => ((x + Math.floor(y / 2)) % 3 === 0 ? 0xc89a3a : v(0xe8c060, n, 0.1)));
  tile('strawTop', (x, y, n) => ((x * 3 + y * 5) % 7 === 0 ? 0xb88a30 : v(0xe0b858, n, 0.1)));
  tile('brick', (x, y, n) => {
    const row = Math.floor(y / 4);
    if (y % 4 === 0 || (x + (row % 2) * 4) % 8 === 0) return 0x6a6a72;
    return v(0x8e8e98, n, 0.08);
  });
  tile('cactusSide', (x, y, n) => (x % 5 === 2 ? (y % 4 === 1 ? 0xf0f0d0 : 0x2a7a2a) : v(0x3aa040, n, 0.08)));
  tile('cactusTop', (x, y, n) => (x === 0 || y === 0 || x === 15 || y === 15 ? 0x2a7a2a : v(0x4ab84a, n, 0.08)));
  tile('mossy', (x, y, n) => (y < 3 + hash2(x, 3) * 3 ? v(0x5aa83a, n) : v(0x8a8a90, n, 0.1)));
  tile('darkStone', (x, y, n) => v(0x5e5e68, n, 0.12));
  return c;
}

const mul = (c: number, f: number) => {
  const r = Math.min(255, Math.max(0, Math.round(((c >> 16) & 255) * f)));
  const g = Math.min(255, Math.max(0, Math.round(((c >> 8) & 255) * f)));
  const b = Math.min(255, Math.max(0, Math.round((c & 255) * f)));
  return (r << 16) | (g << 8) | b;
};

function tileUV(name: TileName, u: number, v: number, vScale = 1): [number, number] {
  const [tx, ty] = TILE_POS[name];
  const e = 0.01;
  const u0 = (tx * TILE + e) / ATLAS_W, u1 = ((tx + 1) * TILE - e) / ATLAS_W;
  const v1 = 1 - (ty * TILE + e) / ATLAS_H, v0 = 1 - ((ty + 1) * TILE - e) / ATLAS_H;
  return [u0 + (u1 - u0) * u, v1 - (v1 - v0) * (1 - v) * vScale];
}

/** Box geometry (unit footprint) with atlas UVs for a block type. */
export function blockGeometry(type: BlockType, height = 1): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(1, height, 1);
  g.translate(0.5, height / 2, 0.5);
  const [side, top, bottom] = BLOCK_FACES[type];
  const uv = g.attributes.uv as THREE.BufferAttribute;
  const faceTile: TileName[] = [side, side, top, bottom, side, side];
  for (let f = 0; f < 6; f++) {
    for (let i = 0; i < 4; i++) {
      const idx = f * 4 + i;
      const isSide = f !== 2 && f !== 3;
      const [u, v] = tileUV(faceTile[f], uv.getX(idx), uv.getY(idx), isSide ? height : 1);
      uv.setXY(idx, u, v);
    }
  }
  return g;
}

export class Terrain {
  private cubes = new Map<string, BlockType>();
  private extras: Array<{ type: BlockType; x: number; y: number; z: number; sx: number; sy: number; sz: number; collide: boolean }> = [];
  readonly group = new THREE.Group();
  readonly material: THREE.MeshLambertMaterial;
  readonly texture: THREE.CanvasTexture;
  private geos: THREE.BufferGeometry[] = [];

  constructor() {
    this.texture = new THREE.CanvasTexture(paintAtlas());
    this.texture.magFilter = THREE.NearestFilter;
    this.texture.minFilter = THREE.NearestFilter;
    this.texture.generateMipmaps = false;
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.anisotropy = 4;
    this.material = new THREE.MeshLambertMaterial({ map: this.texture });
    this.group.name = 'Terrain';
  }

  set(x: number, y: number, z: number, t: BlockType | null): void {
    const k = `${x},${y},${z}`;
    if (t) this.cubes.set(k, t); else this.cubes.delete(k);
  }
  get(x: number, y: number, z: number): BlockType | undefined {
    return this.cubes.get(`${x},${y},${z}`);
  }
  fill(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, t: BlockType | null): void {
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) for (let z = z0; z <= z1; z++) this.set(x, y, z, t);
  }
  /** Non-unit block (slab, log, plank) placed at min corner with size. */
  addScaled(type: BlockType, x: number, y: number, z: number, sx: number, sy: number, sz: number, collide = true): void {
    this.extras.push({ type, x, y, z, sx, sy, sz, collide });
  }

  /** Build instanced meshes + collision. Interior cubes are culled. */
  build(world: CollisionManager): void {
    const byType = new Map<BlockType, THREE.Matrix4[]>();
    const m = new THREE.Matrix4();
    const solid = (x: number, y: number, z: number) => this.cubes.has(`${x},${y},${z}`) && this.get(x, y, z) !== 'leaves';
    for (const [k, t] of this.cubes) {
      const [x, y, z] = k.split(',').map(Number);
      const hidden = solid(x + 1, y, z) && solid(x - 1, y, z) && solid(x, y + 1, z) && solid(x, y - 1, z) && solid(x, y, z + 1) && solid(x, y, z - 1);
      if (hidden) continue;
      if (!byType.has(t)) byType.set(t, []);
      byType.get(t)!.push(m.clone().makeTranslation(x, y, z));
    }
    for (const [t, mats] of byType) {
      const g = blockGeometry(t);
      this.geos.push(g);
      const mesh = new THREE.InstancedMesh(g, this.material, mats.length);
      mats.forEach((mm, i) => mesh.setMatrixAt(i, mm));
      mesh.receiveShadow = true;
      mesh.castShadow = t === 'leaves' || t === 'log' || t === 'brick' || t === 'cactus';
      mesh.name = `blocks_${t}`;
      mesh.computeBoundingSphere();
      this.group.add(mesh);
    }
    // Scaled extras grouped by type & size
    const extraGroups = new Map<string, typeof this.extras>();
    for (const e of this.extras) {
      const k = `${e.type}|${e.sy}`;
      if (!extraGroups.has(k)) extraGroups.set(k, []);
      extraGroups.get(k)!.push(e);
    }
    for (const [, list] of extraGroups) {
      const g = blockGeometry(list[0].type, list[0].sy);
      this.geos.push(g);
      const mesh = new THREE.InstancedMesh(g, this.material, list.length);
      list.forEach((e, i) => {
        m.compose(new THREE.Vector3(e.x, e.y, e.z), new THREE.Quaternion(), new THREE.Vector3(e.sx, 1, e.sz));
        mesh.setMatrixAt(i, m);
      });
      mesh.receiveShadow = true;
      mesh.castShadow = true;
      mesh.computeBoundingSphere();
      this.group.add(mesh);
      for (const e of list) {
        if (e.collide) world.addBox({ minX: e.x, minY: e.y, minZ: e.z, maxX: e.x + e.sx, maxY: e.y + e.sy, maxZ: e.z + e.sz, tag: e.type });
      }
    }
    this.buildCollision(world);
  }

  /** Greedy-merge cube columns into boxes. */
  private buildCollision(world: CollisionManager): void {
    const cols = new Map<string, number[]>();
    for (const k of this.cubes.keys()) {
      const [x, y, z] = k.split(',').map(Number);
      if (this.get(x, y, z) === 'leaves') continue; // leaves are walk-through canopy
      const ck = `${x},${z}`;
      if (!cols.has(ck)) cols.set(ck, []);
      cols.get(ck)!.push(y);
    }
    // vertical runs
    const runs = new Map<string, number[]>(); // key z|y0|y1 -> xs
    for (const [ck, ys] of cols) {
      const [x, z] = ck.split(',').map(Number);
      ys.sort((a, b) => a - b);
      let start = ys[0], prev = ys[0];
      const flush = (a: number, b: number) => {
        const rk = `${z}|${a}|${b}`;
        if (!runs.has(rk)) runs.set(rk, []);
        runs.get(rk)!.push(x);
      };
      for (let i = 1; i < ys.length; i++) {
        if (ys[i] === prev + 1) { prev = ys[i]; continue; }
        flush(start, prev); start = prev = ys[i];
      }
      flush(start, prev);
    }
    // merge along x, then along z
    const strips = new Map<string, number[]>(); // x0|x1|y0|y1 -> zs
    for (const [rk, xs] of runs) {
      const [z, y0, y1] = rk.split('|').map(Number);
      xs.sort((a, b) => a - b);
      let s = xs[0], p = xs[0];
      const flush = (a: number, b: number) => {
        const sk = `${a}|${b}|${y0}|${y1}`;
        if (!strips.has(sk)) strips.set(sk, []);
        strips.get(sk)!.push(z);
      };
      for (let i = 1; i < xs.length; i++) {
        if (xs[i] === p + 1) { p = xs[i]; continue; }
        flush(s, p); s = p = xs[i];
      }
      flush(s, p);
    }
    for (const [sk, zs] of strips) {
      const [x0, x1, y0, y1] = sk.split('|').map(Number);
      zs.sort((a, b) => a - b);
      let s = zs[0], p = zs[0];
      const flush = (a: number, b: number) => world.addBox({ minX: x0, maxX: x1 + 1, minY: y0, maxY: y1 + 1, minZ: a, maxZ: b + 1 });
      for (let i = 1; i < zs.length; i++) {
        if (zs[i] === p + 1) { p = zs[i]; continue; }
        flush(s, p); s = p = zs[i];
      }
      flush(s, p);
    }
  }

  /** Wedge (ramp) mesh with grass on top and dirt sides. */
  rampMesh(x0: number, z0: number, x1: number, z1: number, y0: number, y1: number, axis: 'x' | 'z', dir: 1 | -1): THREE.Mesh {
    const g = new THREE.BufferGeometry();
    // Corners: low edge at start of axis (dir=1)
    const hAt = (x: number, z: number) => {
      let t = axis === 'x' ? (x - x0) / (x1 - x0) : (z - z0) / (z1 - z0);
      if (dir < 0) t = 1 - t;
      return y0 + (y1 - y0) * t;
    };
    const pts = [[x0, z0], [x1, z0], [x1, z1], [x0, z1]].map(([x, z]) => new THREE.Vector3(x, hAt(x, z), z));
    const base = [[x0, z0], [x1, z0], [x1, z1], [x0, z1]].map(([x, z]) => new THREE.Vector3(x, y0 - 0.001, z));
    const pos: number[] = [], uvs: number[] = [];
    const quad = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3, tile: TileName, rep: number) => {
      for (const [v, u, w] of [[a, 0, 0], [b, rep, 0], [c, rep, 1], [a, 0, 0], [c, rep, 1], [d, 0, 1]] as Array<[THREE.Vector3, number, number]>) {
        pos.push(v.x, v.y, v.z);
        const [uu, vv] = tileUV(tile, u % 1 === 0 && u > 0 ? 1 : u, w);
        uvs.push(uu, vv);
      }
    };
    quad(pts[3], pts[2], pts[1], pts[0], 'grassTop', 1);
    quad(base[0], base[1], pts[1], pts[0], 'dirt', 1);
    quad(base[2], base[3], pts[3], pts[2], 'dirt', 1);
    quad(base[1], base[2], pts[2], pts[1], 'dirt', 1);
    quad(base[3], base[0], pts[0], pts[3], 'dirt', 1);
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    g.computeVertexNormals();
    this.geos.push(g);
    const mesh = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ map: this.texture, side: THREE.DoubleSide }));
    mesh.receiveShadow = true;
    this.group.add(mesh);
    return mesh;
  }

  dispose(): void {
    this.geos.forEach((g) => g.dispose());
    this.material.dispose();
    this.texture.dispose();
  }
}
