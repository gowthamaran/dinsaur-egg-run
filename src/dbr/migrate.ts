import { ECON, TRAIN } from './config';
import type { DbrState } from './DbrSim';

/**
 * One-time migration from the legacy egg game (rad:save_v3). The legacy key is never modified or deleted,
 * so it doubles as the rollback backup. Rules (documented in docs/PHASE5.md):
 *  - cash carries over 1:1 (at least the new starter cash)
 *  - speed XP is kept but capped at speed level 30 so legacy grinding cannot trivialise rescue deadlines
 *  - old dinosaurs/eggs are archived in `legacy`, never converted into children
 *  - compensation: $10 per previously owned dinosaur, capped at $500, paid once
 */
export interface LegacyResult { cash: number; xp: number; legacy: { archivedAt: number; monsters: number; eggs: number; compensation: number; originalCash: number; originalXp: number; unmapped: string[] } }
export const XP_CAP = TRAIN.levelDiv * 29 * 29;
export const COMP_PER_DINO = 10;
export const COMP_MAX = 500;

export function migrateLegacy(raw: string | null, now = 0): LegacyResult | null {
  if (!raw) return null;
  let d: Record<string, unknown>;
  try { d = JSON.parse(raw); } catch { return null; }
  if (!d || typeof d !== 'object') return null;
  const num = (x: unknown) => (typeof x === 'number' && isFinite(x) && x >= 0 ? x : 0);
  const monsters = Array.isArray(d.monsters) ? d.monsters.length : 0;
  const eggs = Array.isArray(d.hatchery) ? d.hatchery.length : 0;
  const comp = Math.min(COMP_MAX, monsters * COMP_PER_DINO);
  const unmapped = ['monsters', 'hatchery', 'enclosures', 'incubators', 'territories', 'wheel', 'skins', 'radar'].filter((k) => k in d);
  const cash = Math.min(ECON.maxCash, Math.max(ECON.startCash, Math.floor(num(d.cash)) + comp));
  return { cash, xp: Math.min(XP_CAP, num(d.speedXP)), legacy: { archivedAt: now, monsters, eggs, compensation: comp, originalCash: Math.floor(num(d.cash)), originalXp: num(d.speedXP), unmapped } };
}
export function applyLegacy(s: DbrState, r: LegacyResult): DbrState {
  s.cash = r.cash; s.xp = r.xp; s.legacy = r.legacy;
  return s;
}
