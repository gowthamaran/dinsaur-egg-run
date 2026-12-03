import { RARITY, type Rarity } from '../config/RarityConfig';

/**
 * Central, data-driven monster registry. One reusable behaviour controller and
 * one procedural model builder read these configs — no per-monster code paths.
 */
export type Family = 'raptor' | 'rex' | 'horned' | 'armored' | 'longneck' | 'winged' | 'sail' | 'aquatic' | 'elemental';
export type Pattern = 'plain' | 'stripes' | 'spots' | 'scales';
export type Zone = 'meadow' | 'forest' | 'desert' | 'swamp' | 'snow' | 'volcano' | 'crystal' | 'cosmic';

export interface MonsterFeatures {
  horns?: 0 | 1 | 2 | 3;
  frill?: boolean;
  spikes?: boolean; // back spikes
  plates?: boolean; // back plates
  sail?: boolean;
  crest?: boolean;
  club?: boolean; // tail club
  wings?: boolean;
  crystals?: boolean;
  glow?: boolean; // emissive accents (eyes / markings)
}

export interface MonsterDef {
  id: number;
  name: string;
  rarity: Rarity;
  family: Family;
  eggId: number;
  /** Procedural model + texture configuration. */
  palette: { body: number; belly: number; accent: number; eye: number };
  pattern: Pattern;
  features: MonsterFeatures;
  adultSize: number; // overall scale multiplier
  babySize: number;
  walkSpeed: number;
  chaseSpeed: number;
  detectionRadius: number;
  attackRadius: number;
  attackCooldown: number;
  chaseDuration: number;
  damage: number;
  health: number;
  hatchSeconds: number;
  incomePerSecond: number;
  sellValue: number;
  territory: Zone[];
  spawnWeight: number;
  anim: { strideScale: number; heavy: boolean };
  sound: { roarPitch: number };
  unlock: { requiresDiscovered?: number };
  /** Only implemented creatures can spawn / be obtained. */
  implemented: boolean;
}

type Raw = [number, string, Rarity, Family, number, number, number, number, Pattern, MonsterFeatures, number?, Zone[]?];

// id, name, rarity, family, eggId, body, belly, accent, pattern, features, size?, zones?
const RAW: Raw[] = [
  // ---- Common
  [1, 'Grass Raptor', 'Common', 'raptor', 15, 0x5cb83a, 0xd8f0a0, 0x2e7a22, 'stripes', {}, 0.9, ['meadow', 'forest']],
  [2, 'Pebble Rex', 'Common', 'rex', 32, 0x9a9aa2, 0xdcdcd0, 0x5a5a62, 'spots', {}, 1.0, ['meadow']],
  [3, 'Leaf Hopper', 'Common', 'raptor', 46, 0x7ad04a, 0xf0f0b0, 0x3a8a2a, 'plain', { crest: true }, 0.75, ['meadow', 'forest']],
  [4, 'Sand Runner', 'Common', 'raptor', 9, 0xe0c080, 0xf8ecc8, 0xb08a4a, 'spots', {}, 0.85, ['desert', 'meadow']],
  [5, 'Mossback', 'Common', 'armored', 35, 0x6a8a4a, 0xc8c8a0, 0x4a6a2a, 'scales', { spikes: true }, 0.9, ['forest', 'swamp']],
  [6, 'Tiny Horn', 'Common', 'horned', 13, 0xe08a4a, 0xf8d8b0, 0xf8f0d8, 'plain', { horns: 1 }, 0.8, ['meadow']],
  [7, 'Mud Chomper', 'Common', 'aquatic', 44, 0x8a5a3a, 0xc89a6a, 0x5a3a22, 'spots', {}, 0.9, ['swamp', 'meadow']],
  [8, 'Forest Stomper', 'Common', 'longneck', 4, 0x4a8a3a, 0xb8d890, 0x2a5a22, 'spots', {}, 1.0, ['forest']],
  [9, 'Yellow Snapper', 'Common', 'raptor', 18, 0xf2d040, 0xfff4c0, 0x2a2628, 'stripes', {}, 0.8, ['meadow', 'desert']],
  [10, 'Brown Spike', 'Common', 'armored', 12, 0x8a6a4a, 0xd8c0a0, 0xe8dcc0, 'plain', { spikes: true, club: true }, 0.85, ['forest', 'desert']],
  // ---- Uncommon
  [11, 'Emerald Raptor', 'Uncommon', 'raptor', 58, 0x2ac86a, 0xc0f8d8, 0x0a7a3a, 'scales', { crest: true }, 0.95, ['forest']],
  [12, 'Flame Tail', 'Uncommon', 'raptor', 2, 0xf07a1e, 0xf8d0a0, 0xd8301e, 'stripes', { glow: true }, 0.95, ['desert', 'volcano']],
  [13, 'Blue Fang', 'Uncommon', 'rex', 3, 0x3a7ae0, 0xc8e0ff, 0x1a3a8a, 'stripes', {}, 1.05, ['swamp', 'forest']],
  [14, 'Cactus Horn', 'Uncommon', 'horned', 22, 0x5aa84a, 0xe8d8a0, 0xf0f0d0, 'spots', { horns: 3, spikes: true }, 1.0, ['desert']],
  [15, 'Swamp Stalker', 'Uncommon', 'aquatic', 39, 0x4a6a3a, 0x9ac87a, 0x7ae83a, 'scales', { glow: true }, 1.0, ['swamp']],
  [16, 'Snow Runner', 'Uncommon', 'raptor', 25, 0xe8f0f8, 0xffffff, 0x6ab0e8, 'spots', {}, 0.9, ['snow']],
  [17, 'Thunder Claw', 'Uncommon', 'raptor', 1, 0x3a3a8a, 0xb0b8f0, 0xf2d230, 'stripes', { glow: true, crest: true }, 0.95, ['desert', 'swamp']],
  [18, 'Jungle Trike', 'Uncommon', 'horned', 21, 0x3a9a4a, 0xd8e8a0, 0xf07aa8, 'spots', { horns: 3, frill: true }, 1.1, ['forest']],
  [19, 'Rock Shell', 'Uncommon', 'armored', 7, 0x8a8278, 0xc8c0b0, 0xe0a020, 'scales', { plates: true }, 1.0, ['desert', 'snow']],
  [20, 'Aqua Snapper', 'Uncommon', 'aquatic', 10, 0x2a9ad8, 0xb0e8ff, 0x1a5ac8, 'stripes', { crest: true }, 1.0, ['swamp']],
  // ---- Rare
  [21, 'Crimson Rex', 'Rare', 'rex', 20, 0xc82a2a, 0xf0c0a0, 0x5a1a1a, 'stripes', {}, 1.2, ['volcano', 'desert']],
  [22, 'Frost Horn', 'Rare', 'horned', 6, 0x8ad8f8, 0xf0faff, 0x2a6ab8, 'scales', { horns: 2, frill: true, crystals: true }, 1.15, ['snow']],
  [23, 'Golden Raptor', 'Rare', 'raptor', 26, 0xf2b62a, 0xfff0b0, 0xa8740e, 'scales', { crest: true, glow: true }, 1.0, ['desert']],
  [24, 'Crystal Fang', 'Rare', 'raptor', 14, 0x9a5ad8, 0xe0c8ff, 0xd8a0ff, 'plain', { crystals: true, glow: true }, 1.0, ['snow', 'crystal']],
  [25, 'Toxic Tail', 'Rare', 'armored', 52, 0x3a3a32, 0x6a6a5a, 0x7af03a, 'spots', { spikes: true, club: true, glow: true }, 1.05, ['swamp']],
  [26, 'Lava Spike', 'Rare', 'sail', 5, 0x4a3a36, 0x8a6a5a, 0xff6a1e, 'scales', { sail: true, glow: true }, 1.15, ['volcano']],
  [27, 'Iron Jaw', 'Rare', 'rex', 40, 0x7a8290, 0xb8c0c8, 0x3ad8f8, 'plain', { plates: true, glow: true }, 1.2, ['snow', 'desert']],
  [28, 'Shadow Runner', 'Rare', 'raptor', 27, 0x2a2232, 0x5a4a6a, 0xd060f0, 'stripes', { glow: true }, 1.0, ['forest', 'swamp']],
  [29, 'Ocean Serpent', 'Rare', 'aquatic', 34, 0x1a5ac8, 0x8ad8ff, 0x3ae8f0, 'scales', { crest: true }, 1.2, ['swamp']],
  [30, 'Storm Wing', 'Rare', 'winged', 16, 0x6a8ab0, 0xe8f0ff, 0xf2d230, 'plain', { wings: true, crest: true }, 1.0, ['snow', 'desert']],
  // ---- Epic
  [31, 'Magma Rex', 'Epic', 'rex', 48, 0x3a2a28, 0xf07a1e, 0xffc030, 'scales', { spikes: true, glow: true }, 1.35, ['volcano']],
  [32, 'Ice Titan', 'Epic', 'elemental', 41, 0xc8e0f8, 0xffffff, 0x6ab8f0, 'scales', { crystals: true }, 1.35, ['snow']],
  [33, 'Thunder Beast', 'Epic', 'horned', 23, 0x2a3a8a, 0x8a9ae0, 0xf2e030, 'stripes', { horns: 2, glow: true, spikes: true }, 1.3, ['snow', 'volcano']],
  [34, 'Amethyst Horn', 'Epic', 'horned', 37, 0x6a2ab0, 0xd8b0f8, 0xe8d8b0, 'scales', { horns: 3, frill: true, crystals: true }, 1.3, ['crystal', 'snow']],
  [35, 'Phantom Raptor', 'Epic', 'raptor', 47, 0xd8d8f0, 0xf8f8ff, 0x8a4ad8, 'plain', { glow: true, crest: true }, 1.1, ['swamp', 'crystal']],
  [36, 'Solar Stomper', 'Epic', 'longneck', 36, 0xf0a020, 0xfff0b0, 0xff5a1e, 'spots', { glow: true }, 1.3, ['desert', 'volcano']],
  [37, 'Neon Fang', 'Epic', 'raptor', 42, 0x1e1a28, 0x3a3048, 0xff3ac8, 'stripes', { glow: true, spikes: true }, 1.05, ['volcano', 'crystal']],
  [38, 'Toxic Titan', 'Epic', 'elemental', 29, 0x4a8a2a, 0x9ad86a, 0x7af03a, 'spots', { spikes: true, glow: true }, 1.35, ['swamp']],
  [39, 'Diamond Shell', 'Epic', 'armored', 53, 0xb0a0e8, 0xe8e0ff, 0x8af0ff, 'scales', { plates: true, crystals: true }, 1.25, ['crystal', 'snow']],
  [40, 'Ancient Wing', 'Epic', 'winged', 43, 0xc8302a, 0xf2c230, 0x2a6ad8, 'stripes', { wings: true, crest: true }, 1.2, ['volcano', 'desert']],
  // ---- Legendary
  [41, 'Inferno Rex', 'Legendary', 'rex', 30, 0x2a1a18, 0xff6a1e, 0xffd040, 'scales', { spikes: true, horns: 2, glow: true }, 1.55, ['volcano']],
  [42, 'Golden Titan', 'Legendary', 'elemental', 54, 0xe8b020, 0xfff0a0, 0xa86a10, 'scales', { crystals: true, glow: true }, 1.5, ['desert', 'crystal']],
  [43, 'Storm Dragon', 'Legendary', 'winged', 49, 0x2a5ab0, 0xb0d0ff, 0xf2e030, 'scales', { wings: true, horns: 2, spikes: true, glow: true }, 1.45, ['snow', 'crystal']],
  [44, 'Obsidian King', 'Legendary', 'rex', 17, 0x1a1a22, 0x4a3a5a, 0xf09a2a, 'plain', { horns: 3, plates: true, glow: true }, 1.6, ['volcano']],
  [45, 'Crystal Emperor', 'Legendary', 'horned', 45, 0x3a3a48, 0x8ad8f8, 0x3ab0f8, 'scales', { horns: 3, frill: true, crystals: true, glow: true }, 1.5, ['crystal']],
  [46, 'Frost Emperor', 'Legendary', 'sail', 28, 0x8ae0f0, 0xf0ffff, 0x2a8ac8, 'scales', { sail: true, crystals: true, glow: true }, 1.5, ['snow']],
  [47, 'Ancient Colossus', 'Legendary', 'longneck', 55, 0xa83a2a, 0xe8c8a0, 0xf2e6cc, 'scales', { plates: true, horns: 2 }, 1.55, ['crystal', 'desert']],
  [48, 'Thunder Rex', 'Legendary', 'rex', 8, 0x4a2a98, 0xb08af0, 0xf2e030, 'stripes', { spikes: true, glow: true, crest: true }, 1.55, ['volcano', 'snow']],
  // ---- Mythical
  [49, 'Galaxy Raptor', 'Mythical', 'raptor', 24, 0x2a1a5a, 0x6a4ab0, 0xffffff, 'spots', { glow: true, crest: true }, 1.25, ['crystal']],
  [50, 'Celestial Rex', 'Mythical', 'rex', 59, 0xf4ecd8, 0xffffff, 0xf2d230, 'scales', { wings: true, glow: true, horns: 2 }, 1.6, ['crystal']],
  [51, 'Rainbow Titan', 'Mythical', 'elemental', 31, 0xe83a5a, 0xf2d230, 0x3a8ae0, 'stripes', { crystals: true, glow: true }, 1.55, ['crystal']],
  [52, 'Void Dragon', 'Mythical', 'winged', 60, 0x1a0a2a, 0x4a2a7a, 0xb04af0, 'scales', { wings: true, horns: 3, spikes: true, glow: true }, 1.55, ['crystal', 'volcano']],
  [53, 'Lunar Beast', 'Mythical', 'horned', 56, 0x1e2a6a, 0x8a9ad8, 0xf2e8a0, 'spots', { horns: 2, frill: true, glow: true }, 1.5, ['crystal', 'snow']],
  [54, 'Solar Emperor', 'Mythical', 'sail', 50, 0xf2b62a, 0xfff0c0, 0xff4a1e, 'scales', { sail: true, horns: 2, glow: true }, 1.6, ['crystal', 'desert']],
  [55, 'Cosmic Serpent', 'Mythical', 'aquatic', 19, 0x2a2a7a, 0x8a6af0, 0x3ae8f0, 'spots', { crest: true, glow: true }, 1.5, ['crystal', 'swamp']],
  // ---- Secret
  [56, 'Glitch Rex', 'Secret', 'rex', 57, 0x2af08a, 0x1a1a1a, 0xff2ad8, 'stripes', { glow: true, spikes: true }, 1.5, ['crystal']],
  [57, 'Dark Matter Titan', 'Secret', 'elemental', 11, 0x0a0a12, 0x2a2a3a, 0x8a3af0, 'scales', { crystals: true, glow: true }, 1.7, ['crystal', 'volcano']],
  [58, 'Eternal Dragon', 'Secret', 'winged', 33, 0xf2f0e0, 0xf2d230, 0xff8a2a, 'scales', { wings: true, horns: 2, crest: true, glow: true }, 1.65, ['crystal']],
  [59, 'Prism King', 'Secret', 'horned', 51, 0xf8f8ff, 0xf8c8e0, 0x3ac8f0, 'stripes', { horns: 3, frill: true, crystals: true, glow: true }, 1.6, ['crystal']],
  [60, 'Genesis Monster', 'Secret', 'sail', 38, 0xf8a8c8, 0xffffff, 0xe83a7a, 'spots', { sail: true, wings: true, glow: true }, 1.7, ['crystal']],
  // ---- Bosses (fixed arenas; unique eggs 61–63)
  [61, 'Titan Rex', 'Legendary', 'rex', 61, 0x3a1a14, 0xa84a2a, 0xff6a1e, 'scales', { spikes: true, horns: 2, glow: true }, 2.4, ['volcano']],
  [62, 'Frost Colossus', 'Epic', 'longneck', 62, 0xb8e8f8, 0xf0ffff, 0x3a8ae0, 'scales', { plates: true, crystals: true, glow: true }, 2.3, ['snow']],
  [63, 'Cosmic Emperor', 'Secret', 'winged', 63, 0x1a1040, 0x5a3ab0, 0xf2e8ff, 'spots', { wings: true, horns: 3, crest: true, glow: true }, 2.2, ['cosmic']],
];
export const BOSS_IDS = new Set([61, 62, 63]);

const FAMILY_SPEED: Record<Family, number> = {
  raptor: 1.04, rex: 1.0, horned: 0.99, armored: 0.95, longneck: 0.97, winged: 1.03, sail: 0.99, aquatic: 0.97, elemental: 0.98,
};
const RARITY_INDEX: Record<Rarity, number> = { Common: 0, Uncommon: 1, Rare: 2, Epic: 3, Legendary: 4, Mythical: 5, Secret: 6 };
const SPAWN_WEIGHT: Record<Rarity, number> = { Common: 100, Uncommon: 55, Rare: 25, Epic: 10, Legendary: 4, Mythical: 1.4, Secret: 0.35 };

export const MONSTERS: MonsterDef[] = RAW.map(([id, name, rarity, family, eggId, body, belly, accent, pattern, features, size = 1, zones = ['meadow']]) => {
  const r = RARITY[rarity];
  const big = size >= 1.3;
  return {
    id, name, rarity, family, eggId,
    palette: { body, belly, accent, eye: features.glow ? accent : 0x1a1a24 },
    pattern, features,
    adultSize: size,
    babySize: 0.42 + size * 0.06,
    walkSpeed: (big ? 1.6 : 2.0) * FAMILY_SPEED[family],
    chaseSpeed: r.chaseSpeed * (id > 60 ? 1.05 : 1), // exact per-rarity chase speed (bosses +5%)
    detectionRadius: r.detection,
    attackRadius: 1.2 + size * 0.7,
    attackCooldown: big ? 2.0 : 1.6,
    chaseDuration: r.chaseDuration,
    damage: r.damage,
    health: Math.round(60 * size * (1 + RARITY_INDEX[rarity] * 0.5)),
    hatchSeconds: r.hatchSeconds,
    incomePerSecond: r.income,
    sellValue: r.sell,
    territory: zones,
    spawnWeight: SPAWN_WEIGHT[rarity],
    anim: { strideScale: size, heavy: big },
    sound: { roarPitch: 1.4 - size * 0.45 },
    unlock: {},
    implemented: true,
  };
});


const byId = new Map(MONSTERS.map((m) => [m.id, m]));
const byEgg = new Map(MONSTERS.map((m) => [m.eggId, m]));

export function getMonster(id: number): MonsterDef {
  return byId.get(id) ?? MONSTERS[0];
}

/** Egg → monster migration map (Phase 1 egg ids are preserved unchanged). */
export function monsterForEgg(eggId: number): MonsterDef {
  return byEgg.get(eggId) ?? MONSTERS[0];
}

export function obtainableMonsters(): MonsterDef[] {
  return MONSTERS.filter((m) => m.implemented);
}

/** Weighted pick of a monster for a zone (only implemented creatures). */
/** Territory spawn configuration: species of exactly this rarity (bosses excluded). */
export function pickMonsterForRarity(rarity: Rarity, rng: () => number): MonsterDef {
  const list = MONSTERS.filter((m) => m.implemented && m.rarity === rarity && m.id <= 60);
  return list[Math.floor(rng() * list.length) % list.length];
}

export function pickMonsterForZone(zone: Zone, maxRank: number, rng: () => number): MonsterDef {
  const pool = MONSTERS.filter((m) => m.implemented && m.id <= 60 && m.territory.includes(zone) && RARITY_INDEX[m.rarity] <= maxRank);
  const list = pool.length ? pool : MONSTERS.filter((m) => m.implemented && RARITY_INDEX[m.rarity] === 0);
  const total = list.reduce((s, m) => s + m.spawnWeight, 0);
  let x = rng() * total;
  for (const m of list) { x -= m.spawnWeight; if (x <= 0) return m; }
  return list[list.length - 1];
}

export { RARITY_INDEX };
