import type { SaveData } from '../economy/SaveManager';
import type { Economy } from '../economy/Economy';
import type { PowerUpId } from '../config/Phase3Config';

/** Values every achievement / quest condition can read (computed on events only). */
export interface ProgressCtx {
  deposited: number; depositedCommon: number; hatched: number; legendaryHatched: number; secretHatched: number;
  mutatedHatched: number; evolutions: number; supremeOwned: number; rides: number; bossEggs: number;
  trainSeconds: number; speedLevel: number; totalEarned: number; cash: number; passiveEarned: number;
  enclosuresFilled: number; territories: number; spins: number;
}
export type StatKey = keyof ProgressCtx;

export type Reward = { cash?: number; xp?: number; power?: PowerUpId };

export interface AchievementDef { id: string; group: string; name: string; desc: string; key: StatKey; target: number; reward: Reward }
export const ACHIEVEMENTS: AchievementDef[] = [
  { id: 'first_robbery', group: 'Egg collection', name: 'First Robbery', desc: 'Steal and deposit one egg', key: 'deposited', target: 1, reward: { cash: 50 } },
  { id: 'thief10', group: 'Egg collection', name: 'Experienced Thief', desc: 'Deposit ten eggs', key: 'deposited', target: 10, reward: { cash: 500 } },
  { id: 'thief50', group: 'Egg collection', name: 'Master Thief', desc: 'Deposit fifty eggs', key: 'deposited', target: 50, reward: { cash: 5000 } },
  { id: 'legendary', group: 'Egg collection', name: 'Legendary Collector', desc: 'Hatch a legendary dinosaur', key: 'legendaryHatched', target: 1, reward: { cash: 10000 } },
  { id: 'secret', group: 'Egg collection', name: 'Secret Discovery', desc: 'Hatch a secret dinosaur', key: 'secretHatched', target: 1, reward: { cash: 250000 } },
  { id: 'workout', group: 'Speed training', name: 'First Workout', desc: 'Train for 30 seconds', key: 'trainSeconds', target: 30, reward: { xp: 25 } },
  { id: 'speed10', group: 'Speed training', name: 'Speed Beginner', desc: 'Reach Speed Level 10', key: 'speedLevel', target: 10, reward: { cash: 1000 } },
  { id: 'speed25', group: 'Speed training', name: 'Fast Runner', desc: 'Reach Speed Level 25', key: 'speedLevel', target: 25, reward: { cash: 10000 } },
  { id: 'speed50', group: 'Speed training', name: 'Speed Master', desc: 'Reach Speed Level 50', key: 'speedLevel', target: 50, reward: { cash: 100000 } },
  { id: 'speed100', group: 'Speed training', name: 'Ultimate Runner', desc: 'Reach Speed Level 100', key: 'speedLevel', target: 100, reward: { cash: 1000000 } },
  { id: 'earn100', group: 'Economy', name: 'First Earnings', desc: 'Earn $100', key: 'totalEarned', target: 100, reward: { xp: 25 } },
  { id: 'earn10k', group: 'Economy', name: 'Dinosaur Entrepreneur', desc: 'Earn $10,000', key: 'totalEarned', target: 10000, reward: { xp: 500 } },
  { id: 'million', group: 'Economy', name: 'Millionaire', desc: 'Hold $1,000,000', key: 'cash', target: 1000000, reward: { xp: 10000 } },
  { id: 'tycoon', group: 'Economy', name: 'Dinosaur Tycoon', desc: 'Fill ten dinosaur enclosures', key: 'enclosuresFilled', target: 10, reward: { cash: 25000 } },
  { id: 'mutation', group: 'Collection', name: 'Mutation Hunter', desc: 'Hatch a mutated dinosaur', key: 'mutatedHatched', target: 1, reward: { cash: 1000 } },
  { id: 'evolution', group: 'Collection', name: 'Evolution Master', desc: 'Complete your first evolution', key: 'evolutions', target: 1, reward: { cash: 2500 } },
  { id: 'supreme', group: 'Collection', name: 'Supreme Collector', desc: 'Own a Supreme dinosaur', key: 'supremeOwned', target: 1, reward: { cash: 50000 } },
  { id: 'rider', group: 'Collection', name: 'Dinosaur Rider', desc: 'Ride a dinosaur', key: 'rides', target: 1, reward: { cash: 500 } },
  { id: 'boss', group: 'Collection', name: 'Boss Hunter', desc: 'Escape with a boss egg', key: 'bossEggs', target: 1, reward: { cash: 25000 } },
];

export interface QuestDef { id: string; cat: string; text: string; key: StatKey; target: number; abs?: boolean; reward: Reward }
/** Quests unlock in this order; at most three are shown at once. */
export const QUESTS: QuestDef[] = [
  { id: 'q_train60', cat: 'Speed training', text: 'Train for 60 seconds', key: 'trainSeconds', target: 60, reward: { xp: 50 } },
  { id: 'q_dep3', cat: 'Egg stealing', text: 'Deposit three common eggs', key: 'depositedCommon', target: 3, reward: { cash: 300 } },
  { id: 'q_passive500', cat: 'Cash earning', text: 'Generate $500 through passive income', key: 'passiveEarned', target: 500, reward: { power: 'cash' } },
  { id: 'q_jungle', cat: 'Exploration', text: 'Unlock the Ancient Jungle', key: 'territories', target: 2, abs: true, reward: { cash: 250 } },
  { id: 'q_hatch5', cat: 'Collection', text: 'Hatch five dinosaurs', key: 'hatched', target: 5, reward: { cash: 750 } },
  { id: 'q_level10', cat: 'Speed training', text: 'Reach Speed Level 10', key: 'speedLevel', target: 10, abs: true, reward: { power: 'speed' } },
  { id: 'q_park5', cat: 'Collection', text: 'Fill five enclosures', key: 'enclosuresFilled', target: 5, abs: true, reward: { cash: 1500 } },
  { id: 'q_canyon', cat: 'Exploration', text: 'Unlock Rocky Canyon', key: 'territories', target: 3, abs: true, reward: { cash: 1000 } },
  { id: 'q_dep10', cat: 'Egg stealing', text: 'Deposit ten more eggs', key: 'deposited', target: 10, reward: { cash: 2500 } },
  { id: 'q_evolve', cat: 'Evolution', text: 'Complete one dinosaur evolution', key: 'evolutions', target: 1, reward: { cash: 5000 } },
  { id: 'q_earn25k', cat: 'Cash earning', text: 'Earn $25,000 in total', key: 'totalEarned', target: 25000, abs: true, reward: { xp: 2000 } },
  { id: 'q_frozen', cat: 'Exploration', text: 'Unlock the Frozen Mountains', key: 'territories', target: 4, abs: true, reward: { cash: 5000 } },
  { id: 'q_level25', cat: 'Speed training', text: 'Reach Speed Level 25', key: 'speedLevel', target: 25, abs: true, reward: { power: 'shield' } },
  { id: 'q_boss', cat: 'Boss encounter', text: 'Escape with a boss egg', key: 'bossEggs', target: 1, reward: { cash: 50000 } },
  { id: 'q_volcano', cat: 'Exploration', text: 'Unlock the Volcano Kingdom', key: 'territories', target: 5, abs: true, reward: { cash: 25000 } },
  { id: 'q_level50', cat: 'Speed training', text: 'Reach Speed Level 50', key: 'speedLevel', target: 50, abs: true, reward: { cash: 100000 } },
];

export interface TutorialStep { text: string; target: 'treadmill' | 'nest' | 'deposit' | 'hatchery' | 'park' | 'shop' | 'wheel' | null }
export const TUTORIAL: TutorialStep[] = [
  { text: 'Step onto the Basic treadmill (E) and train for 10 seconds', target: 'treadmill' },
  { text: 'Sneak to the nest outside the gate and steal the egg', target: 'nest' },
  { text: 'Run back to the base and deposit the egg', target: 'deposit' },
  { text: 'Train while your egg incubates', target: 'treadmill' },
  { text: 'Hatch your egg at the Hatchery', target: 'hatchery' },
  { text: 'Put your dinosaur in an enclosure', target: 'park' },
  { text: 'Watch your park earn $10', target: 'park' },
  { text: 'Visit the Shop for your next treadmill', target: 'shop' },
  { text: 'Spin the Lucky Wheel — your first spin is free!', target: 'wheel' },
];

/**
 * Event-driven achievements, quests and the tutorial chain. Conditions are
 * evaluated only when gameplay events fire (never by scanning every frame).
 */
export class Progression {
  onAchievement?: (a: AchievementDef) => void;
  onQuestDone?: (q: QuestDef) => void;
  onTutorialStep?: (step: number) => void;
  private notifiedQuests = new Set<string>();
  private tutorialBase = 0;

  constructor(private data: SaveData, private eco: Economy) {}

  ctx(): ProgressCtx {
    const d = this.data, s = d.stats;
    return {
      deposited: s.deposited, depositedCommon: s.depositedCommon, hatched: s.hatched, legendaryHatched: s.legendaryHatched,
      secretHatched: s.secretHatched, mutatedHatched: s.mutatedHatched, evolutions: s.evolutions,
      supremeOwned: d.monsters.filter((m) => m.stage === 2).length, rides: s.rides, bossEggs: s.bossEggs,
      trainSeconds: d.trainSeconds, speedLevel: this.eco.speedLevel, totalEarned: d.totalEarned, cash: d.cash,
      passiveEarned: d.passiveEarned, enclosuresFilled: d.enclosures.filter((e) => e.uid).length,
      territories: d.territories.filter(Boolean).length, spins: s.spins,
    };
  }

  // ------------------------------------------------------------ quests
  activeQuests(): QuestDef[] {
    if (this.data.tutorialStep < TUTORIAL.length) return [];
    const out: QuestDef[] = [];
    for (const q of QUESTS) {
      if (this.data.quests.claimed.includes(q.id)) continue;
      if (!q.abs && this.data.quests.baseline[q.id] === undefined) {
        this.data.quests.baseline[q.id] = this.ctx()[q.key];
      }
      out.push(q);
      if (out.length >= 3) break;
    }
    return out;
  }
  questProgress(q: QuestDef, c = this.ctx()): number {
    const v = c[q.key] - (q.abs ? 0 : this.data.quests.baseline[q.id] ?? c[q.key]);
    return Math.max(0, Math.min(1, v / q.target));
  }
  claimQuest(id: string): Reward | null {
    const q = QUESTS.find((x) => x.id === id);
    if (!q || this.data.quests.claimed.includes(id)) return null;
    if (this.questProgress(q) < 1) return null;
    this.data.quests.claimed.push(id);
    this.applyReward(q.reward);
    this.eco.commit(true);
    return q.reward;
  }

  // ------------------------------------------------------------ rewards
  /** Cash and XP are applied here; power-ups are returned to the caller to activate. */
  private applyReward(r: Reward): void {
    if (r.cash) this.eco.addCash(r.cash);
    if (r.xp) this.eco.addSpeedXP(r.xp);
  }

  /** Call after any gameplay event that may advance progress. */
  event(): void {
    const c = this.ctx();
    for (const a of ACHIEVEMENTS) {
      if (this.data.achievements.includes(a.id)) continue;
      if (c[a.key] >= a.target) {
        this.data.achievements.push(a.id);
        this.applyReward(a.reward);
        this.onAchievement?.(a);
        this.eco.commit(true);
      }
    }
    for (const q of this.activeQuests()) {
      if (!this.notifiedQuests.has(q.id) && this.questProgress(q, c) >= 1) { this.notifiedQuests.add(q.id); this.onQuestDone?.(q); }
    }
  }

  // ------------------------------------------------------------ tutorial
  get step(): number { return this.data.tutorialStep; }
  get tutorialDone(): boolean { return this.data.tutorialStep >= TUTORIAL.length; }
  /** Advance the tutorial if `step` is the current one. */
  advance(step: number): void {
    if (this.data.tutorialStep !== step) return;
    this.data.tutorialStep = step + 1;
    this.tutorialBase = this.data.passiveEarned;
    if (this.data.tutorialStep === TUTORIAL.length - 1 && !this.data.wheel.introGiven) {
      // Introductory free spin.
      this.data.wheel.introGiven = true;
      this.data.wheel.available = Math.max(1, this.data.wheel.available);
    }
    this.eco.commit(true);
    this.onTutorialStep?.(this.data.tutorialStep);
  }
  /** Periodic (cheap) checks for tutorial steps driven by accumulating values. */
  checkTutorial(): void {
    const s = this.data.tutorialStep;
    if (s === 0 && this.data.trainSeconds >= 10) this.advance(0);
    if (s === 3 && this.data.hatchery.some((h) => h.notified)) this.advance(3);
    if (s === 5 && this.data.enclosures.some((e) => e.uid)) this.advance(5);
    if (s === 6 && this.data.passiveEarned - this.tutorialBase >= 10) this.advance(6);
    // Skip ahead if the player already did something out of order.
    if (s === 3 && this.data.monsters.length) this.advance(3);
    if (s === 4 && this.data.monsters.length) this.advance(4);
  }
}
