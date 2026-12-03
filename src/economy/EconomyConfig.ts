/** Economy tuning (all costs in Coins). */
export const TREADMILL_SLOT_COST = [0, 0, 500, 2000, 7500, 25000, 75000, 200000];

export const TREADMILL_LEVELS = [
  { level: 1, mult: 1.0, cost: 0 },
  { level: 2, mult: 1.25, cost: 250 },
  { level: 3, mult: 1.5, cost: 750 },
  { level: 4, mult: 2.0, cost: 2000 },
  { level: 5, mult: 3.0, cost: 5000 },
  { level: 6, mult: 4.0, cost: 15000 },
  { level: 7, mult: 6.0, cost: 50000 },
  { level: 8, mult: 10.0, cost: 150000 },
];

export type UpgradeId = 'income' | 'speed' | 'stamina' | 'capacity';

export const UPGRADES: Record<UpgradeId, { name: string; desc: string; per: string; costs: number[] }> = {
  income: { name: 'Golden Treads', desc: 'All treadmill income', per: '+10%', costs: [1000, 5000, 20000, 75000, 250000] },
  speed: { name: 'Explorer Boots', desc: 'Run & sprint speed', per: '+6%', costs: [800, 4000, 20000] },
  stamina: { name: 'Trail Mix', desc: 'Maximum stamina', per: '+25', costs: [600, 3000, 15000] },
  capacity: { name: 'Bigger Pens', desc: 'Monster capacity', per: '+10', costs: [1500, 10000, 60000] },
};

export const BASE_CAPACITY = 30;
export const INCUBATOR_SLOTS = 3;
export const STARTING_COINS = 100;
/** Coins cannot exceed this (keeps numbers finite and display sane). */
export const MAX_COINS = 1e15;
