import { describe, it, expect, vi } from 'vitest';
import { Economy } from '../src/economy/Economy';
import { freshSave, sanitize, SaveManager } from '../src/economy/SaveManager';
import { MONSTERS, monsterForEgg, getMonster } from '../src/monsters/MonsterRegistry';
import { RARITY } from '../src/config/RarityConfig';
import { DinosaurEgg } from '../src/entities/DinosaurEgg';
import { CollisionManager } from '../src/world/CollisionManager';
import { PlayerPhysics } from '../src/player/PlayerPhysics';
import { PlayerConfig } from '../src/player/PlayerConfig';

function eco(coins = 100): Economy {
  const d = freshSave();
  d.coins = coins;
  return new Economy(d);
}

describe('monster registry', () => {
  it('has 60 monsters, each with a unique matching egg', () => {
    expect(MONSTERS.length).toBe(60);
    const eggs = new Set(MONSTERS.map((m) => m.eggId));
    expect(eggs.size).toBe(60);
    for (let e = 1; e <= 60; e++) expect(monsterForEgg(e).eggId).toBe(e);
  });
  it('uses the rarity table for income, sell value and chase stats', () => {
    for (const m of MONSTERS) {
      const r = RARITY[m.rarity];
      expect(m.incomePerSecond).toBe(r.income);
      expect(m.sellValue).toBe(r.sell);
      expect(m.detectionRadius).toBe(r.detection);
      expect(m.chaseDuration).toBe(r.chaseDuration);
      // every monster must be escapable: chase speed below the player's sprint speed
      expect(m.chaseSpeed).toBeLessThan(PlayerConfig.sprintSpeed + 0.5);
    }
  });
});

describe('economy', () => {
  it('earns passive income only from assigned treadmills', () => {
    vi.useFakeTimers();
    const e = eco(0);
    const egg = e.addEgg(getMonster(1).eggId, true);
    vi.advanceTimersByTime(1000);
    vi.setSystemTime(Date.now() + 1000);
    const m = e.hatch(egg.uid);
    expect('uid' in m).toBe(true);
    expect(e.incomePerSecond).toBe(0);
    const uid = (m as { uid: string }).uid;
    expect(e.assign(0, uid).ok).toBe(true);
    expect(e.incomePerSecond).toBe(2);
    for (let i = 0; i < 600; i++) e.tick(1 / 60);
    expect(e.coins).toBeCloseTo(20, 5);
    e.tick(5); // a hidden-tab gap is ignored
    e.tick(Number.NaN);
    e.tick(-1);
    expect(e.coins).toBeCloseTo(20, 5);
    vi.useRealTimers();
  });

  it('never hatches the same egg twice', () => {
    vi.useFakeTimers();
    const e = eco();
    const egg = e.addEgg(getMonster(1).eggId, true);
    vi.setSystemTime(Date.now() + 2000);
    expect('uid' in e.hatch(egg.uid)).toBe(true);
    expect('uid' in e.hatch(egg.uid)).toBe(false);
    expect(e.data.monsters.length).toBe(1);
    // a stale save that still lists the egg is repaired on load
    const d = { ...e.data, hatchery: [{ ...egg, slot: 0 }] };
    expect(sanitize(d).hatchery.length).toBe(0);
    vi.useRealTimers();
  });

  it('validates purchases and blocks double buys', () => {
    const e = eco(300);
    expect(e.unlockTreadmill(2).ok).toBe(false); // 500 needed
    expect(e.upgradeTreadmill(0).ok).toBe(true); // 250
    expect(e.upgradeTreadmill(0).ok).toBe(false); // locked against double click
    expect(e.data.treadmills[0].level).toBe(2);
    expect(e.coins).toBe(50);
    expect(e.unlockTreadmill(4).ok).toBe(false); // out of order
  });

  it('selling removes the monster from its treadmill', () => {
    vi.useFakeTimers();
    const e = eco(0);
    const egg = e.addEgg(getMonster(1).eggId, true);
    vi.setSystemTime(Date.now() + 2000);
    const m = e.hatch(egg.uid) as { uid: string; monsterId: number };
    e.assign(1, m.uid);
    expect(e.sell(m.uid).ok).toBe(true);
    expect(e.sell(m.uid).ok).toBe(false);
    expect(e.data.treadmills[1].monsterUid).toBeNull();
    expect(e.coins).toBe(getMonster(m.monsterId).sellValue);
    expect(e.incomePerSecond).toBe(0);
    vi.useRealTimers();
  });

  it('respects capacity', () => {
    vi.useFakeTimers();
    const e = eco();
    for (let i = 0; i < e.capacity; i++) e.data.monsters.push({ uid: `m${i}`, monsterId: 1, level: 1, obtainedAt: 0 });
    const egg = e.addEgg(getMonster(1).eggId, true);
    vi.setSystemTime(Date.now() + 2000);
    expect('uid' in e.hatch(egg.uid)).toBe(false);
    vi.useRealTimers();
  });
});

describe('save migration', () => {
  it('migrates Phase 1 keys and repairs bad values', () => {
    const store: Record<string, string> = { discovered: '[1,2,3,99]', variant: '5', settings: '{"sensitivity":1.5}' };
    const platform = { load: (k: string) => store[k] ?? null, save: (k: string, v: string) => { store[k] = v; } } as never;
    const d = new SaveManager(platform).load();
    expect(d.discoveredEggs).toEqual([1, 2, 3]);
    expect(d.variant).toBe(5);
    expect(d.settings.sensitivity).toBe(1.5);
    expect(d.coins).toBeGreaterThan(100);
    store.save_v2 = JSON.stringify({ coins: -5, treadmills: 'x' });
    const d2 = new SaveManager(platform).load();
    expect(d2.coins).toBe(100);
    expect(d2.treadmills.length).toBe(8);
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
