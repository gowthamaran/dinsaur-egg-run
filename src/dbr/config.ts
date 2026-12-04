/** Dino Baby Rescue: every tunable value lives here (proposed starting values from the Phase 5 brief). */
export const STEP = 1 / 30;

export type Band = 'Gentle' | 'Swift' | 'Territorial' | 'Apex' | 'Ancient';
export const BANDS: Record<Band, { deadline: number; hold: number; chase: number; reward: number }> = {
  Gentle: { deadline: 60, hold: 1, chase: 4.8, reward: 50 },
  Swift: { deadline: 120, hold: 2, chase: 6.5, reward: 100 },
  Territorial: { deadline: 240, hold: 3, chase: 8.5, reward: 250 },
  Apex: { deadline: 360, hold: 4, chase: 11, reward: 600 },
  Ancient: { deadline: 600, hold: 5, chase: 15, reward: 1500 },
};

export interface HomeTier { name: string; slots: number; arrival: number; cost: number; income: number }
export const HOMES: HomeTier[] = [
  { name: 'Cottage', slots: 3, arrival: 90, cost: 0, income: 1 },
  { name: 'Family House', slots: 6, arrival: 75, cost: 100, income: 1.5 },
  { name: 'Villa', slots: 10, arrival: 60, cost: 500, income: 2 },
  { name: 'Manor', slots: 15, arrival: 50, cost: 2000, income: 3 },
  { name: 'Estate', slots: 22, arrival: 40, cost: 8000, income: 4 },
  { name: 'Sanctuary', slots: 30, arrival: 30, cost: 25000, income: 5 },
];

/** Active-minute thresholds: baby 0-3, toddler 3-8, child 8-15, teen 15-25, adult after 25. */
export const STAGE_MINUTES = [3, 8, 15, 25];
export type Stage = 'baby' | 'toddler' | 'child' | 'teen' | 'adult';
export const STAGES: Stage[] = ['baby', 'toddler', 'child', 'teen', 'adult'];

export const ECON = {
  startCash: 25,
  businessPerSec: 2,
  happinessMin: 0.8,
  happinessMax: 1.2,
  happinessStart: 75,
  maxCash: 1e12,
};

/** Security items: delay seconds added to a raid breach, capped combined. */
export const SECURITY = {
  fence1: { cost: 50, delay: 2 },
  fence2: { cost: 250, delay: 5 },
  gate: { cost: 500, delay: 8 },
  guard: { cost: 1000, delay: 3 },
  alarm: { cost: 100, delay: 0 },
  camera: { cost: 750, delay: 0 },
  maxDelay: 15,
  checkBase: 8,
  checkAlarm: 2,
};
export type SecurityId = 'fence1' | 'fence2' | 'gate' | 'guard' | 'alarm' | 'camera';

export const RAID = {
  grace: 120,
  base: 180,
  min: 45,
  max: 180,
  eligibleGain: 0.08,
  jitter: 0.15,
  approach: 10,
  carryToBoundary: 2.5,
  maxConcurrent: 1,
};

export const TRAIN = {
  tiers: [
    { name: 'Basic', cost: 0, xp: 2 },
    { name: 'Advanced', cost: 50, xp: 8 },
    { name: 'Pro', cost: 250, xp: 20 },
    { name: 'Turbo', cost: 1000, xp: 50 },
    { name: 'Hyper', cost: 5000, xp: 120 },
  ],
  levelDiv: 25,
  baseRun: 6,
  perLevel: 0.15,
  maxRun: 18,
  sprint: 1.25,
  carry: 0.85,
  staminaMax: 100,
  staminaCap: 150,
  staminaPerMilestone: 5,
  staminaMilestoneLevels: 5,
  drain: 12,
  regen: 18,
};

export interface SpeciesDef {
  id: string; displayName: string; island: number; family: string; band: Band;
  activity: 'day' | 'night' | 'both'; walkSpeed: number; chaseSpeed: number;
  raidStrategy: string; attackProfile: string; carrySocket: string; nestId: string;
}
export const SPECIES: SpeciesDef[] = [
  { id: 'mossback', displayName: 'Mossback', island: 0, family: 'sauropod-small', band: 'Gentle', activity: 'both', walkSpeed: 2.2, chaseSpeed: BANDS.Gentle.chase, raidStrategy: 'patient-breach', attackProfile: 'tail-sweep', carrySocket: 'back-sling', nestId: 'meadow-nest-1' },
];

export const NEST_ISLAND0 = { distance: 60 }; // metres from garden boundary to nest on the slice island
