import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { hash2 } from '../core/AssetManager';
import { RARITY, type Rarity as GameRarity } from '../config/RarityConfig';
import { monsterForEgg } from '../monsters/MonsterRegistry';

/**
 * 60 original voxel dinosaur eggs from the user's egg sheet.
 * Each egg is a voxel ellipsoid painted by a pattern function plus optional
 * decorative "extras" (crystals, horns, leaves...). Geometry is generated once
 * per type and shared by every instance.
 */
/** Sheet rarity is only a design hint; the egg's real rarity comes from the monster that hatches from it. */
type Rarity = 'Common' | 'Rare' | 'Epic' | 'Legendary';
export type { GameRarity };

export interface EggTypeDef {
  id: number;
  name: string;
  rarity: GameRarity;
  monsterId: number;
}

interface Surf { x: number; y: number; z: number; i: number; j: number; k: number; theta: number }
type Paint = { c: number; glow?: boolean };
type PatternFn = (s: Surf) => Paint;

interface Extra { x: number; y: number; z: number; w: number; h: number; d: number; c: number; glow?: boolean; rx?: number; ry?: number; rz?: number }
type ExtrasFn = () => Extra[];

interface EggSpec { id: number; name: string; rarity: Rarity; pattern: PatternFn; extras?: ExtrasFn }

// Egg voxel grid
const NX = 12, NY = 14;
export const EGG_VOXEL = 0.037;
export const EGG_WIDTH = NX * EGG_VOXEL;
export const EGG_HEIGHT = NY * EGG_VOXEL;

// ------------------------------------------------------------ pattern helpers
const h3 = (i: number, j: number, k: number, s = 0) => hash2(i * 31 + k * 17, j * 13 + k * 7, s);
const solid = (c: number): PatternFn => () => ({ c });
const jitter = (c: number, s: Surf, amt = 0.08): number => mul(c, 1 - amt + h3(s.i, s.j, s.k, 3) * amt * 2);

function spots(base: number, spot: number, density = 0.3, size = 2, seed = 1): PatternFn {
  return (s) => {
    const on = h3(Math.floor(s.i / size), Math.floor(s.j / size), Math.floor(s.k / size), seed) < density;
    return { c: jitter(on ? spot : base, s) };
  };
}
function bands(cols: number[], n: number, tilt = 0, wobble = 0): PatternFn {
  return (s) => {
    const v = (s.y + 1) * 0.5 + tilt * (s.theta / Math.PI) + Math.sin(s.theta * 3) * wobble;
    const idx = Math.floor(v * n);
    return { c: jitter(cols[((idx % cols.length) + cols.length) % cols.length], s) };
  };
}
/** 3D Worley edges: returns 0 at cell borders, 1 inside. */
function worleyEdge(x: number, y: number, z: number, freq: number, seed: number): { edge: number; cell: number } {
  const X = x * freq, Y = y * freq, Z = z * freq;
  const xi = Math.floor(X), yi = Math.floor(Y), zi = Math.floor(Z);
  let d1 = 9, d2 = 9, cell = 0;
  for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (let c = -1; c <= 1; c++) {
    const cx = xi + a, cy = yi + b, cz = zi + c;
    const fx = cx + h3(cx, cy, cz, seed), fy = cy + h3(cx, cy, cz, seed + 1), fz = cz + h3(cx, cy, cz, seed + 2);
    const d = Math.hypot(X - fx, Y - fy, Z - fz);
    if (d < d1) { d2 = d1; d1 = d; cell = h3(cx, cy, cz, seed + 3); } else if (d < d2) d2 = d;
  }
  return { edge: d2 - d1, cell };
}
function cracks(base: number, crack: number, freq = 2.2, width = 0.16, glow = true, seed = 5): PatternFn {
  return (s) => {
    const w = worleyEdge(s.x, s.y, s.z, freq, seed);
    if (w.edge < width) return { c: crack, glow };
    return { c: jitter(mul(base, 0.85 + w.cell * 0.3), s) };
  };
}
function cells(cols: number[], freq = 2, edgeCol?: number, seed = 9): PatternFn {
  return (s) => {
    const w = worleyEdge(s.x, s.y, s.z, freq, seed);
    if (edgeCol !== undefined && w.edge < 0.12) return { c: edgeCol };
    return { c: jitter(cols[Math.floor(w.cell * cols.length)], s) };
  };
}
function swirl(base: number, line: number, arms = 1, tight = 3, glowLine = false): PatternFn {
  return (s) => {
    // Spiral centred on the front (+z) of the egg.
    const r = Math.hypot(s.x, s.y);
    const a = Math.atan2(s.y, s.x);
    const v = (a * arms) / (Math.PI * 2) + r * tight;
    const on = s.z > -0.2 && ((v % 1) + 1) % 1 < 0.42;
    const back = s.z <= -0.2 && Math.floor((s.y + 1) * 4 + s.theta) % 2 === 0;
    return { c: jitter(on || back ? line : base, s), glow: glowLine && on };
  };
}
function emblem(base: PatternFn, glyph: string[], col: number, glow = false, scale = 1): PatternFn {
  const gh = glyph.length, gw = glyph[0].length;
  return (s) => {
    if (s.z > 0.25) {
      const gx = Math.floor(((s.x / scale) * 0.5 + 0.5) * gw);
      const gy = Math.floor((0.5 - (s.y / scale) * 0.5) * gh);
      if (gx >= 0 && gx < gw && gy >= 0 && gy < gh && glyph[gy][gx] === '#') return { c: col, glow };
      if (gx >= 0 && gx < gw && gy >= 0 && gy < gh && glyph[gy][gx] === 'o') return { c: mul(col, 0.6), glow };
    }
    return base(s);
  };
}
function topCap(base: PatternFn, cap: number, level = 0.45, drip = 0.15, glow = false): PatternFn {
  return (s) => {
    const l = level - Math.max(0, Math.sin(s.theta * 5 + 1)) * drip * 2;
    if (s.y > l) return { c: jitter(cap, s), glow };
    return base(s);
  };
}
function stars(base: PatternFn, star: number, density = 0.06): PatternFn {
  return (s) => (h3(s.i, s.j, s.k, 21) < density ? { c: star, glow: true } : base(s));
}
const mul = (c: number, f: number) => {
  const r = Math.min(255, Math.max(0, Math.round(((c >> 16) & 255) * f)));
  const g = Math.min(255, Math.max(0, Math.round(((c >> 8) & 255) * f)));
  const b = Math.min(255, Math.max(0, Math.round((c & 255) * f)));
  return (r << 16) | (g << 8) | b;
};

// ------------------------------------------------------------ glyphs (front emblems)
const G = {
  paw: ['.#.#.#.', '.......', '.#####.', '#######', '#######', '.#####.', '..###..'],
  heart: ['.##.##.', '#######', '#######', '#######', '.#####.', '..###..', '...#...'],
  star: ['...#...', '..###..', '#######', '.#####.', '.##.##.', '.#...#.', '#.....#'],
  moon: ['..###..', '.##....', '##.....', '##.....', '##.....', '.##....', '..###..'],
  bolt: ['....##.', '...##..', '..####.', '...##..', '..##...', '.##....', '.#.....'],
  flake: ['#..#..#', '.#.#.#.', '..###..', '#######', '..###..', '.#.#.#.', '#..#..#'],
  fish: ['.......', '#..#.#.', '.#######', '#######.', '.#######', '#..#.#.', '.......'],
  leaf: ['....###', '..#####', '.####o.', '.###o#.', '.#o###.', 'o.###..', 'o......'],
  sun: ['#..#..#', '.#.#.#.', '..###..', '#######', '..###..', '.#.#.#.', '#..#..#'],
  diamond: ['...#...', '..###..', '.#####.', '#######', '.#####.', '..###..', '...#...'],
  rainbow: ['.......', '..###..', '.#ooo#.', '#o...o#', '#.....#', '.......', '.......'],
  claw: ['#...#..', '.#...#.', '..#...#', '#..#...', '.#..#..', '..#..#.', '...#..#'],
  ribs: ['...#...', '#######', '...#...', '#######', '...#...', '#######', '...#...'],
  visor: ['.......', '.......', '#######', '#.###.#', '#######', '.......', '.......'],
};

// ------------------------------------------------------------ extras helpers
function ringPoints(n: number, y: number, r: number, seed = 0): Array<[number, number, number, number]> {
  const out: Array<[number, number, number, number]> = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + seed;
    out.push([Math.cos(a) * r, y, Math.sin(a) * r, a]);
  }
  return out;
}
function crystals(col: number, n = 9, glow = false, big = 1): ExtrasFn {
  return () => {
    const ex: Extra[] = [];
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + h3(i, 1, 2) * 0.6;
      const y = -2 + h3(i, 3, 4) * 8;
      const r = (y > 4 ? 3.5 : 5.2);
      const tilt = 0.5 + h3(i, 5, 6) * 0.4;
      const len = (3.5 + h3(i, 7, 8) * 4) * big;
      ex.push({ x: Math.cos(a) * r, y, z: Math.sin(a) * r, w: 2.2 * big, h: len, d: 2.2 * big, c: i % 2 ? col : mul(col, 1.25), glow, rz: -Math.cos(a) * tilt, rx: Math.sin(a) * tilt });
    }
    ex.push({ x: 0, y: 8.5, z: 0, w: 2.6 * big, h: 5 * big, d: 2.6 * big, c: mul(col, 1.2), glow });
    return ex;
  };
}
function spikes(col: number, n = 8, y = 3): ExtrasFn {
  return () => {
    const ex: Extra[] = [];
    for (const [x, yy, z, a] of ringPoints(n, y, 5.6)) {
      ex.push({ x, y: yy, z, w: 2.4, h: 2.4, d: 2.4, c: col, rz: -Math.cos(a) * 1.0, rx: Math.sin(a) * 1.0 });
      ex.push({ x: x * 1.25, y: yy + 0.6, z: z * 1.25, w: 1.4, h: 2, d: 1.4, c: mul(col, 1.1), rz: -Math.cos(a) * 1.1, rx: Math.sin(a) * 1.1 });
    }
    ex.push({ x: 0, y: 8.2, z: 0, w: 2.4, h: 2.6, d: 2.4, c: col });
    ex.push({ x: 0, y: 9.8, z: 0, w: 1.3, h: 1.6, d: 1.3, c: mul(col, 1.1) });
    return ex;
  };
}
function horns(col: number): ExtrasFn {
  return () => {
    const ex: Extra[] = [];
    for (const sx of [-1, 1]) {
      ex.push({ x: sx * 4, y: 6, z: 0, w: 2.6, h: 2.6, d: 2.6, c: col, rz: sx * -0.6 });
      ex.push({ x: sx * 5.6, y: 7.8, z: 0, w: 2, h: 2.4, d: 2, c: col, rz: sx * -0.4 });
      ex.push({ x: sx * 6.2, y: 9.8, z: 0, w: 1.4, h: 2.2, d: 1.4, c: mul(col, 1.1), rz: sx * 0.1 });
    }
    return ex;
  };
}
function leaves(col: number, n = 10, flowers?: number): ExtrasFn {
  return () => {
    const ex: Extra[] = [];
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const y = -3 + (i % 3) * 3.5;
      ex.push({ x: Math.cos(a) * 5.4, y, z: Math.sin(a) * 5.4, w: 3.4, h: 0.8, d: 2.4, c: i % 2 ? col : mul(col, 0.8), ry: -a, rz: 0.6 });
    }
    ex.push({ x: 0, y: 7.6, z: 0, w: 4, h: 1, d: 4, c: col });
    if (flowers !== undefined) {
      for (const [x, y, z] of [[3, 4, 4], [-4, 1, 3], [1, -2, 5.4], [-2, 5.5, -3]] as const) {
        ex.push({ x, y, z, w: 2.6, h: 2.6, d: 1, c: flowers });
        ex.push({ x, y, z: z + 0.3, w: 1, h: 1, d: 1, c: 0xf2d230 });
      }
    }
    return ex;
  };
}

// ------------------------------------------------------------ the 60 eggs
const C = { cream: 0xf2e6cc, sand: 0xe0c48a, dark: 0x3a3438, coal: 0x2a2628 };

const SPECS: EggSpec[] = [
  { id: 1, name: 'Ruby Speckle', rarity: 'Common', pattern: spots(C.cream, 0xc8302a, 0.28, 2) },
  { id: 2, name: 'Tiger Stripe', rarity: 'Common', pattern: bands([0xf08a2a, 0x5a3418], 7, 0.18, 0.05) },
  { id: 3, name: 'Bluebell Dot', rarity: 'Common', pattern: spots(0x2a7ae0, 0x8ad0ff, 0.25, 2, 4) },
  { id: 4, name: 'Vinewrap', rarity: 'Rare', pattern: spots(0x4a9a3a, 0x2e7a2a, 0.4, 2, 7), extras: leaves(0x5ab83a, 12) },
  { id: 5, name: 'Lava Heart', rarity: 'Epic', pattern: cracks(0x4a3a36, 0xff7a1e, 2.2, 0.09) },
  { id: 6, name: 'Glacier Shard', rarity: 'Epic', pattern: solid(0x8ad8f8), extras: crystals(0x8ae0ff, 10, false, 1.1) },
  { id: 7, name: 'Gilded Plate', rarity: 'Rare', pattern: cells([0xf2b62a, 0xe0a020, 0xf8c840], 2.2, 0xb07a10) },
  { id: 8, name: 'Twilight Swirl', rarity: 'Rare', pattern: swirl(0x7a3ad8, 0xb06af0, 1, 2.6) },
  { id: 9, name: 'Dune Block', rarity: 'Common', pattern: cells([0xe0c48a, 0xd0b070, 0xeed6a0], 2.6) },
  { id: 10, name: 'Tidecrest', rarity: 'Rare', pattern: bands([0x2a7ae0, 0x8ad8ff, 0x1a5ac8], 6, 0, 0.12) },
  { id: 11, name: 'Neon Fault', rarity: 'Epic', pattern: cracks(0x2e3036, 0x3ae8f8, 1.6, 0.12) },
  { id: 12, name: 'Thornback', rarity: 'Rare', pattern: spots(0xe8dcc0, 0x3a2a22, 0.3, 2, 12), extras: spikes(0xe0d0a8, 7) },
  { id: 13, name: 'Pawprint', rarity: 'Common', pattern: emblem(solid(0xc82a2a), G.paw, 0xf2c230, false, 0.8) },
  { id: 14, name: 'Amethyst Geode', rarity: 'Epic', pattern: solid(0x8a4ad8), extras: crystals(0xb070f0, 10, false, 1.1) },
  { id: 15, name: 'Jungle Camo', rarity: 'Common', pattern: cells([0x3a8a2a, 0x2a6a22, 0x5aa83a], 2.4) },
  { id: 16, name: 'Cloud Puff', rarity: 'Rare', pattern: swirl(0xf4f4f8, 0x3a8ae0, 2, 2.2) },
  { id: 17, name: 'Ember Cluster', rarity: 'Epic', pattern: cracks(0x4a3a36, 0xf06a1e, 2, 0.1), extras: crystals(0xf09a2a, 7, true) },
  { id: 18, name: 'Buzzwing', rarity: 'Common', pattern: bands([0xf2c230, 0x2a2628], 7, 0.35) },
  { id: 19, name: 'Coral Reef', rarity: 'Rare', pattern: spots(0x2a6ae0, 0x8ad0ff, 0.2, 2, 19), extras: () => [
    { x: 2, y: -1, z: 5.6, w: 1.2, h: 6, d: 1, c: 0xf07aa0 }, { x: 3.4, y: 1, z: 5.4, w: 3, h: 1, d: 1, c: 0xf07aa0 },
    { x: 0.8, y: 1.5, z: 5.6, w: 2, h: 1, d: 1, c: 0xf07aa0 }, { x: 4.2, y: 2.4, z: 5, w: 1, h: 2.4, d: 1, c: 0xf07aa0 }] },
  { id: 20, name: 'Stitched Ruby', rarity: 'Rare', pattern: emblem(solid(0xb82a2a), ['.......', '#.#.#.#', '#######', '.#.#.#.', '.......', '.......', '.......'], 0xf2e6cc, false, 1.1) },
  { id: 21, name: 'Blossom Bush', rarity: 'Rare', pattern: spots(0x3a8a2a, 0x5ab83a, 0.4, 2), extras: leaves(0x4aa83a, 12, 0xf07aa8) },
  { id: 22, name: 'Cactus Dune', rarity: 'Common', pattern: cells([0xe8c88a, 0xd8b070], 2), extras: () => [
    { x: 1, y: 0, z: 5.6, w: 1.6, h: 7, d: 1, c: 0x3a9a3a }, { x: -1, y: 1, z: 5.6, w: 2, h: 1.2, d: 1, c: 0x3a9a3a },
    { x: -1.6, y: 2.2, z: 5.6, w: 1.2, h: 2.4, d: 1, c: 0x3a9a3a }, { x: -4, y: -1, z: 4, w: 1.4, h: 4, d: 1, c: 0x4aa83a }] },
  { id: 23, name: 'Thunderhead', rarity: 'Epic', pattern: topCap(emblem(solid(0x2a4aa8), G.bolt, 0xf2d230, true, 0.8), 0x8a8a96, 0.4, 0.1) },
  { id: 24, name: 'Stardust', rarity: 'Epic', pattern: stars(emblem(solid(0x4a2a98), G.star, 0xf2d230, true, 0.55), 0xffffff, 0.08) },
  { id: 25, name: 'Snowflake', rarity: 'Rare', pattern: topCap(emblem(solid(0x5ab0f0), G.flake, 0xffffff, false, 0.85), 0xf8f8ff, 0.6, 0.12) },
  { id: 26, name: 'Sunforged Gem', rarity: 'Legendary', pattern: emblem(cells([0xe0a020, 0xf2b62a], 2, 0xa8740e), G.diamond, 0x3ae0f0, true, 0.6) },
  { id: 27, name: 'Raptor Slash', rarity: 'Rare', pattern: emblem(solid(0x5a2a98), G.claw, 0xd060f0, false, 0.9) },
  { id: 28, name: 'Lagoon Curl', rarity: 'Rare', pattern: swirl(0x1ab0c0, 0x8af0f0, 1, 1.6) },
  { id: 29, name: 'Bone Crown', rarity: 'Rare', pattern: spots(0x4a9a3a, 0x3a7a2a, 0.4, 2), extras: spikes(0xe8d8b8, 6, 2) },
  { id: 30, name: 'Volcanic Crest', rarity: 'Legendary', pattern: cracks(0x3a2a28, 0xff6a1e, 2.2, 0.1), extras: spikes(0xf07a1e, 6, 2) },
  { id: 31, name: 'Prism Rainbow', rarity: 'Epic', pattern: bands([0xe83a3a, 0xf08a2a, 0xf2d230, 0x4ac84a, 0x3a8ae0, 0x8a4ad8], 9, 0.3) },
  { id: 32, name: 'Moo Spot', rarity: 'Common', pattern: cells([0xf4f4f0, 0xf4f4f0, 0x2a2628], 1.8) },
  { id: 33, name: 'Sunspike', rarity: 'Rare', pattern: spots(0xf07a1e, 0xf8a83a, 0.3, 2), extras: spikes(0xf89a2a, 9, 0) },
  { id: 34, name: 'Fossil Fish', rarity: 'Rare', pattern: stars(emblem(solid(0x2a5ac8), G.fish, 0xf2e6cc, false, 0.85), 0x8ad8ff, 0.03) },
  { id: 35, name: 'Mossy Boulder', rarity: 'Common', pattern: cells([0x8a8a86, 0x9a9a92, 0x7a7a76], 2.2, 0x5a5a56), extras: leaves(0x4a8a2a, 6) },
  { id: 36, name: 'Solar Flare', rarity: 'Legendary', pattern: emblem(solid(0xe0a020), G.sun, 0xfff4a0, true, 0.9) },
  { id: 37, name: 'Horned Royal', rarity: 'Epic', pattern: emblem(solid(0x6a2ab0), G.diamond, 0xe060f0, true, 0.5), extras: horns(0xe8d8b0) },
  { id: 38, name: 'Sweetheart', rarity: 'Rare', pattern: emblem(solid(0xf8a8c8), G.heart, 0xe83a7a, false, 0.75) },
  { id: 39, name: 'Ooze Drip', rarity: 'Rare', pattern: topCap(spots(0x2a2a30, 0x3a3a42, 0.3), 0x7ae83a, 0.25, 0.3, true) },
  { id: 40, name: 'Mecha Core', rarity: 'Epic', pattern: emblem(cells([0x8a9098, 0xa0a8b0], 2, 0x5a6068), G.diamond, 0x3ad8f8, true, 0.55) },
  { id: 41, name: 'Frostbloom', rarity: 'Epic', pattern: solid(0xc8c0e8), extras: crystals(0x9ad8f8, 11) },
  { id: 42, name: 'Void Rift', rarity: 'Epic', pattern: cracks(0x2a2430, 0xe040f0, 1.8, 0.12) },
  { id: 43, name: 'Firebird Plume', rarity: 'Legendary', pattern: bands([0xe83a2a, 0xf2a020, 0x2a6ad8], 6, 0, 0.2), extras: () => ringPoints(10, 4, 4.6).map(([x, y, z, a], i) => ({ x, y, z, w: 3, h: 4, d: 0.8, c: [0xe83a2a, 0xf2c230, 0x2a6ad8][i % 3], ry: -a + Math.PI / 2, rx: 0.4 })) },
  { id: 44, name: 'Tribal Zigzag', rarity: 'Common', pattern: (s) => {
    const zig = Math.abs(((s.theta * 2.5) % 2) - 1);
    const y = (s.y + 1) * 0.5;
    if (Math.abs(y - 0.3 - zig * 0.12) < 0.05 || Math.abs(y - 0.7 - zig * 0.12) < 0.05) return { c: 0xc83a2a };
    if (Math.abs(y - 0.5) < 0.04) return { c: 0x1aa0a8 };
    return { c: jitter(0xe0c08a, s) };
  } },
  { id: 45, name: 'Cavern Glow', rarity: 'Epic', pattern: cells([0x3a3a40, 0x4a4a50], 2.4, 0x2a2a2e), extras: crystals(0x3ab0f8, 8, true) },
  { id: 46, name: 'Fernleaf', rarity: 'Common', pattern: bands([0x3a9a2a, 0x2a7a22], 8, 0, 0.25), extras: leaves(0x5ab83a, 14) },
  { id: 47, name: 'Ribcage', rarity: 'Rare', pattern: emblem(solid(0x5a2a90), G.ribs, 0xe8dcc0, false, 0.9) },
  { id: 48, name: 'Magma Core', rarity: 'Legendary', pattern: cells([0x3a2a28, 0xf07a1e, 0x4a3632, 0xf2c230], 2.4, 0x2a1e1c) },
  { id: 49, name: 'Riptide', rarity: 'Rare', pattern: swirl(0x2a6ae0, 0x8ad8ff, 2, 1.8) },
  { id: 50, name: 'Royal Regalia', rarity: 'Legendary', pattern: emblem(solid(0x5a2aa8), G.diamond, 0xe060f0, true, 0.5), extras: () => [
    ...ringPoints(8, 0, 5.9).map(([x, y, z, a]) => ({ x, y, z, w: 1, h: 12, d: 1, c: 0xf2c230, ry: -a })),
    { x: 0, y: 7.6, z: 0, w: 4, h: 1.4, d: 4, c: 0xf2c230 }, { x: 0, y: 9, z: 0, w: 1.6, h: 1.6, d: 1.6, c: 0xe060f0, glow: true }] },
  { id: 51, name: 'Rainbow Cloud', rarity: 'Epic', pattern: emblem(bands([0xf8c8e0, 0xf8f8ff], 4), G.rainbow, 0xe83a5a, false, 0.85) },
  { id: 52, name: 'Toxic Spore', rarity: 'Rare', pattern: (s) => {
    const on = h3(Math.floor(s.i / 2), Math.floor(s.j / 2), Math.floor(s.k / 2), 52) < 0.28;
    return on ? { c: 0x7af03a, glow: true } : { c: jitter(0x2a2e2a, s) };
  } },
  { id: 53, name: 'Lavender Quartz', rarity: 'Epic', pattern: solid(0xb0a0e8), extras: crystals(0xc8b8f8, 12, false, 1.2) },
  { id: 54, name: 'Honeycomb', rarity: 'Rare', pattern: cells([0xf2b62a, 0xe0a020, 0xc8860e], 3.2, 0x6a4010) },
  { id: 55, name: 'Crimson Horn', rarity: 'Epic', pattern: cells([0xb82a2a, 0xc83232, 0xa02020], 2.6, 0x7a1a1a), extras: horns(0xf2e6cc) },
  { id: 56, name: 'Moonlit Night', rarity: 'Epic', pattern: stars(emblem(solid(0x1e2a6a), G.moon, 0xf2d230, true, 0.7), 0xfff4a0, 0.05) },
  { id: 57, name: 'Robo Sentinel', rarity: 'Legendary', pattern: emblem(cells([0xa0a8b0, 0x8a9098], 2.2, 0x5a6068), G.visor, 0xf03a3a, true, 0.9) },
  { id: 58, name: 'Emerald Leaf', rarity: 'Epic', pattern: emblem((s) => ({ c: jitter(0x5ae83a, s, 0.12), glow: false }), G.leaf, 0x1e7a1e, false, 0.75) },
  { id: 59, name: 'Seraph Egg', rarity: 'Legendary', pattern: cells([0xf4ecd8, 0xe8dcc0], 3, 0xd8c8a8), extras: () => [
    ...ringPoints(14, 10.4, 3.2).map(([x, y, z]) => ({ x, y, z, w: 1.4, h: 1, d: 1.4, c: 0xf2d230, glow: true })),
    { x: -6.6, y: 2, z: -1, w: 3.4, h: 6, d: 1, c: 0xf8f4ec, rz: 0.3 }, { x: -8, y: 3.4, z: -1, w: 2, h: 4, d: 0.8, c: 0xf8f4ec, rz: 0.5 },
    { x: 6.6, y: 2, z: -1, w: 3.4, h: 6, d: 1, c: 0xf8f4ec, rz: -0.3 }, { x: 8, y: 3.4, z: -1, w: 2, h: 4, d: 0.8, c: 0xf8f4ec, rz: -0.5 }] },
  { id: 60, name: 'Nebula Spiral', rarity: 'Legendary', pattern: stars(swirl(0x2a1a5a, 0x8a3ae0, 2, 2.4, true), 0xffffff, 0.04) },
  // ---- Boss eggs (unique rewards)
  { id: 61, name: 'Titan Rex Egg', rarity: 'Legendary', pattern: cracks(0x2a1a16, 0xff6a1e, 2.4, 0.11), extras: spikes(0x3a2a26, 8) },
  { id: 62, name: 'Frost Colossus Egg', rarity: 'Epic', pattern: cells([0xb8e8f8, 0xd8f8ff, 0x8ad0f0], 2.6, 0x3a8ae0), extras: crystals(0xd8f8ff, 9, true, 1) },
  { id: 63, name: 'Cosmic Emperor Egg', rarity: 'Legendary', pattern: stars(swirl(0x1a1040, 0xb08aff, 3, 2.2, true), 0xffffff, 0.07), extras: horns(0xf2e8ff) },
];

export const EGG_TYPES: EggTypeDef[] = SPECS.map(({ id, name }) => ({ id, name, rarity: monsterForEgg(id).rarity, monsterId: monsterForEgg(id).id }));
export const RARITY_COLORS: Record<GameRarity, string> = Object.fromEntries(Object.entries(RARITY).map(([k, v]) => [k, v.color])) as Record<GameRarity, string>;

// ------------------------------------------------------------ geometry builder
const geoCache = new Map<number, { body: THREE.BufferGeometry; glow: THREE.BufferGeometry | null }>();

function inside(i: number, j: number, k: number): boolean {
  if (i < 0 || j < 0 || k < 0 || i >= NX || j >= NY || k >= NX) return false;
  const u = ((i + 0.5) / NX) * 2 - 1;
  const v = ((j + 0.5) / NY) * 2 - 1;
  const w = ((k + 0.5) / NX) * 2 - 1;
  const r = Math.sqrt(Math.max(0, 1 - v * v)) * (1 - 0.14 * v) + 0.06;
  return u * u + w * w <= r * r;
}

const FACES = [
  { n: [1, 0, 0], v: [[1, 0, 0], [1, 1, 0], [1, 1, 1], [1, 0, 1]] },
  { n: [-1, 0, 0], v: [[0, 0, 1], [0, 1, 1], [0, 1, 0], [0, 0, 0]] },
  { n: [0, 1, 0], v: [[0, 1, 1], [1, 1, 1], [1, 1, 0], [0, 1, 0]] },
  { n: [0, -1, 0], v: [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]] },
  { n: [0, 0, 1], v: [[1, 0, 1], [1, 1, 1], [0, 1, 1], [0, 0, 1]] },
  { n: [0, 0, -1], v: [[0, 0, 0], [0, 1, 0], [1, 1, 0], [1, 0, 0]] },
];

function pushColor(arr: number[], c: number, f: number): void {
  const col = new THREE.Color(c); // hex is sRGB; Color converts to linear working space
  arr.push(col.r * f, col.g * f, col.b * f);
}

function boxGeo(e: Extra): THREE.BufferGeometry {
  const s = EGG_VOXEL;
  const g = new THREE.BoxGeometry(e.w * s, e.h * s, e.d * s).toNonIndexed();
  g.deleteAttribute('uv');
  if (e.rx) g.rotateX(e.rx);
  if (e.ry) g.rotateY(e.ry);
  if (e.rz) g.rotateZ(e.rz);
  g.translate(e.x * s, e.y * s + EGG_HEIGHT / 2, e.z * s);
  const n = g.attributes.position.count;
  const cols: number[] = [];
  const nrm = g.attributes.normal;
  for (let i = 0; i < n; i++) pushColor(cols, e.c, nrm.getY(i) > 0.5 ? 1.08 : nrm.getY(i) < -0.5 ? 0.7 : 0.92);
  g.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
  return g;
}

/** Build (or fetch cached) egg geometry. Origin at the egg's bottom centre. */
export function getEggGeometry(id: number): { body: THREE.BufferGeometry; glow: THREE.BufferGeometry | null } {
  const hit = geoCache.get(id);
  if (hit) return hit;
  const spec = SPECS.find((s) => s.id === id) ?? SPECS[0];
  const pos: number[] = [], nor: number[] = [], col: number[] = [];
  const gpos: number[] = [], gnor: number[] = [], gcol: number[] = [];
  const s = EGG_VOXEL;
  for (let i = 0; i < NX; i++) for (let j = 0; j < NY; j++) for (let k = 0; k < NX; k++) {
    if (!inside(i, j, k)) continue;
    const x = ((i + 0.5) / NX) * 2 - 1, y = ((j + 0.5) / NY) * 2 - 1, z = ((k + 0.5) / NX) * 2 - 1;
    const l = Math.hypot(x, y, z) || 1;
    const paint = spec.pattern({ x: x / l, y: y / l, z: z / l, i, j, k, theta: Math.atan2(z, x) });
    const nbr = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
    for (let f = 0; f < 6; f++) {
      const [di, dj, dk] = nbr[f];
      if (inside(i + di, j + dj, k + dk)) continue;
      const F = FACES[f];
      const light = f === 2 ? 1.08 : f === 3 ? 0.72 : f === 4 || f === 5 ? 0.95 : 0.9;
      const P = paint.glow ? gpos : pos, N = paint.glow ? gnor : nor, Cc = paint.glow ? gcol : col;
      const quad = [0, 1, 2, 0, 2, 3];
      for (const q of quad) {
        const vv = F.v[q];
        P.push((i + vv[0] - NX / 2) * s, (j + vv[1]) * s, (k + vv[2] - NX / 2) * s);
        N.push(F.n[0], F.n[1], F.n[2]);
        pushColor(Cc, paint.c, paint.glow ? 1.0 : light);
      }
    }
  }
  const body = new THREE.BufferGeometry();
  body.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  body.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  body.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  let glow: THREE.BufferGeometry | null = null;
  if (gpos.length) {
    glow = new THREE.BufferGeometry();
    glow.setAttribute('position', new THREE.Float32BufferAttribute(gpos, 3));
    glow.setAttribute('normal', new THREE.Float32BufferAttribute(gnor, 3));
    glow.setAttribute('color', new THREE.Float32BufferAttribute(gcol, 3));
  }
  if (spec.extras) {
    const ex = spec.extras();
    const normal = ex.filter((e) => !e.glow).map(boxGeo);
    const glowing = ex.filter((e) => e.glow).map(boxGeo);
    if (normal.length) body.copy(mergeGeometries([body, ...normal])!);
    if (glowing.length) glow = mergeGeometries(glow ? [glow, ...glowing] : glowing)!;
  }
  body.computeBoundingSphere();
  glow?.computeBoundingSphere();
  const res = { body, glow };
  geoCache.set(id, res);
  return res;
}

export function getEggType(id: number): EggTypeDef {
  return EGG_TYPES.find((e) => e.id === id) ?? EGG_TYPES[0];
}

export function disposeEggGeometries(): void {
  geoCache.forEach((g) => { g.body.dispose(); g.glow?.dispose(); });
  geoCache.clear();
}
