/** Phase 4 central settings (hold actions, sprint, stamina training, prices). */
import type { Rarity } from './RarityConfig';

/** Seconds the player must hold to steal an egg of each rarity (boss eggs use their rarity). */
export const HOLD_STEAL_SECONDS: Record<Rarity, number> = {
  Common: 1.0, Uncommon: 1.5, Rare: 2.0, Epic: 2.5, Legendary: 3.0, Mythical: 3.5, Secret: 4.0,
};
export const HOLD_DROP_SECONDS = 2.0;
/** Sprint button stays visible this long after its conditions end (prevents flicker). */
export const SPRINT_HIDE_DELAY = 0.25;

/** One-time 90% price reduction applied to the static price registry (never to balances). */
export const PRICE_FACTOR = 0.1;
export function reducePrice(old: number): number {
  return old > 0 ? Math.max(1, Math.round(old * PRICE_FACTOR)) : old;
}

/** Stamina training: levels derive centrally from stamina XP. */
export const STAMINA_TRAIN = {
  baseMax: 100,
  perLevel: 5,
  maxLevel: 40,
  xpDivisor: 20,
  /** Stamina XP per active second on a treadmill, by tier rate scaling. */
  xpPerRate: 1,
};
export function staminaLevel(xp: number): number {
  return Math.min(STAMINA_TRAIN.maxLevel, Math.floor(Math.sqrt(Math.max(0, xp) / STAMINA_TRAIN.xpDivisor)));
}
export function staminaXpForLevel(level: number): number {
  return STAMINA_TRAIN.xpDivisor * level * level;
}
export function maxStaminaForLevel(level: number): number {
  return STAMINA_TRAIN.baseMax + STAMINA_TRAIN.perLevel * level;
}

/** Camera preference limits. */
export const CAMERA_PREFS = { minZoom: 0.7, maxZoom: 1.6 };

/** Extra max stamina granted by stamina training (added to the base 100). */
export function STAMINA_BONUS(xp: number): number {
  return STAMINA_TRAIN.perLevel * staminaLevel(xp);
}
