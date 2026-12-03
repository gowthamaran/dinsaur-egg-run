import { describe, it, expect, vi, afterEach } from 'vitest';
import { Economy, fmtCash } from '../src/economy/Economy';
import { freshSave, sanitize, SaveManager, migrateV2, type HatchEgg, type OwnedMonster } from '../src/economy/SaveManager';
import { MONSTERS, monsterForEgg, getMonster, BOSS_IDS } from '../src/monsters/MonsterRegistry';
import { RARITY, RARITIES } from '../src/config/RarityConfig';
import { MUTATIONS, WHEEL, speedLevel, runSpeedForLevel, TREADMILLS, ENCLOSURE_COSTS, INCUBATION_SECONDS, CHASE, rollMutation } from '../src/config/Phase3Config';
import { DinosaurEgg } from '../src/entities/DinosaurEgg';
import { CollisionManager } from '../src/world/CollisionManager';
import { PlayerPhysics } from '../src/player/PlayerPhysics';
import { PlayerConfig } from '../src/player/PlayerConfig';
import { Progression } from '../src/progression/Progression';

function eco(cash = 100): Economy {
  const d = freshSave();
  d.cash = cash;
  return new Economy(d);
}
const isEgg = (x: unknown): x is HatchEgg => !!x && typeof x === 'object' && 'uid' in x;
const isMon = (x: unknown): x is OwnedMonster => !!x && typeof x === 'object' && 'uid' in x;
function hatchOne(e: Economy, monsterId = 1): OwnedMonster {
  const egg = e.addEgg(getMonster(monsterId).eggId);
  if (!isEgg(egg)) throw new Error('addEgg failed');
  egg.mutation = 'normal';
  vi.setSystemTime(Date.now() + INCUBATION_SECONDS[getMonster(monsterId).rarity] * 1000 + 10);
  const m = e.hatch(egg.uid);
  if (!isMon(m)) throw new Error('hatch failed');
  return m;
}
afterEach(() => vi.useRealTimers());

describe('registry', () => {
  it('has 60 species + 3 bosses, each with a unique matching egg', () => {
    expect(MONSTERS.length).toBe(63);
    expect([...BOSS_IDS]).toEqual([61, 62, 63]);
    expect(new Set(MONSTERS.map((m) => m.eggId)).size).toBe(63);
    for (let e = 1; e <= 60; e++) expect(monsterForEgg(e).eggId).toBe(e);
  });
  it('chase speed is exactly the rarity table (bosses +5%)', () => {
    for (const m of MONSTERS) expect(m.chaseSpeed).toBeCloseTo(CHASE[m.rarity].speed * (m.id > 60 ? 1.05 : 1), 9);
    expect(RARITY.Secret.chaseSpeed).toBe(15);
  });
});

describe('config', () => {
  it('mutation probabilities sum to 100% and the wheel odds too', () => {
    expect(MUTATIONS.reduce((a, m) => a + m.p, 0)).toBeCloseTo(1, 9);
    expect(WHEEL.reduce((a, s) => a + s.p, 0)).toBeCloseTo(1, 9);
    expect(rollMutation(0)).toBe('normal');
    expect(rollMutation(0.999)).toBe('galaxy');
  });
  it('speed formula', () => {
    expect(speedLevel(0)).toBe(1);
    expect(speedLevel(24)).toBe(1);
    expect(speedLevel(25)).toBe(2);
    expect(speedLevel(100)).toBe(3);
    expect(runSpeedForLevel(1)).toBe(6);
    expect(runSpeedForLevel(11)).toBeCloseTo(7.5, 9);
  });
  it('tables match the brief', () => {
    expect(TREADMILLS.map((t) => t.rate)).toEqual([2, 8, 20, 50, 120, 300, 750]);
    expect(TREADMILLS.map((t) => t.cost)).toEqual([0, 50, 250, 1000, 5000, 25000, 100000]); // Phase 4: -90%
    expect(ENCLOSURE_COSTS.slice(0, 10)).toEqual([0, 0, 0, 25, 50, 100, 200, 400, 800, 1500]);
    expect(RARITIES.map((r) => INCUBATION_SECONDS[r])).toEqual([10, 30, 60, 180, 300, 600, 900]);
  });
  it('formats cash', () => {
    expect(fmtCash(250)).toBe('$250');
    expect(fmtCash(1500)).toBe('$1.5K');
    expect(fmtCash(2500000)).toBe('$2.5M');
  });
});

describe('economy', () => {
  it('earns only from dinosaurs in enclosures; ignores large/invalid dt', () => {
    vi.useFakeTimers();
    const e = eco(0);
    const m = hatchOne(e);
    expect(e.incomePerSecond).toBe(0);
    expect(e.assign(0, m.uid).ok).toBe(true);
    expect(e.incomePerSecond).toBe(2);
    for (let i = 0; i < 600; i++) e.tick(1 / 60);
    expect(e.cash).toBeCloseTo(20, 5);
    e.tick(5);
    e.tick(Number.NaN);
    e.tick(-1);
    expect(e.cash).toBeCloseTo(20, 5);
  });

  it('income = base × mutation × evolution, paused while ridden', () => {
    const e = eco();
    const m: OwnedMonster = { uid: 'x', monsterId: 1, mutation: 'golden', stage: 1, obtainedAt: 0 };
    e.data.monsters.push(m);
    e.assign(0, 'x');
    expect(e.incomeOf(m)).toBe(2 * 2 * 4);
    e.riddenUid = 'x';
    expect(e.incomePerSecond).toBe(0);
  });

  it('incubation states and manual, idempotent hatching', () => {
    vi.useFakeTimers();
    const e = eco();
    const egg = e.addEgg(getMonster(1).eggId);
    if (!isEgg(egg)) throw new Error();
    expect(e.eggState(egg)).toBe('INCUBATING');
    vi.setSystemTime(Date.now() + 5000);
    expect(isMon(e.hatch(egg.uid))).toBe(false);
    vi.setSystemTime(Date.now() + 5100);
    expect(e.eggState(egg)).toBe('READY_TO_HATCH');
    expect(isMon(e.hatch(egg.uid))).toBe(true);
    expect(isMon(e.hatch(egg.uid))).toBe(false);
    expect(e.data.monsters.length).toBe(1);
    const d = { ...e.data, hatchery: [{ ...egg, slot: 0 }] };
    expect(sanitize(d).hatchery.length).toBe(0);
  });

  it('queues eggs beyond the unlocked incubators', () => {
    const e = eco();
    const a = e.addEgg(1), b = e.addEgg(2);
    if (!isEgg(a) || !isEgg(b)) throw new Error();
    expect(e.eggState(a)).toBe('INCUBATING');
    expect(e.eggState(b)).toBe('QUEUED');
  });

  it('a future clock in the save is repaired', () => {
    const e = eco();
    const a = e.addEgg(1);
    if (!isEgg(a)) throw new Error();
    a.startedAt = Date.now() + 86400000;
    const fixed = sanitize(e.data).hatchery.find((h) => h.uid === a.uid)!;
    expect(fixed.startedAt).toBeLessThanOrEqual(Date.now());
  });

  it('validates purchases, order and double clicks', () => {
    const e = eco(600);
    expect(e.unlockTreadmill(2).ok).toBe(false); // out of order
    expect(e.unlockTreadmill(1).ok).toBe(true); // $50
    expect(e.unlockTreadmill(1).ok).toBe(false);
    expect(e.cash).toBe(550);
    expect(e.unlockEnclosure(3).ok).toBe(true); // $25 now affordable
  });

  it('sell removes the dinosaur from its enclosure; special ones need confirmation', () => {
    vi.useFakeTimers();
    const e = eco(0);
    const m = hatchOne(e);
    e.assign(0, m.uid);
    expect(e.needsConfirm(m)).toBe(false);
    expect(e.sell(m.uid).ok).toBe(true);
    expect(e.sell(m.uid).ok).toBe(false);
    expect(e.data.enclosures[0].uid).toBeNull();
    expect(e.cash).toBe(e.sellValue(m));
    expect(e.needsConfirm({ ...m, mutation: 'diamond' })).toBe(true);
  });

  it('evolution is atomic and keeps the mutation', () => {
    const e = eco();
    for (let i = 0; i < 3; i++) e.data.monsters.push({ uid: `g${i}`, monsterId: 7, mutation: 'lava', stage: 0, obtainedAt: 0 });
    e.data.monsters.push({ uid: 'other', monsterId: 7, mutation: 'normal', stage: 0, obtainedAt: 0 });
    expect(isMon(e.evolve(['g0', 'g1', 'other']))).toBe(false);
    const r = e.evolve(['g0', 'g1', 'g2']);
    expect(isMon(r) && r.stage === 1 && r.mutation === 'lava').toBe(true);
    expect(e.data.monsters.length).toBe(2);
    expect(isMon(e.evolve(['g0', 'g1', 'g2']))).toBe(false);
  });

  it('wheel result is persisted before granting and granted once', () => {
    const e = eco();
    expect('ok' in e.spinWheel()).toBe(true); // no spin available
    e.data.wheel.available = 1;
    const r = e.spinWheel();
    if (!('index' in r)) throw new Error();
    expect(e.data.wheel.pending?.granted).toBe(false);
    expect(e.grantSpin(r.id)).not.toBeNull();
    expect(e.grantSpin(r.id)).toBeNull();
  });

  it('speed XP levels up and records the best', () => {
    const e = eco();
    expect(e.addSpeedXP(100)).toBe(2);
    expect(e.speedLevel).toBe(3);
    expect(e.data.records.bestLevel).toBe(3);
  });

  it('respects collection capacity', () => {
    vi.useFakeTimers();
    const e = eco();
    for (let i = 0; i < e.capacity; i++) e.data.monsters.push({ uid: `m${i}`, monsterId: 1, mutation: 'normal', stage: 0, obtainedAt: 0 });
    const egg = e.addEgg(1);
    if (!isEgg(egg)) throw new Error();
    vi.setSystemTime(Date.now() + 20000);
    expect(isMon(e.hatch(egg.uid))).toBe(false);
  });
});

describe('progression', () => {
  it('achievements fire once on events', () => {
    const e = eco();
    const p = new Progression(e.data, e);
    const got: string[] = [];
    p.onAchievement = (a) => got.push(a.id);
    e.data.stats.deposited = 1;
    p.event();
    p.event();
    expect(got.filter((x) => x === 'first_robbery').length).toBe(1);
  });
  it('shows at most three quests after the tutorial', () => {
    const e = eco();
    e.data.tutorialStep = 99;
    expect(new Progression(e.data, e).activeQuests().length).toBe(3);
  });
});

describe('save migration', () => {
  it('converts v2 coins to cash 1:1 and moves treadmill dinosaurs into enclosures', () => {
    const d = migrateV2({ coins: 1234, monsters: [{ uid: 'a', monsterId: 3, level: 1, obtainedAt: 1 }], treadmills: [{ unlocked: true, level: 1, monsterUid: 'a' }], tutorialStep: 5 } as never);
    expect(d.cash).toBe(1234);
    expect(d.enclosures[0].uid).toBe('a');
    expect(d.monsters[0].mutation).toBe('normal');
    expect(d.tutorialStep).toBeGreaterThanOrEqual(9);
  });
  it('migrates only once and repairs bad values', () => {
    const store: Record<string, string> = { save_v2: JSON.stringify({ coins: 500, treadmills: 'x' }) };
    const platform = { load: (k: string) => store[k] ?? null, save: (k: string, v: string) => { store[k] = v; } } as never;
    const d = new SaveManager(platform).load();
    expect(d.cash).toBe(500);
    expect(store.save_v3).toBeTruthy();
    const v3 = JSON.parse(store.save_v3);
    v3.cash = 777;
    store.save_v3 = JSON.stringify(v3);
    expect(new SaveManager(platform).load().cash).toBe(777);
    store.save_v3 = JSON.stringify({ cash: -5, treadmills: 'x' });
    const bad = new SaveManager(platform).load();
    expect(bad.cash).toBeGreaterThanOrEqual(0);
    expect(bad.treadmills.length).toBe(7);
  });
});

describe('egg ownership', () => {
  it('rejects invalid state transitions', () => {
    const egg = new DinosaurEgg(1, 1);
    expect(egg.setState('DEPOSITED')).toBe(false);
    expect(egg.setState('PICKING_UP')).toBe(true);
    expect(egg.setState('PICKING_UP')).toBe(false);
    expect(egg.setState('CARRIED')).toBe(true);
    expect(egg.setState('DEPOSITED')).toBe(true);
    expect(egg.setState('CARRIED')).toBe(false);
  });
});

describe('crouch clearance', () => {
  it('cannot stand under a 1.4 m ceiling', () => {
    const w = new CollisionManager();
    w.addBox({ minX: -10, maxX: 10, minY: -1, maxY: 0, minZ: -10, maxZ: 10 });
    w.addBox({ minX: -1, maxX: 1, minY: 1.4, maxY: 2, minZ: -1, maxZ: 1 });
    const p = new PlayerPhysics(w);
    p.teleport({ x: 0, y: 0, z: 0 });
    expect(p.canStand()).toBe(false);
    p.teleport({ x: 3, y: 0, z: 0 });
    expect(p.canStand()).toBe(true);
    expect(PlayerConfig.crouchHeight).toBeLessThan(1.4);
  });
});
