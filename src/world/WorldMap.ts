import * as THREE from 'three';
import { Terrain, type BlockType } from './Terrain';
import { CollisionManager } from './CollisionManager';
import { hash2 } from '../core/AssetManager';
import type { Zone } from '../monsters/MonsterRegistry';
import type { Rarity } from '../config/RarityConfig';
import { TERRITORIES } from '../config/Phase3Config';
import { makeLabel, setLabel } from '../core/Props';

export type Biome = Zone | 'base';

export interface NestSite {
  id: number;
  zone: Zone;
  /** Highest rarity index that may spawn here. */
  maxRank: number;
  center: THREE.Vector3;
  territory: number;
  tutorial?: boolean;
  /** Fixed rarity spawned here (territory spawn configuration). */
  rarity: Rarity;
  territoryId: number;
  /** Boss arena: monster id of the boss. */
  boss?: number;
  /** A nocturnal species takes over this fixed nest at night. */
  night?: boolean;
}

export const MAP = { minX: -70, maxX: 69, minZ: -70, maxZ: 69 };
export const BASE_RECT = { minX: -22, maxX: 22, minZ: 36, maxZ: 68 };

const RAR: Rarity[] = ['Common', 'Uncommon', 'Rare', 'Epic', 'Legendary', 'Mythical', 'Secret'];
// id, zone, territoryId, x, z, guard radius, tutorial?, night?, boss?
const NESTS: Array<[number, Zone, number, number, number, number, boolean?, boolean?, number?]> = [
  [1, 'meadow', 0, 5, 29, 7, true],
  [2, 'meadow', 0, -18, 22, 8, false, true],
  [7, 'swamp', 0, -10, -6, 9],
  [8, 'swamp', 0, 22, 6, 9],
  [3, 'forest', 1, -40, 22, 9, false, true],
  [4, 'forest', 1, -50, -4, 9],
  [5, 'desert', 2, 38, 24, 9],
  [6, 'desert', 2, 50, -4, 10, false, true],
  [9, 'snow', 3, -40, -38, 10],
  [12, 'snow', 3, -22, -58, 10, false, true],
  [10, 'volcano', 4, 14, -34, 11],
  [13, 'volcano', 4, 44, -24, 11, false, true],
  [11, 'crystal', 5, 0, -60, 10],
  [14, 'crystal', 5, 10, -50, 10, false, true],
  [15, 'cosmic', 6, 46, -44, 11],
  // Boss arenas (fixed; eggs on an active-play schedule)
  [21, 'volcano', 4, 32, -24, 13, false, false, 61],
  [22, 'snow', 3, -52, -22, 13, false, false, 62],
  [23, 'cosmic', 6, 34, -56, 12, false, false, 63],
];

/**
 * The Phase 2 world: a floating island with seven biomes ringed around the
 * player's base. Rarer nests sit further from the base.
 */
export class WorldMap {
  readonly group = new THREE.Group();
  readonly world = new CollisionManager();
  readonly terrain = new Terrain();
  readonly nests: NestSite[] = NESTS.map(([id, zone, tid, x, z, territory, tutorial, night, boss]) => ({ id, zone, maxRank: tid, center: new THREE.Vector3(x, 0.2, z), territory, tutorial, rarity: boss ? RAR[tid] : RAR[tid], territoryId: tid, night, boss }));
  /** Territory gate markers (nearest boundary point toward the base) per territory id. */
  readonly gates: Array<{ id: number; pos: THREE.Vector3; label: THREE.Sprite }> = [];
  private boundary: THREE.InstancedMesh[] = [];
  readonly hazards: Array<{ x: number; z: number; r: number; top: number }> = [];
  /** Cells monsters must never path through (water, lava, base). */
  readonly blockedForMonsters = new Set<string>();
  private water: THREE.Mesh[] = [];
  private waterTex!: THREE.CanvasTexture;
  private clouds!: THREE.InstancedMesh;
  private cloudData: Array<{ x: number; y: number; z: number; parts: Array<[number, number, number, number, number, number]> }> = [];
  private disposables: Array<{ dispose(): void }> = [];
  private lavaMat?: THREE.MeshBasicMaterial;
  private crystalLights: THREE.Mesh[] = [];

  constructor() {
    this.group.name = 'WorldMap';
    this.buildGround();
    this.buildFeatures();
    for (const n of this.nests) this.buildNest(n);
    this.terrain.build(this.world);
    this.group.add(this.terrain.group);
    this.buildRamps();
    this.buildWater();
    this.buildDecor();
    this.buildClouds();
    this.buildTerritoryMarkers();
  }

  /** 0 Green Valley … 6 Lost Cosmic Island; -1 for the player base. */
  territoryAt(x: number, z: number): number {
    const b = this.biomeAt(x, z);
    switch (b) {
      case 'base': return -1;
      case 'meadow': case 'swamp': return 0;
      case 'forest': return 1;
      case 'desert': return 2;
      case 'snow': return 3;
      case 'volcano': return 4;
      case 'crystal': return 5;
      case 'cosmic': return 6;
    }
    return 0;
  }

  /** Glowing boundary posts + gate signs for every gated territory. */
  private buildTerritoryMarkers(): void {
    const pts: THREE.Vector3[][] = TERRITORIES.map(() => []);
    const step = 3;
    for (let x = MAP.minX; x <= MAP.maxX; x += step) for (let z = MAP.minZ; z <= MAP.maxZ; z += step) {
      if (!this.inIsland(x, z)) continue;
      const a = this.territoryAt(x, z);
      for (const [dx, dz] of [[step, 0], [0, step]]) {
        if (!this.inIsland(x + dx, z + dz)) continue;
        const b = this.territoryAt(x + dx, z + dz);
        if (a < 0 || b < 0 || a === b) continue;
        const hi = Math.max(a, b);
        pts[hi].push(new THREE.Vector3(x + dx / 2, 0, z + dz / 2));
      }
    }
    const geo = new THREE.BoxGeometry(0.28, 2.6, 0.28).translate(0, 1.3, 0);
    this.disposables.push(geo);
    const m4 = new THREE.Matrix4();
    for (let t = 1; t < TERRITORIES.length; t++) {
      const list = pts[t];
      const mat = new THREE.MeshBasicMaterial({ color: new THREE.Color(TERRITORIES[t].color), transparent: true, opacity: 0.5, depthWrite: false });
      this.disposables.push(mat);
      const im = new THREE.InstancedMesh(geo, mat, Math.max(1, list.length));
      list.forEach((p, i) => im.setMatrixAt(i, m4.makeTranslation(p.x, Math.max(0, this.world.groundHeight(p.x, p.z, 0.2, 10)), p.z)));
      im.count = list.length;
      im.computeBoundingSphere();
      this.group.add(im);
      this.boundary[t] = im;
      // Gate: boundary point closest to the base.
      let best = list[0], bd = Infinity;
      for (const p of list) { const d = Math.hypot(p.x, p.z - 50); if (d < bd) { bd = d; best = p; } }
      if (best) {
        const label = makeLabel('', { width: 512, size: 0.62, color: TERRITORIES[t].color });
        label.position.set(best.x, 3.6, best.z);
        this.group.add(label);
        this.gates.push({ id: t, pos: best.clone(), label });
      }
    }
  }

  /** Show locked boundaries + gate prices; unlocked territories hide their posts. */
  setTerritoryState(unlocked: boolean[], fmtCash: (n: number) => string): void {
    for (const g of this.gates) {
      const t = TERRITORIES[g.id];
      const open = unlocked[g.id];
      this.boundary[g.id].visible = !open;
      setLabel(g.label, open ? `${t.name}` : `\u{1F512} ${t.name} · ${fmtCash(t.cost)} · ${t.rarity} · speed ${t.speed}`, open ? '#ffffff' : t.color);
    }
  }

  // ------------------------------------------------------------ biomes
  inIsland(x: number, z: number): boolean {
    const r = Math.hypot(x / 70, z / 70);
    const wobble = (hash2(Math.floor(x / 4), Math.floor(z / 4), 77) - 0.5) * 0.06;
    return r < 1.08 + wobble && x >= MAP.minX && x <= MAP.maxX && z >= MAP.minZ && z <= MAP.maxZ;
  }

  biomeAt(x: number, z: number): Biome {
    if (x >= BASE_RECT.minX && x < BASE_RECT.maxX && z >= BASE_RECT.minZ && z < BASE_RECT.maxZ) return 'base';
    const n = (hash2(Math.floor(x / 3), Math.floor(z / 3), 5) - 0.5) * 6;
    const zz = z + n, xx = x + n;
    if (zz < -34 && xx > 26) return 'cosmic';
    if (zz < -46 && Math.abs(xx) < 16) return 'crystal';
    if (zz < -16) return xx < 0 ? 'snow' : 'volcano';
    if (zz < 14) {
      if (xx < -24) return 'forest';
      if (xx > 26) return 'desert';
      return 'swamp';
    }
    if (xx < -26) return 'forest';
    if (xx > 26) return 'desert';
    return 'meadow';
  }

  private topBlock(b: Biome, x: number, z: number): BlockType {
    const n = hash2(x, z, 13);
    switch (b) {
      case 'base': return (x + z) % 2 === 0 ? 'baseTile' : 'baseTile2';
      case 'forest': return n > 0.85 ? 'mossy' : 'jungle';
      case 'cosmic': return n > 0.86 ? 'crystal' : 'cosmic';
      case 'desert': return n > 0.9 ? 'sandstone' : 'sand';
      case 'swamp': return n > 0.55 ? 'mud' : 'grass';
      case 'snow': return n > 0.92 ? 'ice' : 'snow';
      case 'volcano': return n > 0.6 ? 'obsidian' : 'darkStone';
      case 'crystal': return n > 0.8 ? 'crystal' : 'snow';
      default: return 'grass';
    }
  }

  private buildGround(): void {
    const t = this.terrain;
    for (let x = MAP.minX; x <= MAP.maxX; x++) {
      for (let z = MAP.minZ; z <= MAP.maxZ; z++) {
        if (!this.inIsland(x, z)) continue;
        const b = this.biomeAt(x + 0.5, z + 0.5);
        t.set(x, -1, z, this.topBlock(b, x, z));
        t.set(x, -2, z, b === 'snow' || b === 'crystal' ? 'stone' : b === 'volcano' || b === 'cosmic' ? 'obsidian' : 'dirt');
        // Cliff skirt near the island edge.
        if (!this.inIsland(x + 3, z) || !this.inIsland(x - 3, z) || !this.inIsland(x, z + 3) || !this.inIsland(x, z - 3)) {
          t.set(x, -3, z, 'stone');
          if (hash2(x, z, 3) > 0.5) t.set(x, -4, z, 'darkStone');
        }
        if (b === 'base') this.blockedForMonsters.add(`${x},${z}`);
      }
    }
  }

  private tree(x: number, y: number, z: number, snowy = false): void {
    const t = this.terrain;
    const h = 3 + Math.floor(hash2(x, z, 2) * 2);
    t.fill(x, y, z, x, y + h - 1, z, 'log');
    t.fill(x - 2, y + h, z - 2, x + 2, y + h, z + 2, 'leaves');
    t.fill(x - 1, y + h + 1, z - 1, x + 1, y + h + 1, z + 1, snowy ? 'snow' : 'leaves');
    t.set(x, y + h + 2, z, snowy ? 'snow' : 'leaves');
    for (const [a, b] of [[-2, -2], [2, 2], [-2, 2], [2, -2]]) if (hash2(x + a, z + b, 9) > 0.5) t.set(x + a, y + h, z + b, null);
  }

  private nearReserved(x: number, z: number, pad = 0): boolean {
    if (x > BASE_RECT.minX - 5 - pad && x < BASE_RECT.maxX + 5 + pad && z > BASE_RECT.minZ - 6 - pad && z < BASE_RECT.maxZ + 3) return true;
    for (const n of this.nests) if (Math.hypot(x - n.center.x, z - n.center.z) < (n.boss ? 13 : 6) + pad) return true;
    // Keep the main path north from the base open.
    if (Math.abs(x) < 4 && z > -10 && z < 42) return true;
    if (x >= 2 && x <= 16 && z >= -8 && z <= 2) return true; // swamp pond area
    return false;
  }

  private buildFeatures(): void {
    const t = this.terrain;
    // ---- Scattered vegetation & rocks per biome (deterministic)
    for (let x = MAP.minX + 4; x <= MAP.maxX - 4; x += 1) {
      for (let z = MAP.minZ + 4; z <= MAP.maxZ - 4; z += 1) {
        if (!this.inIsland(x + 4, z) || !this.inIsland(x - 4, z) || !this.inIsland(x, z + 4) || !this.inIsland(x, z - 4)) continue;
        if (this.nearReserved(x, z)) continue;
        const b = this.biomeAt(x + 0.5, z + 0.5);
        const r = hash2(x, z, 101);
        const cell = (x & 3) === 0 && (z & 3) === 0; // sparse lattice keeps clearings between props
        if (!cell) continue;
        if (b === 'forest' && r > 0.3) { this.tree(x, 0, z); if (r > 0.8) t.addScaled('log', x + 1.2, 0, z + 1.6, 2.6, 0.5, 0.5); }
        else if (b === 'cosmic' && r > 0.55) { t.fill(x, 0, z, x, Math.floor(r * 3), z, 'obsidian'); t.addScaled('crystal', x - 0.5, 3.5 + r * 3, z - 0.5, 1.2, 1.2, 1.2, false); }
        else if (b === 'desert' && r > 0.9) t.fill(x, 0, z, x + 1, 2 + Math.floor(r * 30) % 3, z + 1, 'sandstone');
        else if (b === 'snow' && r > 0.6 && r < 0.66) t.fill(x, 0, z, x, 1 + Math.floor(r * 20) % 3, z, 'ice');
        else if (b === 'meadow' && r > 0.86) this.tree(x, 0, z);
        else if (b === 'snow' && r > 0.72) this.tree(x, 0, z, true);
        else if (b === 'desert' && r > 0.72) { const h = 1 + Math.floor(r * 10) % 2; t.fill(x, 0, z, x, h, z, 'cactus'); this.hazards.push({ x: x + 0.5, z: z + 0.5, r: 0.9, top: h + 1.1 }); }
        else if (b === 'desert' && r > 0.6) t.fill(x, 0, z, x + 1, 0, z, 'sandstone');
        else if (b === 'volcano' && r > 0.75) t.fill(x, 0, z, x, Math.floor(r * 3), z, 'obsidian');
        else if (b === 'crystal' && r > 0.55) t.fill(x, 0, z, x, 1 + Math.floor(r * 3), z, 'crystal');
        else if (b === 'swamp' && r > 0.82) this.tree(x, 0, z);
        else if (r > 0.9 && b !== 'base') t.set(x, 0, z, 'stone');
      }
    }

    // ---- Swamp pond with the Phase 1 bridge, stairs and ramp
    t.fill(4, -1, -6, 12, -1, 0, null);
    t.fill(4, -2, -6, 12, -2, 0, 'mud');
    for (let x = 4; x <= 12; x++) t.addScaled('sand', x, -1, 1, 1, 0.5, 1);
    for (let x = 4; x <= 12; x++) for (let z = -6; z <= 0; z++) this.blockedForMonsters.add(`${x},${z}`);
    t.fill(0, 0, -5, 2, 1, -2, 'brick');
    for (let x = 0; x <= 2; x++) { t.addScaled('stone', x, 0, -1, 1, 0.5, 1); t.addScaled('stone', x, 0, 0, 1, 1.0, 1); t.addScaled('stone', x, 0, 1, 1, 1.5, 1); }
    t.fill(14, 0, -5, 16, 1, -2, 'brick');
    t.addScaled('planks', 3, 1.75, -4, 11, 0.25, 2);
    for (let x = 3; x <= 13; x += 2) {
      t.addScaled('log', x, 2.0, -4, 0.15, 0.7, 0.15, false);
      t.addScaled('log', x, 2.0, -2.15, 0.15, 0.7, 0.15, false);
    }
    t.addScaled('log', 3, 2.62, -4, 11, 0.1, 0.15, false);
    t.addScaled('log', 3, 2.62, -2.15, 11, 0.1, 0.15, false);
    this.world.addBox({ minX: 3, maxX: 14, minY: 2, maxY: 2.75, minZ: -4.1, maxZ: -3.95, tag: 'rail' });
    this.world.addBox({ minX: 3, maxX: 14, minY: 2, maxY: 2.75, minZ: -2.05, maxZ: -1.9, tag: 'rail' });

    // ---- Meadow: terraced hill (jumping practice) + arch
    t.fill(14, 0, 24, 20, 0, 30, 'grass');
    t.fill(16, 1, 26, 20, 1, 30, 'grass');
    t.fill(18, 2, 28, 20, 2, 30, 'grass');
    t.fill(10, 0, 16, 10, 2, 16, 'brick');
    t.fill(15, 0, 16, 15, 2, 16, 'brick');
    t.fill(10, 3, 16, 15, 3, 16, 'brick');
    // ---- Forest tunnel
    t.fill(-34, 0, 6, -34, 1, 12, 'stone');
    t.fill(-30, 0, 6, -30, 1, 12, 'stone');
    t.fill(-34, 2, 6, -30, 2, 12, 'mossy');
    // Crawl section: 1.4 m ceiling — only passable while crouching (collider 1.3 m).
    t.addScaled('stone', -34, 0, 13, 1, 2, 5);
    t.addScaled('stone', -30, 0, 13, 1, 2, 5);
    t.addScaled('mossy', -33, 1.4, 13, 3, 0.6, 5);
    // ---- Volcano lava pools (hazards, impassable for monsters)
    // Lava rivers through the Volcano Kingdom + frozen river in the mountains.
    for (let z = -44; z <= -18; z++) { const x = 6 + Math.round(Math.sin(z * 0.25) * 2); for (const xx of [x, x + 1]) { t.set(xx, -1, z, 'lava'); this.blockedForMonsters.add(`${xx},${z}`); this.hazards.push({ x: xx + 0.5, z: z + 0.5, r: 0.55, top: 0.4 }); } }
    for (let x = -60; x <= -28; x++) { const z = -30 + Math.round(Math.sin(x * 0.2) * 2); t.set(x, -1, z, 'ice'); t.set(x, -1, z + 1, 'ice'); }
    for (const [cx, cz, r] of [[22, -28, 2], [50, -30, 3]] as const) {
      for (let x = cx - r; x <= cx + r; x++) for (let z = cz - r; z <= cz + r; z++) {
        if (Math.hypot(x - cx, z - cz) > r + 0.3) continue;
        t.set(x, -1, z, 'lava');
        this.blockedForMonsters.add(`${x},${z}`);
        this.hazards.push({ x: x + 0.5, z: z + 0.5, r: 0.55, top: 0.4 });
      }
    }
    // ---- Desert mesa with ramp
    t.fill(44, 0, 30, 52, 0, 38, 'sandstone');
    // Canyon cliffs with a narrow passage + bridge.
    t.fill(30, 0, 8, 31, 3, 16, 'sandstone');
    t.fill(36, 0, 8, 37, 3, 16, 'sandstone');
    t.addScaled('planks', 30, 4, 11, 8, 0.25, 2);
    // Boss arenas: pillar rings around fixed nests.
    for (const n of this.nests) {
      if (!n.boss) continue;
      const blk: BlockType = n.boss === 61 ? 'obsidian' : n.boss === 62 ? 'ice' : 'crystal';
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * Math.PI * 2;
        const x = Math.round(n.center.x + Math.cos(a) * 11), z = Math.round(n.center.z + Math.sin(a) * 11);
        if (i % 5 === 2) continue; // openings
        t.fill(x, 0, z, x, 2 + (i % 2), z, blk);
      }
    }
  }

  private buildNest(n: NestSite): void {
    const t = this.terrain;
    const c = n.center;
    if (n.boss) t.addScaled(n.boss === 61 ? 'obsidian' : n.boss === 62 ? 'ice' : 'crystal', c.x - 2.5, -0.05, c.z - 2.5, 5, 0.2, 5, false);
    t.addScaled('straw', c.x - 1.5, 0, c.z - 1.5, 3, 0.2, 3);
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2;
      t.addScaled('straw', c.x + Math.cos(a) * 2.1 - 0.4, 0, c.z + Math.sin(a) * 2.1 - 0.4, 0.8, 0.4, 0.8, false);
    }
  }

  private buildRamps(): void {
    // Ramp from bridge platform B (rises toward -z)
    this.world.addRamp({ minX: 14, maxX: 17, minZ: -2, maxZ: 4, axis: 'z', dir: -1, y0: 0, y1: 2 });
    this.terrain.rampMesh(14, -2, 17, 4, 0, 2, 'z', -1);
    // Desert mesa ramp
    this.world.addRamp({ minX: 40, maxX: 44, minZ: 32, maxZ: 36, axis: 'x', dir: 1, y0: 0, y1: 1 });
    this.terrain.rampMesh(40, 32, 44, 36, 0, 1, 'x', 1);
  }

  private buildWater(): void {
    const c = document.createElement('canvas');
    c.width = c.height = 32;
    const ctx = c.getContext('2d')!;
    for (let y = 0; y < 32; y++) for (let x = 0; x < 32; x++) {
      const n = hash2(x, y, 11);
      ctx.fillStyle = n > 0.9 ? '#bfe8ff' : n > 0.6 ? '#5ab4f0' : '#3a9ae0';
      ctx.fillRect(x, y, 1, 1);
    }
    this.waterTex = new THREE.CanvasTexture(c);
    this.waterTex.magFilter = THREE.NearestFilter;
    this.waterTex.wrapS = this.waterTex.wrapT = THREE.RepeatWrapping;
    this.waterTex.repeat.set(4.5, 3.5);
    this.waterTex.colorSpace = THREE.SRGBColorSpace;
    const g = new THREE.PlaneGeometry(9, 7).rotateX(-Math.PI / 2);
    const m = new THREE.MeshLambertMaterial({ map: this.waterTex, transparent: true, opacity: 0.78, depthWrite: false });
    const w = new THREE.Mesh(g, m);
    w.position.set(8.5, -0.18, -2.5);
    w.renderOrder = 1;
    this.group.add(w);
    this.water.push(w);
    this.disposables.push(g, m, this.waterTex);
    this.world.addVolume({ minX: 4, maxX: 13, minY: -1.5, maxY: -0.1, minZ: -6, maxZ: 1, tag: 'water' });
    // Lava glow overlay pulse is driven through the terrain material colour of a dedicated mesh.
    this.lavaMat = new THREE.MeshBasicMaterial({ color: 0xff8a2a, transparent: true, opacity: 0.25, depthWrite: false });
    this.disposables.push(this.lavaMat);
  }

  private buildDecor(): void {
    const flowerGeo = new THREE.BoxGeometry(0.16, 0.16, 0.16).translate(0, 0.32, 0);
    const tuftGeo = new THREE.BoxGeometry(0.08, 0.3, 0.08).translate(0, 0.15, 0);
    const mat = new THREE.MeshLambertMaterial();
    this.disposables.push(flowerGeo, tuftGeo, mat);
    const spots: Array<[number, number, Biome]> = [];
    for (let x = MAP.minX; x <= MAP.maxX; x++) for (let z = MAP.minZ; z <= MAP.maxZ; z++) {
      const top = this.terrain.get(x, -1, z);
      if ((top !== 'grass' && top !== 'snow' && top !== 'sand') || this.terrain.get(x, 0, z)) continue;
      if (this.nearReserved(x, z, -3)) continue;
      if (hash2(x, z, 31) > 0.9) spots.push([x, z, this.biomeAt(x, z)]);
    }
    const cols: Record<string, number[]> = { cosmic: [0xb08aff, 0x5ae8ff], meadow: [0xf04a6a, 0xf2d230, 0xf8f8f8, 0x8a6af0], forest: [0xf2d230, 0xf8f8f8], snow: [0x8ad8f8, 0xffffff], desert: [0xf08a2a, 0xe83a5a], swamp: [0xd8f05a, 0x8af0a0] };
    const flowers = new THREE.InstancedMesh(flowerGeo, mat, spots.length);
    const tufts = new THREE.InstancedMesh(tuftGeo, mat, spots.length * 2);
    const m4 = new THREE.Matrix4();
    const col = new THREE.Color();
    spots.forEach(([x, z, b], i) => {
      m4.makeTranslation(x + 0.2 + hash2(x, z, 1) * 0.6, 0, z + 0.2 + hash2(x, z, 2) * 0.6);
      flowers.setMatrixAt(i, m4);
      const pal = cols[b] ?? cols.meadow;
      flowers.setColorAt(i, col.setHex(pal[Math.floor(hash2(x, z, 3) * pal.length)]));
      for (let k = 0; k < 2; k++) {
        m4.makeTranslation(x + hash2(x, z, 10 + k), 0, z + hash2(x, z, 20 + k));
        tufts.setMatrixAt(i * 2 + k, m4);
        tufts.setColorAt(i * 2 + k, col.setHex(b === 'snow' ? 0xc8d8e0 : b === 'desert' ? 0xb8a060 : k ? 0x5ab83a : 0x4aa032));
      }
    });
    for (const im of [flowers, tufts]) { im.computeBoundingSphere(); this.group.add(im); }

    // Glowing crystal caps in the crystal biome (one shared material).
    const cm = new THREE.MeshBasicMaterial({ color: 0xd8b0ff, transparent: true, opacity: 0.55 });
    const cg = new THREE.OctahedronGeometry(0.5, 0);
    this.disposables.push(cm, cg);
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      const mesh = new THREE.Mesh(cg, cm);
      mesh.position.set(Math.cos(a) * 12, 3 + (i % 3), -58 + Math.sin(a) * 7);
      this.group.add(mesh);
      this.crystalLights.push(mesh);
    }
  }

  private buildClouds(): void {
    const geo = new THREE.BoxGeometry(1, 1, 1);
    const mat = new THREE.MeshLambertMaterial({ color: 0xffffff, emissive: 0x9aa8c0, emissiveIntensity: 0.35, transparent: true, opacity: 0.92 });
    this.disposables.push(geo, mat);
    let count = 0;
    for (let i = 0; i < 16; i++) {
      const parts: Array<[number, number, number, number, number, number]> = [];
      const n = 3 + Math.floor(hash2(i, 1, 2) * 3);
      for (let k = 0; k < n; k++) parts.push([(k - n / 2) * 2.6, hash2(i, k, 3), hash2(i, k, 4) * 2 - 1, 3.5 + hash2(i, k, 5) * 2, 1.3 + hash2(i, k, 6), 3 + hash2(i, k, 7) * 1.5]);
      this.cloudData.push({ x: (hash2(i, 9, 1) - 0.5) * 220, y: 22 + hash2(i, 9, 2) * 12, z: (hash2(i, 9, 3) - 0.5) * 220, parts });
      count += n;
    }
    this.clouds = new THREE.InstancedMesh(geo, mat, count);
    this.clouds.frustumCulled = false;
    this.group.add(this.clouds);
    this.updateClouds(0);
  }

  private cloudT = 0;
  private cm4 = new THREE.Matrix4();
  private cq = new THREE.Quaternion();
  private cv = new THREE.Vector3();
  private cs = new THREE.Vector3();
  private updateClouds(dt: number): void {
    this.cloudT += dt;
    let idx = 0;
    for (const c of this.cloudData) {
      const x = ((c.x + this.cloudT * 0.6 + 110) % 220 + 220) % 220 - 110;
      for (const [px, py, pz, sx, sy, sz] of c.parts) {
        this.cm4.compose(this.cv.set(x + px, c.y + py, c.z + pz), this.cq, this.cs.set(sx, sy, sz));
        this.clouds.setMatrixAt(idx++, this.cm4);
      }
    }
    this.clouds.instanceMatrix.needsUpdate = true;
  }

  isInBase(x: number, z: number, margin = 0): boolean {
    return x > BASE_RECT.minX - margin && x < BASE_RECT.maxX + margin && z > BASE_RECT.minZ - margin && z < BASE_RECT.maxZ + margin;
  }

  update(dt: number, time: number): void {
    this.waterTex.offset.set(Math.sin(time * 0.3) * 0.05, time * 0.03);
    this.crystalLights.forEach((m, i) => { m.rotation.y = time * 0.6 + i; m.position.y += Math.sin(time * 1.5 + i) * 0.003; });
    this.updateClouds(dt);
  }

  dispose(): void {
    this.terrain.dispose();
    this.disposables.forEach((d) => d.dispose());
  }
}
