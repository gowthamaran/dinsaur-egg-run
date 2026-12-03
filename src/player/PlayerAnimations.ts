import { BONE_NAMES, RIG, P, type BoneName, type PlayerModel } from './PlayerModel';

/**
 * Procedural keyframe-free animation system.
 * Each clip samples a Pose (local bone rotations + pelvis offset). The Animator
 * cross-fades between clips with configurable blend times and applies an
 * upper-body carry layer on top. Animations only touch bone-local transforms:
 * the physics body / world position is never modified here.
 */
const NB = BONE_NAMES.length;
const OFF = NB * 3; // pelvis offset x,y,z
const FIX = OFF + 3; // ground-fix weight
export const POSE_SIZE = FIX + 1;
export type Pose = Float32Array;

const IDX = {} as Record<BoneName, number>;
BONE_NAMES.forEach((b, i) => (IDX[b] = i * 3));

export function newPose(): Pose {
  const p = new Float32Array(POSE_SIZE);
  p[FIX] = 1;
  return p;
}
function rot(p: Pose, b: BoneName, x: number, y = 0, z = 0): void {
  const i = IDX[b];
  p[i] = x; p[i + 1] = y; p[i + 2] = z;
}
function addRot(p: Pose, b: BoneName, x: number, y = 0, z = 0): void {
  const i = IDX[b];
  p[i] += x; p[i + 1] += y; p[i + 2] += z;
}
function offset(p: Pose, x: number, y: number, z: number): void {
  p[OFF] = x; p[OFF + 1] = y; p[OFF + 2] = z;
}

export interface AnimContext {
  time: number; // global seconds
  phase: number; // locomotion cycle 0..1
  speed: number; // horizontal speed
  turnRate: number; // rad/s facing change
  verticalVel: number;
}

export interface Clip {
  name: string;
  /** For one-shot clips: length in seconds. Looping clips ignore it. */
  duration?: number;
  loop: boolean;
  sample(p: Pose, t: number, ctx: AnimContext): void;
}

const TAU = Math.PI * 2;
const SCRATCH = newPose();
const smooth = (x: number) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));
const seg = (t: number, a: number, b: number) => smooth((t - a) / (b - a));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

// ---------------------------------------------------------------- base poses
function neutral(p: Pose): void {
  p.fill(0);
  p[FIX] = 1;
  rot(p, 'upperArmL', 0, 0, 0.1);
  rot(p, 'upperArmR', 0, 0, -0.1);
  rot(p, 'forearmL', -0.12);
  rot(p, 'forearmR', -0.12);
}

interface GaitParams {
  thigh: number; knee0: number; knee: number; arm: number; elbow: number; lean: number; twist: number; footRoll: number; armOut: number; headBob: number;
}
function gait(p: Pose, ph: number, g: GaitParams, t: number): void {
  neutral(p);
  const a = ph * TAU;
  for (const [s, off] of [['L', 0], ['R', Math.PI]] as const) {
    const sa = Math.sin(a + off), ca = Math.cos(a + off);
    const thigh = -g.thigh * sa;
    const knee = g.knee0 + g.knee * Math.max(0, ca) ** 1.4 + g.knee * 0.25 * Math.max(0, -sa);
    rot(p, `thigh${s}`, thigh);
    rot(p, `lowerLeg${s}`, knee);
    rot(p, `foot${s}`, -(thigh + knee) * 0.55 + g.footRoll * Math.max(0, -ca) * 0.6);
    const arm = g.arm * sa;
    const sign = s === 'L' ? 1 : -1;
    rot(p, `upperArm${s}`, arm, 0, sign * g.armOut);
    rot(p, `forearm${s}`, -g.elbow - g.elbow * 0.6 * Math.max(0, -sa));
    rot(p, `hand${s}`, 0.1);
  }
  const s2 = Math.sin(a);
  rot(p, 'pelvis', 0, -g.twist * s2 * 0.6, 0);
  rot(p, 'torso', g.lean, g.twist * s2, 0);
  rot(p, 'head', -g.lean * 0.6 + Math.sin(a * 2) * g.headBob, -g.twist * s2 * 0.5, 0);
  rot(p, 'backpack', Math.sin(a * 2) * 0.04);
  rot(p, 'cape', 0.25 + g.lean * 1.4 + Math.sin(a * 2 + t) * 0.06);
}

// ---------------------------------------------------------------- clips
const WALK: GaitParams = { thigh: 0.52, knee0: 0.08, knee: 0.85, arm: 0.48, elbow: 0.2, lean: 0.06, twist: 0.08, footRoll: 0.3, armOut: 0.1, headBob: 0.02 };
const RUN: GaitParams = { thigh: 0.78, knee0: 0.2, knee: 1.35, arm: 0.8, elbow: 0.75, lean: 0.18, twist: 0.14, footRoll: 0.4, armOut: 0.14, headBob: 0.03 };
const SPRINT: GaitParams = { thigh: 0.98, knee0: 0.25, knee: 1.7, arm: 1.05, elbow: 1.05, lean: 0.32, twist: 0.18, footRoll: 0.5, armOut: 0.16, headBob: 0.04 };

export const CLIPS: Record<string, Clip> = {};
function def(c: Clip): void { CLIPS[c.name] = c; }

def({
  name: 'idle', loop: true,
  sample(p, _t, ctx) {
    neutral(p);
    const b = Math.sin(ctx.time * 1.9);
    rot(p, 'torso', 0.02 + b * 0.025);
    rot(p, 'head', -0.02 - b * 0.02, Math.sin(ctx.time * 0.5) * 0.05);
    rot(p, 'upperArmL', -b * 0.03, 0, 0.1 + b * 0.025);
    rot(p, 'upperArmR', -b * 0.03, 0, -0.1 - b * 0.025);
    rot(p, 'thighL', 0, 0, 0.03); rot(p, 'thighR', 0, 0, -0.03);
    rot(p, 'lowerLegL', 0.05); rot(p, 'lowerLegR', 0.05);
    rot(p, 'footL', -0.05); rot(p, 'footR', -0.05);
    rot(p, 'cape', 0.08 + b * 0.02);
  },
});
def({
  name: 'idleLook', loop: false, duration: 3.6,
  sample(p, t, ctx) {
    CLIPS.idle.sample(p, t, ctx);
    const look = Math.sin(seg(t, 0.05, 0.95) * TAU) * 0.75;
    const tilt = Math.sin(seg(t, 0.05, 0.95) * Math.PI) * 0.12;
    addRot(p, 'head', -tilt, look, look * 0.05);
    addRot(p, 'torso', 0, look * 0.25, 0);
    addRot(p, 'upperArmR', 0, 0, -0.05 * tilt);
  },
});
def({ name: 'walk', loop: true, sample: (p, _t, c) => gait(p, c.phase, WALK, c.time) });
def({ name: 'run', loop: true, sample: (p, _t, c) => gait(p, c.phase, RUN, c.time) });
def({ name: 'sprint', loop: true, sample: (p, _t, c) => gait(p, c.phase, SPRINT, c.time) });
/**
 * Crouch / sneak: hips flexed ~45°, knees ~50°, torso tilted ~16° forward,
 * head counter-tilted to look ahead, arms forward for balance. The ground fix
 * lowers the pelvis ~16–20% as a result. Short careful steps when moving.
 */
function crouch(p: Pose, ph: number, t: number, moving: boolean): void {
  neutral(p);
  const a = ph * TAU;
  for (const [s, off] of [['L', 0], ['R', Math.PI]] as const) {
    const sa = Math.sin(a + off), ca = Math.cos(a + off);
    const swing = moving ? 0.3 * sa : 0;
    const lift = moving ? 0.32 * Math.max(0, ca) : 0;
    const thigh = -0.8 - swing - lift * 0.5;
    const knee = 0.87 + lift;
    rot(p, `thigh${s}`, thigh, 0, s === 'L' ? 0.06 : -0.06);
    rot(p, `lowerLeg${s}`, knee);
    rot(p, `foot${s}`, -(thigh + knee) * 0.95);
    const sign = s === 'L' ? 1 : -1;
    rot(p, `upperArm${s}`, -0.45 + (moving ? 0.12 * sa : 0), 0, sign * 0.28);
    rot(p, `forearm${s}`, -0.95);
    rot(p, `hand${s}`, 0.15);
  }
  const b = Math.sin(t * 1.6);
  const s2 = Math.sin(a);
  rot(p, 'pelvis', 0.12, moving ? -0.04 * s2 : 0, 0);
  rot(p, 'torso', 0.16 + b * 0.012, moving ? 0.04 * s2 : 0, 0);
  rot(p, 'head', -0.3, Math.sin(t * (moving ? 1.3 : 0.7)) * (moving ? 0.2 : 0.35), 0);
  rot(p, 'backpack', 0.05);
  rot(p, 'cape', 0.55 + Math.sin(t * 2) * 0.04);
}
def({ name: 'sneak', loop: true, sample: (p, _t, c) => crouch(p, c.phase, c.time, true) });
def({ name: 'sneakIdle', loop: true, sample: (p, _t, c) => crouch(p, 0, c.time, false) });
for (const dir of ['L', 'R'] as const) {
  def({
    name: dir === 'L' ? 'turnLeft' : 'turnRight', loop: true,
    sample(p, _t, c) {
      neutral(p);
      const a = c.time * 9;
      const sgn = dir === 'L' ? 1 : -1;
      const lift = Math.max(0, Math.sin(a)), lift2 = Math.max(0, -Math.sin(a));
      rot(p, 'thighL', -lift * 0.45); rot(p, 'lowerLegL', lift * 0.8); rot(p, 'footL', -lift * 0.3);
      rot(p, 'thighR', -lift2 * 0.45); rot(p, 'lowerLegR', lift2 * 0.8); rot(p, 'footR', -lift2 * 0.3);
      rot(p, 'torso', 0.04, sgn * 0.12, 0);
      rot(p, 'head', 0, sgn * 0.3, 0);
      rot(p, 'upperArmL', Math.sin(a) * 0.15, 0, 0.12);
      rot(p, 'upperArmR', -Math.sin(a) * 0.15, 0, -0.12);
    },
  });
}
def({
  name: 'jumpTakeoff', loop: false, duration: 0.18,
  sample(p, t) {
    neutral(p);
    const e = smooth(t);
    rot(p, 'thighL', lerp(-0.5, -0.9, e)); rot(p, 'lowerLegL', lerp(0.9, 1.2, e)); rot(p, 'footL', lerp(-0.4, 0.3, e));
    rot(p, 'thighR', lerp(-0.4, 0.15, e)); rot(p, 'lowerLegR', lerp(0.8, 0.3, e)); rot(p, 'footR', lerp(-0.3, 0.4, e));
    rot(p, 'upperArmL', lerp(0.4, -2.2, e), 0, 0.25); rot(p, 'upperArmR', lerp(0.4, -2.0, e), 0, -0.25);
    rot(p, 'forearmL', -0.3); rot(p, 'forearmR', -0.3);
    rot(p, 'torso', lerp(0.3, -0.05, e)); rot(p, 'head', lerp(-0.2, -0.15, e));
    p[FIX] = 1 - e;
  },
});
def({
  name: 'airborne', loop: true,
  sample(p, _t, c) {
    neutral(p);
    const w = Math.sin(c.time * 6) * 0.05;
    rot(p, 'thighL', -0.95); rot(p, 'lowerLegL', 1.25); rot(p, 'footL', -0.2);
    rot(p, 'thighR', -0.15); rot(p, 'lowerLegR', 0.65); rot(p, 'footR', 0.2);
    rot(p, 'upperArmL', -1.6 + w, 0, 0.45); rot(p, 'upperArmR', -1.3 - w, 0, -0.5);
    rot(p, 'forearmL', -0.5); rot(p, 'forearmR', -0.45);
    rot(p, 'torso', 0.08); rot(p, 'head', -0.1);
    rot(p, 'cape', 0.6);
    p[FIX] = 0;
  },
});
def({
  name: 'fall', loop: true,
  sample(p, _t, c) {
    neutral(p);
    const f = Math.sin(c.time * 11);
    rot(p, 'thighL', -0.35 + f * 0.15); rot(p, 'lowerLegL', 0.55); rot(p, 'footL', 0.2);
    rot(p, 'thighR', -0.1 - f * 0.15); rot(p, 'lowerLegR', 0.45); rot(p, 'footR', 0.2);
    rot(p, 'upperArmL', -2.4 + f * 0.25, 0, 0.7); rot(p, 'upperArmR', -2.4 - f * 0.25, 0, -0.7);
    rot(p, 'forearmL', -0.2); rot(p, 'forearmR', -0.2);
    rot(p, 'torso', -0.06); rot(p, 'head', -0.25);
    rot(p, 'cape', 1.2 + f * 0.1);
    p[FIX] = 0;
  },
});
def({
  name: 'land', loop: false, duration: 0.3,
  sample(p, t) {
    neutral(p);
    const k = 1 - smooth(t);
    rot(p, 'thighL', -0.95 * k); rot(p, 'lowerLegL', 1.5 * k + 0.05); rot(p, 'footL', -0.55 * k);
    rot(p, 'thighR', -0.95 * k); rot(p, 'lowerLegR', 1.5 * k + 0.05); rot(p, 'footR', -0.55 * k);
    rot(p, 'torso', 0.45 * k); rot(p, 'head', -0.3 * k);
    rot(p, 'upperArmL', -0.5 * k, 0, 0.1 + 0.35 * k); rot(p, 'upperArmR', -0.5 * k, 0, -0.1 - 0.35 * k);
    rot(p, 'forearmL', -0.4 * k - 0.12); rot(p, 'forearmR', -0.4 * k - 0.12);
  },
});

/** Squat pose used by pickup / place. amount 0..1 */
function squat(p: Pose, amount: number, reach: number): void {
  const a = amount;
  rot(p, 'thighL', -1.25 * a, 0, 0.1 * a); rot(p, 'thighR', -1.25 * a, 0, -0.1 * a);
  rot(p, 'lowerLegL', 1.9 * a); rot(p, 'lowerLegR', 1.9 * a);
  rot(p, 'footL', -0.62 * a); rot(p, 'footR', -0.62 * a);
  rot(p, 'torso', 0.58 * a);
  rot(p, 'head', -0.42 * a);
  rot(p, 'upperArmL', -0.95 * reach, 0, 0.1 + 0.02 * reach);
  rot(p, 'upperArmR', -0.95 * reach, 0, -0.1 - 0.02 * reach);
  rot(p, 'forearmL', -0.12 - 0.25 * reach, 0, -0.05 * reach);
  rot(p, 'forearmR', -0.12 - 0.25 * reach, 0, 0.05 * reach);
  rot(p, 'handL', 0.1 * reach, 0, 0);
  rot(p, 'handR', 0.1 * reach, 0, 0);
}

/** Two-handed egg carry pose for the arms (upper-body layer). */
export function carryArms(p: Pose, bob: number): void {
  rot(p, 'shoulderL', 0); rot(p, 'shoulderR', 0);
  rot(p, 'upperArmL', -0.72 + bob, 0.05, 0.05);
  rot(p, 'upperArmR', -0.72 + bob, -0.05, -0.05);
  rot(p, 'forearmL', -0.95 - bob * 0.5, 0, -0.02);
  rot(p, 'forearmR', -0.95 - bob * 0.5, 0, 0.02);
  rot(p, 'handL', 0.12, 0, -0.25);
  rot(p, 'handR', 0.12, 0, 0.25);
}

def({
  name: 'pickup', loop: false, duration: 1.05,
  sample(p, t, ctx) {
    neutral(p);
    // 0-.12 anticipate, .12-.45 bend+reach, .45-.55 grip, .55-.9 lift, .9-1 settle
    const down = seg(t, 0.1, 0.42) * (1 - seg(t, 0.55, 0.88));
    const reach = seg(t, 0.08, 0.4);
    squat(p, down, reach);
    if (t > 0.5) {
      const c = SCRATCH;
      neutral(c);
      carryArms(c, Math.sin(ctx.time * 3) * 0.01);
      const w = seg(t, 0.52, 0.92);
      for (const b of ['upperArmL', 'upperArmR', 'forearmL', 'forearmR', 'handL', 'handR'] as BoneName[]) {
        const i = IDX[b];
        for (let k = 0; k < 3; k++) p[i + k] = lerp(p[i + k], c[i + k], w);
      }
    }
    // grip squeeze
    const g = seg(t, 0.4, 0.5) * (1 - seg(t, 0.5, 0.6));
    addRot(p, 'handL', 0, 0, -0.2 * g); addRot(p, 'handR', 0, 0, 0.2 * g);
  },
});
def({
  name: 'place', loop: false, duration: 0.8,
  sample(p, t, ctx) {
    // Reverse of pickup: lower the egg, release, stand.
    neutral(p);
    const down = seg(t, 0.05, 0.45) * (1 - seg(t, 0.6, 0.95));
    squat(p, down, 1);
    const c = SCRATCH;
    neutral(c);
    carryArms(c, Math.sin(ctx.time * 3) * 0.01);
    const w = 1 - seg(t, 0.05, 0.4);
    const release = seg(t, 0.55, 0.95);
    for (const b of ['upperArmL', 'upperArmR', 'forearmL', 'forearmR', 'handL', 'handR'] as BoneName[]) {
      const i = IDX[b];
      for (let k = 0; k < 3; k++) p[i + k] = lerp(lerp(p[i + k], c[i + k], w), p[i + k] * (1 - release), release * 0.6);
    }
  },
});
def({
  name: 'drop', loop: false, duration: 0.4,
  sample(p, t) {
    neutral(p);
    const e = Math.sin(smooth(t) * Math.PI);
    rot(p, 'upperArmL', -0.9 * (1 - t) - 0.6 * e, 0, 0.6 * e + 0.1);
    rot(p, 'upperArmR', -0.9 * (1 - t) - 0.6 * e, 0, -0.6 * e - 0.1);
    rot(p, 'forearmL', -0.4 * (1 - t)); rot(p, 'forearmR', -0.4 * (1 - t));
    rot(p, 'handL', 0, 0, 0.4 * e); rot(p, 'handR', 0, 0, -0.4 * e);
    rot(p, 'torso', -0.12 * e); rot(p, 'head', -0.15 * e);
  },
});
def({
  name: 'hit', loop: false, duration: 0.45,
  sample(p, t) {
    neutral(p);
    const e = Math.sin(Math.min(1, t * 1.4) * Math.PI) * (1 - t * 0.3);
    rot(p, 'torso', -0.35 * e, 0.2 * e, 0.1 * e);
    rot(p, 'head', -0.4 * e, -0.2 * e);
    rot(p, 'upperArmL', -0.6 * e, 0, 0.9 * e + 0.1); rot(p, 'upperArmR', -0.6 * e, 0, -0.9 * e - 0.1);
    rot(p, 'forearmL', -0.6 * e); rot(p, 'forearmR', -0.6 * e);
    rot(p, 'thighL', 0.15 * e); rot(p, 'thighR', -0.35 * e); rot(p, 'lowerLegR', 0.5 * e);
  },
});
def({
  name: 'stumble', loop: false, duration: 0.85,
  sample(p, t) {
    neutral(p);
    const e = Math.sin(seg(t, 0, 0.35) * Math.PI * 0.5) * (1 - seg(t, 0.5, 1));
    const step = seg(t, 0.15, 0.45) * (1 - seg(t, 0.6, 1));
    rot(p, 'torso', 0.55 * e, 0, 0.12 * e);
    rot(p, 'head', -0.3 * e);
    rot(p, 'thighL', -0.9 * step); rot(p, 'lowerLegL', 0.8 * step); rot(p, 'footL', 0.1 * step);
    rot(p, 'thighR', 0.35 * e); rot(p, 'lowerLegR', 0.4 * e);
    rot(p, 'upperArmL', -1.3 * e, 0, 0.8 * e + 0.1); rot(p, 'upperArmR', -0.4 * e, 0, -1.1 * e - 0.1);
    rot(p, 'forearmL', -0.5 * e); rot(p, 'forearmR', -0.3 * e);
  },
});
/** Seated astride a dinosaur: legs splayed around the body, hands on the neck. */
def({
  name: 'ride', loop: true,
  sample(p, _t, c) {
    neutral(p);
    const bob = Math.sin(c.phase * TAU * 2) * Math.min(1, c.speed / 8);
    for (const s of ['L', 'R'] as const) {
      const sign = s === 'L' ? 1 : -1;
      rot(p, `thigh${s}`, -1.25, 0, sign * 0.55);
      rot(p, `lowerLeg${s}`, 1.35 + bob * 0.1);
      rot(p, `foot${s}`, -0.2);
      rot(p, `upperArm${s}`, -0.95 + bob * 0.05, 0, sign * 0.2);
      rot(p, `forearm${s}`, -0.6);
    }
    rot(p, 'pelvis', 0.05 + bob * 0.04);
    rot(p, 'torso', 0.22 + Math.min(0.2, c.speed * 0.012));
    rot(p, 'head', -0.25, Math.sin(c.time * 0.8) * 0.15);
    rot(p, 'cape', 0.4 + Math.min(0.9, c.speed * 0.06));
    p[FIX] = 0;
  },
});
/** Lying on the back. */
function lying(p: Pose, k: number, t: number): void {
  rot(p, 'pelvis', -1.45 * k);
  rot(p, 'torso', 0.05 * k);
  rot(p, 'head', 0.25 * k, Math.sin(t * 2) * 0.15 * k);
  rot(p, 'thighL', -0.5 * k, 0, 0.2 * k); rot(p, 'lowerLegL', 0.7 * k);
  rot(p, 'thighR', -0.15 * k, 0, -0.15 * k); rot(p, 'lowerLegR', 0.2 * k);
  rot(p, 'upperArmL', 0.2 * k, 0, 1.1 * k + 0.1); rot(p, 'upperArmR', -0.3 * k, 0, -1.2 * k - 0.1);
  rot(p, 'forearmL', -0.4 * k); rot(p, 'forearmR', -0.3 * k);
}
def({
  name: 'fallDown', loop: false, duration: 0.7,
  sample(p, t, c) {
    neutral(p);
    const k = smooth(t);
    lying(p, k, c.time);
    // lower the hips as the body tips (pelvis rotates about the hip pivot)
    offset(p, 0, -RIG.hipY * P * 0.78 * k + Math.sin(k * Math.PI) * 0.08, -0.25 * k);
    p[FIX] = 1 - k;
  },
});
def({
  name: 'lying', loop: true,
  sample(p, _t, c) {
    neutral(p);
    lying(p, 1, c.time);
    offset(p, 0, -RIG.hipY * P * 0.78, -0.25);
    p[FIX] = 0;
  },
});
def({
  name: 'getUp', loop: false, duration: 1.0,
  sample(p, t, c) {
    neutral(p);
    // lying -> sit -> kneel -> stand
    const k = 1 - seg(t, 0.05, 0.55);
    lying(p, k, c.time);
    const kneel = Math.sin(seg(t, 0.25, 1) * Math.PI);
    addRot(p, 'thighL', -1.3 * kneel); addRot(p, 'lowerLegL', 1.6 * kneel);
    addRot(p, 'thighR', -0.4 * kneel); addRot(p, 'lowerLegR', 1.9 * kneel);
    addRot(p, 'torso', 0.5 * kneel);
    addRot(p, 'upperArmL', -0.4 * kneel);
    offset(p, 0, -RIG.hipY * P * 0.78 * k, -0.25 * k);
    p[FIX] = 1 - k;
  },
});
def({
  name: 'celebrate', loop: false, duration: 1.6,
  sample(p, t) {
    neutral(p);
    const hop = Math.abs(Math.sin(t * Math.PI * 3)) * (1 - seg(t, 0.75, 1));
    const up = seg(t, 0, 0.12) * (1 - seg(t, 0.85, 1));
    const pump = Math.sin(t * Math.PI * 6) * 0.25;
    rot(p, 'upperArmL', -2.7 * up + pump, 0, 0.35 * up + 0.1);
    rot(p, 'upperArmR', -2.7 * up - pump, 0, -0.35 * up - 0.1);
    rot(p, 'forearmL', -0.3 * up); rot(p, 'forearmR', -0.3 * up);
    rot(p, 'head', -0.3 * up);
    rot(p, 'torso', -0.1 * up);
    const crouch = (1 - hop) * up * 0.5;
    rot(p, 'thighL', -0.5 * crouch); rot(p, 'lowerLegL', 0.9 * crouch); rot(p, 'footL', -0.4 * crouch);
    rot(p, 'thighR', -0.5 * crouch); rot(p, 'lowerLegR', 0.9 * crouch); rot(p, 'footR', -0.4 * crouch);
    // Visual hop only — the physics body never moves.
    offset(p, 0, hop * 0.18, 0);
    p[FIX] = 1 - Math.min(1, hop * 4);
  },
});
def({
  name: 'wave', loop: false, duration: 1.8,
  sample(p, t, c) {
    CLIPS.idle.sample(p, t, c);
    const up = seg(t, 0, 0.15) * (1 - seg(t, 0.85, 1));
    const w = Math.sin(t * Math.PI * 8) * 0.35 * up;
    rot(p, 'upperArmR', -0.2 * up, 0, -2.5 * up - 0.1);
    rot(p, 'forearmR', -0.2 * up, 0, -0.5 * up + w);
    rot(p, 'handR', 0, 0, w * 0.5);
    addRot(p, 'head', 0, -0.15 * up, 0.1 * up);
    addRot(p, 'torso', 0, -0.1 * up, 0.05 * up);
  },
});

// ---------------------------------------------------------------- animator
interface Layer { clip: Clip; time: number; weight: number; target: number; rate: number }

export class Animator {
  private layers: Layer[] = [];
  private tmp = newPose();
  private out = newPose();
  current = 'idle';
  /** Weight of the upper-body egg carry layer (0..1). */
  carryWeight = 0;
  carryTarget = 0;
  /** Additive "reaching toward egg" layer. */
  approachWeight = 0;
  approachTarget = 0;
  grounded = true;
  facingLean = 0;

  constructor(private model: PlayerModel) {
    this.play('idle', 0);
  }

  setModel(m: PlayerModel): void { this.model = m; }

  /** Cross-fade to a clip. Restarts one-shots when `restart` is true. */
  play(name: string, blend: number, restart = false): void {
    const clip = CLIPS[name];
    if (!clip) return;
    const top = this.layers[this.layers.length - 1];
    if (top && top.clip === clip && !restart) return;
    this.current = name;
    for (const l of this.layers) { l.target = 0; l.rate = blend > 0 ? 1 / blend : 1e6; }
    this.layers.push({ clip, time: 0, weight: blend > 0 ? 0 : 1, target: 1, rate: blend > 0 ? 1 / blend : 1e6 });
    if (this.layers.length > 6) this.layers.splice(0, this.layers.length - 6);
  }

  /** Normalised progress of the active clip (one-shots). */
  progress(): number {
    const top = this.layers[this.layers.length - 1];
    if (!top || top.clip.loop || !top.clip.duration) return 0;
    return Math.min(1, top.time / top.clip.duration);
  }

  isFinished(): boolean {
    const top = this.layers[this.layers.length - 1];
    if (!top || top.clip.loop) return false;
    return top.time >= (top.clip.duration ?? 0);
  }

  update(dt: number, ctx: AnimContext): void {
    const out = this.out;
    out.fill(0);
    let total = 0;
    for (const l of this.layers) {
      l.time += dt;
      const d = l.target - l.weight;
      const step = l.rate * dt;
      l.weight = Math.abs(d) <= step ? l.target : l.weight + Math.sign(d) * step;
    }
    this.layers = this.layers.filter((l, i) => l.weight > 0.001 || i === this.layers.length - 1);
    for (const l of this.layers) {
      const t = l.clip.loop ? l.time : Math.min(1, l.time / (l.clip.duration ?? 1));
      l.clip.sample(this.tmp, t, ctx);
      const w = l.weight;
      for (let i = 0; i < POSE_SIZE; i++) out[i] += this.tmp[i] * w;
      total += w;
    }
    if (total > 0) for (let i = 0; i < POSE_SIZE; i++) out[i] /= total;

    // Upper-body carry layer
    const cRate = 6;
    this.carryWeight += Math.max(-cRate * dt, Math.min(cRate * dt, this.carryTarget - this.carryWeight));
    if (this.carryWeight > 0.001) {
      const c = this.tmp;
      neutral(c);
      carryArms(c, Math.sin(ctx.phase * TAU * 2) * Math.min(0.06, ctx.speed * 0.008));
      const w = this.carryWeight;
      for (const b of ['shoulderL', 'shoulderR', 'upperArmL', 'upperArmR', 'forearmL', 'forearmR', 'handL', 'handR'] as BoneName[]) {
        const i = IDX[b];
        for (let k = 0; k < 3; k++) out[i + k] = lerp(out[i + k], c[i + k], w);
      }
      // Keep torso a little more upright when carrying so the egg stays level.
      out[IDX.torso] *= 1 - 0.35 * w;
    }
    // Approach / reach overlay
    this.approachWeight += Math.max(-3 * dt, Math.min(3 * dt, this.approachTarget - this.approachWeight));
    if (this.approachWeight > 0.001) {
      const a = this.approachWeight * (1 - this.carryWeight);
      out[IDX.upperArmL] -= 0.45 * a; out[IDX.upperArmR] -= 0.45 * a;
      out[IDX.forearmL] -= 0.35 * a; out[IDX.forearmR] -= 0.35 * a;
      out[IDX.torso] += 0.08 * a; out[IDX.head] += 0.12 * a;
    }
    out[IDX.torso + 2] += this.facingLean;

    this.apply(out);
  }

  private apply(p: Pose): void {
    const m = this.model;
    for (const b of BONE_NAMES) {
      const i = IDX[b];
      m.bones[b].rotation.set(p[i], p[i + 1], p[i + 2]);
    }
    // Ground fix: lower the pelvis so the longest leg's sole touches the ground.
    const legH = (s: 'L' | 'R') => {
      const a1 = p[IDX[`thigh${s}`]] + p[IDX.pelvis];
      const a2 = a1 + p[IDX[`lowerLeg${s}`]];
      const a3 = a2 + p[IDX[`foot${s}`]];
      const spread = Math.cos(p[IDX[`thigh${s}`] + 2]);
      return (-RIG.hipOffsetY + RIG.thighLen * Math.cos(a1) * spread + RIG.shinLen * Math.cos(a2) * spread + RIG.soleOffset * Math.cos(a3)) * P;
    };
    const rest = (-RIG.hipOffsetY + RIG.thighLen + RIG.shinLen + RIG.soleOffset) * P;
    const fixY = Math.max(legH('L'), legH('R')) - rest;
    const fw = Math.max(0, Math.min(1, p[FIX]));
    const pr = m.restPos.pelvis;
    m.bones.pelvis.position.set(pr.x + p[OFF], pr.y + p[OFF + 1] + fixY * fw, pr.z + p[OFF + 2]);
  }
}
