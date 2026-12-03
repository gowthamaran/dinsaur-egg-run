import type { PlatformAdapter } from '../platform/PlatformAdapter';
import type { UpgradeId } from './EconomyConfig';
import { STARTING_COINS } from './EconomyConfig';

export interface OwnedMonster { uid: string; monsterId: number; level: number; obtainedAt: number }
export interface HatchEgg { uid: string; eggId: number; monsterId: number; slot: number | null; startedAt: number | null; durationMs: number }
export interface TreadmillState { unlocked: boolean; level: number; monsterUid: string | null }

export interface Settings {
  sensitivity: number;
  invertY: boolean;
  renderScale: number;
  shadows: boolean;
  cameraShake: boolean;
  walkToggle: boolean;
  music: boolean;
  sfx: boolean;
}

export interface SaveData {
  v: 2;
  coins: number;
  totalEarned: number;
  monsters: OwnedMonster[];
  hatchery: HatchEgg[];
  treadmills: TreadmillState[];
  upgrades: Record<UpgradeId, number>;
  discoveredEggs: number[];
  discoveredMonsters: number[];
  /** uids already turned into monsters — guards against duplicate rewards. */
  hatchedUids: string[];
  tutorialStep: number;
  firstEggDone: boolean;
  variant: number;
  settings: Settings;
  stats: { stolen: number; deposited: number; hatched: number; sold: number; escapes: number };
}

export const DEFAULT_SETTINGS: Settings = { sensitivity: 1, invertY: false, renderScale: 1, shadows: true, cameraShake: false, walkToggle: false, music: true, sfx: true };

export function freshSave(): SaveData {
  return {
    v: 2,
    coins: STARTING_COINS,
    totalEarned: 0,
    monsters: [],
    hatchery: [],
    treadmills: Array.from({ length: 8 }, (_, i) => ({ unlocked: i < 2, level: 1, monsterUid: null })),
    upgrades: { income: 0, speed: 0, stamina: 0, capacity: 0 },
    discoveredEggs: [],
    discoveredMonsters: [],
    hatchedUids: [],
    tutorialStep: 0,
    firstEggDone: false,
    variant: 0,
    settings: { ...DEFAULT_SETTINGS },
    stats: { stolen: 0, deposited: 0, hatched: 0, sold: 0, escapes: 0 },
  };
}

const KEY = 'save_v2';

/** Versioned persistence with migration from Phase 1 keys. */
export class SaveManager {
  constructor(private platform: PlatformAdapter) {}

  load(): SaveData {
    const base = freshSave();
    try {
      const raw = this.platform.load(KEY);
      if (raw) return sanitize({ ...base, ...JSON.parse(raw) });
      // ---- Migration from Phase 1 (v1: separate keys). Egg ids are unchanged.
      const d = this.platform.load('discovered');
      if (d) base.discoveredEggs = (JSON.parse(d) as number[]).filter((n) => Number.isInteger(n) && n >= 1 && n <= 60);
      const v = this.platform.load('variant');
      if (v) base.variant = Number(v) || 0;
      const s = this.platform.load('settings');
      if (s) base.settings = { ...base.settings, ...JSON.parse(s) };
      // Phase 1 players get a small welcome-back bonus per egg they had found.
      base.coins += base.discoveredEggs.length * 25;
    } catch { /* corrupted save → fresh */ }
    return sanitize(base);
  }

  save(d: SaveData): void {
    this.platform.save(KEY, JSON.stringify(d));
  }

  reset(): void {
    this.platform.save(KEY, JSON.stringify(freshSave()));
  }
}

/** Defensive repair: no NaN/negative coins, valid arrays, 8 treadmills. */
export function sanitize(d: SaveData): SaveData {
  const f = freshSave();
  const num = (x: unknown, def: number) => (typeof x === 'number' && isFinite(x) && x >= 0 ? x : def);
  d.v = 2;
  d.coins = num(d.coins, f.coins);
  d.totalEarned = num(d.totalEarned, 0);
  d.monsters = Array.isArray(d.monsters) ? d.monsters.filter((m) => m && typeof m.uid === 'string') : [];
  d.hatchery = Array.isArray(d.hatchery) ? d.hatchery.filter((h) => h && typeof h.uid === 'string') : [];
  d.hatchedUids = Array.isArray(d.hatchedUids) ? d.hatchedUids : [];
  // Never keep an egg that was already hatched (duplicate-reward guard).
  d.hatchery = d.hatchery.filter((h) => !d.hatchedUids.includes(h.uid));
  if (!Array.isArray(d.treadmills) || d.treadmills.length !== 8) d.treadmills = f.treadmills;
  const uids = new Set(d.monsters.map((m) => m.uid));
  const used = new Set<string>();
  d.treadmills.forEach((t, i) => {
    t.unlocked = !!t.unlocked || i < 2;
    t.level = Math.max(1, Math.min(8, Math.floor(num(t.level, 1))));
    if (t.monsterUid && (!uids.has(t.monsterUid) || used.has(t.monsterUid) || !t.unlocked)) t.monsterUid = null;
    if (t.monsterUid) used.add(t.monsterUid);
  });
  d.upgrades = { ...f.upgrades, ...(d.upgrades ?? {}) };
  d.discoveredEggs = Array.isArray(d.discoveredEggs) ? d.discoveredEggs : [];
  d.discoveredMonsters = Array.isArray(d.discoveredMonsters) ? d.discoveredMonsters : [];
  d.settings = { ...DEFAULT_SETTINGS, ...(d.settings ?? {}) };
  d.stats = { ...f.stats, ...(d.stats ?? {}) };
  return d;
}
