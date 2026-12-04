import { BANDS, ECON, HOMES, RAID, SECURITY, SPECIES, STAGES, STAGE_MINUTES, STEP, TRAIN, NEST_ISLAND0, type Band, type SecurityId, type Stage } from './config';
import { Rng } from './rng';

export type ChildStatus = 'HOME' | 'RESERVED' | 'CARRIED_BY_DINO' | 'MISSING' | 'AT_NEST' | 'RESCUE_HELD' | 'RETURNING_HOME' | 'HOME_RESCUED' | 'TRANSFORMED_WILD';
export type RaidPhase = 'APPROACH' | 'BREACH' | 'SELECT_TARGET' | 'CARRY' | 'AT_NEST' | 'DONE';
export type PartnerState = 'IDLE' | 'CARE' | 'BUSINESS' | 'INVESTIGATE_MISSING' | 'WARN' | 'RETURN_HOME';

export interface Child {
  id: string; name: string; seed: number; ageSec: number; happiness: number;
  status: ChildStatus; homeId: number; raidId: string | null;
}
export interface Raid {
  id: string; dinoId: string; speciesId: string; nestId: string; band: Band;
  childId: string | null; phase: RaidPhase; phaseT: number; phaseLen: number;
  crossed: boolean; deadlineLeft: number; deadlineTotal: number; discovered: boolean;
  rewardClaimId: string | null; outcome: 'ACTIVE' | 'RESCUED' | 'TRANSFORMED' | 'ABORTED';
}
export interface WildDino { id: string; fromChild: string; childName: string; speciesId: string }
export interface DbrState {
  v: 1; seed: number; rngS: number; time: number; cash: number; incomeRem: number;
  homeTier: number; island: number; security: SecurityId[];
  children: Child[]; nextChild: number; arrivalT: number;
  raids: Raid[]; nextRaid: number; nextRaidIn: number;
  carry: string | null; holdChild: string | null; holdT: number;
  wild: WildDino[]; claims: string[]; rescued: number;
  xp: number; trainTier: number; partner: { name: string; seed: number; state: PartnerState; stateT: number };
  checkT: number; tutorial: number; legacy?: unknown;
}

export type SimEvent =
  | { t: 'arrival'; child: string } | { t: 'graduated'; child: string }
  | { t: 'raidStart'; raid: string } | { t: 'grab'; raid: string; child: string } | { t: 'missing'; raid: string; child: string }
  | { t: 'discovered'; raid: string; child: string } | { t: 'atNest'; raid: string }
  | { t: 'holdStart'; child: string } | { t: 'holdCancel'; child: string } | { t: 'pickup'; child: string }
  | { t: 'defeat'; child: string | null } | { t: 'rescued'; child: string; reward: number }
  | { t: 'transformed'; child: string } | { t: 'aborted'; raid: string } | { t: 'purchase'; id: string };

const NAMES = ['Pip', 'Juniper', 'Milo', 'Poppy', 'Theo', 'Willow', 'Finn', 'Daisy', 'Otis', 'Clover', 'Ben', 'Hazel', 'Leo', 'Ivy', 'Max', 'Rosie'];
const PARTNERS = ['Sam', 'Alex', 'Jordan', 'Robin', 'Casey', 'Morgan'];

export function stageOf(ageSec: number): Stage {
  const m = ageSec / 60;
  let i = 0;
  while (i < STAGE_MINUTES.length && m >= STAGE_MINUTES[i]) i++;
  return STAGES[i];
}
export const eligible = (c: Child): boolean => (stageOf(c.ageSec) === 'baby' || stageOf(c.ageSec) === 'toddler') && c.status === 'HOME';
/** Transformation progress 0..1 from the share of the deadline already used. */
export function transformStage(p: number): 0 | 1 | 2 | 3 | 4 {
  return p >= 1 ? 4 : p >= 0.75 ? 3 : p >= 0.5 ? 2 : p >= 0.25 ? 1 : 0;
}
export function speedLevel(xp: number): number { return Math.floor(Math.sqrt(xp / TRAIN.levelDiv)) + 1; }
export function runSpeed(xp: number): number { return Math.min(TRAIN.maxRun, TRAIN.baseRun + TRAIN.perLevel * (speedLevel(xp) - 1)); }
export function maxStamina(xp: number): number {
  return Math.min(TRAIN.staminaCap, TRAIN.staminaMax + TRAIN.staminaPerMilestone * Math.floor((speedLevel(xp) - 1) / TRAIN.staminaMilestoneLevels));
}

/**
 * Pure, deterministic fixed-step simulation. The renderer and UI only read this state.
 * Per-tick order (documented, tested): ageing/arrivals -> raid phases -> DEADLINES -> rescue hold
 * completion -> income. A deadline that expires on the same tick as a completing hold therefore wins.
 */
export class DbrSim {
  s: DbrState;
  events: SimEvent[] = [];
  private rng: Rng;
  private acc = 0;
  /** Transient hint from the scene: children ordered by closeness to the breach point (not saved). */
  preferred: string[] = [];
  /** Fraction of the next fixed step already elapsed, for render interpolation. */
  get alpha(): number { return this.acc / STEP; }

  constructor(seed = 1, state?: DbrState) {
    this.s = state ?? DbrSim.fresh(seed);
    this.rng = new Rng(this.s.rngS);
  }

  static fresh(seed: number): DbrState {
    const r = new Rng(seed);
    const s: DbrState = {
      v: 1, seed, rngS: 0, time: 0, cash: ECON.startCash, incomeRem: 0, homeTier: 0, island: 0, security: [],
      children: [], nextChild: 1, arrivalT: 0, raids: [], nextRaid: 1, nextRaidIn: 30,
      carry: null, holdChild: null, holdT: 0, wild: [], claims: [], rescued: 0,
      xp: 0, trainTier: 0, partner: { name: r.pick(PARTNERS), seed: Math.floor(r.next() * 1e9), state: 'CARE', stateT: 0 },
      checkT: 0, tutorial: 0,
    };
    s.rngS = r.s;
    return s;
  }

  // ------------------------------------------------------------ queries
  get capacity(): number { return HOMES[this.s.homeTier].slots; }
  /** Dependents occupy slots; adults (household helpers) and transformed children do not. */
  get dependents(): number { return this.s.children.filter((c) => c.status !== 'TRANSFORMED_WILD' && stageOf(c.ageSec) !== 'adult').length; }
  get arrivalInterval(): number { return HOMES[this.s.homeTier].arrival; }
  get breachDelay(): number { return Math.min(SECURITY.maxDelay, this.s.security.reduce((a, id) => a + SECURITY[id].delay, 0)); }
  get checkInterval(): number { return this.s.security.includes('alarm') ? SECURITY.checkAlarm : SECURITY.checkBase; }
  get avgHappiness(): number {
    const k = this.s.children.filter((c) => c.status !== 'TRANSFORMED_WILD');
    return k.length ? k.reduce((a, c) => a + c.happiness, 0) / k.length : ECON.happinessStart;
  }
  get happinessMul(): number { return ECON.happinessMin + (ECON.happinessMax - ECON.happinessMin) * (this.avgHappiness / 100); }
  get incomePerSec(): number { return ECON.businessPerSec * HOMES[this.s.homeTier].income * this.happinessMul; }
  child(id: string | null): Child | undefined { return id ? this.s.children.find((c) => c.id === id) : undefined; }
  raidOf(childId: string): Raid | undefined { return this.s.raids.find((r) => r.childId === childId && r.outcome === 'ACTIVE'); }
  get activeRaids(): Raid[] { return this.s.raids.filter((r) => r.outcome === 'ACTIVE'); }
  /** Raids whose warning UI may be shown: crossed the boundary AND discovered. */
  get warnings(): Raid[] { return this.activeRaids.filter((r) => r.crossed && r.discovered); }
  get speed(): number { return runSpeed(this.s.xp); }
  eligibleCount(): number { return this.s.children.filter(eligible).length; }
  /** Seconds until the next raid for display/tests (Infinity when none is eligible). */
  raidInterval(danger = 1): number {
    const n = Math.max(1, this.eligibleCount());
    return Math.min(RAID.max, Math.max(RAID.min, RAID.base / (1 + RAID.eligibleGain * (n - 1)) / danger));
  }

  // ------------------------------------------------------------ stepping
  /** Advance by real dt (only call while active, visible and unpaused). */
  advance(dt: number): SimEvent[] {
    this.acc += Math.min(dt, 0.25);
    while (this.acc >= STEP) { this.acc -= STEP; this.tick(STEP); }
    this.s.rngS = this.rng.s;
    const ev = this.events;
    this.events = [];
    return ev;
  }

  private emit(e: SimEvent): void { this.events.push(e); }

  tick(dt: number): void {
    const s = this.s;
    s.time += dt;
    this.updatePartner(dt);
    this.updateFamily(dt);
    this.updateRaidSchedule(dt);
    for (const r of this.activeRaids) this.updateRaid(r, dt);
    this.updateDiscovery(dt);
    this.updateDeadlines(dt);   // before hold completion: documented ordering
    this.updateHold(dt);
    for (const c of s.children) if (c.status === 'HOME_RESCUED') c.status = 'HOME';
    // business income, fixed-point remainder so no fractional cash is lost
    s.incomeRem += this.incomePerSec * dt;
    const whole = Math.floor(s.incomeRem);
    if (whole > 0) { s.incomeRem -= whole; this.addCash(whole); }
  }

  private updatePartner(dt: number): void {
    const p = this.s.partner;
    const warn = this.warnings.length > 0;
    const want: PartnerState = warn ? 'WARN' : p.state === 'WARN' ? 'RETURN_HOME' : p.state;
    if (want !== p.state) { p.state = want; p.stateT = 0; }
    p.stateT += dt;
    if (p.state === 'CARE' && p.stateT > 20) { p.state = 'BUSINESS'; p.stateT = 0; }
    else if (p.state === 'BUSINESS' && p.stateT > 30) { p.state = 'CARE'; p.stateT = 0; }
    else if (p.state === 'RETURN_HOME' && p.stateT > 4) { p.state = 'CARE'; p.stateT = 0; }
    for (const c of this.s.children) {
      if (c.status === 'TRANSFORMED_WILD') continue;
      const d = p.state === 'CARE' ? 1.5 : -0.1;
      c.happiness = Math.max(40, Math.min(100, c.happiness + d * dt));
    }
  }

  private updateFamily(dt: number): void {
    const s = this.s;
    for (const c of s.children) {
      // Age pauses during capture and resumes on return; transformed children no longer age.
      if (c.status !== 'HOME' && c.status !== 'HOME_RESCUED') continue;
      const before = stageOf(c.ageSec);
      c.ageSec += dt;
      if (before !== 'adult' && stageOf(c.ageSec) === 'adult') this.emit({ t: 'graduated', child: c.id });
    }
    // Arrivals: timer pauses at capacity and never banks extra arrivals.
    if (this.dependents < this.capacity) {
      s.arrivalT += dt;
      if (s.arrivalT >= this.arrivalInterval) {
        s.arrivalT = 0;
        const seed = Math.floor(this.rng.next() * 1e9);
        const c: Child = { id: `c${s.nextChild++}`, name: NAMES[seed % NAMES.length], seed, ageSec: 0, happiness: ECON.happinessStart, status: 'HOME', homeId: s.homeTier, raidId: null };
        s.children.push(c);
        this.emit({ t: 'arrival', child: c.id });
      }
    } else s.arrivalT = 0;
  }

  private updateRaidSchedule(dt: number): void {
    const s = this.s;
    if (this.eligibleCount() === 0 || this.activeRaids.length >= RAID.maxConcurrent) return;
    s.nextRaidIn -= dt;
    if (s.nextRaidIn > 0 || s.time < RAID.grace) return;
    const sp = SPECIES[0];
    const id = `r${s.nextRaid++}`;
    const raid: Raid = {
      id, dinoId: `d${id}`, speciesId: sp.id, nestId: sp.nestId, band: sp.band, childId: null,
      phase: 'APPROACH', phaseT: 0, phaseLen: RAID.approach, crossed: false,
      deadlineLeft: BANDS[sp.band].deadline, deadlineTotal: BANDS[sp.band].deadline, discovered: false, rewardClaimId: null, outcome: 'ACTIVE',
    };
    s.raids.push(raid);
    s.nextRaidIn = this.raidInterval() * (1 + (this.rng.next() * 2 - 1) * RAID.jitter);
    this.emit({ t: 'raidStart', raid: id });
  }

  /** Atomically reserve one valid target: adult, away or already-claimed children are rejected. */
  reserveTarget(r: Raid): Child | null {
    const pref = this.preferred.map((id) => this.child(id)).find((x) => x && eligible(x) && x.raidId === null);
    const c = pref ?? this.s.children.find((x) => eligible(x) && x.raidId === null);
    if (!c) return null;
    c.status = 'RESERVED';
    c.raidId = r.id;
    r.childId = c.id;
    return c;
  }

  private updateRaid(r: Raid, dt: number): void {
    r.phaseT += dt;
    if (r.phase === 'APPROACH' && r.phaseT >= r.phaseLen) { r.phase = 'BREACH'; r.phaseT = 0; r.phaseLen = this.breachDelay; }
    if (r.phase === 'BREACH' && r.phaseT >= r.phaseLen) { r.phase = 'SELECT_TARGET'; r.phaseT = 0; r.phaseLen = 0; }
    if (r.phase === 'SELECT_TARGET') {
      const c = this.reserveTarget(r);
      if (!c) { r.phase = 'DONE'; r.outcome = 'ABORTED'; this.emit({ t: 'aborted', raid: r.id }); return; }
      c.status = 'CARRIED_BY_DINO';
      r.phase = 'CARRY'; r.phaseT = 0; r.phaseLen = RAID.carryToBoundary;
      this.emit({ t: 'grab', raid: r.id, child: c.id });
    }
    if (r.phase === 'CARRY') {
      const c = this.child(r.childId)!;
      if (!r.crossed && r.phaseT >= RAID.carryToBoundary) {
        r.crossed = true;             // rescue clock starts here, not when the player notices
        c.status = 'MISSING';
        this.emit({ t: 'missing', raid: r.id, child: c.id });
      }
      const travel = RAID.carryToBoundary + this.nestTravelTime(r);
      if (r.phaseT >= travel && c.status === 'MISSING') { c.status = 'AT_NEST'; r.phase = 'AT_NEST'; this.emit({ t: 'atNest', raid: r.id }); }
    }
  }

  /** Dinosaur carry speed is 60% of its chase speed (documented). */
  nestTravelTime(r: Raid): number {
    const sp = SPECIES.find((x) => x.id === r.speciesId)!;
    return NEST_ISLAND0.distance / (sp.chaseSpeed * 0.6);
  }

  private updateDiscovery(dt: number): void {
    const s = this.s;
    s.checkT += dt;
    if (s.checkT < this.checkInterval) return;
    s.checkT = 0;
    for (const r of this.activeRaids) this.discover(r);
  }
  /** Partner roster check or the player noticing; only valid after the boundary was crossed. */
  discover(r: Raid): void {
    if (!r.crossed || r.discovered || !r.childId) return;
    r.discovered = true;
    this.emit({ t: 'discovered', raid: r.id, child: r.childId });
  }

  private updateDeadlines(dt: number): void {
    for (const r of this.activeRaids) {
      if (!r.crossed || !r.childId) continue;
      r.deadlineLeft = Math.max(0, r.deadlineLeft - dt);
      if (r.deadlineLeft <= 0) this.transform(r);
    }
  }

  private transform(r: Raid): void {
    const c = this.child(r.childId);
    if (!c || c.status === 'TRANSFORMED_WILD') return;
    c.status = 'TRANSFORMED_WILD';       // permanent: nothing transitions out of this state
    r.outcome = 'TRANSFORMED'; r.phase = 'DONE';
    if (this.s.carry === c.id) this.s.carry = null;
    if (this.s.holdChild === c.id) { this.s.holdChild = null; this.s.holdT = 0; }
    this.s.wild.push({ id: `w${r.id}`, fromChild: c.id, childName: c.name, speciesId: r.speciesId });
    this.emit({ t: 'transformed', child: c.id });
  }

  // ------------------------------------------------------------ rescue
  /** Player begins/continues holding rescue on a child at its nest. Range/crouch are validated by the caller. */
  setHold(childId: string | null): void {
    const s = this.s;
    if (childId === null) {
      if (s.holdChild) this.emit({ t: 'holdCancel', child: s.holdChild });
      s.holdChild = null; s.holdT = 0; return;
    }
    if (s.holdChild === childId) return;
    const c = this.child(childId);
    if (!c || c.status !== 'AT_NEST' || s.carry) return;
    s.holdChild = childId; s.holdT = 0;
    this.emit({ t: 'holdStart', child: childId });
  }
  holdProgress(): number {
    const c = this.child(this.s.holdChild); const r = c && this.raidOf(c.id);
    return r ? Math.min(1, this.s.holdT / BANDS[r.band].hold) : 0;
  }
  private updateHold(dt: number): void {
    const s = this.s;
    if (!s.holdChild) return;
    const c = this.child(s.holdChild); const r = c && this.raidOf(c.id);
    if (!c || !r || c.status !== 'AT_NEST') { s.holdChild = null; s.holdT = 0; return; }
    s.holdT += dt;
    if (s.holdT >= BANDS[r.band].hold - 1e-9) {
      c.status = 'RESCUE_HELD';        // one carried child at a time
      s.carry = c.id; s.holdChild = null; s.holdT = 0;
      this.emit({ t: 'pickup', child: c.id });
    }
  }
  /** Delivery at the home marker pays the reward exactly once per raid. */
  deliver(): number {
    const s = this.s;
    const c = this.child(s.carry);
    if (!c) return 0;
    const r = this.s.raids.find((x) => x.childId === c.id && x.outcome === 'ACTIVE');
    if (!r) return 0;
    const claim = `claim:${r.id}`;
    r.outcome = 'RESCUED'; r.phase = 'DONE'; r.rewardClaimId = claim;
    c.status = 'HOME_RESCUED'; c.raidId = null; s.carry = null;
    s.rescued++;
    if (s.claims.includes(claim)) return 0;
    s.claims.push(claim);
    const reward = BANDS[r.band].reward;
    this.addCash(reward);
    this.emit({ t: 'rescued', child: c.id, reward });
    return reward;
  }
  /** Hold-to-drop completed: child returns to a safe valid state (its nest); the deadline is untouched. */
  dropCarry(): void {
    const c = this.child(this.s.carry);
    if (!c) return;
    c.status = 'AT_NEST'; this.s.carry = null;
    this.emit({ t: 'defeat', child: c.id });
  }
  /** Valid attack hit: instant non-graphic defeat; carried child returns to its nest, deadline unchanged. */
  defeat(): void {
    const s = this.s;
    const c = this.child(s.carry);
    if (s.holdChild) this.setHold(null);
    if (c) { c.status = 'AT_NEST'; s.carry = null; }
    this.emit({ t: 'defeat', child: c ? c.id : null });
  }

  // ------------------------------------------------------------ economy
  addCash(n: number): void { this.s.cash = Math.min(ECON.maxCash, this.s.cash + Math.max(0, Math.floor(n))); }
  private spend(cost: number): boolean {
    if (!Number.isInteger(cost) || cost < 0 || this.s.cash < cost) return false;
    this.s.cash -= cost;
    return true;
  }
  buySecurity(id: SecurityId): boolean {
    if (this.s.security.includes(id)) return false;
    // never exceed the combined delay cap by purchase (delay is capped on use; purchase is still allowed)
    if (!this.spend(SECURITY[id].cost)) return false;
    this.s.security.push(id);
    this.emit({ t: 'purchase', id });
    return true;
  }
  upgradeHome(): boolean {
    const next = HOMES[this.s.homeTier + 1];
    if (!next || !this.spend(next.cost)) return false;
    this.s.homeTier++;
    this.emit({ t: 'purchase', id: `home:${next.name}` });
    return true;
  }
  buyTreadmill(tier: number): boolean {
    const t = TRAIN.tiers[tier];
    if (!t || tier > this.s.trainTier + 1 || tier <= this.s.trainTier) return false;
    if (!this.spend(t.cost)) return false;
    this.s.trainTier = tier;
    return true;
  }
  /** Training XP only accrues while the caller says a session is active (no idle XP). */
  train(dt: number, tier = this.s.trainTier): void {
    if (tier > this.s.trainTier) return;
    this.s.xp += TRAIN.tiers[tier].xp * dt;
  }

  // ------------------------------------------------------------ persistence
  serialize(): string { this.s.rngS = this.rng.s; return JSON.stringify(this.s); }
}

/** Validate and repair a parsed save; returns null if it is unusable. */
export function validateState(raw: unknown): DbrState | null {
  if (!raw || typeof raw !== 'object') return null;
  const d = raw as Partial<DbrState>;
  if (d.v !== 1 || !Array.isArray(d.children) || !Array.isArray(d.raids)) return null;
  const f = DbrSim.fresh(typeof d.seed === 'number' ? d.seed : 1);
  const num = (x: unknown, def: number, max = Infinity) => (typeof x === 'number' && isFinite(x) && x >= 0 ? Math.min(x, max) : def);
  const s: DbrState = { ...f, ...(d as DbrState) };
  s.cash = Math.floor(num(d.cash, f.cash, ECON.maxCash));
  s.time = num(d.time, 0); s.xp = num(d.xp, 0);
  s.homeTier = Math.min(HOMES.length - 1, Math.floor(num(d.homeTier, 0)));
  s.trainTier = Math.min(TRAIN.tiers.length - 1, Math.floor(num(d.trainTier, 0)));
  s.security = (Array.isArray(d.security) ? d.security : []).filter((x, i, a) => (['fence1', 'fence2', 'gate', 'guard', 'alarm', 'camera'] as string[]).includes(x) && a.indexOf(x) === i);
  const ids = new Set<string>();
  s.children = d.children.filter((c) => c && typeof c.id === 'string' && !ids.has(c.id) && ids.add(c.id)).map((c) => ({ ...c, ageSec: num(c.ageSec, 0), happiness: Math.min(100, num(c.happiness, 75)) }));
  // Invariant repair: every raid-owned child must reference an active raid, else go home.
  for (const c of s.children) {
    const owned = d.raids.some((r) => r.childId === c.id && r.outcome === 'ACTIVE');
    if (!owned && ['RESERVED', 'CARRIED_BY_DINO', 'MISSING', 'AT_NEST', 'RESCUE_HELD', 'RETURNING_HOME'].includes(c.status)) { c.status = 'HOME'; c.raidId = null; }
  }
  // A reload never keeps a carried child: it returns to its nest with the deadline unchanged (no reload-teleport rescue).
  for (const c of s.children) if (c.status === 'RESCUE_HELD') c.status = 'AT_NEST';
  s.carry = null;
  s.holdChild = null; s.holdT = 0;   // a hold never survives a reload
  return s;
}
