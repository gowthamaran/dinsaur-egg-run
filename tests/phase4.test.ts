import { describe, it, expect } from 'vitest';
import { HoldAction } from '../src/player/HoldAction';
import { reducePrice, staminaLevel, maxStaminaForLevel, HOLD_STEAL_SECONDS } from '../src/config/Phase4Config';
import { PHASE3_PRICES, TREADMILLS, ENCLOSURE_COSTS, INCUBATOR_COSTS } from '../src/config/Phase3Config';

describe('hold action', () => {
  it('completes once after the duration', () => {
    const h = new HoldAction<string>();
    h.begin('egg1', 1);
    expect(h.update(0.5, true)).toBe('holding');
    expect(h.update(0.6, true)).toBe('complete');
    h.finish();
    expect(h.update(0.1, true)).toBe('idle');
  });
  it('cancels and resets when invalid', () => {
    const h = new HoldAction<string>();
    h.begin('egg1', 2);
    h.update(1, true);
    expect(h.update(0.1, false)).toBe('cancelled');
    expect(h.progress).toBe(0);
    expect(h.target).toBeNull();
  });
  it('ignores a second begin while active (locked target)', () => {
    const h = new HoldAction<string>();
    h.begin('a', 1);
    expect(h.begin('b', 1)).toBe(false);
    expect(h.target).toBe('a');
  });
  it('steal durations increase with rarity', () => {
    const v = Object.values(HOLD_STEAL_SECONDS);
    for (let i = 1; i < v.length; i++) expect(v[i]).toBeGreaterThan(v[i - 1]);
  });
});

describe('phase 4 economy', () => {
  it('reduces non-zero prices by 90% with a 1 minimum, keeps zero', () => {
    expect(reducePrice(0)).toBe(0);
    expect(reducePrice(500)).toBe(50);
    expect(reducePrice(5)).toBe(1);
  });
  it('applied once to registries', () => {
    TREADMILLS.forEach((t, i) => expect(t.cost).toBe(reducePrice(PHASE3_PRICES.treadmills[i])));
    ENCLOSURE_COSTS.forEach((c, i) => expect(c).toBe(reducePrice(PHASE3_PRICES.enclosures[i])));
    INCUBATOR_COSTS.forEach((c, i) => expect(c).toBe(reducePrice(PHASE3_PRICES.incubators[i])));
  });
  it('stamina levels derive from xp and cap', () => {
    expect(staminaLevel(0)).toBe(0);
    expect(staminaLevel(1e12)).toBe(40);
    expect(maxStaminaForLevel(2)).toBe(110);
  });
});

import { freshSave, sanitize } from '../src/economy/SaveManager';
describe('save', () => {
  it('older saves without staminaXP load with 0; garbage repaired', () => {
    const d = freshSave() as unknown as Record<string, unknown>;
    delete d.staminaXP;
    expect(sanitize(d as never).staminaXP).toBe(0);
    d.staminaXP = -5;
    expect(sanitize(d as never).staminaXP).toBe(0);
  });
});
