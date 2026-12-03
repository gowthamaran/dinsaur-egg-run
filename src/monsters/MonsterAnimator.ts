import * as THREE from 'three';
import type { MonsterRig } from './MonsterModel';

export type MonsterAnim =
  | 'idle' | 'look' | 'move' | 'sleep' | 'eat' | 'roar' | 'alert' | 'windup' | 'bite' | 'recover' | 'happy' | 'treadmill' | 'hatch';

export interface MonsterAnimInput {
  anim: MonsterAnim;
  /** Actual horizontal speed (m/s) — gait timing is derived from it. */
  speed: number;
  /** Speed that maps to a full sprint gait (used for amplitude blending). */
  sprintSpeed: number;
  /** Seconds since current anim started. */
  t: number;
  /** Signed turning rate (rad/s) for head/tail lean. */
  turn: number;
}

const TAU = Math.PI * 2;

/**
 * Procedural, data-free animator shared by every monster family. Each frame it
 * computes target bone rotations for the requested state and damps the real
 * bones toward them, which gives smooth blending between any two states.
 */
export class MonsterAnimator {
  phase = 0;
  private time = Math.random() * 10;
  private target = new Map<string, THREE.Vector3>();
  private pivotY = 0;
  private pivotTarget = 0;
  private eyeOpen = 1;
  private lastHalf = 0;
  onStep?: (heavy: boolean) => void;

  constructor(private rig: MonsterRig) {
    for (const name of Object.keys(rig.bones)) this.target.set(name, new THREE.Vector3());
  }

  private set(name: string, x: number, y = 0, z = 0): void {
    const v = this.target.get(name);
    if (v) v.set(x, y, z);
  }
  private add(name: string, x: number, y = 0, z = 0): void {
    const v = this.target.get(name);
    if (v) { v.x += x; v.y += y; v.z += z; }
  }

  update(dt: number, inp: MonsterAnimInput): void {
    const rig = this.rig;
    this.time += dt;
    const t = this.time;
    for (const v of this.target.values()) v.set(0, 0, 0);
    this.pivotTarget = 0;
    let eyeTarget = 1;

    const leg = rig.legLength;
    // Stride grows with leg length → big monsters take slow heavy steps, small ones scurry.
    const stride = Math.max(0.5, leg * rig.scale * 2.8);
    const moving = inp.anim === 'move' || inp.anim === 'treadmill';
    if (moving) this.phase = (this.phase + (inp.speed * dt) / stride) % 1;
    const half = this.phase < 0.5 ? 0 : 1;
    if (moving && half !== this.lastHalf && inp.speed > 0.4) this.onStep?.(rig.def.anim.heavy && !rig.baby);
    this.lastHalf = half;

    const intensity = moving ? Math.min(1, inp.speed / Math.max(1, inp.sprintSpeed)) : 0;
    const p = this.phase * TAU;
    const breath = Math.sin(t * (rig.def.anim.heavy ? 1.4 : 2.2));

    // ---------------- base life: breathing, tail sway, jaw
    this.add(rig.biped ? 'hips' : 'body', breath * 0.015);
    for (let i = 1; i <= 4; i++) this.set(`tail${i}`, 0.04 * i * 0.3, Math.sin(t * 1.6 - i * 0.6) * 0.12, 0);
    this.set('jaw', 0.04 + breath * 0.02);
    this.set('wingL', 0, 0.9, 0.15); this.set('wingR', 0, -0.9, -0.15); // folded
    this.set('wingTipL', 0, 1.6, 0); this.set('wingTipR', 0, -1.6, 0);

    // ---------------- locomotion
    if (moving) this.gait(p, intensity, inp.turn);

    switch (inp.anim) {
      case 'look': {
        const y = Math.sin(inp.t * 1.4) * 0.7;
        this.add('neck', 0, y * 0.4); this.add('head', -0.1, y * 0.6);
        break;
      }
      case 'sleep': {
        eyeTarget = 0.12;
        this.pivotTarget = -leg * 0.55;
        this.legsFolded();
        this.add('neck', 0.55, 0.3); this.add('head', 0.35, 0.2); this.add('neck2', 0.6);
        for (let i = 1; i <= 4; i++) this.add(`tail${i}`, 0.12, 0.35, 0);
        this.set('jaw', 0.02);
        this.add(rig.biped ? 'hips' : 'body', breath * 0.03);
        break;
      }
      case 'eat': {
        const peck = Math.max(0, Math.sin(inp.t * 4));
        this.add('neck', 0.7 + peck * 0.25); this.add('neck2', 0.5); this.add('head', 0.35);
        this.set('jaw', 0.15 + Math.max(0, Math.sin(inp.t * 8)) * 0.35);
        if (rig.biped) { this.add('hips', 0.25); this.add('thighL', -0.25); this.add('thighR', -0.25); this.add('shinL', 0.25); this.add('shinR', 0.25); }
        break;
      }
      case 'alert': {
        eyeTarget = 1.25;
        const hop = inp.t < 0.35 ? Math.sin((inp.t / 0.35) * Math.PI) : 0;
        this.pivotTarget = hop * 0.12;
        this.add('neck', -0.35); this.add('head', -0.2, Math.sin(inp.t * 6) * 0.15);
        for (let i = 1; i <= 4; i++) this.add(`tail${i}`, -0.12, 0, 0);
        break;
      }
      case 'roar': {
        eyeTarget = 1.2;
        const k = Math.min(1, inp.t / 0.25);
        const shake = Math.sin(t * 40) * 0.05 * k;
        if (rig.biped) { this.add('hips', -0.25 * k); this.add('thighL', 0.2 * k); this.add('thighR', 0.2 * k); }
        this.add('neck', -0.55 * k); this.add('head', -0.35 * k, shake); this.add('neck2', -0.3 * k);
        this.set('jaw', 0.85 * k);
        this.set('wingL', 0, 0, 0.6 * k + Math.sin(t * 10) * 0.25); this.set('wingR', 0, 0, -0.6 * k - Math.sin(t * 10) * 0.25);
        this.set('wingTipL', 0, 0, 0); this.set('wingTipR', 0, 0, 0);
        for (let i = 1; i <= 4; i++) this.add(`tail${i}`, -0.15 * k, Math.sin(t * 12 - i) * 0.1, 0);
        break;
      }
      case 'windup': {
        // Telegraphed attack preparation: crouch back, head reared, jaw open.
        eyeTarget = 1.2;
        const k = Math.min(1, inp.t / 0.3);
        this.pivotTarget = -leg * 0.12 * k;
        this.add(rig.biped ? 'hips' : 'body', -0.18 * k);
        this.add('neck', -0.45 * k); this.add('head', -0.25 * k);
        this.set('jaw', 0.6 * k);
        this.legsBraced(k);
        break;
      }
      case 'bite': {
        const k = Math.sin(Math.min(1, inp.t / 0.25) * Math.PI);
        this.add(rig.biped ? 'hips' : 'body', 0.3 * k);
        this.add('neck', 0.45 * k); this.add('head', 0.25 * k);
        this.set('jaw', inp.t < 0.12 ? 0.7 : 0.02);
        break;
      }
      case 'recover': {
        this.add('head', 0.15, Math.sin(inp.t * 18) * 0.35 * Math.max(0, 1 - inp.t));
        this.add('neck', 0.2);
        break;
      }
      case 'happy':
      case 'hatch': {
        eyeTarget = 1.15;
        const hop = Math.abs(Math.sin(inp.t * 7));
        this.pivotTarget = hop * 0.35;
        this.legsFolded(0.4 * (1 - hop));
        this.add('head', -0.25, Math.sin(inp.t * 5) * 0.2);
        this.set('jaw', 0.35);
        for (let i = 1; i <= 4; i++) this.add(`tail${i}`, -0.1, Math.sin(t * 14 - i) * 0.35, 0);
        this.set('wingL', 0, 0.2, 0.4 + Math.sin(t * 16) * 0.4); this.set('wingR', 0, -0.2, -0.4 - Math.sin(t * 16) * 0.4);
        break;
      }
      case 'idle':
      default: {
        this.add('head', 0, Math.sin(t * 0.5) * 0.12);
        break;
      }
    }

    // ---------------- apply with damping (blending)
    const k = 1 - Math.exp(-14 * dt);
    for (const [name, v] of this.target) {
      const b = rig.bones[name];
      const r = rig.rest[name];
      b.rotation.x += (r.x + v.x - b.rotation.x) * k;
      b.rotation.y += (r.y + v.y - b.rotation.y) * k;
      b.rotation.z += (r.z + v.z - b.rotation.z) * k;
    }
    this.pivotY += (this.pivotTarget - this.pivotY) * (1 - Math.exp(-10 * dt));
    rig.pivot.position.y = this.pivotY;
    this.eyeOpen += (eyeTarget - this.eyeOpen) * (1 - Math.exp(-12 * dt));
    // Natural blinking
    const blink = (t % 4.3) < 0.12 && inp.anim !== 'sleep' ? 0.15 : 1;
    const eyes = rig.bones.eyes;
    if (eyes) eyes.scale.set(1, Math.max(0.1, this.eyeOpen * blink), 1);
  }

  private gait(p: number, intensity: number, turn: number): void {
    const rig = this.rig;
    const heavy = rig.def.anim.heavy && !rig.baby;
    const amp = 0.35 + intensity * 0.45; // walk → sprint: larger swing
    const knee = 0.3 + intensity * 0.7;
    const bob = (heavy ? 0.06 : 0.035) * (0.6 + intensity);
    this.pivotTarget += -Math.abs(Math.sin(p)) * bob * rig.legLength;
    if (rig.biped) {
      for (const [s, off] of [['L', 0], ['R', Math.PI]] as const) {
        const sa = Math.sin(p + off), ca = Math.cos(p + off);
        const th = -amp * sa;
        const kn = knee * Math.max(0, ca) + 0.12;
        this.add(`thigh${s}`, th);
        this.add(`shin${s}`, kn);
        this.add(`foot${s}`, -(th + kn) * 0.8);
        this.add(`arm${s}`, sa * 0.3);
      }
      this.add('hips', 0.06 + intensity * 0.12, Math.sin(p) * 0.06);
      this.add('neck', -0.08 - intensity * 0.1);
      this.add('head', Math.sin(p * 2) * 0.05 * (1 + intensity));
      this.set('wingL', 0, 0.6 - intensity * 0.6, 0.2 + Math.sin(p * 2) * 0.5 * intensity);
      this.set('wingR', 0, -0.6 + intensity * 0.6, -0.2 - Math.sin(p * 2) * 0.5 * intensity);
    } else {
      for (const [s, off] of [['FL', 0], ['BR', 0], ['FR', Math.PI], ['BL', Math.PI]] as const) {
        const sa = Math.sin(p + off), ca = Math.cos(p + off);
        this.add(`leg${s}`, -amp * 0.85 * sa);
        this.add(`low${s}`, (s.startsWith('F') ? -1 : 1) * knee * 0.7 * Math.max(0, ca));
      }
      this.add('body', Math.sin(p * 2) * 0.03 * (1 + intensity), Math.sin(p) * 0.05);
      this.add('neck', Math.sin(p * 2) * 0.05);
      // Aquatic families undulate their whole spine.
      this.add('body2', 0, Math.sin(p) * 0.25);
    }
    for (let i = 1; i <= 4; i++) this.add(`tail${i}`, -0.05 * intensity, Math.sin(p - i * 0.8) * (0.12 + intensity * 0.12) - turn * 0.08, 0);
    this.add('head', 0, turn * 0.12);
  }

  private legsFolded(k = 1): void {
    if (this.rig.biped) {
      for (const s of ['L', 'R']) { this.add(`thigh${s}`, -1.0 * k); this.add(`shin${s}`, 1.9 * k); this.add(`foot${s}`, -0.9 * k); }
    } else {
      for (const s of ['FL', 'FR']) { this.add(`leg${s}`, -1.1 * k); this.add(`low${s}`, 1.9 * k); }
      for (const s of ['BL', 'BR']) { this.add(`leg${s}`, 1.1 * k); this.add(`low${s}`, -1.9 * k); }
    }
  }

  private legsBraced(k: number): void {
    if (this.rig.biped) {
      this.add('thighL', -0.35 * k); this.add('shinL', 0.6 * k);
      this.add('thighR', 0.25 * k); this.add('shinR', 0.35 * k);
    } else {
      for (const s of ['FL', 'FR']) this.add(`leg${s}`, -0.3 * k);
      for (const s of ['BL', 'BR']) this.add(`leg${s}`, 0.25 * k);
    }
  }
}
