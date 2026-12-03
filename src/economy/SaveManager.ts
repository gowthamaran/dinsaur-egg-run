import type { PlatformAdapter } from '../platform/PlatformAdapter';
import { STARTING_CASH, ENCLOSURE_COSTS, INCUBATION_SECONDS, TREADMILLS, rollMutation, type MutationId } from '../config/Phase3Config';
import { monsterForEgg, getMonster } from '../monsters/MonsterRegistry';
import { hash2 } from '../core/AssetManager';

export interface OwnedMonster { uid: string; monsterId: number; mutation: MutationId; stage: 0 | 1 | 2; obtainedAt: number }
export type EggState = 'QUEUED' | 'INCUBATING' | 'READY_TO_HATCH' | 'HATCHING' | 'HATCHED';
export interface HatchEgg { uid: string; eggId: number; monsterId: number; mutation: MutationId; slot: number | null; startedAt: number | null; durationMs: number; source: 'nest' | 'boss' | 'wheel' | 'quest'; notified?: boolean }
export interface Enclosure { unlocked: boolean; uid: string | null }

export interface Settings {
  sensitivity: number;
  invertY: boolean;
  renderScale: number;
  shadows: boolean;
  cameraShake: boolean;
  walkToggle: boolean;
  music: boolean;
  sfx: boolean;
  reduceFx: boolean;
  buttonScale: number;
}

export interface Stats {
  stolen: number; deposited: number; depositedCommon: number; hatched: number; sold: number; escapes: number;
  evolutions: number; rides: number; bossEggs: number; mutatedHatched: number; legendaryHatched: number; secretHatched: number;
  defeats: number; spins: number; powerups: number;
}

export interface SaveData {
  v: 3;
  cash: number;
  totalEarned: number;
  passiveEarned: number;
  speedXP: number;
  /** Phase 4: stamina training XP (additive field; older saves default to 0). */
  staminaXP: number;
  trainSeconds: number;
  treadmills: boolean[];
  monsters: OwnedMonster[];
  enclosures: Enclosure[];
  incubators: number;
  hatchery: HatchEgg[];
  hatchSpeed: number;
  /** uids already turned into monsters — guards against duplicate rewards. */
  hatchedUids: string[];
  territories: boolean[];
  bosses: Record<string, { timer: number; escaped: number }>;
  wheel: { active: number; available: number; pending: { id: string; index: number; granted: boolean } | null; introGiven: boolean };
  skins: number[];
  skin: number;
  /** Phase 1/2 free explorer look (kept so earlier picks are not lost); -1 = use skin. */
  classicVariant: number;
  radar: number;
  achievements: string[];
  quests: { claimed: string[]; baseline: Record<string, number> };
  records: { bestLevel: number; bestRun: number; maxXP: number; milestones: number[]; history: Array<{ t: number; level: number }> };
  stats: Stats;
  tutorialStep: number;
  discoveredEggs: number[];
  discoveredMonsters: number[];
  settings: Settings;
  /** Migration bookkeeping (each conversion runs once). */
  migratedFrom: number;
  migrationNote: string;
}

export const DEFAULT_SETTINGS: Settings = { sensitivity: 1, invertY: false, renderScale: 1, shadows: true, cameraShake: false, walkToggle: false, music: true, sfx: true, reduceFx: false, buttonScale: 1 };

export function freshSave(): SaveData {
  return {
    v: 3,
    cash: STARTING_CASH,
    totalEarned: 0,
    passiveEarned: 0,
    speedXP: 0,
    staminaXP: 0,
    trainSeconds: 0,
    treadmills: TREADMILLS.map((_, i) => i === 0),
    monsters: [],
    enclosures: ENCLOSURE_COSTS.map((_, i) => ({ unlocked: i < 3, uid: null })),
    incubators: 1,
    hatchery: [],
    hatchSpeed: 0,
    hatchedUids: [],
    territories: [true, false, false, false, false, false, false],
    bosses: {},
    wheel: { active: 0, available: 0, pending: null, introGiven: false },
    skins: [0],
    skin: 0,
    classicVariant: -1,
    radar: 1,
    achievements: [],
    quests: { claimed: [], baseline: {} },
    records: { bestLevel: 1, bestRun: 6, maxXP: 0, milestones: [], history: [] },
    stats: { stolen: 0, deposited: 0, depositedCommon: 0, hatched: 0, sold: 0, escapes: 0, evolutions: 0, rides: 0, bossEggs: 0, mutatedHatched: 0, legendaryHatched: 0, secretHatched: 0, defeats: 0, spins: 0, powerups: 0 },
    tutorialStep: 0,
    discoveredEggs: [],
    discoveredMonsters: [],
    settings: { ...DEFAULT_SETTINGS },
    migratedFrom: 3,
    migrationNote: '',
  };
}

const KEY = 'save_v3';

// Phase 2 tables (for refunding obsolete purchases during migration).
const V2_SLOT_COST = [0, 0, 500, 2000, 7500, 25000, 75000, 200000];
const V2_LEVEL_COST = [0, 250, 750, 2000, 5000, 15000, 50000, 150000];
const V2_UPGRADE_COSTS: Record<string, number[]> = {
  income: [1000, 5000, 20000, 75000, 250000], speed: [800, 4000, 20000], stamina: [600, 3000, 15000], capacity: [1500, 10000, 60000],
};

/** Versioned persistence with one-time migration from Phase 1 and Phase 2 saves. */
export class SaveManager {
  constructor(private platform: PlatformAdapter) {}

  load(): SaveData {
    try {
      const raw = this.platform.load(KEY);
      if (raw) return sanitize({ ...freshSave(), ...JSON.parse(raw) });
    } catch { /* corrupted v3 → try older formats below */ }
    let d = freshSave();
    try {
      const v2 = this.platform.load('save_v2');
      if (v2) d = migrateV2(JSON.parse(v2));
      else d = migrateV1(this.platform);
    } catch { d = freshSave(); }
    d = sanitize(d);
    // Persist immediately so the conversion can never run (or pay out) twice.
    this.save(d);
    return d;
  }

  save(d: SaveData): void {
    this.platform.save(KEY, JSON.stringify(d));
  }
}

function migrateV1(platform: PlatformAdapter): SaveData {
  const d = freshSave();
  const disc = platform.load('discovered');
  if (!disc) return d;
  d.discoveredEggs = (JSON.parse(disc) as number[]).filter((n) => Number.isInteger(n) && n >= 1 && n <= 63);
  const v = platform.load('variant');
  if (v) d.classicVariant = Number(v) || 0;
  const s = platform.load('settings');
  if (s) d.settings = { ...d.settings, ...JSON.parse(s) };
  d.cash += d.discoveredEggs.length * 25;
  d.migratedFrom = 1;
  d.migrationNote = `Phase 1 progress kept: ${d.discoveredEggs.length} discovered eggs (+$${d.discoveredEggs.length * 25}).`;
  return d;
}

interface V2 {
  coins?: number; totalEarned?: number; variant?: number; settings?: Partial<Settings>;
  monsters?: Array<{ uid: string; monsterId: number; obtainedAt?: number }>;
  hatchery?: Array<{ uid: string; eggId: number; monsterId: number; slot: number | null; startedAt: number | null }>;
  treadmills?: Array<{ unlocked: boolean; level: number; monsterUid: string | null }>;
  upgrades?: Record<string, number>;
  hatchedUids?: string[]; discoveredEggs?: number[]; discoveredMonsters?: number[]; tutorialStep?: number;
  stats?: Partial<Stats>;
}

export function migrateV2(o: V2): SaveData {
  const d = freshSave();
  const num = (x: unknown) => (typeof x === 'number' && isFinite(x) && x > 0 ? x : 0);
  // Corrupt fields must never cost the player their coins.
  const arr = <T>(x: unknown): T[] => (Array.isArray(x) ? (x as T[]) : []);
  o = { ...o, treadmills: arr(o.treadmills), monsters: arr(o.monsters), hatchery: arr(o.hatchery), upgrades: o.upgrades && typeof o.upgrades === 'object' ? o.upgrades : {} };
  // Coins → cash 1:1.
  const coins = num(o.coins);
  d.cash = coins;
  d.totalEarned = num(o.totalEarned);
  // Refund obsolete treadmill slots / levels and permanent upgrades (they no longer exist).
  let refund = 0;
  (o.treadmills ?? []).forEach((t, i) => {
    if (t?.unlocked) refund += V2_SLOT_COST[i] ?? 0;
    for (let l = 1; l < Math.min(8, num(t?.level)); l++) refund += V2_LEVEL_COST[l] ?? 0;
  });
  for (const [k, lvl] of Object.entries(o.upgrades ?? {})) for (let l = 0; l < Math.min(num(lvl), 5); l++) refund += V2_UPGRADE_COSTS[k]?.[l] ?? 0;
  d.cash += refund;
  // Dinosaurs: Normal mutation, Normal evolution.
  d.monsters = (o.monsters ?? []).filter((m) => m && typeof m.uid === 'string' && getMonster(m.monsterId)).map((m) => ({ uid: m.uid, monsterId: m.monsterId, mutation: 'normal', stage: 0, obtainedAt: num(m.obtainedAt) || Date.now() }));
  // Treadmill assignments → enclosure assignments (unlock enough slots), excess → storage.
  const assigned = (o.treadmills ?? []).map((t) => t?.monsterUid).filter((u): u is string => !!u && d.monsters.some((m) => m.uid === u));
  const unlockedV2 = (o.treadmills ?? []).filter((t) => t?.unlocked).length;
  const slots = Math.min(d.enclosures.length, Math.max(3, unlockedV2));
  d.enclosures.forEach((e, i) => (e.unlocked = i < slots));
  assigned.slice(0, slots).forEach((uid, i) => (d.enclosures[i].uid = uid));
  // Eggs keep their timers where possible; only one incubator exists at first.
  d.hatchedUids = Array.isArray(o.hatchedUids) ? o.hatchedUids.slice(-200) : [];
  d.hatchery = (o.hatchery ?? []).filter((h) => h && typeof h.uid === 'string' && !d.hatchedUids.includes(h.uid)).slice(0, 12).map((h, i) => {
    const def = monsterForEgg(h.eggId);
    const running = i === 0 && h.startedAt !== null;
    return { uid: h.uid, eggId: h.eggId, monsterId: def.id, mutation: rollMutation(hash2(h.uid.length * 7, h.eggId, 3)), slot: running ? 0 : null, startedAt: running ? h.startedAt : null, durationMs: INCUBATION_SECONDS[def.rarity] * 1000, source: 'nest' as const };
  });
  if (!d.hatchery.some((h) => h.slot === 0) && d.hatchery.length) { d.hatchery[0].slot = 0; d.hatchery[0].startedAt = Date.now(); }
  d.discoveredEggs = Array.isArray(o.discoveredEggs) ? o.discoveredEggs : [];
  d.discoveredMonsters = Array.isArray(o.discoveredMonsters) ? o.discoveredMonsters : [];
  d.classicVariant = typeof o.variant === 'number' ? o.variant : -1;
  d.settings = { ...d.settings, ...(o.settings ?? {}) };
  d.stats = { ...d.stats, ...(o.stats ?? {}) };
  // Returning players skip the beginner tutorial but still receive the introductory spin.
  if ((o.tutorialStep ?? 0) >= 3 || d.monsters.length) { d.tutorialStep = 99; d.wheel.available = 1; d.wheel.introGiven = true; }
  d.migratedFrom = 2;
  d.migrationNote = `Converted ${coins} coins to $${coins} cash, refunded $${refund} of retired treadmill/upgrade purchases, kept ${d.monsters.length} dinosaurs (${Math.min(assigned.length, slots)} placed in enclosures) and ${d.hatchery.length} eggs.`;
  return d;
}

/** Defensive validation: no NaN/negative values, valid arrays and references. */
export function sanitize(d: SaveData): SaveData {
  const f = freshSave();
  const num = (x: unknown, def: number) => (typeof x === 'number' && isFinite(x) && x >= 0 ? x : def);
  d.v = 3;
  d.cash = num(d.cash, f.cash);
  d.totalEarned = num(d.totalEarned, 0);
  d.passiveEarned = num(d.passiveEarned, 0);
  d.speedXP = num(d.speedXP, 0);
  d.staminaXP = num(d.staminaXP, 0);
  d.trainSeconds = num(d.trainSeconds, 0);
  d.treadmills = TREADMILLS.map((_, i) => i === 0 || !!d.treadmills?.[i]);
  d.monsters = Array.isArray(d.monsters) ? d.monsters.filter((m) => m && typeof m.uid === 'string').map((m) => ({ ...m, mutation: m.mutation ?? 'normal', stage: ([0, 1, 2].includes(m.stage) ? m.stage : 0) as 0 | 1 | 2 })) : [];
  const uids = new Set(d.monsters.map((m) => m.uid));
  const used = new Set<string>();
  d.enclosures = ENCLOSURE_COSTS.map((_, i) => {
    const e = d.enclosures?.[i] ?? { unlocked: i < 3, uid: null };
    const unlocked = !!e.unlocked || i < 3;
    let uid = e.uid && unlocked && uids.has(e.uid) && !used.has(e.uid) ? e.uid : null;
    if (uid) used.add(uid); else uid = null;
    return { unlocked, uid };
  });
  d.incubators = Math.max(1, Math.min(6, Math.floor(num(d.incubators, 1))));
  d.hatchedUids = Array.isArray(d.hatchedUids) ? d.hatchedUids : [];
  const now = Date.now();
  d.hatchery = (Array.isArray(d.hatchery) ? d.hatchery : []).filter((h) => h && typeof h.uid === 'string' && !d.hatchedUids.includes(h.uid)).map((h) => {
    // Device clock moved backwards or bogus timestamps → restart the timer, never hatch early.
    let startedAt = h.startedAt;
    if (startedAt !== null && (!isFinite(startedAt) || startedAt > now + 60000)) startedAt = now;
    const slot = h.slot !== null && h.slot < d.incubators ? h.slot : null;
    return { ...h, mutation: h.mutation ?? 'normal', source: h.source ?? 'nest', slot, startedAt: slot === null ? null : startedAt ?? now, durationMs: Math.max(1000, num(h.durationMs, 10000)) };
  });
  // One egg per incubator.
  const seen = new Set<number>();
  for (const h of d.hatchery) if (h.slot !== null) { if (seen.has(h.slot)) { h.slot = null; h.startedAt = null; } else seen.add(h.slot); }
  d.hatchSpeed = Math.min(3, Math.floor(num(d.hatchSpeed, 0)));
  d.territories = f.territories.map((_, i) => i === 0 || !!d.territories?.[i]);
  d.bosses = d.bosses && typeof d.bosses === 'object' ? d.bosses : {};
  d.wheel = { ...f.wheel, ...(d.wheel ?? {}) };
  d.wheel.active = num(d.wheel.active, 0);
  d.wheel.available = Math.min(2, Math.floor(num(d.wheel.available, 0)));
  d.skins = Array.isArray(d.skins) && d.skins.length ? [...new Set([0, ...d.skins])] : [0];
  if (!d.skins.includes(d.skin)) d.skin = 0;
  d.classicVariant = typeof d.classicVariant === 'number' ? d.classicVariant : -1;
  d.radar = Math.max(1, Math.min(5, Math.floor(num(d.radar, 1))));
  d.achievements = Array.isArray(d.achievements) ? d.achievements : [];
  d.quests = { claimed: Array.isArray(d.quests?.claimed) ? d.quests.claimed : [], baseline: { ...(d.quests?.baseline ?? {}) } };
  d.records = { ...f.records, ...(d.records ?? {}) };
  d.stats = { ...f.stats, ...(d.stats ?? {}) };
  d.discoveredEggs = Array.isArray(d.discoveredEggs) ? d.discoveredEggs : [];
  d.discoveredMonsters = Array.isArray(d.discoveredMonsters) ? d.discoveredMonsters : [];
  d.settings = { ...DEFAULT_SETTINGS, ...(d.settings ?? {}) };
  d.tutorialStep = Math.floor(num(d.tutorialStep, 0));
  return d;
}
