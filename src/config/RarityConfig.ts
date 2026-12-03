/**
 * Balance tables per rarity. Values follow the Phase 2 brief and are tuned to
 * the actual Phase 1 player speeds (run 6, sprint 8, carry 5 / carry-sprint 6.5).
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
  Common: { color: '#9ad06a', detection: 6, chaseSpeed: 4.2, chaseDuration: 10, damage: 10, income: 2, sell: 50, hatchSeconds: 3, respawnSeconds: 25, burst: 99 },
  Uncommon: { color: '#4ab0f0', detection: 8, chaseSpeed: 4.8, chaseDuration: 15, damage: 15, income: 5, sell: 150, hatchSeconds: 5, respawnSeconds: 35, burst: 99 },
  Rare: { color: '#5a7cff', detection: 11, chaseSpeed: 5.5, chaseDuration: 20, damage: 20, income: 15, sell: 500, hatchSeconds: 10, respawnSeconds: 50, burst: 6 },
  Epic: { color: '#c06af0', detection: 14, chaseSpeed: 6.0, chaseDuration: 25, damage: 25, income: 40, sell: 1500, hatchSeconds: 20, respawnSeconds: 70, burst: 5 },
  Legendary: { color: '#f2b62a', detection: 18, chaseSpeed: 6.6, chaseDuration: 35, damage: 35, income: 100, sell: 5000, hatchSeconds: 30, respawnSeconds: 100, burst: 4 },
  Mythical: { color: '#ff5ac8', detection: 22, chaseSpeed: 7.2, chaseDuration: 45, damage: 45, income: 300, sell: 20000, hatchSeconds: 45, respawnSeconds: 140, burst: 3.5 },
  Secret: { color: '#ffffff', detection: 28, chaseSpeed: 8.0, chaseDuration: 60, damage: 60, income: 1000, sell: 100000, hatchSeconds: 60, respawnSeconds: 200, burst: 3 },
};

/**
 * Escape fairness: fast monsters sprint in bursts and then pant at this
 * fraction of their chase speed, giving the player a window to gain ground.
 */
export const BURST_RECOVERY = { seconds: 1.6, speedFactor: 0.55 };

export function rarityRank(r: Rarity): number {
  return RARITIES.indexOf(r);
}
