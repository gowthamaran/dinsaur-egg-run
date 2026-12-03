import { getMonster, monsterForEgg, MONSTERS, type MonsterDef } from '../monsters/MonsterRegistry';
import { RARITIES, type Rarity } from '../config/RarityConfig';
import {
  ECONOMY, ENCLOSURE_COSTS, EVOLUTION, HATCH_SPEED, INCUBATION_SECONDS, INCUBATOR_COSTS, EGG_QUEUE_LIMIT, MAX_CASH,
  RADAR, SELL_ADJUST, TERRITORIES, TREADMILLS, WHEEL, WHEEL_COOLDOWN, COLLECTION_CAPACITY, RIDEABLE_FAMILIES,
  mutationDef, rollMutation, speedLevel, runSpeedForLevel, xpForLevel, SPEED_MILESTONES, type WheelReward,
} from '../config/Phase3Config';
import { SKINS } from '../player/Skins';
import type { EggState, HatchEgg, OwnedMonster, SaveData } from './SaveManager';

export type TxResult = { ok: true } | { ok: false; reason: string };
const fail = (reason: string): TxResult => ({ ok: false, reason });

let uidCounter = 0;
export function makeUid(prefix: string): string {
  uidCounter++;
  return `${prefix}_${Date.now().toString(36)}_${uidCounter.toString(36)}_${Math.floor(Math.random() * 1e6).toString(36)}`;
}

/**
 * The single authoritative economy controller: cash, Speed XP, enclosures,
 * incubators, market, evolution, territories, radar, skins and the lucky wheel.
 * Every mutation goes through validated, lock-protected transactions and is
 * persisted immediately; passive income is advanced only by simulation time.
 */
export class Economy {
  private locks = new Set<string>();
  private dirty = false;
  private saveTimer = 0;
  private popAcc: number[] = new Array(ENCLOSURE_COSTS.length).fill(0);
  /** Monster currently used as a mount (earns nothing while ridden). */
  riddenUid: string | null = null;
  /** Temporary Cash Boost multiplier (set by the power-up system). */
  cashBoost = 1;
  onChange?: () => void;
  onCashPop?: (enclosure: number, amount: number) => void;
  onSave?: (d: SaveData) => void;
  onEggReady?: (e: HatchEgg) => void;
  rng: () => number = Math.random;

  constructor(public data: SaveData) {}

  // ------------------------------------------------------------ getters
  get cash(): number { return this.data.cash; }
  get speedLevel(): number { return speedLevel(this.data.speedXP); }
  get runSpeed(): number { return runSpeedForLevel(this.speedLevel); }
  get levelProgress(): number {
    const l = this.speedLevel, a = xpForLevel(l), b = xpForLevel(l + 1);
    return (this.data.speedXP - a) / (b - a);
  }
  get capacity(): number { return COLLECTION_CAPACITY; }

  monster(uid: string): OwnedMonster | undefined { return this.data.monsters.find((m) => m.uid === uid); }
  defOf(m: OwnedMonster): MonsterDef { return getMonster(m.monsterId); }
  enclosureOf(uid: string): number { return this.data.enclosures.findIndex((e) => e.uid === uid); }
  isRideable(m: OwnedMonster): boolean { return RIDEABLE_FAMILIES.has(this.defOf(m).family); }

  /** Dinosaur base income × mutation × evolution (cash per second). */
  incomeOf(m: OwnedMonster): number {
    return ECONOMY[this.defOf(m).rarity].cash * mutationDef(m.mutation).mult * EVOLUTION[m.stage].mult;
  }
  sellValue(m: OwnedMonster): number {
    return Math.round(ECONOMY[this.defOf(m).rarity].sell * mutationDef(m.mutation).mult * EVOLUTION[m.stage].mult * SELL_ADJUST);
  }
  enclosureIncome(i: number): number {
    const e = this.data.enclosures[i];
    if (!e?.unlocked || !e.uid || e.uid === this.riddenUid) return 0;
    const m = this.monster(e.uid);
    return m ? this.incomeOf(m) * this.cashBoost : 0;
  }
  get incomePerSecond(): number {
    let s = 0;
    for (let i = 0; i < this.data.enclosures.length; i++) s += this.enclosureIncome(i);
    return s;
  }

  // ------------------------------------------------------------ money core
  addCash(n: number, passive = false): void {
    if (!isFinite(n) || n <= 0) return;
    this.data.cash = Math.min(MAX_CASH, this.data.cash + n);
    this.data.totalEarned = Math.min(MAX_CASH, this.data.totalEarned + n);
    if (passive) this.data.passiveEarned += n;
  }

  private lock(key: string, ms = 350): boolean {
    if (this.locks.has(key)) return false;
    this.locks.add(key);
    setTimeout(() => this.locks.delete(key), ms);
    return true;
  }

  /** Validated purchase: re-entrancy lock, affordability, atomic apply, immediate save. */
  private spend(cost: number, key: string, apply: () => void): TxResult {
    if (!isFinite(cost) || cost < 0) return fail('Invalid price');
    if (this.data.cash < cost) return fail(`Need ${fmtCash(cost - this.data.cash)} more`);
    if (!this.lock(key)) return fail('Please wait…');
    this.data.cash = Math.max(0, this.data.cash - cost);
    apply();
    this.commit(true);
    return { ok: true };
  }

  commit(immediate = false): void {
    this.dirty = true;
    this.onChange?.();
    if (immediate) this.flush();
  }
  flush(): void {
    if (!this.dirty) return;
    this.dirty = false;
    this.onSave?.(this.data);
  }

  /** Advance passive income + wheel cooldown by simulation time. */
  tick(dt: number): void {
    if (!(dt > 0) || dt > 0.25) return;
    for (let i = 0; i < this.data.enclosures.length; i++) {
      const inc = this.enclosureIncome(i);
      if (inc <= 0) { this.popAcc[i] = 0; continue; }
      const earned = inc * dt;
      this.addCash(earned, true);
      this.popAcc[i] += earned;
      if (this.popAcc[i] >= Math.max(1, inc * 3)) { this.onCashPop?.(i, this.popAcc[i]); this.popAcc[i] = 0; }
    }
    const w = this.data.wheel;
    if (w.available < 1) {
      w.active += dt;
      if (w.active >= WHEEL_COOLDOWN) { w.active = 0; w.available = 1; this.commit(); }
    }
    // Mark eggs ready (completion is separate from reward delivery).
    for (const e of this.data.hatchery) if (!e.notified && this.eggState(e) === 'READY_TO_HATCH') { e.notified = true; this.onEggReady?.(e); this.commit(); }
    this.saveTimer += dt;
    if (this.saveTimer > 3) { this.saveTimer = 0; this.dirty = true; this.flush(); }
  }

  // ------------------------------------------------------------ speed XP
  /** Adds Speed XP; returns the number of levels gained. */
  addSpeedXP(xp: number): number {
    if (!(xp > 0) || !isFinite(xp)) return 0;
    const before = this.speedLevel;
    this.data.speedXP += xp;
    const after = this.speedLevel;
    const r = this.data.records;
    r.maxXP = Math.max(r.maxXP, this.data.speedXP);
    if (after > r.bestLevel) {
      r.bestLevel = after;
      r.history.push({ t: Date.now(), level: after });
      if (r.history.length > 40) r.history.shift();
    }
    r.bestRun = Math.max(r.bestRun, this.runSpeed); // unboosted, trained speed only
    if (after !== before) this.commit(true);
    return after - before;
  }

  claimMilestone(level: number): TxResult {
    const m = SPEED_MILESTONES.find((x) => x.level === level);
    if (!m) return fail('Unknown milestone');
    if (this.data.records.milestones.includes(level)) return fail('Already claimed');
    if (this.speedLevel < level) return fail(`Reach Speed Level ${level}`);
    if (!this.lock(`ms${level}`)) return fail('Please wait…');
    this.data.records.milestones.push(level);
    this.addCash(m.cash);
    this.commit(true);
    return { ok: true };
  }

  // ------------------------------------------------------------ treadmills
  unlockTreadmill(i: number): TxResult {
    if (!TREADMILLS[i]) return fail('Unknown treadmill');
    if (this.data.treadmills[i]) return fail('Already unlocked');
    if (i > 0 && !this.data.treadmills[i - 1]) return fail(`Unlock the ${TREADMILLS[i - 1].name} treadmill first`);
    return this.spend(TREADMILLS[i].cost, `tm${i}`, () => { this.data.treadmills[i] = true; });
  }

  // ------------------------------------------------------------ enclosures
  unlockEnclosure(i: number): TxResult {
    const e = this.data.enclosures[i];
    if (!e) return fail('Unknown enclosure');
    if (e.unlocked) return fail('Already unlocked');
    if (i > 0 && !this.data.enclosures[i - 1].unlocked) return fail('Unlock the previous enclosure first');
    return this.spend(ENCLOSURE_COSTS[i], `enc${i}`, () => { e.unlocked = true; });
  }

  assign(i: number, uid: string): TxResult {
    const e = this.data.enclosures[i];
    if (!e?.unlocked) return fail('Enclosure locked');
    if (!this.monster(uid)) return fail('Dinosaur not found');
    if (uid === this.riddenUid) return fail('Dismount first');
    const cur = this.enclosureOf(uid);
    if (cur >= 0) this.data.enclosures[cur].uid = null; // each dinosaur occupies one enclosure
    e.uid = uid;
    this.commit(true);
    return { ok: true };
  }

  firstFreeEnclosure(): number {
    return this.data.enclosures.findIndex((e) => e.unlocked && !e.uid);
  }

  unassign(i: number): TxResult {
    const e = this.data.enclosures[i];
    if (!e?.uid) return fail('Empty');
    if (e.uid === this.riddenUid) return fail('Dismount first');
    e.uid = null;
    this.popAcc[i] = 0;
    this.commit(true);
    return { ok: true };
  }

  // ------------------------------------------------------------ market
  needsConfirm(m: OwnedMonster): boolean {
    return m.mutation !== 'normal' || m.stage > 0 || ['Legendary', 'Mythical', 'Secret'].includes(this.defOf(m).rarity);
  }
  sell(uid: string): TxResult {
    const m = this.monster(uid);
    if (!m) return fail('Already sold');
    if (uid === this.riddenUid) return fail('You are riding this dinosaur');
    if (!this.lock(`sell${uid}`, 1000)) return fail('Please wait…');
    const ei = this.enclosureOf(uid);
    if (ei >= 0) { this.data.enclosures[ei].uid = null; this.popAcc[ei] = 0; }
    this.data.monsters = this.data.monsters.filter((x) => x.uid !== uid);
    this.addCash(this.sellValue(m));
    this.data.stats.sold++;
    this.commit(true);
    return { ok: true };
  }

  // ------------------------------------------------------------ evolution
  evolutionGroups(): Array<{ key: string; def: MonsterDef; stage: number; mutation: string; members: OwnedMonster[] }> {
    const groups = new Map<string, OwnedMonster[]>();
    for (const m of this.data.monsters) {
      if (m.stage >= 2 || m.uid === this.riddenUid) continue;
      const k = `${m.monsterId}|${m.stage}|${m.mutation}`;
      (groups.get(k) ?? groups.set(k, []).get(k)!).push(m);
    }
    return [...groups.entries()].filter(([, v]) => v.length >= 3).map(([key, members]) => ({ key, def: getMonster(members[0].monsterId), stage: members[0].stage, mutation: members[0].mutation, members }));
  }

  /** Combine exactly three identical dinosaurs into one of the next stage (atomic, irreversible). */
  evolve(uids: string[]): OwnedMonster | TxResult {
    if (new Set(uids).size !== 3) return fail('Select three different dinosaurs');
    const ms = uids.map((u) => this.monster(u));
    if (ms.some((m) => !m)) return fail('A selected dinosaur no longer exists');
    const [a, b, c] = ms as OwnedMonster[];
    if (!(a.monsterId === b.monsterId && b.monsterId === c.monsterId)) return fail('All three must be the same species');
    if (!(a.stage === b.stage && b.stage === c.stage)) return fail('All three must share an evolution stage');
    if (!(a.mutation === b.mutation && b.mutation === c.mutation)) return fail('All three must share a mutation');
    if (a.stage >= 2) return fail('Supreme is the final stage');
    if (uids.includes(this.riddenUid ?? '')) return fail('Dismount first');
    if (!this.lock(`evo${[...uids].sort().join()}`, 1500)) return fail('Please wait…');
    for (const u of uids) { const ei = this.enclosureOf(u); if (ei >= 0) this.data.enclosures[ei].uid = null; }
    this.data.monsters = this.data.monsters.filter((m) => !uids.includes(m.uid));
    const out: OwnedMonster = { uid: makeUid('mon'), monsterId: a.monsterId, mutation: a.mutation, stage: (a.stage + 1) as 1 | 2, obtainedAt: Date.now() };
    this.data.monsters.push(out);
    this.data.stats.evolutions++;
    this.commit(true);
    return out;
  }

  // ------------------------------------------------------------ hatchery
  incubationMs(def: MonsterDef): number {
    const k = Math.max(0.5, 1 - this.data.hatchSpeed * HATCH_SPEED.perLevel);
    return INCUBATION_SECONDS[def.rarity] * 1000 * k;
  }

  addEgg(eggId: number, source: HatchEgg['source'] = 'nest'): HatchEgg | TxResult {
    if (this.data.hatchery.length >= EGG_QUEUE_LIMIT) return fail('Hatchery storage is full');
    const def = monsterForEgg(eggId);
    const e: HatchEgg = { uid: makeUid('egg'), eggId, monsterId: def.id, mutation: rollMutation(this.rng()), slot: null, startedAt: null, durationMs: this.incubationMs(def), source };
    this.data.hatchery.push(e);
    if (!this.data.discoveredEggs.includes(eggId)) this.data.discoveredEggs.push(eggId);
    this.autoStart();
    this.commit(true);
    return e;
  }

  /** Random egg of a rarity (lucky wheel / quest rewards go straight into storage). */
  addEggOfRarity(rarity: Rarity, source: HatchEgg['source']): HatchEgg | TxResult {
    const pool = MONSTERS.filter((m) => m.rarity === rarity && m.id <= 60);
    const def = pool[Math.floor(this.rng() * pool.length) % pool.length];
    return this.addEgg(def.eggId, source);
  }

  private freeSlot(): number {
    for (let s = 0; s < this.data.incubators; s++) if (!this.data.hatchery.some((h) => h.slot === s)) return s;
    return -1;
  }
  autoStart(): void {
    for (const e of this.data.hatchery) {
      if (e.slot !== null) continue;
      const s = this.freeSlot();
      if (s < 0) break;
      e.slot = s;
      e.startedAt = Date.now();
    }
  }
  progress(e: HatchEgg, now = Date.now()): number {
    if (e.startedAt === null) return 0;
    return Math.max(0, Math.min(1, (now - e.startedAt) / e.durationMs));
  }
  remainingMs(e: HatchEgg, now = Date.now()): number {
    if (e.startedAt === null) return e.durationMs;
    return Math.max(0, e.durationMs - (now - e.startedAt));
  }
  eggState(e: HatchEgg, now = Date.now()): EggState {
    if (this.data.hatchedUids.includes(e.uid)) return 'HATCHED';
    if (e.slot === null || e.startedAt === null) return 'QUEUED';
    return this.progress(e, now) >= 1 ? 'READY_TO_HATCH' : 'INCUBATING';
  }
  unlockIncubator(): TxResult {
    const n = this.data.incubators;
    if (n >= INCUBATOR_COSTS.length) return fail('All incubators unlocked');
    return this.spend(INCUBATOR_COSTS[n], `inc${n}`, () => { if (this.data.incubators === n) { this.data.incubators = n + 1; this.autoStart(); } });
  }
  buyHatchSpeed(): TxResult {
    const l = this.data.hatchSpeed;
    if (l >= HATCH_SPEED.costs.length) return fail('Max level');
    return this.spend(HATCH_SPEED.costs[l], `hs${l}`, () => { if (this.data.hatchSpeed === l) this.data.hatchSpeed = l + 1; });
  }

  /**
   * Deliver the hatch reward exactly once: remove the egg and add the dinosaur in
   * one saved transaction. Repeating with the same uid (or after a refresh) is a no-op.
   */
  hatch(eggUid: string): OwnedMonster | TxResult {
    if (this.data.hatchedUids.includes(eggUid)) return fail('Already hatched');
    const e = this.data.hatchery.find((h) => h.uid === eggUid);
    if (!e) return fail('Egg not found');
    if (this.eggState(e) !== 'READY_TO_HATCH') return fail('Still incubating');
    if (this.data.monsters.length >= this.capacity) return fail('Collection full — sell a dinosaur first');
    if (!this.lock(`hatch${eggUid}`, 1000)) return fail('Please wait…');
    const m: OwnedMonster = { uid: makeUid('mon'), monsterId: e.monsterId, mutation: e.mutation, stage: 0, obtainedAt: Date.now() };
    this.data.hatchery = this.data.hatchery.filter((h) => h.uid !== eggUid);
    this.data.hatchedUids.push(eggUid);
    if (this.data.hatchedUids.length > 300) this.data.hatchedUids.splice(0, this.data.hatchedUids.length - 300);
    this.data.monsters.push(m);
    if (!this.data.discoveredMonsters.includes(m.monsterId)) this.data.discoveredMonsters.push(m.monsterId);
    const st = this.data.stats;
    st.hatched++;
    const r = this.defOf(m).rarity;
    if (m.mutation !== 'normal') st.mutatedHatched++;
    if (r === 'Legendary') st.legendaryHatched++;
    if (r === 'Secret') st.secretHatched++;
    if (e.source === 'boss') st.bossEggs++;
    this.autoStart();
    this.commit(true);
    return m;
  }

  // ------------------------------------------------------------ territories / radar / skins
  unlockTerritory(i: number): TxResult {
    const t = TERRITORIES[i];
    if (!t) return fail('Unknown territory');
    if (this.data.territories[i]) return fail('Already unlocked');
    if (i > 0 && !this.data.territories[i - 1]) return fail(`Unlock ${TERRITORIES[i - 1].name} first`);
    return this.spend(t.cost, `ter${i}`, () => { this.data.territories[i] = true; });
  }
  upgradeRadar(): TxResult {
    const l = this.data.radar;
    if (l >= RADAR.length) return fail('Max level');
    return this.spend(RADAR[l].cost, `rad${l}`, () => { if (this.data.radar === l) this.data.radar = l + 1; });
  }
  buySkin(id: number): TxResult {
    const s = SKINS.find((x) => x.id === id);
    if (!s) return fail('Unknown skin');
    if (this.data.skins.includes(id)) return fail('Already owned');
    if (s.speedLevel) {
      if (this.speedLevel < s.speedLevel) return fail(`Reach Speed Level ${s.speedLevel}`);
      if (!this.lock(`skin${id}`)) return fail('Please wait…');
      this.data.skins.push(id);
      this.commit(true);
      return { ok: true };
    }
    return this.spend(s.cost, `skin${id}`, () => { if (!this.data.skins.includes(id)) this.data.skins.push(id); });
  }
  equipSkin(id: number): TxResult {
    if (!this.data.skins.includes(id)) return fail('Locked');
    this.data.skin = id;
    this.data.classicVariant = -1;
    this.commit(true);
    return { ok: true };
  }

  // ------------------------------------------------------------ lucky wheel
  /** Choose and persist the outcome before the animation plays. */
  spinWheel(): { id: string; index: number } | TxResult {
    const w = this.data.wheel;
    if (w.pending && !w.pending.granted) return fail('Finish the current spin');
    if (w.available < 1) return fail('No free spin available yet');
    if (!this.lock('wheel', 800)) return fail('Please wait…');
    const r = this.rng();
    let acc = 0, index = WHEEL.length - 1;
    for (let i = 0; i < WHEEL.length; i++) { acc += WHEEL[i].p; if (r < acc) { index = i; break; } }
    w.available -= 1;
    w.pending = { id: makeUid('spin'), index, granted: false };
    this.data.stats.spins++;
    this.commit(true);
    return { id: w.pending.id, index };
  }
  /** Grant the persisted spin result exactly once. Returns the reward or null. */
  grantSpin(id: string): WheelReward | null {
    const p = this.data.wheel.pending;
    if (!p || p.id !== id || p.granted) return null;
    p.granted = true;
    const reward = WHEEL[p.index].reward;
    if (reward.kind === 'cash') this.addCash(reward.amount);
    else if (reward.kind === 'xp') this.addSpeedXP(reward.amount);
    else if (reward.kind === 'egg') this.addEggOfRarity(reward.rarity, 'wheel');
    this.commit(true);
    return reward;
  }

  // ------------------------------------------------------------ listing helpers
  sortedMonsters(filter: string, sort: string): OwnedMonster[] {
    let list = [...this.data.monsters];
    if ((RARITIES as string[]).includes(filter)) list = list.filter((m) => this.defOf(m).rarity === filter);
    if (filter === 'In park') list = list.filter((m) => this.enclosureOf(m.uid) >= 0);
    if (filter === 'Storage') list = list.filter((m) => this.enclosureOf(m.uid) < 0);
    if (filter === 'Mutated') list = list.filter((m) => m.mutation !== 'normal');
    if (sort === 'income') list.sort((a, b) => this.incomeOf(b) - this.incomeOf(a));
    else if (sort === 'sell') list.sort((a, b) => this.sellValue(b) - this.sellValue(a));
    else list.sort((a, b) => b.obtainedAt - a.obtainedAt);
    return list;
  }
}

/** Compact in-game cash formatting: $950, $12.5K, $1.25M. */
export function fmtCash(n: number): string {
  return '$' + fmtNum(n);
}
export function fmtNum(n: number): string {
  if (!isFinite(n)) return '0';
  if (n < 1000) return n < 10 && n % 1 ? n.toFixed(1) : Math.floor(n).toString();
  const units = ['K', 'M', 'B', 'T'];
  let u = -1;
  while (n >= 1000 && u < units.length - 1) { n /= 1000; u++; }
  return `${n < 10 ? +n.toFixed(2) : n < 100 ? +n.toFixed(1) : Math.floor(n)}${units[u]}`;
}
/** Backwards-compatible alias used by older call sites. */
export const fmt = fmtNum;
