import * as THREE from 'three';
import type { MonsterDef } from './MonsterRegistry';
import { CHASE } from '../config/Phase3Config';

export type AttackKind = 'bite' | 'pounce' | 'charge' | 'tail' | 'swoop' | 'stomp' | 'hazard';
export type HitShape = 'cone' | 'circle' | 'body' | 'point';

/** Configurable attack definition (one per family move). */
export interface AttackDef {
  kind: AttackKind;
  shape: HitShape;
  /** Start the attack when the player is between minRange and range (metres). */
  minRange: number;
  range: number;
  /** Cone length / circle radius of the hitbox. */
  reach: number;
  /** Cone half-angle (radians). */
  half: number;
  prep: number;
  active: number;
  recover: number;
  cooldown: number;
  /** Forward speed during the active window, as a multiple of chase speed (0 = stand still). */
  lunge: number;
  /** Leaves a short slowing patch (frost / elemental). */
  slow?: boolean;
  anim: 'windup' | 'roar' | 'alert';
}

const A = (o: Partial<AttackDef> & Pick<AttackDef, 'kind' | 'shape'>): AttackDef => ({
  minRange: 0, range: 2, reach: 2, half: 0.6, prep: 0.6, active: 0.2, recover: 0.5, cooldown: 1.4, lunge: 0, anim: 'windup', ...o,
});

/** Family attack sets (bosses get their own). Preparation time comes from the rarity table. */
export function attacksFor(def: MonsterDef): AttackDef[] {
  const prep = CHASE[def.rarity].prep;
  const s = def.adultSize;
  switch (def.id) {
    case 61: // Titan Rex: roaring stomp + powerful charge + bite
      return [
        A({ kind: 'stomp', shape: 'circle', range: 4.2, reach: 4.6, prep: 0.95, active: 0.15, recover: 0.9, cooldown: 3.5, anim: 'roar' }),
        A({ kind: 'charge', shape: 'body', minRange: 6, range: 15, reach: 1.6, prep: 0.8, active: 0.9, recover: 1.0, cooldown: 4, lunge: 1.55 }),
        A({ kind: 'bite', shape: 'cone', range: 3.2, reach: 3.6, half: 0.7, prep: 0.6, active: 0.18, recover: 0.6, cooldown: 1.6 }),
      ];
    case 62: // Frost Colossus: ice ground attack with slowing patch + heavy stomp
      return [
        A({ kind: 'hazard', shape: 'point', minRange: 3, range: 13, reach: 3.0, prep: 1.0, active: 0.2, recover: 0.8, cooldown: 4.5, slow: true, anim: 'roar' }),
        A({ kind: 'stomp', shape: 'circle', range: 3.6, reach: 4.2, prep: 0.9, active: 0.15, recover: 0.9, cooldown: 3 }),
      ];
    case 63: // Cosmic Emperor: rapid charge + telegraphed area attack + swoop
      return [
        A({ kind: 'hazard', shape: 'point', minRange: 4, range: 14, reach: 3.6, prep: 0.85, active: 0.2, recover: 0.6, cooldown: 3.5, anim: 'roar' }),
        A({ kind: 'charge', shape: 'body', minRange: 5, range: 14, reach: 1.5, prep: 0.55, active: 0.6, recover: 0.7, cooldown: 3, lunge: 1.8 }),
        A({ kind: 'swoop', shape: 'cone', range: 4, reach: 4.2, half: 0.6, prep: 0.5, active: 0.35, recover: 0.6, cooldown: 2, lunge: 1.2 }),
      ];
  }
  switch (def.family) {
    case 'raptor': // rapid pounce, narrow range
      return [A({ kind: 'pounce', shape: 'cone', range: 2.6, reach: 1.5 + s * 0.4, half: 0.45, prep, active: 0.24, recover: 0.45, cooldown: 1.1, lunge: 1.6 })];
    case 'rex': // powerful bite, larger hitbox + straight-line charge
      return [
        A({ kind: 'bite', shape: 'cone', range: 1.6 + s * 0.9, reach: 1.7 + s * 0.9, half: 0.75, prep, active: 0.18, recover: 0.6, cooldown: 1.5 }),
        A({ kind: 'charge', shape: 'body', minRange: 6, range: 11, reach: 1.1 + s * 0.3, prep: prep + 0.2, active: 0.75, recover: 0.9, cooldown: 5, lunge: 1.45 }),
      ];
    case 'horned': // forward horn charge with clear warning; long recovery after a miss
      return [A({ kind: 'charge', shape: 'body', minRange: 0, range: 9, reach: 1.0 + s * 0.35, prep: prep + 0.15, active: 0.7, recover: 1.1, cooldown: 2.2, lunge: 1.5 })];
    case 'armored': // wide tail swing, long recovery
      return [A({ kind: 'tail', shape: 'cone', range: 2.2 + s * 0.6, reach: 2.4 + s * 0.7, half: 2.2, prep: prep + 0.1, active: 0.25, recover: 1.0, cooldown: 2 })];
    case 'winged': // low swoop, visible approach, landing recovery
      return [A({ kind: 'swoop', shape: 'cone', range: 5, reach: 1.8 + s * 0.4, half: 0.55, prep, active: 0.4, recover: 0.8, cooldown: 2, lunge: 1.35 })];
    case 'longneck': // heavy stomp, short range ground attack
      return [A({ kind: 'stomp', shape: 'circle', range: 2.2 + s * 0.7, reach: 2.4 + s * 0.8, prep: prep + 0.1, active: 0.15, recover: 0.8, cooldown: 2 })];
    case 'elemental': // telegraphed elemental hazard with a short slowing effect
      return [
        A({ kind: 'hazard', shape: 'point', minRange: 2, range: 10, reach: 2.4, prep: prep + 0.35, active: 0.2, recover: 0.6, cooldown: 3, slow: true, anim: 'roar' }),
        A({ kind: 'bite', shape: 'cone', range: 1.8 + s * 0.5, reach: 1.9 + s * 0.5, half: 0.6, prep, active: 0.18, recover: 0.5, cooldown: 1.5 }),
      ];
    case 'aquatic':
      return [A({ kind: 'pounce', shape: 'cone', range: 2.6, reach: 1.8 + s * 0.5, half: 0.55, prep, active: 0.22, recover: 0.55, cooldown: 1.3, lunge: 1.3 })];
    case 'sail':
    default:
      return [A({ kind: 'bite', shape: 'cone', range: 1.7 + s * 0.8, reach: 1.8 + s * 0.8, half: 0.7, prep, active: 0.18, recover: 0.6, cooldown: 1.5 })];
  }
}

/** Ground warning decal (sector or ring) shown during the preparation phase. */
export function makeTelegraph(a: AttackDef, bodyRadius: number): THREE.Mesh {
  let g: THREE.BufferGeometry;
  if (a.shape === 'cone') g = new THREE.CircleGeometry(a.reach, 24, -Math.PI / 2 - a.half, a.half * 2);
  else if (a.shape === 'body') g = new THREE.PlaneGeometry(bodyRadius * 2 + 0.6, 6).translate(0, -3, 0);
  else g = new THREE.RingGeometry(a.reach * 0.86, a.reach, 40);
  g.rotateX(-Math.PI / 2);
  const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: a.slow ? 0x6ad8ff : 0xff3a2a, transparent: true, opacity: 0.35, depthWrite: false, side: THREE.DoubleSide }));
  m.renderOrder = 3;
  return m;
}
