/**
 * Phase 3 central balance configuration. Every tunable number for speed
 * progression, training, cash, incubation, mutations, evolution, riding,
 * territories, power-ups, the lucky wheel, skins, radar and quests lives here.
 */
import type { Rarity } from './RarityConfig';
import { reducePrice } from './Phase4Config';

// ------------------------------------------------------------ speed progression
export const SPEED = {
  baseRun: 6,
  perLevel: 0.15,
  xpDivisor: 25,
  /** Soft cap on trained running speed (keeps collisions/camera stable). */
  maxRun: 28,
  walkMul: 0.67,
  sprintMul: 1.25,
  sneakMul: 0.4,
  carryMul: 0.85,
};
export function speedLevel(totalXP: number): number {
  return Math.floor(Math.sqrt(Math.max(0, totalXP) / SPEED.xpDivisor)) + 1;
}
export function xpForLevel(level: number): number {
  return SPEED.xpDivisor * Math.max(0, level - 1) ** 2;
}
export function runSpeedForLevel(level: number): number {
  return Math.min(SPEED.maxRun, SPEED.baseRun + SPEED.perLevel * (level - 1));
}

// ------------------------------------------------------------ treadmills (player training)
export interface TreadmillTier { name: string; rate: number; cost: number; frame: number; accent: number; belt: number; fx: 'none' | 'spark' | 'energy' }
export const TREADMILLS: TreadmillTier[] = [
  { name: 'Basic', rate: 2, cost: 0, frame: 0x8a8e96, accent: 0x5a5e66, belt: 0x26262a, fx: 'none' },
  { name: 'Advanced', rate: 8, cost: 500, frame: 0xc8ccd4, accent: 0x2a7ae0, belt: 0x22262e, fx: 'none' },
  { name: 'Professional', rate: 20, cost: 2500, frame: 0x26262c, accent: 0xd83030, belt: 0x1a1a1e, fx: 'none' },
  { name: 'Turbo', rate: 50, cost: 10000, frame: 0x3a3a42, accent: 0xf28a1e, belt: 0x222226, fx: 'none' },
  { name: 'Electric', rate: 120, cost: 50000, frame: 0x2a3440, accent: 0x3ae8f0, belt: 0x18222a, fx: 'spark' },
  { name: 'Hyper', rate: 300, cost: 250000, frame: 0x2a2238, accent: 0xa85af0, belt: 0x1a1426, fx: 'spark' },
  { name: 'Quantum', rate: 750, cost: 1000000, frame: 0x1e1a2a, accent: 0xf2c230, belt: 0x241a36, fx: 'energy' },
];

// ------------------------------------------------------------ cash economy
export const ECONOMY: Record<Rarity, { cash: number; sell: number }> = {
  Common: { cash: 2, sell: 75 },
  Uncommon: { cash: 5, sell: 250 },
  Rare: { cash: 15, sell: 1000 },
  Epic: { cash: 40, sell: 5000 },
  Legendary: { cash: 100, sell: 25000 },
  Mythical: { cash: 300, sell: 100000 },
  Secret: { cash: 1000, sell: 500000 },
};
export const SELL_ADJUST = 1;
export const STARTING_CASH = 100;
export const MAX_CASH = 1e15;
export const COLLECTION_CAPACITY = 60;

export const ENCLOSURE_COSTS = [0, 0, 0, 250, 500, 1000, 2000, 4000, 8000, 15000, 25000, 40000, 60000, 90000, 130000, 180000, 250000, 350000, 500000, 750000];

// ------------------------------------------------------------ incubation
export const INCUBATION_SECONDS: Record<Rarity, number> = {
  Common: 10, Uncommon: 30, Rare: 60, Epic: 180, Legendary: 300, Mythical: 600, Secret: 900,
};
export const INCUBATOR_COSTS = [0, 500, 2500, 10000, 50000, 250000];
export const EGG_QUEUE_LIMIT = 12;
/** In-game paid hatchery speed upgrade (never reaches zero). */
export const HATCH_SPEED = { perLevel: 0.15, costs: [2000, 15000, 100000] };

// ------------------------------------------------------------ mutations
export type MutationId = 'normal' | 'golden' | 'diamond' | 'lava' | 'rainbow' | 'galaxy';
export interface MutationDef { id: MutationId; name: string; p: number; mult: number; color: string; body?: number; belly?: number; accent?: number; pattern?: 'plain' | 'stripes' | 'spots' | 'scales'; glow?: boolean }
export const MUTATIONS: MutationDef[] = [
  { id: 'normal', name: 'Normal', p: 0.85, mult: 1, color: '#d8d8e0' },
  { id: 'golden', name: 'Golden', p: 0.08, mult: 2, color: '#f2c230', body: 0xe8b828, belly: 0xfff0a0, accent: 0xb07a10, pattern: 'scales' },
  { id: 'diamond', name: 'Diamond', p: 0.04, mult: 4, color: '#7ae8ff', body: 0x8ae0f8, belly: 0xe8fcff, accent: 0x2ab0e8, pattern: 'scales', glow: true },
  { id: 'lava', name: 'Lava', p: 0.015, mult: 8, color: '#ff7a2a', body: 0x2a2224, belly: 0x4a2a22, accent: 0xff7a1e, pattern: 'stripes', glow: true },
  { id: 'rainbow', name: 'Rainbow', p: 0.01, mult: 12, color: '#ff8ae0', body: 0xe84a8a, belly: 0xf2d230, accent: 0x3ac8f0, pattern: 'stripes', glow: true },
  { id: 'galaxy', name: 'Galaxy', p: 0.005, mult: 25, color: '#a88aff', body: 0x2a1a5a, belly: 0x4a2a8a, accent: 0xffffff, pattern: 'spots', glow: true },
];
export function mutationDef(id: MutationId | undefined): MutationDef {
  return MUTATIONS.find((m) => m.id === id) ?? MUTATIONS[0];
}
export function rollMutation(r: number): MutationId {
  let acc = 0;
  for (const m of MUTATIONS) { acc += m.p; if (r < acc) return m.id; }
  return 'normal';
}

// ------------------------------------------------------------ evolution
export const EVOLUTION = [
  { name: 'Normal', mult: 1, scale: 1 },
  { name: 'Evolved', mult: 4, scale: 1.18 },
  { name: 'Supreme', mult: 16, scale: 1.36 },
];

// ------------------------------------------------------------ riding
export const MOUNT_SPEED: Record<Rarity, number> = { Common: 7, Uncommon: 8, Rare: 10, Epic: 12, Legendary: 15, Mythical: 18, Secret: 22 };
export const RIDEABLE_FAMILIES = new Set(['raptor', 'rex', 'horned', 'armored', 'sail', 'longneck']);

// ------------------------------------------------------------ dinosaur chase tuning
export const CHASE: Record<Rarity, { speed: number; prep: number; difficulty: string }> = {
  Common: { speed: 4.8, prep: 0.8, difficulty: 'Easy' },
  Uncommon: { speed: 5.7, prep: 0.7, difficulty: 'Beginner' },
  Rare: { speed: 6.9, prep: 0.6, difficulty: 'Moderate' },
  Epic: { speed: 8.4, prep: 0.5, difficulty: 'Hard' },
  Legendary: { speed: 10.2, prep: 0.5, difficulty: 'Very hard' },
  Mythical: { speed: 12, prep: 0.45, difficulty: 'Extreme' },
  Secret: { speed: 15, prep: 0.4, difficulty: 'Endgame' },
};
export const NIGHT = { detection: 1.2, chase: 1.1, investigate: 1.3 };
export const CROUCH_DETECTION = 0.6;

// ------------------------------------------------------------ territories
export type TerritoryId = 0 | 1 | 2 | 3 | 4 | 5 | 6;
export interface TerritoryDef { id: TerritoryId; name: string; rarity: Rarity; speed: number; cost: number; color: string }
export const TERRITORIES: TerritoryDef[] = [
  { id: 0, name: 'Green Valley', rarity: 'Common', speed: 6, cost: 0, color: '#9ad06a' },
  { id: 1, name: 'Ancient Jungle', rarity: 'Uncommon', speed: 7, cost: 250, color: '#4ab0f0' },
  { id: 2, name: 'Rocky Canyon', rarity: 'Rare', speed: 8.5, cost: 1000, color: '#5a7cff' },
  { id: 3, name: 'Frozen Mountains', rarity: 'Epic', speed: 10.5, cost: 5000, color: '#c06af0' },
  { id: 4, name: 'Volcano Kingdom', rarity: 'Legendary', speed: 13, cost: 25000, color: '#f2b62a' },
  { id: 5, name: 'Crystal Dimension', rarity: 'Mythical', speed: 15, cost: 150000, color: '#ff5ac8' },
  { id: 6, name: 'Lost Cosmic Island', rarity: 'Secret', speed: 18.5, cost: 750000, color: '#ffffff' },
];

// ------------------------------------------------------------ bosses
export const BOSSES = [
  { monsterId: 61, name: 'Titan Rex', territory: 4 as TerritoryId, cycleMinutes: 10 },
  { monsterId: 62, name: 'Frost Colossus', territory: 3 as TerritoryId, cycleMinutes: 15 },
  { monsterId: 63, name: 'Cosmic Emperor', territory: 6 as TerritoryId, cycleMinutes: 20 },
];

// ------------------------------------------------------------ power-ups
export type PowerUpId = 'speed' | 'sprint' | 'stamina' | 'stealth' | 'shield' | 'cash';
export const POWERUPS: Record<PowerUpId, { name: string; duration: number; icon: string; color: string }> = {
  speed: { name: 'Speed Boost', duration: 15, icon: 'speedo', color: '#5ae8ff' },
  sprint: { name: 'Super Sprint', duration: 8, icon: 'run', color: '#ffd84a' },
  stamina: { name: 'Stamina Refill', duration: 0, icon: 'stamina', color: '#8aff6a' },
  stealth: { name: 'Stealth', duration: 15, icon: 'sneak', color: '#b88aff' },
  shield: { name: 'Protection Shield', duration: 30, icon: 'shield', color: '#6ab0ff' },
  cash: { name: 'Cash Boost', duration: 60, icon: 'cash', color: '#5ae07a' },
};
export const POWERUP_RESPAWN = 120;

// ------------------------------------------------------------ lucky wheel
export type WheelReward =
  | { kind: 'cash'; amount: number }
  | { kind: 'xp'; amount: number }
  | { kind: 'power'; id: PowerUpId }
  | { kind: 'egg'; rarity: Rarity };
export const WHEEL: Array<{ label: string; p: number; reward: WheelReward; color: string }> = [
  { label: '$250', p: 0.25, reward: { kind: 'cash', amount: 250 }, color: '#5ab84a' },
  { label: '$500', p: 0.2, reward: { kind: 'cash', amount: 500 }, color: '#3a9a3a' },
  { label: '$1,000', p: 0.15, reward: { kind: 'cash', amount: 1000 }, color: '#2a7a2a' },
  { label: '100 XP', p: 0.15, reward: { kind: 'xp', amount: 100 }, color: '#f2c230' },
  { label: 'Speed Boost', p: 0.1, reward: { kind: 'power', id: 'speed' }, color: '#3ac8e8' },
  { label: 'Shield', p: 0.07, reward: { kind: 'power', id: 'shield' }, color: '#4a7ae0' },
  { label: 'Common Egg', p: 0.05, reward: { kind: 'egg', rarity: 'Common' }, color: '#9ad06a' },
  { label: 'Rare Egg', p: 0.02, reward: { kind: 'egg', rarity: 'Rare' }, color: '#5a7cff' },
  { label: 'Legendary Egg', p: 0.01, reward: { kind: 'egg', rarity: 'Legendary' }, color: '#f2b62a' },
];
export const WHEEL_COOLDOWN = 30 * 60; // active gameplay seconds
/** Platform switch: disable the wheel where its reward mechanics are not permitted. */
export const WHEEL_ENABLED = true;

// ------------------------------------------------------------ radar
export const RADAR = [
  { level: 1, cost: 0, range: 32, maxRank: 0, dinos: false, bounds: false, boss: false },
  { level: 2, cost: 2500, range: 48, maxRank: 2, dinos: true, bounds: false, boss: false },
  { level: 3, cost: 25000, range: 64, maxRank: 4, dinos: true, bounds: true, boss: false },
  { level: 4, cost: 150000, range: 84, maxRank: 5, dinos: true, bounds: true, boss: true },
  { level: 5, cost: 750000, range: 110, maxRank: 6, dinos: true, bounds: true, boss: true },
];

// ------------------------------------------------------------ day / night (seconds of active play)
export const DAYNIGHT = { day: 360, sunset: 30, night: 180, sunrise: 30 };

// ------------------------------------------------------------ speed milestones (personal records)
export const SPEED_MILESTONES = [
  { level: 5, cash: 250 }, { level: 10, cash: 1000 }, { level: 25, cash: 10000 },
  { level: 50, cash: 100000 }, { level: 75, cash: 500000 }, { level: 100, cash: 2000000 },
];

// ------------------------------------------------------------ Phase 4 one-time 90% price reduction
/** Pre-reduction (Phase 3) prices, kept only for reporting and tests. */
export const PHASE3_PRICES = {
  treadmills: TREADMILLS.map((t) => t.cost),
  enclosures: [...ENCLOSURE_COSTS],
  incubators: [...INCUBATOR_COSTS],
  hatchSpeed: [...HATCH_SPEED.costs],
  territories: TERRITORIES.map((t) => t.cost),
  radar: RADAR.map((r) => r.cost),
  skins: [] as number[],
};
// Applied exactly once, at module load, to the static registry. Saves store no
// prices, so reloads and migrations can never re-apply the discount.
TREADMILLS.forEach((t) => { t.cost = reducePrice(t.cost); });
ENCLOSURE_COSTS.forEach((c, i) => { ENCLOSURE_COSTS[i] = reducePrice(c); });
INCUBATOR_COSTS.forEach((c, i) => { INCUBATOR_COSTS[i] = reducePrice(c); });
HATCH_SPEED.costs.forEach((c, i) => { HATCH_SPEED.costs[i] = reducePrice(c); });
TERRITORIES.forEach((t) => { t.cost = reducePrice(t.cost); });
RADAR.forEach((r) => { r.cost = reducePrice(r.cost); });
