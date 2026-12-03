import { getMonster, monsterForEgg, type MonsterDef } from '../monsters/MonsterRegistry';
import { RARITY, RARITIES } from '../config/RarityConfig';
import { BASE_CAPACITY, INCUBATOR_SLOTS, MAX_COINS, TREADMILL_LEVELS, TREADMILL_SLOT_COST, UPGRADES, type UpgradeId } from './EconomyConfig';
import type { HatchEgg, OwnedMonster, SaveData } from './SaveManager';

export type TxResult = { ok: true } | { ok: false; reason: string };

let uidCounter = 0;
function uid(prefix: string): string {
  uidCounter++;
  return `${prefix}_${Date.now().toString(36)}_${uidCounter.toString(36)}_${Math.floor(Math.random() * 1e6).toString(36)}`;
}

/**
 * The single, centralised economy. Income is computed from treadmill state
 * and advanced only by simulation time from the game loop — no per-treadmill
 * timers, no frame counting, no earning while paused or hidden.
 */
export class Economy {
  private locks = new Set<string>();
  private dirty = false;
  private saveTimer = 0;
  /** Per-treadmill fractional accumulators used to emit coin popups. */
  private popAcc: number[] = new Array(8).fill(0);
  onChange?: () => void;
  onCoinPop?: (treadmill: number, amount: number) => void;
  onSave?: (d: SaveData) => void;

  constructor(public data: SaveData) {}

  get coins(): number { return this.data.coins; }
  get capacity(): number { return BASE_CAPACITY + this.data.upgrades.capacity * 10; }
  get incomeMultiplier(): number { return 1 + this.data.upgrades.income * 0.1; }
  get speedMultiplier(): number { return 1 + this.data.upgrades.speed * 0.06; }
  get bonusStamina(): number { return this.data.upgrades.stamina * 25; }

  monster(uidStr: string): OwnedMonster | undefined { return this.data.monsters.find((m) => m.uid === uidStr); }
  defOf(m: OwnedMonster): MonsterDef { return getMonster(m.monsterId); }

  assignedTreadmill(uidStr: string): number {
    return this.data.treadmills.findIndex((t) => t.monsterUid === uidStr);
  }

  treadmillIncome(i: number): number {
    const t = this.data.treadmills[i];
    if (!t || !t.unlocked || !t.monsterUid) return 0;
    const m = this.monster(t.monsterUid);
    if (!m) return 0;
    return this.defOf(m).incomePerSecond * TREADMILL_LEVELS[t.level - 1].mult * this.incomeMultiplier;
  }

  /** Income for a monster if it were on treadmill i (for previews). */
  previewIncome(m: OwnedMonster, level: number): number {
    return this.defOf(m).incomePerSecond * TREADMILL_LEVELS[level - 1].mult * this.incomeMultiplier;
  }

  get incomePerSecond(): number {
    let s = 0;
    for (let i = 0; i < 8; i++) s += this.treadmillIncome(i);
    return s;
  }

  // ------------------------------------------------------------ core money ops
  private addCoins(n: number): void {
    if (!isFinite(n) || n <= 0) return;
    this.data.coins = Math.min(MAX_COINS, this.data.coins + n);
    this.data.totalEarned = Math.min(MAX_COINS, this.data.totalEarned + n);
  }

  /**
   * Validated, re-entrancy-safe purchase. `key` identifies the action; a second
   * call with the same key within the lock window is rejected (button mashing).
   */
  private spend(cost: number, key: string, apply: () => void): TxResult {
    if (this.locks.has(key)) return { ok: false, reason: 'Please wait…' };
    if (!isFinite(cost) || cost < 0) return { ok: false, reason: 'Invalid price' };
    if (this.data.coins < cost) return { ok: false, reason: `Need ${fmt(cost - this.data.coins)} more coins` };
    this.locks.add(key);
    setTimeout(() => this.locks.delete(key), 350);
    this.data.coins -= cost;
    if (this.data.coins < 0 || !isFinite(this.data.coins)) this.data.coins = 0;
    apply();
    this.commit(true);
    return { ok: true };
  }

  /** Advance passive income by simulation time (called only while playing). */
  tick(dt: number): void {
    if (!(dt > 0) || dt > 0.25) return; // ignore pauses, hidden-tab gaps and bogus values
    for (let i = 0; i < 8; i++) {
      const inc = this.treadmillIncome(i);
      if (inc <= 0) { this.popAcc[i] = 0; continue; }
      const earned = inc * dt;
      this.addCoins(earned);
      this.popAcc[i] += earned;
      if (this.popAcc[i] >= Math.max(1, inc * 2)) { this.onCoinPop?.(i, Math.round(this.popAcc[i])); this.popAcc[i] = 0; }
    }
    this.saveTimer += dt;
    if (this.saveTimer > 3) { this.saveTimer = 0; this.dirty = true; this.flush(); }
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

  // ------------------------------------------------------------ treadmills
  unlockTreadmill(i: number): TxResult {
    const t = this.data.treadmills[i];
    if (!t || t.unlocked) return { ok: false, reason: 'Already unlocked' };
    // Slots unlock in order so the base fills up neatly.
    if (i > 0 && !this.data.treadmills[i - 1].unlocked) return { ok: false, reason: `Unlock treadmill ${i} first` };
    return this.spend(TREADMILL_SLOT_COST[i], `unlock${i}`, () => { t.unlocked = true; });
  }

  upgradeTreadmill(i: number): TxResult {
    const t = this.data.treadmills[i];
    if (!t || !t.unlocked) return { ok: false, reason: 'Locked' };
    if (t.level >= 8) return { ok: false, reason: 'Max level' };
    const lvl = t.level; // captured so a double tap can never skip a level
    return this.spend(TREADMILL_LEVELS[lvl].cost, `upg${i}`, () => { if (t.level === lvl) t.level = lvl + 1; });
  }

  assign(i: number, monsterUid: string): TxResult {
    const t = this.data.treadmills[i];
    if (!t || !t.unlocked) return { ok: false, reason: 'Treadmill locked' };
    if (!this.monster(monsterUid)) return { ok: false, reason: 'Monster not found' };
    const cur = this.assignedTreadmill(monsterUid);
    if (cur >= 0) this.data.treadmills[cur].monsterUid = null; // one treadmill per monster
    t.monsterUid = monsterUid;
    this.commit(true);
    return { ok: true };
  }

  unassign(i: number): TxResult {
    const t = this.data.treadmills[i];
    if (!t || !t.monsterUid) return { ok: false, reason: 'Empty' };
    t.monsterUid = null;
    this.popAcc[i] = 0;
    this.commit(true);
    return { ok: true };
  }

  // ------------------------------------------------------------ market
  sell(monsterUid: string): TxResult {
    if (this.locks.has(`sell${monsterUid}`)) return { ok: false, reason: 'Please wait…' };
    const m = this.monster(monsterUid);
    if (!m) return { ok: false, reason: 'Already sold' };
    this.locks.add(`sell${monsterUid}`);
    setTimeout(() => this.locks.delete(`sell${monsterUid}`), 1000);
    const ti = this.assignedTreadmill(monsterUid);
    if (ti >= 0) { this.data.treadmills[ti].monsterUid = null; this.popAcc[ti] = 0; }
    this.data.monsters = this.data.monsters.filter((x) => x.uid !== monsterUid);
    this.addCoins(this.defOf(m).sellValue);
    this.data.stats.sold++;
    this.commit(true);
    return { ok: true };
  }

  // ------------------------------------------------------------ upgrades
  buyUpgrade(id: UpgradeId): TxResult {
    const lvl = this.data.upgrades[id];
    const costs = UPGRADES[id].costs;
    if (lvl >= costs.length) return { ok: false, reason: 'Max level' };
    return this.spend(costs[lvl], `up_${id}`, () => { if (this.data.upgrades[id] === lvl) this.data.upgrades[id] = lvl + 1; });
  }

  // ------------------------------------------------------------ hatchery
  addEgg(eggId: number, fast: boolean): HatchEgg {
    const def = monsterForEgg(eggId);
    const e: HatchEgg = { uid: uid('egg'), eggId, monsterId: def.id, slot: null, startedAt: null, durationMs: fast ? 800 : RARITY[def.rarity].hatchSeconds * 1000 };
    this.data.hatchery.push(e);
    if (!this.data.discoveredEggs.includes(eggId)) this.data.discoveredEggs.push(eggId);
    this.autoStart();
    this.commit(true);
    return e;
  }

  freeSlot(): number {
    for (let s = 0; s < INCUBATOR_SLOTS; s++) if (!this.data.hatchery.some((h) => h.slot === s)) return s;
    return -1;
  }

  startIncubation(eggUid: string): TxResult {
    const e = this.data.hatchery.find((h) => h.uid === eggUid);
    if (!e) return { ok: false, reason: 'Egg not found' };
    if (e.slot !== null) return { ok: false, reason: 'Already incubating' };
    const s = this.freeSlot();
    if (s < 0) return { ok: false, reason: 'All incubators busy' };
    e.slot = s;
    e.startedAt = Date.now();
    this.commit(true);
    return { ok: true };
  }

  /** Put waiting eggs into free incubators automatically. */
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

  /**
   * Complete a hatch exactly once: remove the egg and add the monster in one
   * saved transaction. Re-calling with the same uid (or after a refresh) is a no-op.
   */
  hatch(eggUid: string): OwnedMonster | TxResult {
    if (this.data.hatchedUids.includes(eggUid)) return { ok: false, reason: 'Already hatched' };
    const e = this.data.hatchery.find((h) => h.uid === eggUid);
    if (!e || this.progress(e) < 1) return { ok: false, reason: 'Not ready' };
    if (this.data.monsters.length >= this.capacity) return { ok: false, reason: 'Collection full — sell a monster first' };
    const m: OwnedMonster = { uid: uid('mon'), monsterId: e.monsterId, level: 1, obtainedAt: Date.now() };
    this.data.hatchery = this.data.hatchery.filter((h) => h.uid !== eggUid);
    this.data.hatchedUids.push(eggUid);
    if (this.data.hatchedUids.length > 200) this.data.hatchedUids.splice(0, this.data.hatchedUids.length - 200);
    this.data.monsters.push(m);
    if (!this.data.discoveredMonsters.includes(m.monsterId)) this.data.discoveredMonsters.push(m.monsterId);
    this.data.stats.hatched++;
    this.autoStart();
    this.commit(true);
    return m;
  }

  sortedMonsters(filter: string, sort: string): OwnedMonster[] {
    let list = [...this.data.monsters];
    if ((RARITIES as string[]).includes(filter)) list = list.filter((m) => this.defOf(m).rarity === filter);
    if (filter === 'Assigned') list = list.filter((m) => this.assignedTreadmill(m.uid) >= 0);
    if (filter === 'Unassigned') list = list.filter((m) => this.assignedTreadmill(m.uid) < 0);
    if (sort === 'income') list.sort((a, b) => this.defOf(b).incomePerSecond - this.defOf(a).incomePerSecond);
    else if (sort === 'sell') list.sort((a, b) => this.defOf(b).sellValue - this.defOf(a).sellValue);
    else list.sort((a, b) => b.obtainedAt - a.obtainedAt);
    return list;
  }
}

export function fmt(n: number): string {
  if (!isFinite(n)) return '0';
  if (n < 1000) return n < 10 && n % 1 ? n.toFixed(1) : Math.floor(n).toString();
  const units = ['K', 'M', 'B', 'T'];
  let u = -1;
  while (n >= 1000 && u < units.length - 1) { n /= 1000; u++; }
  return `${n < 10 ? n.toFixed(2) : n < 100 ? n.toFixed(1) : Math.floor(n)}${units[u]}`;
}
