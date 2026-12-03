import { buildMonster, type MonsterRig } from './MonsterModel';
import type { MonsterDef } from './MonsterRegistry';
import { EVOLUTION, mutationDef, type MutationId } from '../config/Phase3Config';

/**
 * Applies a mutation colour scheme and evolution-stage details to a species
 * definition while preserving its silhouette (same family/body template).
 */
export function variantDef(def: MonsterDef, mutation: MutationId, stage: number): MonsterDef {
  const m = mutationDef(mutation);
  const f = { ...def.features };
  if (stage >= 1) { f.spikes = true; f.horns = Math.max(f.horns ?? 0, 1) as 0 | 1 | 2 | 3; }
  if (stage >= 2) { f.crest = true; f.horns = Math.min(3, (f.horns ?? 0) + 1) as 0 | 1 | 2 | 3; f.glow = true; }
  if (m.glow) f.glow = true;
  const palette = m.id === 'normal'
    ? { ...def.palette, accent: stage >= 2 ? 0xf2c230 : stage >= 1 ? 0xe8e8f0 : def.palette.accent }
    : { body: m.body!, belly: m.belly!, accent: m.accent!, eye: m.glow ? m.accent! : def.palette.eye };
  return { ...def, palette, pattern: m.pattern ?? def.pattern, features: f };
}

export function buildOwnedMonster(def: MonsterDef, mutation: MutationId, stage: number, baby: boolean): MonsterRig {
  const rig = buildMonster(variantDef(def, mutation, stage), baby);
  const k = EVOLUTION[stage]?.scale ?? 1;
  rig.root.scale.multiplyScalar(k);
  rig.scale *= k;
  rig.height *= k;
  rig.length *= k;
  rig.radius *= k;
  return rig;
}
