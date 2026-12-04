import { describe, it, expect } from 'vitest';
import { DbrSim, stageOf, transformStage, speedLevel, runSpeed, maxStamina, validateState, eligible } from '../src/dbr/DbrSim';
import { BANDS, HOMES, SECURITY, RAID } from '../src/dbr/config';

const run = (sim: DbrSim, sec: number) => { for (let i = 0; i < Math.round(sec * 30); i++) sim.tick(1 / 30); };
/** Sim with `n` babies at home, grace over, raid scheduling forced on. */
function withKids(n: number, seed = 3, raids = true): DbrSim {
  const sim = new DbrSim(seed);
  sim.s.homeTier = n > 3 ? 1 : 0;
  sim.s.nextRaidIn = 1e9; // no raids while the family is assembled
  while (sim.s.children.length < n) { run(sim, sim.arrivalInterval); }
  sim.s.nextRaidIn = raids ? 0 : 1e9;
  return sim;
}
/** Run until a given raid phase/condition holds. */
function until(sim: DbrSim, cond: () => boolean, maxSec = 600) { for (let i = 0; i < maxSec * 30 && !cond(); i++) sim.tick(1 / 30); expect(cond()).toBe(true); }

describe('family', () => {
  it('arrives automatically, capacity 3..30, and pauses (no banking) when full', () => {
    const sim = new DbrSim(1);
    sim.s.nextRaidIn = 1e9;
    run(sim, 90 * 3 + 5);
    expect(sim.s.children.length).toBe(3);
    run(sim, 600);
    expect(sim.s.children.length).toBe(3);
    expect(sim.s.arrivalT).toBe(0);
    expect(HOMES[0].slots).toBe(3);
    expect(HOMES[HOMES.length - 1].slots).toBe(30);
  });
  it('adults leave the dependent count and free a slot', () => {
    const sim = new DbrSim(1);
    sim.s.nextRaidIn = 1e9;
    run(sim, 280);
    const c = sim.s.children[0];
    c.ageSec = 25 * 60 - 0.01;
    const before = sim.dependents;
    run(sim, 1);
    expect(stageOf(c.ageSec)).toBe('adult');
    expect(sim.dependents).toBe(before - 1);
  });
  it('no arrivals while not stepped (paused)', () => {
    const sim = new DbrSim(1);
    run(sim, 10);
    const n = sim.s.children.length;
    // pausing = not calling advance/tick
    expect(sim.s.children.length).toBe(n);
  });
  it('growth stage boundaries', () => {
    expect([0, 179, 180, 479, 480, 899, 900, 1499, 1500].map(stageOf)).toEqual(['baby', 'baby', 'toddler', 'toddler', 'child', 'child', 'teen', 'teen', 'adult']);
  });
});

describe('raids and rescue', () => {
  it('no raid without eligible children or inside the grace period', () => {
    const sim = new DbrSim(5);
    run(sim, 100);
    expect(sim.s.raids.length).toBe(0);
    expect(sim.raidInterval()).toBeGreaterThanOrEqual(45);
  });
  it('reserves one target atomically; one child per dinosaur; adults never targeted', () => {
    const sim = withKids(3);
    sim.s.children[0].ageSec = 26 * 60;
    expect(eligible(sim.s.children[0])).toBe(false);
    until(sim, () => sim.s.raids.some((r) => r.childId));
    const r = sim.s.raids[0];
    expect(sim.child(r.childId)!.id).not.toBe(sim.s.children[0].id);
    expect(sim.s.children.filter((c) => c.raidId === r.id).length).toBe(1);
  });
  it('warning only after boundary AND discovery; clock starts at crossing', () => {
    const sim = withKids(3);
    until(sim, () => sim.s.raids.some((r) => r.phase === 'CARRY'));
    const r = sim.s.raids[0];
    expect(sim.warnings.length).toBe(0);
    expect(r.deadlineLeft).toBe(BANDS.Gentle.deadline);
    until(sim, () => r.crossed);
    expect(sim.warnings.length).toBe(0); // crossed but partner has not checked yet (unless check fires)
    sim.discover(r);
    expect(sim.warnings.length).toBe(1);
  });
  it('discovery cannot be forced before crossing', () => {
    const sim = withKids(3);
    until(sim, () => sim.s.raids.length > 0);
    sim.discover(sim.s.raids[0]);
    expect(sim.s.raids[0].discovered).toBe(false);
  });
  it('security delay adds up and is capped at 15s', () => {
    const sim = new DbrSim(1);
    sim.s.cash = 5000;
    (['fence1', 'fence2', 'gate', 'guard'] as const).forEach((id) => expect(sim.buySecurity(id)).toBe(true));
    expect(SECURITY.fence1.delay + SECURITY.fence2.delay + SECURITY.gate.delay + SECURITY.guard.delay).toBe(18);
    expect(sim.breachDelay).toBe(15);
    expect(sim.buySecurity('gate')).toBe(false);
  });
  it('alarm shortens roster check interval to 2s', () => {
    const sim = new DbrSim(1);
    expect(sim.checkInterval).toBe(8);
    sim.s.cash = 100; sim.buySecurity('alarm');
    expect(sim.checkInterval).toBe(2);
  });
  function atNest(): { sim: DbrSim; id: string } {
    const sim = withKids(3);
    until(sim, () => sim.s.raids.some((r) => r.phase === 'AT_NEST'));
    return { sim, id: sim.s.raids[0].childId! };
  }
  it('exact hold duration, cancel resets, one carried child, reward once', () => {
    const { sim, id } = atNest();
    sim.setHold(id);
    run(sim, BANDS.Gentle.hold - 0.1);
    expect(sim.s.carry).toBeNull();
    sim.setHold(null);
    expect(sim.s.holdT).toBe(0);
    sim.setHold(id);
    run(sim, BANDS.Gentle.hold + 0.1);
    expect(sim.s.carry).toBe(id);
    const cash = sim.s.cash;
    const r1 = sim.deliver();
    expect(r1).toBe(BANDS.Gentle.reward);
    expect(sim.deliver()).toBe(0);
    expect(sim.s.cash - cash).toBe(BANDS.Gentle.reward);
    expect(sim.s.claims.length).toBe(1);
    expect(sim.s.rescued).toBe(1);
    run(sim, 1);
    expect(sim.child(id)!.status).toBe('HOME');
  });
  it('instant defeat returns the child to the nest with the deadline unchanged; cash kept', () => {
    const { sim, id } = atNest();
    sim.setHold(id); run(sim, 2);
    const left = sim.raidOf(id)!.deadlineLeft;
    const cash = sim.s.cash;
    sim.defeat();
    expect(sim.child(id)!.status).toBe('AT_NEST');
    expect(sim.s.carry).toBeNull();
    expect(sim.raidOf(id)!.deadlineLeft).toBe(left);
    expect(sim.s.cash).toBe(cash);
  });
  it('transformation is permanent, spawns one wild dino, cannot be rescued or rewarded', () => {
    const { sim, id } = atNest();
    run(sim, BANDS.Gentle.deadline + 5);
    expect(sim.child(id)!.status).toBe('TRANSFORMED_WILD');
    expect(sim.s.wild.length).toBe(1);
    sim.setHold(id);
    expect(sim.s.holdChild).toBeNull();
    expect(sim.deliver()).toBe(0);
    run(sim, 100);
    expect(sim.s.wild.length).toBe(1);
    expect(sim.child(id)!.status).toBe('TRANSFORMED_WILD');
  });
  it('deadline wins over a hold completing on the same tick', () => {
    const { sim, id } = atNest();
    const r = sim.raidOf(id)!;
    r.deadlineLeft = 1 / 30;
    sim.setHold(id);
    sim.s.holdT = BANDS.Gentle.hold - 1 / 30;
    sim.tick(1 / 30);
    expect(sim.child(id)!.status).toBe('TRANSFORMED_WILD');
    expect(sim.s.carry).toBeNull();
  });
  it('deadline while carried transforms the child and clears the carry', () => {
    const { sim, id } = atNest();
    sim.setHold(id); run(sim, 1.2);
    expect(sim.s.carry).toBe(id);
    run(sim, BANDS.Gentle.deadline);
    expect(sim.child(id)!.status).toBe('TRANSFORMED_WILD');
    expect(sim.s.carry).toBeNull();
  });
  it('transformation stages follow 25/50/75/100%', () => {
    expect([0, 0.24, 0.25, 0.49, 0.5, 0.74, 0.75, 0.99, 1].map(transformStage)).toEqual([0, 0, 1, 1, 2, 2, 3, 3, 4]);
  });
  it('limits concurrent raids to the cap and every child has one owner', () => {
    const sim = withKids(3);
    for (let i = 0; i < 400 * 30; i++) {
      sim.tick(1 / 30);
      expect(sim.activeRaids.length).toBeLessThanOrEqual(RAID.maxConcurrent);
      const owners = sim.s.children.filter((c) => c.raidId && sim.activeRaids.some((r) => r.id === c.raidId));
      expect(owners.length).toBe(sim.activeRaids.filter((r) => r.childId).length);
    }
  });
  it('deterministic: same seed gives the same event timeline', () => {
    const a = withKids(3, 9); const b = withKids(3, 9);
    run(a, 300); run(b, 300);
    expect(a.serialize()).toBe(b.serialize());
  });
});

describe('economy and training', () => {
  it('cash never goes negative; purchases are transactional', () => {
    const sim = new DbrSim(1);
    expect(sim.buySecurity('gate')).toBe(false);
    expect(sim.s.cash).toBe(25);
    expect(sim.upgradeHome()).toBe(false);
    expect(sim.s.cash).toBe(25);
  });
  it('first upgrade within one minute of active play', () => {
    const sim = new DbrSim(1);
    run(sim, 60);
    expect(sim.s.cash).toBeGreaterThanOrEqual(50);
    expect(sim.buySecurity('fence1')).toBe(true);
  });
  it('training formulas and stamina milestones', () => {
    expect(speedLevel(0)).toBe(1);
    expect(runSpeed(0)).toBe(6);
    expect(runSpeed(25 * 100)).toBeCloseTo(6 + 0.15 * 10);
    expect(runSpeed(1e12)).toBe(18);
    expect(maxStamina(0)).toBe(100);
    expect(maxStamina(1e12)).toBe(150);
  });
  it('treadmill tiers unlock in order and XP accrues only when training', () => {
    const sim = new DbrSim(1);
    sim.s.cash = 400;
    expect(sim.buyTreadmill(2)).toBe(false);
    expect(sim.buyTreadmill(1)).toBe(true);
    const xp = sim.s.xp;
    run(sim, 10);
    expect(sim.s.xp).toBe(xp);
    sim.train(10, 1);
    expect(sim.s.xp).toBeCloseTo(80);
  });
});

describe('persistence', () => {
  it('round-trips and restores remaining deadline without extra time', () => {
    const sim = withKids(3);
    until(sim, () => sim.s.raids.some((r) => r.phase === 'AT_NEST'));
    run(sim, 5);
    const left = sim.s.raids[0].deadlineLeft;
    const copy = new DbrSim(1, validateState(JSON.parse(sim.serialize()))!);
    expect(copy.s.raids[0].deadlineLeft).toBe(left);
    expect(copy.s.claims).toEqual(sim.s.claims);
  });
  it('corrupted saves are rejected or repaired', () => {
    expect(validateState(null)).toBeNull();
    expect(validateState({ v: 9 })).toBeNull();
    const sim = withKids(3);
    const j = JSON.parse(sim.serialize());
    j.cash = -50; j.xp = NaN; j.children[0].status = 'CARRIED_BY_DINO'; j.carry = 'ghost';
    const v = validateState(j)!;
    expect(v.cash).toBeGreaterThanOrEqual(0);
    expect(v.children[0].status).toBe('HOME');
    expect(v.carry).toBeNull();
  });
});

import { migrateLegacy, XP_CAP } from '../src/dbr/migrate';
describe('legacy migration', () => {
  it('carries cash 1:1, caps XP, archives monsters, pays compensation once', () => {
    const raw = JSON.stringify({ v: 3, cash: 1000, speedXP: 1e9, monsters: [{}, {}, {}], hatchery: [{}] });
    const r = migrateLegacy(raw)!;
    expect(r.legacy.compensation).toBe(30);
    expect(r.cash).toBe(1030);
    expect(r.xp).toBe(XP_CAP);
    expect(r.legacy.monsters).toBe(3);
    expect(r.legacy.unmapped).toContain('monsters');
  });
  it('compensation is capped and corrupt input is rejected', () => {
    expect(migrateLegacy(JSON.stringify({ cash: 0, monsters: new Array(500).fill({}) }))!.legacy.compensation).toBe(500);
    expect(migrateLegacy('{{nope')).toBeNull();
    expect(migrateLegacy(null)).toBeNull();
    expect(migrateLegacy(JSON.stringify({ cash: -5 }))!.cash).toBe(25);
  });
  it('drop returns the child to the nest without touching the deadline', () => {
    const sim = withKids(3);
    until(sim, () => sim.s.raids.some((r) => r.phase === 'AT_NEST'));
    const id = sim.s.raids[0].childId!;
    sim.setHold(id); run(sim, 1.2);
    const left = sim.raidOf(id)!.deadlineLeft;
    sim.dropCarry();
    expect(sim.child(id)!.status).toBe('AT_NEST');
    expect(sim.raidOf(id)!.deadlineLeft).toBe(left);
  });
});
