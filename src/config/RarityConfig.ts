/**
 * Balance tables per rarity (Phase 3): chase speeds, cash and incubation per the
 * Phase 3 brief. Every successful dinosaur attack is fatal (damage is unused).
 */
export type Rarity = 'Common' | 'Uncommon' | 'Rare' | 'Epic' | 'Legendary' | 'Mythical' | 'Secret';

export const RARITIES: Rarity[] = ['Common', 'Uncommon', 'Rare', 'Epic', 'Legendary', 'Mythical', 'Secret'];

export interface RarityStats {
  color: string;
  detection: number; // metres
  chaseSpeed: number; // peak chase speed (m/s)
  chaseDuration: number; // seconds before giving up
  damage: number;
  income: number; // coins per second (base)
  sell: number;
  hatchSeconds: number;
  respawnSeconds: number;
  /** Seconds of full-speed burst before the monster has to catch its breath. */
  burst: number;
}

export const RARITY: Record<Rarity, RarityStats> = {
  Common: { color: '#9ad06a', detection: 6, chaseSpeed: 4.8, chaseDuration: 10, damage: 100, income: 2, sell: 75, hatchSeconds: 10, respawnSeconds: 25, burst: 99 },
  Uncommon: { color: '#4ab0f0', detection: 8, chaseSpeed: 5.7, chaseDuration: 15, damage: 100, income: 5, sell: 250, hatchSeconds: 30, respawnSeconds: 35, burst: 99 },
  Rare: { color: '#5a7cff', detection: 11, chaseSpeed: 6.9, chaseDuration: 20, damage: 100, income: 15, sell: 1000, hatchSeconds: 60, respawnSeconds: 50, burst: 8 },
  Epic: { color: '#c06af0', detection: 14, chaseSpeed: 8.4, chaseDuration: 25, damage: 100, income: 40, sell: 5000, hatchSeconds: 180, respawnSeconds: 70, burst: 6 },
  Legendary: { color: '#f2b62a', detection: 18, chaseSpeed: 10.2, chaseDuration: 35, damage: 100, income: 100, sell: 25000, hatchSeconds: 300, respawnSeconds: 100, burst: 5 },
  Mythical: { color: '#ff5ac8', detection: 22, chaseSpeed: 12, chaseDuration: 45, damage: 100, income: 300, sell: 100000, hatchSeconds: 600, respawnSeconds: 140, burst: 4.5 },
  Secret: { color: '#ffffff', detection: 28, chaseSpeed: 15, chaseDuration: 60, damage: 100, income: 1000, sell: 500000, hatchSeconds: 900, respawnSeconds: 200, burst: 4 },
};

/**
 * Escape fairness: fast monsters sprint in bursts and then pant at this
 * fraction of their chase speed, giving the player a window to gain ground.
 */
export const BURST_RECOVERY = { seconds: 1.4, speedFactor: 0.7 };

export function rarityRank(r: Rarity): number {
  return RARITIES.indexOf(r);
}
