import * as THREE from 'three';
import { hash2 } from '../core/AssetManager';
import type { MonsterDef, Pattern } from './MonsterRegistry';

/**
 * Procedural voxel monsters built from modular body templates.
 * Every creature is a rigidly-skinned SkinnedMesh (one per material) driven by
 * a bone rig, so a monster costs 2–3 draw calls regardless of part count.
 * Shared pixel-pattern textures and materials are reused by every monster.
 */

// ------------------------------------------------------------ shared assets
function patternCanvas(kind: Pattern): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = c.height = 16;
  const ctx = c.getContext('2d')!;
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    const n = hash2(x, y, 41);
    let v = 0.9 + n * 0.1;
    if (kind === 'stripes' && (y % 6 < 2)) v *= 0.72;
    if (kind === 'spots' && hash2(x >> 1, y >> 1, 9) > 0.8) v *= 0.7;
    if (kind === 'scales' && ((x + (y >> 2) * 2) % 4 === 0 || y % 4 === 0)) v *= 0.8;
    const g = Math.round(255 * Math.min(1, v));
    ctx.fillStyle = `rgb(${g},${g},${g})`;
    ctx.fillRect(x, y, 1, 1);
  }
  return c;
}

let shared: { body: Record<Pattern, THREE.MeshLambertMaterial>; detail: THREE.MeshLambertMaterial; glow: THREE.MeshBasicMaterial } | null = null;
export function monsterMaterials() {
  if (shared) return shared;
  const mk = (p: Pattern) => {
    const t = new THREE.CanvasTexture(patternCanvas(p));
    t.magFilter = THREE.NearestFilter;
    t.minFilter = THREE.NearestFilter;
    t.generateMipmaps = false;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.colorSpace = THREE.SRGBColorSpace;
    return new THREE.MeshLambertMaterial({ map: t, vertexColors: true });
  };
  shared = {
    body: { plain: mk('plain'), stripes: mk('stripes'), spots: mk('spots'), scales: mk('scales') },
    detail: new THREE.MeshLambertMaterial({ vertexColors: true }),
    glow: new THREE.MeshBasicMaterial({ vertexColors: true }),
  };
  return shared;
}

// ------------------------------------------------------------ rig builder
type MatKind = 'body' | 'detail' | 'glow';
interface PartBuf { pos: number[]; nor: number[]; uv: number[]; col: number[]; si: number[]; sw: number[] }

class RigBuilder {
  bones: THREE.Bone[] = [];
  byName: Record<string, THREE.Bone> = {};
  private world = new Map<THREE.Bone, THREE.Vector3>();
  bufs: Record<MatKind, PartBuf> = {
    body: { pos: [], nor: [], uv: [], col: [], si: [], sw: [] },
    detail: { pos: [], nor: [], uv: [], col: [], si: [], sw: [] },
    glow: { pos: [], nor: [], uv: [], col: [], si: [], sw: [] },
  };

  bone(name: string, parent: string | null, x: number, y: number, z: number): THREE.Bone {
    const b = new THREE.Bone();
    b.name = name;
    b.position.set(x, y, z);
    const p = parent ? this.byName[parent] : null;
    if (p) p.add(b);
    this.bones.push(b);
    this.byName[name] = b;
    const pw = p ? this.world.get(p)! : new THREE.Vector3();
    this.world.set(b, pw.clone().add(b.position));
    return b;
  }

  /** Box in bone-local bind space. rot = euler applied around the box centre. */
  box(bone: string, w: number, h: number, d: number, cx: number, cy: number, cz: number, color: number, kind: MatKind = 'body', rot?: [number, number, number]): void {
    const g = new THREE.BoxGeometry(w, h, d).toNonIndexed();
    if (rot) g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rot[0], rot[1], rot[2])));
    const b = this.byName[bone];
    const o = this.world.get(b)!;
    g.translate(o.x + cx, o.y + cy, o.z + cz);
    const idx = this.bones.indexOf(b);
    const P = g.attributes.position, N = g.attributes.normal, U = g.attributes.uv;
    const buf = this.bufs[kind];
    const c = new THREE.Color(color);
    // Faces: +x,-x,+y,-y,+z,-z (6 verts each, non-indexed); scale UVs by face size → constant pixel density.
    const dims: Array<[number, number]> = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
    for (let i = 0; i < P.count; i++) {
      buf.pos.push(P.getX(i), P.getY(i), P.getZ(i));
      buf.nor.push(N.getX(i), N.getY(i), N.getZ(i));
      const f = Math.floor(i / 6);
      const [du, dv] = dims[f] ?? [1, 1];
      buf.uv.push(U.getX(i) * du * 2.2 + cx * 3, U.getY(i) * dv * 2.2 + cy * 3);
      // Simple baked shading: tops brighter, bottoms darker (keeps voxel readability).
      const ny = N.getY(i);
      const k = ny > 0.5 ? 1.08 : ny < -0.5 ? 0.72 : 0.95;
      buf.col.push(c.r * k, c.g * k, c.b * k);
      buf.si.push(idx, 0, 0, 0);
      buf.sw.push(1, 0, 0, 0);
    }
    g.dispose();
  }

  /** Pyramid-ish spike made of 2 stacked boxes. */
  spike(bone: string, size: number, cx: number, cy: number, cz: number, color: number, kind: MatKind = 'detail', rot?: [number, number, number]): void {
    this.box(bone, size, size * 0.9, size, cx, cy, cz, color, kind, rot);
    const up = new THREE.Vector3(0, size * 0.75, 0);
    if (rot) up.applyEuler(new THREE.Euler(rot[0], rot[1], rot[2]));
    this.box(bone, size * 0.5, size * 0.7, size * 0.5, cx + up.x, cy + up.y, cz + up.z, color, kind, rot);
  }
}

// ------------------------------------------------------------ public model
export interface MonsterRig {
  root: THREE.Group;
  /** Pivot that the animator may offset vertically (bob, crouch, sleep). */
  pivot: THREE.Group;
  bones: Record<string, THREE.Bone>;
  rest: Record<string, THREE.Euler>;
  def: MonsterDef;
  baby: boolean;
  biped: boolean;
  /** World-space dimensions after scaling. */
  height: number;
  length: number;
  radius: number;
  scale: number;
  legLength: number;
  meshes: THREE.SkinnedMesh[];
  dispose(): void;
}

const darken = (c: number, f: number) => {
  const r = Math.min(255, Math.round(((c >> 16) & 255) * f)), g = Math.min(255, Math.round(((c >> 8) & 255) * f)), b = Math.min(255, Math.round((c & 255) * f));
  return (r << 16) | (g << 8) | b;
};

export function buildMonster(def: MonsterDef, baby: boolean): MonsterRig {
  const R = new RigBuilder();
  const P = def.palette;
  const F = def.features;
  const glowK: MatKind = F.glow ? 'glow' : 'detail';
  const B = baby ? 1.35 : 1; // baby head/eye boost
  let biped = false;
  let hip = 0.75, length = 1.6, legLen = 0.75;

  const eyes = (head: string, hw: number, hh: number, hl: number, front: number, angry: boolean) => {
    R.bone('eyes', head, 0, hh * 0.18, front);
    const es = 0.085 * B * Math.max(0.8, hw / 0.34);
    for (const sx of [-1, 1]) {
      R.box('eyes', 0.03, es, es, sx * (hw / 2 + 0.005), 0, 0, 0xf8f8f8, 'detail');
      R.box('eyes', 0.035, es * 0.6, es * 0.55, sx * (hw / 2 + 0.01), -es * 0.1, es * 0.12, P.eye, F.glow ? 'glow' : 'detail');
      if (baby) R.box('eyes', 0.04, es * 0.22, es * 0.22, sx * (hw / 2 + 0.015), es * 0.22, -es * 0.1, 0xffffff, 'glow');
      if (angry && !baby) R.box(head, 0.05, 0.035, es * 1.2, sx * (hw / 2 + 0.01), hh * 0.18 + es * 0.62, front, darken(P.body, 0.55), 'detail', [sx * 0.35, 0, 0]);
    }
    void hl;
  };
  const teeth = (bone: string, w: number, y: number, z0: number, len: number, up: boolean) => {
    if (baby) return;
    const n = Math.max(2, Math.round(len / 0.09));
    for (let i = 0; i < n; i++) for (const sx of [-1, 1]) {
      R.box(bone, 0.035, 0.05, 0.035, sx * (w / 2 - 0.03), y + (up ? 0.03 : -0.03), z0 + (i / (n - 1)) * len, 0xf8f4e8, 'detail');
    }
  };
  const tail = (parent: string, x: number, y: number, z: number, w: number, segs: number, segLen: number, club: boolean) => {
    let prev = parent;
    let px = x, py = y, pz = z;
    for (let i = 0; i < segs; i++) {
      const name = `tail${i + 1}`;
      R.bone(name, prev, px, py, pz);
      const ww = w * (1 - i * 0.22);
      R.box(name, ww, ww, segLen, 0, 0, -segLen / 2, i % 2 ? P.body : darken(P.body, 0.95));
      if (F.spikes && !baby && i < segs - 1) R.spike(name, ww * 0.45, 0, ww * 0.55, -segLen * 0.4, P.accent);
      prev = name; px = 0; py = 0; pz = -segLen * 0.92;
    }
    if (club && !baby) {
      R.box(prev, w * 1.1, w * 0.8, w * 0.9, 0, 0, -segLen, P.accent, 'detail');
      R.spike(prev, w * 0.35, w * 0.5, 0, -segLen, P.accent, 'detail', [0, 0, -0.9]);
      R.spike(prev, w * 0.35, -w * 0.5, 0, -segLen, P.accent, 'detail', [0, 0, 0.9]);
    }
  };
  const horns = (head: string, hw: number, hh: number, front: number) => {
    const n = F.horns ?? 0;
    const hs = baby ? 0.5 : 1;
    if (n === 1 || n === 3) R.spike(head, 0.09 * hs, 0, hh * 0.45, front + 0.05, 0xf4ecd8, 'detail', [0.5, 0, 0]);
    if (n >= 2) for (const sx of [-1, 1]) {
      R.box(head, 0.06 * hs, 0.2 * hs, 0.06 * hs, sx * hw * 0.32, hh * 0.6, front - 0.12, 0xf4ecd8, 'detail', [0.7, 0, sx * -0.2]);
      R.box(head, 0.045 * hs, 0.16 * hs, 0.045 * hs, sx * hw * 0.36, hh * 0.68 + 0.1 * hs, front + 0.0, 0xf4ecd8, 'detail', [1.1, 0, sx * -0.2]);
    }
  };
  const backFeatures = (bone: string, bw: number, bh: number, bl: number) => {
    if (baby) {
      if (F.sail) R.box(bone, 0.04, bh * 0.4, bl * 0.5, 0, bh * 0.6, 0, P.accent, glowK);
      return;
    }
    const n = Math.max(3, Math.round(bl / 0.22));
    for (let i = 0; i < n; i++) {
      const z = -bl / 2 + ((i + 0.5) / n) * bl;
      const arch = Math.sin(((i + 0.5) / n) * Math.PI);
      if (F.spikes) R.spike(bone, 0.1 + arch * 0.04, 0, bh / 2 + 0.04, z, P.accent);
      if (F.plates) R.box(bone, 0.04, 0.16 + arch * 0.18, 0.18, (i % 2 ? 0.06 : -0.06), bh / 2 + 0.08 + arch * 0.08, z, P.accent, 'detail', [0, 0, i % 2 ? -0.15 : 0.15]);
      if (F.sail) R.box(bone, 0.04, 0.25 + arch * 0.55, bl / n * 1.02, 0, bh / 2 + 0.12 + arch * 0.27, z, i % 2 ? P.accent : darken(P.accent, 0.8), glowK);
      if (F.crystals && i % 2 === 0) R.box(bone, 0.1, 0.22 + arch * 0.12, 0.1, (i % 4 ? 0.08 : -0.08), bh / 2 + 0.12, z, P.accent, 'glow', [0.2, 0, i % 4 ? -0.3 : 0.3]);
    }
    if (F.glow && !F.sail) R.box(bone, bw * 0.25, 0.02, bl * 0.7, 0, bh / 2 + 0.005, 0, P.accent, 'glow');
  };
  const wings = (parent: string, x: number, y: number, z: number, span: number) => {
    for (const s of ['L', 'R'] as const) {
      const sx = s === 'L' ? 1 : -1;
      R.bone(`wing${s}`, parent, sx * x, y, z);
      R.box(`wing${s}`, span * 0.5, 0.05, 0.08, sx * span * 0.25, 0, 0, darken(P.body, 0.8));
      R.box(`wing${s}`, span * 0.5, 0.025, span * 0.45, sx * span * 0.25, -0.01, -span * 0.22, P.accent, 'detail');
      R.bone(`wingTip${s}`, `wing${s}`, sx * span * 0.5, 0, 0);
      R.box(`wingTip${s}`, span * 0.45, 0.04, 0.06, sx * span * 0.22, 0, 0, darken(P.body, 0.8));
      R.box(`wingTip${s}`, span * 0.45, 0.022, span * 0.35, sx * span * 0.2, -0.01, -span * 0.17, darken(P.accent, 0.85), 'detail');
    }
  };

  // ------------------------------------------------ BIPEDS (raptor, rex, winged)
  if (def.family === 'raptor' || def.family === 'rex' || def.family === 'winged') {
    biped = true;
    const rex = def.family === 'rex';
    const wing = def.family === 'winged';
    hip = rex ? 1.0 : 0.75;
    const bw = rex ? 0.62 : 0.42, bh = rex ? 0.62 : 0.44, bl = rex ? 1.15 : 0.9;
    const hw = (rex ? 0.48 : 0.32) * (baby ? 1.25 : 1), hh = (rex ? 0.4 : 0.28) * (baby ? 1.25 : 1), hl = (rex ? 0.7 : 0.48) * (baby ? 0.95 : 1);
    const legW = rex ? 0.26 : 0.17;
    const thigh = hip * 0.52, shin = hip * 0.46;
    legLen = hip;
    length = bl + hl + 0.9;
    R.bone('root', null, 0, 0, 0);
    R.bone('hips', 'root', 0, hip, 0);
    R.box('hips', bw, bh, bl, 0, 0.08, 0.15, P.body);
    R.box('hips', bw * 0.82, bh * 0.35, bl * 0.8, 0, -bh * 0.28, 0.2, P.belly);
    backFeatures('hips', bw, bh + 0.16, bl);
    R.bone('neck', 'hips', 0, bh * 0.35, bl * 0.6);
    const neckLen = rex ? 0.3 : 0.38;
    R.box('neck', bw * 0.55, neckLen + 0.15, bw * 0.55, 0, neckLen / 2, 0, P.body, 'body', [0.35, 0, 0]);
    R.bone('head', 'neck', 0, neckLen + 0.05, 0.14);
    R.box('head', hw, hh, hl, 0, 0.02, hl * 0.35, P.body);
    R.box('head', hw * 0.9, hh * 0.3, hl * 0.6, 0, -hh * 0.3, hl * 0.42, P.belly);
    if (F.crest) R.box('head', 0.05, hh * 0.8, hl * 0.6, 0, hh * 0.7, hl * 0.05, P.accent, glowK, [-0.3, 0, 0]);
    horns('head', hw, hh, hl * 0.4);
    eyes('head', hw, hh, hl, hl * 0.12, true);
    teeth('head', hw, -hh / 2, hl * 0.2, hl * 0.4, false);
    R.bone('jaw', 'head', 0, -hh * 0.42, 0.05);
    R.box('jaw', hw * 0.88, hh * 0.3, hl * 0.82, 0, -0.03, hl * 0.38, P.belly);
    teeth('jaw', hw * 0.88, 0.02, hl * 0.25, hl * 0.4, true);
    tail('hips', 0, 0.06, -bl * 0.33, bw * 0.7, 3, rex ? 0.55 : 0.45, !!F.club);
    for (const s of ['L', 'R'] as const) {
      const sx = s === 'L' ? 1 : -1;
      R.bone(`thigh${s}`, 'hips', sx * (bw / 2 - 0.02), -0.02, 0);
      R.box(`thigh${s}`, legW + 0.04, thigh + 0.1, legW * 1.6, 0, -thigh / 2 + 0.04, 0.03, P.body);
      R.bone(`shin${s}`, `thigh${s}`, 0, -thigh, 0.06);
      R.box(`shin${s}`, legW * 0.8, shin + 0.05, legW * 0.85, 0, -shin / 2, -0.03, darken(P.body, 0.92));
      R.bone(`foot${s}`, `shin${s}`, 0, -shin, -0.05);
      R.box(`foot${s}`, legW * 1.3, 0.07, legW * 2.1, 0, 0.03, legW * 0.55, darken(P.body, 0.85));
      if (!baby) for (const t of [-1, 0, 1]) R.box(`foot${s}`, 0.035, 0.04, 0.06, t * legW * 0.4, 0.02, legW * 1.6 + 0.02, 0xf4ecd8, 'detail');
      if (!wing) {
        R.bone(`arm${s}`, 'hips', sx * (bw / 2 + 0.01), -0.02, bl * 0.55);
        const al = rex ? 0.18 : 0.26;
        R.box(`arm${s}`, 0.07, al, 0.07, 0, -al / 2, 0.04, P.body, 'body', [0.5, 0, 0]);
        if (!baby) R.box(`arm${s}`, 0.03, 0.05, 0.05, 0, -al, al * 0.35, 0xf4ecd8, 'detail');
      }
    }
    if (wing || F.wings) wings('hips', bw / 2, bh * 0.4, bl * 0.35, (wing ? 1.5 : 1.1) * (baby ? 0.6 : 1));
  } else if (def.family === 'aquatic') {
    // ------------------------------------------------ AQUATIC (long, low, flippers, undulating)
    hip = 0.42;
    legLen = 0.4;
    const bw = 0.55, bh = 0.4;
    length = 2.6;
    R.bone('root', null, 0, 0, 0);
    R.bone('body', 'root', 0, hip, 0);
    R.box('body', bw, bh, 0.7, 0, 0, 0, P.body);
    R.box('body', bw * 0.85, 0.08, 0.6, 0, -bh / 2, 0, P.belly);
    backFeatures('body', bw, bh, 0.7);
    R.bone('body2', 'body', 0, 0, -0.62);
    R.box('body2', bw * 0.9, bh * 0.9, 0.62, 0, 0, -0.25, P.body);
    if (F.crest && !baby) R.box('body2', 0.04, 0.22, 0.5, 0, bh / 2 + 0.08, -0.2, P.accent, glowK);
    R.bone('neck', 'body', 0, 0.02, 0.38);
    R.box('neck', bw * 0.7, bh * 0.8, 0.35, 0, 0.02, 0.15, P.body);
    const hw = 0.44 * (baby ? 1.2 : 1), hh = 0.24 * (baby ? 1.3 : 1), hl = 0.55;
    R.bone('head', 'neck', 0, 0.03, 0.32);
    R.box('head', hw, hh, hl, 0, 0.02, hl * 0.4, P.body);
    if (F.crest) R.box('head', 0.04, 0.16, hl * 0.6, 0, hh * 0.6, hl * 0.2, P.accent, glowK);
    eyes('head', hw * 0.85, hh * 1.4, hl, hl * 0.2, true);
    R.bone('jaw', 'head', 0, -hh * 0.4, 0.02);
    R.box('jaw', hw * 0.9, hh * 0.35, hl * 0.9, 0, -0.03, hl * 0.42, P.belly);
    teeth('head', hw, -hh / 2, hl * 0.25, hl * 0.6, false);
    teeth('jaw', hw * 0.9, 0.02, hl * 0.3, hl * 0.55, true);
    tail('body2', 0, 0, -0.55, bw * 0.75, 3, 0.45, false);
    R.box('tail3', 0.04, 0.3, 0.25, 0, 0.0, -0.5, P.accent, glowK);
    for (const [s, zb, z] of [['FL', 'body', 0.2], ['FR', 'body', 0.2], ['BL', 'body2', -0.35], ['BR', 'body2', -0.35]] as const) {
      const sx = s.endsWith('L') ? 1 : -1;
      R.bone(`leg${s}`, zb, sx * (bw / 2), -bh * 0.25, z);
      R.box(`leg${s}`, 0.12, 0.3, 0.14, sx * 0.05, -0.13, 0, P.body, 'body', [0, 0, sx * 0.25]);
      R.bone(`low${s}`, `leg${s}`, sx * 0.08, -0.28, 0);
      R.box(`low${s}`, 0.22, 0.06, 0.24, sx * 0.05, -0.04, 0.05, P.accent, 'detail');
    }
  } else {
    // ------------------------------------------------ QUADRUPEDS (horned, armored, longneck, sail, elemental)
    const fam = def.family;
    const elem = fam === 'elemental';
    const longneck = fam === 'longneck';
    const armored = fam === 'armored';
    hip = armored ? 0.55 : longneck ? 0.95 : elem ? 0.85 : 0.7;
    const bw = armored ? 0.95 : elem ? 0.85 : longneck ? 0.75 : 0.72;
    const bh = armored ? 0.5 : elem ? 0.8 : 0.6;
    const bl = armored ? 1.2 : elem ? 0.9 : longneck ? 1.3 : 1.15;
    legLen = hip;
    length = bl + (longneck ? 2.0 : 1.4);
    R.bone('root', null, 0, 0, 0);
    R.bone('body', 'root', 0, hip, 0);
    R.box('body', bw, bh, bl, 0, 0.05, 0, P.body);
    R.box('body', bw * 0.86, bh * 0.25, bl * 0.86, 0, -bh * 0.35, 0, P.belly);
    if (armored) {
      R.box('body', bw * 1.12, bh * 0.45, bl * 1.05, 0, bh * 0.35, 0, P.accent === P.body ? darken(P.body, 0.85) : darken(P.body, 0.82));
      if (!baby) for (let i = 0; i < 5; i++) for (const sx of [-1, 1]) R.box('body', 0.08, 0.08, 0.08, sx * bw * 0.58, bh * 0.15, -bl / 2 + 0.12 + i * bl / 4.5, P.accent, 'detail');
    }
    if (elem) {
      R.box('body', bw * 1.1, bh * 0.7, bl * 0.55, 0, bh * 0.2, bl * 0.25, darken(P.body, 0.9)); // big shoulders
    }
    backFeatures('body', bw, bh + (armored ? 0.3 : 0), bl);
    // neck + head
    const hw = (elem ? 0.42 : longneck ? 0.3 : 0.48) * (baby ? 1.25 : 1);
    const hh = (elem ? 0.36 : longneck ? 0.26 : 0.38) * (baby ? 1.25 : 1);
    const hl = elem ? 0.4 : longneck ? 0.42 : 0.6;
    if (longneck) {
      R.bone('neck', 'body', 0, bh * 0.3, bl / 2 - 0.05);
      R.box('neck', 0.3, 0.75, 0.3, 0, 0.35, 0.05, P.body, 'body', [0.35, 0, 0]);
      R.bone('neck2', 'neck', 0, 0.68, 0.24);
      R.box('neck2', 0.25, 0.7, 0.25, 0, 0.33, 0.02, P.body, 'body', [0.2, 0, 0]);
      R.bone('head', 'neck2', 0, 0.68, 0.1);
    } else {
      R.bone('neck', 'body', 0, bh * (elem ? 0.25 : 0.05), bl / 2);
      R.box('neck', bw * 0.5, bh * 0.6, 0.3, 0, 0, 0.1, P.body);
      R.bone('head', 'neck', 0, elem ? 0.05 : 0.02, 0.25);
    }
    R.box('head', hw, hh, hl, 0, 0, hl * 0.4, P.body);
    R.box('head', hw * 0.85, hh * 0.35, hl * 0.3, 0, -hh * 0.2, hl * 0.78, P.belly);
    if (F.frill && !baby) {
      R.box('head', hw * 2, hh * 1.5, 0.06, 0, hh * 0.45, -0.02, P.accent, 'detail', [-0.35, 0, 0]);
      for (const sx of [-1, 0, 1]) R.box('head', 0.06, 0.08, 0.06, sx * hw * 0.8, hh * 1.1, -0.2, P.belly, 'detail');
    } else if (F.frill) {
      R.box('head', hw * 1.4, hh * 0.9, 0.05, 0, hh * 0.35, -0.02, P.accent, 'detail', [-0.35, 0, 0]);
    }
    if (F.crest) R.box('head', 0.05, hh * 0.7, hl * 0.6, 0, hh * 0.65, hl * 0.2, P.accent, glowK);
    if (F.crystals && !baby && elem) for (const sx of [-1, 1]) R.box('body', 0.14, 0.34, 0.14, sx * bw * 0.45, bh * 0.75, bl * 0.25, P.accent, 'glow', [0.2, 0, sx * -0.4]);
    horns('head', hw, hh, hl * 0.55);
    eyes('head', hw, hh, hl, hl * 0.3, !longneck);
    R.bone('jaw', 'head', 0, -hh * 0.35, 0.05);
    R.box('jaw', hw * 0.8, hh * 0.25, hl * 0.75, 0, -0.04, hl * 0.42, P.belly);
    if (!longneck) teeth('jaw', hw * 0.8, 0, hl * 0.45, hl * 0.3, true);
    // tail
    tail('body', 0, 0.05, -bl / 2, bw * (armored ? 0.45 : 0.5), longneck ? 4 : 3, longneck ? 0.45 : 0.4, !!F.club || armored);
    // legs
    const front = elem ? hip * 1.1 : hip;
    const legW = (armored ? 0.24 : elem ? 0.3 : 0.22);
    for (const s of ['FL', 'FR', 'BL', 'BR'] as const) {
      const sx = s.endsWith('L') ? 1 : -1;
      const isF = s.startsWith('F');
      const lh = isF ? front : hip;
      R.bone(`leg${s}`, 'body', sx * (bw / 2 - legW * 0.3), -bh * 0.2 + (isF && elem ? 0.15 : 0), (isF ? 1 : -1) * (bl / 2 - legW * 0.7));
      R.box(`leg${s}`, legW, lh * 0.55, legW, 0, -lh * 0.25, 0, P.body);
      R.bone(`low${s}`, `leg${s}`, 0, -lh * 0.5, 0);
      R.box(`low${s}`, legW * 0.88, lh * 0.5, legW * 0.88, 0, -lh * 0.24, 0, darken(P.body, 0.9));
      R.box(`low${s}`, legW * 1.05, 0.06, legW * 1.15, 0, -lh * 0.48, 0.02, darken(P.body, 0.75));
    }
    if (F.wings) wings('body', bw / 2, bh * 0.45, bl * 0.15, 1.3 * (baby ? 0.6 : 1));
    if (elem) {
      // Elemental titans lean forward on long fore-limbs (knuckle stance).
      R.byName.body.rotation.x = 0;
    }
  }

  // ------------------------------------------------ assemble skinned meshes
  const mats = monsterMaterials();
  const skeleton = new THREE.Skeleton(R.bones);
  const root = new THREE.Group();
  const pivot = new THREE.Group();
  root.add(pivot);
  const rootBone = R.bones[0];
  pivot.add(rootBone);
  pivot.updateMatrixWorld(true);
  const meshes: THREE.SkinnedMesh[] = [];
  for (const kind of ['body', 'detail', 'glow'] as const) {
    const b = R.bufs[kind];
    if (!b.pos.length) continue;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(b.nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(b.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(b.col, 3));
    g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(b.si, 4));
    g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(b.sw, 4));
    g.computeBoundingSphere();
    const mat = kind === 'body' ? mats.body[def.pattern] : kind === 'detail' ? mats.detail : mats.glow;
    const m = new THREE.SkinnedMesh(g, mat);
    m.bind(skeleton);
    m.castShadow = kind !== 'glow';
    m.frustumCulled = false; // skinned bounds are unreliable; monsters are few and distance-culled manually
    pivot.add(m);
    meshes.push(m);
  }
  const scale = baby ? def.babySize : def.adultSize;
  root.scale.setScalar(scale);
  const rest: Record<string, THREE.Euler> = {};
  for (const b of R.bones) rest[b.name] = b.rotation.clone();

  return {
    root, pivot, bones: R.byName, rest, def, baby, biped,
    height: (hip + 0.6) * scale, length: length * scale, radius: Math.max(0.3, (biped ? 0.38 : 0.5) * scale), scale, legLength: legLen,
    meshes,
    dispose() {
      meshes.forEach((m) => m.geometry.dispose());
      skeleton.dispose();
      root.removeFromParent();
    },
  };
}
