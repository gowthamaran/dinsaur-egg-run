import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { AtlasBuilder, atlasBox, fillNoise, hash2, sameFaces, shade, type FaceRects, type Rect } from '../core/AssetManager';
import type { CharacterVariant, Emblem } from './CharacterVariants';

/** One voxel "pixel" of the character in world units (before model scale). */
export const P = 1 / 16;
export const MODEL_SCALE = 0.88;

export const BONE_NAMES = [
  'pelvis', 'torso', 'neck', 'head',
  'shoulderL', 'shoulderR', 'upperArmL', 'upperArmR', 'forearmL', 'forearmR', 'handL', 'handR',
  'thighL', 'thighR', 'lowerLegL', 'lowerLegR', 'footL', 'footR',
  'backpack', 'cape',
] as const;
export type BoneName = (typeof BONE_NAMES)[number];

// Rig dimensions (in P units)
export const RIG = {
  hipY: 13,
  hipOffsetY: -0.5,
  hipX: 2.2,
  thighLen: 6,
  shinLen: 5,
  soleOffset: 1.5,
  torsoY: 1.5,
  torsoH: 8,
  shoulderX: 5.7,
  shoulderY: 7,
  upperArmLen: 4,
  forearmLen: 4,
};

const GLYPHS: Record<Exclude<Emblem, 'none'>, string[]> = {
  bolt: ['...##.', '..##..', '.####.', '..##..', '.##...', '.#....'],
  snowflake: ['.#..#.', '#.##.#', '.####.', '.####.', '#.##.#', '.#..#.'],
  paw: ['.#..#.', '......', '#.##.#', '.####.', '.####.', '..##..'],
  star: ['..##..', '######', '.####.', '.####.', '.#..#.', '#....#'],
  heart: ['......', '.#..#.', '######', '######', '.####.', '..##..'],
  leaf: ['...###', '..####', '.####.', '.###..', '#.#...', '#.....'],
  utensils: ['#.#..#', '#.#.##', '###.##', '.#..##', '.#...#', '.#...#'],
  pixel: ['..##..', '.#..#.', '#.##.#', '#.##.#', '.#..#.', '..##..'],
  flame: ['..#...', '..##..', '.###.#', '.####.', '######', '.####.'],
  badge: ['.####.', '#....#', '#.##.#', '#.##.#', '#....#', '.####.'],
};

type Painter = (i: number, j: number, w: number, h: number) => number | undefined;

export class PlayerModel {
  readonly root = new THREE.Group();
  /** Visual node: model scale + step smoothing; never moves the physics body. */
  readonly visual = new THREE.Group();
  readonly bones = {} as Record<BoneName, THREE.Object3D>;
  readonly restPos = {} as Record<BoneName, THREE.Vector3>;
  readonly eggAttach = new THREE.Object3D();
  private geos: THREE.BufferGeometry[] = [];
  private texture!: THREE.CanvasTexture;
  private material!: THREE.MeshLambertMaterial;
  private glowMaterial!: THREE.MeshBasicMaterial;
  readonly variant: CharacterVariant;

  constructor(variant: CharacterVariant) {
    this.variant = variant;
    this.root.name = 'PlayerRoot';
    this.visual.scale.setScalar(MODEL_SCALE);
    this.root.add(this.visual);
    this.buildRig();
    this.buildMeshes();
  }

  private bone(name: BoneName, parent: THREE.Object3D, x: number, y: number, z: number): THREE.Object3D {
    const b = new THREE.Object3D();
    b.name = name;
    b.position.set(x * P, y * P, z * P);
    parent.add(b);
    this.bones[name] = b;
    this.restPos[name] = b.position.clone();
    return b;
  }

  private buildRig(): void {
    const pelvis = this.bone('pelvis', this.visual, 0, RIG.hipY, 0);
    const torso = this.bone('torso', pelvis, 0, RIG.torsoY, 0);
    const neck = this.bone('neck', torso, 0, RIG.torsoH, 0);
    this.bone('head', neck, 0, 0.5, 0);
    for (const s of ['L', 'R'] as const) {
      const sx = s === 'L' ? 1 : -1; // character's left is +x (faces +z)
      const sh = this.bone(`shoulder${s}`, torso, sx * RIG.shoulderX, RIG.shoulderY, 0);
      const ua = this.bone(`upperArm${s}`, sh, 0, 0, 0);
      const fa = this.bone(`forearm${s}`, ua, 0, -RIG.upperArmLen, 0);
      this.bone(`hand${s}`, fa, 0, -RIG.forearmLen, 0);
      const th = this.bone(`thigh${s}`, pelvis, sx * RIG.hipX, RIG.hipOffsetY, 0);
      const sh2 = this.bone(`lowerLeg${s}`, th, 0, -RIG.thighLen, 0);
      this.bone(`foot${s}`, sh2, 0, -RIG.shinLen, 0);
    }
    this.bone('backpack', torso, 0, 4, -2.6);
    this.bone('cape', torso, 0, 7.6, -2.7);
    this.eggAttach.name = 'eggAttach';
    torso.add(this.eggAttach);
    this.eggAttach.position.set(0, 3 * P, 7 * P);
  }

  // ---------------------------------------------------------------- meshes
  private buildMeshes(): void {
    const v = this.variant;
    const atlas = new AtlasBuilder(256);
    const A = atlas.size;
    const perBone = new Map<BoneName, THREE.BufferGeometry[]>();
    const glow = new Map<BoneName, THREE.BufferGeometry[]>();

    const add = (bone: BoneName, g: THREE.BufferGeometry, isGlow = false) => {
      const m = isGlow ? glow : perBone;
      if (!m.has(bone)) m.set(bone, []);
      m.get(bone)!.push(g);
    };

    /** Paint a face region w×h pixels. */
    const face = (w: number, h: number, base: number, painter?: Painter, noise = 0.06): Rect => {
      const r = atlas.alloc(w, h);
      fillNoise(atlas.ctx, r.x, r.y, w, h, base, noise, (base & 0xff) + w * 7 + h);
      if (painter) {
        for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
          const c = painter(i, j, w, h);
          if (c !== undefined) {
            atlas.ctx.fillStyle = shade(c, 0.96 + hash2(i + r.x, j + r.y, 7) * 0.08);
            atlas.ctx.fillRect(r.x + i, r.y + j, 1, 1);
          }
        }
      }
      return r;
    };

    /** Box in P units. faces: either color or explicit atlas faces. */
    const box = (bone: BoneName, w: number, h: number, d: number, x: number, y: number, z: number, faces: number | FaceRects, rot?: [number, number, number], isGlow = false) => {
      const fr = typeof faces === 'number' ? sameFaces(atlas.color(faces)) : faces;
      const g = atlasBox(w * P, h * P, d * P, fr, A);
      if (rot) {
        g.rotateX(rot[0]); g.rotateY(rot[1]); g.rotateZ(rot[2]);
      }
      g.translate(x * P, y * P, z * P);
      add(bone, g, isGlow);
    };


    // ---------------- HEAD (8P cube, 16px faces)
    const hairless = v.hairStyle === 'none';
    const hairRows = hairless ? 0 : 4;
    const skinDark = darken(v.skin, 0.86);
    const headFront = face(16, 16, v.skin, (i, j) => {
      // fringe
      if (!hairless) {
        if (j < 3) return v.hair;
        if (j === 3) {
          if (v.hairStyle === 'swept') return i < 11 ? v.hair : undefined;
          if (v.hairStyle === 'spiky' || v.hairStyle === 'flame') return i % 3 !== 1 ? (v.hair2 && i % 2 ? v.hair2 : v.hair) : undefined;
          if (v.hairStyle === 'curly' || v.hairStyle === 'afro') return i % 2 === 0 ? v.hair : undefined;
          return i < 2 || i > 13 || (i > 4 && i < 9) ? v.hair : undefined;
        }
        if (j === 4 && v.hairStyle === 'swept' && i < 6) return v.hair;
        if ((j === 4 || j === 5) && (i === 0 || i === 15) && v.hairStyle !== 'afro') return v.hair;
      }
      // eyebrows
      if (j === 6 && ((i >= 3 && i <= 5) || (i >= 10 && i <= 12))) return darken(hairless ? 0x3a2a1a : v.hair, 0.7);
      // eyes (3 wide x 3 tall)
      const inL = i >= 3 && i <= 5, inR = i >= 10 && i <= 12;
      if ((inL || inR) && j >= 7 && j <= 9) {
        const ci = inL ? i - 3 : i - 10;
        const pupilCol = inL ? ci >= 1 : ci <= 1; // look slightly inward
        if (j === 7 && ci === (inL ? 2 : 0)) return 0xffffff;
        if (j >= 8 && pupilCol) return v.eyes;
        if (j === 7 && pupilCol) return lighten(v.eyes, 1.6);
        return 0xf8f8f8;
      }
      // cheeks
      if (j === 10 && (i === 2 || i === 3 || i === 12 || i === 13)) return blend(v.skin, 0xf07a7a, 0.45);
      if (v.freckles && j === 10 && (i === 4 || i === 11)) return darken(v.skin, 0.72);
      if (v.freckles && j === 11 && (i === 3 || i === 12)) return darken(v.skin, 0.72);
      if (v.facePaint && (j === 10 || j === 11) && (i === 1 || i === 14)) return v.facePaint;
      // nose
      if (j === 10 && (i === 7 || i === 8)) return skinDark;
      // mouth (smile)
      if (j === 12 && i >= 6 && i <= 9) return 0x7a2a2a;
      if (j === 11 && (i === 5 || i === 10)) return 0x7a2a2a;
      if (j === 13 && (i === 7 || i === 8)) return 0xd85a5a;
      return undefined;
    });
    const headSide = (frontLeft: boolean) => face(16, 16, v.skin, (i, j) => {
      if (hairless) return undefined;
      const fromFront = frontLeft ? i : 15 - i;
      if (j < hairRows + 1) return v.hair;
      if (fromFront > 6 && j < 11) return v.hair2 && j % 3 === 0 ? v.hair2 : v.hair;
      if (fromFront > 9 && j < 14) return v.hair;
      if (fromFront >= 4 && fromFront <= 5 && j >= 7 && j <= 9) return skinDark; // ear
      if (fromFront < 2 && j < 6) return v.hair; // sideburn
      return undefined;
    });
    const headBack = face(16, 16, hairless ? v.skin : v.hair, (_i, j) => (hairless ? undefined : j > 13 ? v.skin : v.hair2 && j % 4 === 1 ? v.hair2 : undefined));
    const headTop = face(16, 16, hairless ? v.skin : v.hair, v.hair2 ? (i, j) => ((i + j) % 5 === 0 ? v.hair2 : undefined) : undefined);
    const headBottom = face(16, 16, skinDark);
    box('head', 8, 8, 8, 0, 4, 0, [headSide(true), headSide(false), headTop, headBottom, headFront, headBack]);
    box('neck', 3.4, 1.2, 3.4, 0, 0.2, 0, skinDark);

    this.buildHair(box);
    this.buildHeadwear(box);

    // ---------------- TORSO (9 x 8 x 5)
    const glyph = v.emblem !== 'none' ? GLYPHS[v.emblem] : null;
    const torsoFront = face(18, 16, v.overalls ? v.shirt : v.jacket, (i, j) => {
      if (v.overalls) {
        if (i >= 4 && i <= 13 && j >= 6) {
          if (glyph && i >= 6 && i <= 11 && j >= 8 && j <= 13) { const g = glyph[j - 8][i - 6]; if (g === '#') return v.emblemColor; }
          if ((i === 5 || i === 12) && j === 7) return 0xe8c040;
          return v.jacket;
        }
        if ((i === 4 || i === 5 || i === 12 || i === 13) && j < 6) return v.jacket;
        return undefined;
      }
      if (v.armor) {
        if (j === 0 || j === 15 || i === 0 || i === 17) return v.jacketTrim;
        if (i >= 5 && i <= 12 && j >= 3 && j <= 11) return j % 4 === 3 ? darken(v.jacket, 0.8) : lighten(v.jacket, 1.12);
        if ((i === 3 || i === 14) && j % 3 === 0) return 0xd8d8d8;
        return undefined;
      }
      const openW = v.coat ? 4 : 3; // half-width of opening
      const inOpen = Math.abs(i - 8.5) < openW;
      if (j <= 1 && !inOpen) return v.jacketTrim; // collar
      if (inOpen) {
        if (glyph && j >= 4 && j <= 9) {
          const gi = i - 6; if (gi >= 0 && gi < 6) { const g = glyph[j - 4][gi]; if (g === '#') return v.emblemColor; }
        }
        if (j === 0) return darken(v.shirt, 0.85);
        return v.shirt;
      }
      if (Math.abs(i - 8.5) < openW + 1) return v.jacketTrim; // lapel/zip edge
      if ((i === 2 || i === 3 || i === 14 || i === 15) && j >= 2 && j <= 15) return darken(v.backpack, 0.75); // straps
      if (j >= 10 && j <= 12 && ((i >= 0 && i <= 1) || (i >= 16))) return darken(v.jacket, 0.82);
      if (j === 15) return v.jacketTrim;
      return undefined;
    });
    const torsoBack = face(18, 16, v.overalls ? v.shirt : v.jacket, (i, j) => (j === 15 || (v.overalls && (i === 5 || i === 12))) ? (v.overalls ? v.jacket : v.jacketTrim) : undefined);
    const torsoSide = face(10, 16, v.overalls ? v.shirt : v.jacket, (_i, j) => (j === 15 ? (v.overalls ? v.jacket : v.jacketTrim) : j < 2 ? darken(v.jacket, 0.9) : undefined));
    const torsoTop = face(18, 10, v.overalls ? v.shirt : v.jacket, (i) => (i >= 6 && i <= 11 ? v.shirt : i === 2 || i === 3 || i === 14 || i === 15 ? darken(v.backpack, 0.75) : undefined));
    box('torso', 9, 8, 5, 0, 4, 0, [torsoSide, torsoSide, torsoTop, torsoTop, torsoFront, torsoBack]);

    if (v.scarf) {
      box('torso', 9.6, 1.6, 5.6, 0, 8.0, 0, v.scarf);
      box('torso', 2, 4, 1, 2, 6, 3, darken(v.scarf, 0.9), [0.15, 0, 0.12]);
    }
    if (v.furCollar) {
      box('torso', 10.4, 2.2, 6.2, 0, 7.8, 0, v.furCollar);
    }
    if (v.armor) {
      box('torso', 7, 5, 1, 0, 4.5, 2.8, v.jacketTrim);
      box('torso', 5, 3, 1.2, 0, 4.5, 3.1, darken(v.jacket, 0.85));
    }
    if (v.cape) {
      box('cape', 9.6, 11, 0.7, 0, -5.5, 0, v.cape);
      box('cape', 10, 1, 1, 0, 0, 0.2, darken(v.cape, 0.8));
    }

    // ---------------- BACKPACK
    if (v.tank) {
      box('backpack', 3.4, 9, 3.4, 1.9, 0, -0.6, 0xd8d8e0);
      box('backpack', 3.4, 9, 3.4, -1.9, 0, -0.6, 0xc0c4cc);
      box('backpack', 7.8, 1.2, 3.8, 0, 2.5, -0.6, v.backpack);
      box('backpack', 1.4, 1.6, 1.4, 1.9, 5.2, -0.6, 0x3a3a46);
    } else {
      const bpFace = face(14, 14, v.backpack, (i, j) => {
        if (j < 5) return darken(v.backpack, 0.85); // flap
        if (j === 5 && (i === 6 || i === 7)) return 0xd8b040; // buckle
        if (j >= 8 && j <= 12 && i >= 3 && i <= 10) return j === 8 ? darken(v.backpack, 0.7) : lighten(v.backpack, 1.08); // pocket
        return undefined;
      });
      const bpSide = face(8, 14, darken(v.backpack, 0.92));
      box('backpack', 7, 7, 4, 0, 0, -1.4, [bpSide, bpSide, atlas.color(darken(v.backpack, 0.9)), atlas.color(darken(v.backpack, 0.8)), bpSide, bpFace]);
      if (v.bedroll) {
        const br = face(18, 6, v.bedroll, (i) => (i === 3 || i === 14 ? darken(v.bedroll!, 0.6) : undefined));
        box('backpack', 9, 3, 3, 0, 4.6, -1.4, sameFaces(br));
      }
    }
    if (v.swords) {
      box('backpack', 1, 12, 0.6, 0, 1, -3.8, 0xb8c0c8, [0, 0, 0.7]);
      box('backpack', 1, 12, 0.6, 0, 1, -4.2, 0xb8c0c8, [0, 0, -0.7]);
      box('backpack', 1.6, 3, 1, -3.2, 5.2, -3.8, 0x3a2a1a, [0, 0, 0.7]);
      box('backpack', 1.6, 3, 1, 3.2, 5.2, -4.2, 0x3a2a1a, [0, 0, -0.7]);
    }

    // ---------------- PELVIS (belt + hips)
    const pelvisFront = face(18, 6, v.pants, (i, j) => {
      if (v.coat && j < 6 && (i < 6 || i > 11)) return v.jacket;
      if (j <= 1) return (i === 8 || i === 9) ? 0xe0b840 : v.belt;
      return v.overalls ? v.jacket : undefined;
    });
    const pelvisSide = face(10, 6, v.overalls ? v.jacket : v.pants, (_i, j) => (j <= 1 ? v.belt : v.coat ? v.jacket : undefined));
    const pelvisBack = face(18, 6, v.overalls ? v.jacket : v.pants, (_i, j) => (j <= 1 ? v.belt : v.coat ? v.jacket : undefined));
    box('pelvis', 8.6, 3, 4.8, 0, 0.3, 0, [pelvisSide, pelvisSide, atlas.color(v.pants), atlas.color(v.pants), pelvisFront, pelvisBack]);
    if (v.rope) {
      box('pelvis', 1, 3, 3, 4.8, -0.6, 0, 0xc8a060);
      box('pelvis', 1.2, 1, 3.6, 4.8, -2.2, 0, 0xb08a4a);
    }

    // ---------------- ARMS
    for (const s of ['L', 'R'] as const) {
      const ua = face(8, 10, v.jacket, (_i, j) => (j === 0 ? v.jacketTrim : undefined));
      box(`upperArm${s}`, 3.4, 4.6, 3.6, 0, -2, 0, sameFaces(ua));
      const fa = face(8, 10, v.overalls ? v.skin : v.jacket, (_i, j) => (j >= 8 ? (v.overalls ? v.skin : v.jacketTrim) : undefined));
      box(`forearm${s}`, 3.2, 4.4, 3.4, 0, -2, 0, sameFaces(fa));
      const hand = face(8, 6, v.gloves, (i, j) => (j >= 4 && i % 2 === 1 ? darken(v.gloves, 0.8) : undefined));
      box(`hand${s}`, 3.4, 2.8, 3.6, 0, -1.3, 0.1, sameFaces(hand));
      if (v.armor) box(`upperArm${s}`, 4.4, 2, 4.6, 0, -0.4, 0, v.jacketTrim);
      if (v.coat) {
        // coat tails ride on the thighs so they never clip through legs
        box(`thigh${s}`, 4.6, 5, 4.8, 0, -1.8, 0, v.jacket);
        box(`thigh${s}`, 4.7, 0.8, 4.9, 0, -4.2, 0, v.jacketTrim);
      }
    }

    // ---------------- LEGS
    for (const s of ['L', 'R'] as const) {
      const outer = s === 'L';
      const thSide = (isOuter: boolean) => face(8, 12, v.pants, (i, j) => {
        if (v.shorts && j > 7) return v.skin;
        if (isOuter && !v.shorts && j >= 4 && j <= 8 && i >= 2 && i <= 5) return j === 4 ? darken(v.pants, 0.7) : lighten(v.pants, 1.1); // cargo pocket
        return undefined;
      });
      const thFront = face(8, 12, v.pants, (_i, j) => (v.shorts && j > 7 ? v.skin : undefined));
      box(`thigh${s}`, 3.9, 6.4, 4, 0, -3, 0, [thSide(outer), thSide(!outer), atlas.color(v.pants), atlas.color(v.pants), thFront, thFront]);
      const shin = face(8, 10, v.shorts ? v.skin : v.pants, (_i, j) => (!v.shorts && j === 0 ? darken(v.pants, 0.85) : undefined));
      box(`lowerLeg${s}`, 3.7, 5.4, 3.8, 0, -2.6, 0, sameFaces(shin));
      // Boot: cuff + foot
      const bootSide = face(12, 6, v.boots, (_i, j) => (j >= 5 ? v.soles : j === 0 ? lighten(v.boots, 1.15) : undefined));
      const bootFront = face(8, 6, v.boots, (i, j) => (j >= 5 ? v.soles : j >= 1 && j <= 3 && (i === 3 || i === 4) ? 0xe8e0d0 : undefined));
      const bootTop = face(8, 12, v.boots, (i, j) => (j < 6 && j % 2 === 0 && i >= 2 && i <= 5 ? 0xe8e0d0 : undefined));
      box(`foot${s}`, 4.2, 2.6, 5.6, 0, -0.2, 0.8, [bootSide, bootSide, bootTop, atlas.color(v.soles), bootFront, bootFront]);
      box(`lowerLeg${s}`, 4.1, 1.8, 4.2, 0, -4.2, 0, v.boots);
      if (v.flippers) box(`foot${s}`, 4.8, 0.6, 5, 0, -1.2, 4.4, 0xf2c230);
    }

    // ---------------- Build meshes
    this.texture = atlas.texture();
    this.material = new THREE.MeshLambertMaterial({ map: this.texture });
    this.glowMaterial = new THREE.MeshBasicMaterial({ color: 0xfff2a0 });
    for (const [bone, list] of perBone) {
      const g = mergeGeometries(list, false)!;
      list.forEach((x) => x.dispose());
      this.geos.push(g);
      const mesh = new THREE.Mesh(g, this.material);
      mesh.castShadow = true;
      mesh.receiveShadow = false;
      mesh.name = `${bone}_mesh`;
      this.bones[bone].add(mesh);
    }
    for (const [bone, list] of glow) {
      const g = mergeGeometries(list, false)!;
      list.forEach((x) => x.dispose());
      this.geos.push(g);
      const mesh = new THREE.Mesh(g, this.glowMaterial);
      this.bones[bone].add(mesh);
    }
  }

  // -------------------------------------------------------------- hair
  private buildHair(box: (bone: BoneName, w: number, h: number, d: number, x: number, y: number, z: number, faces: number | FaceRects, rot?: [number, number, number], isGlow?: boolean) => void): void {
    const v = this.variant;
    const h = v.hair, h2 = v.hair2 ?? lighten(v.hair, 1.15);
    const hatCovers = ['hood', 'catHood', 'furHood', 'helmet', 'chef', 'explorer', 'cowboy', 'tricorn', 'straw', 'cap'].includes(v.hat);
    const cap = () => {
      if (!hatCovers) box('head', 8.6, 1.4, 8.6, 0, 8.4, 0, h);
      box('head', 8.6, 4, 1, 0, 6, -4.1, h); // back hair overhang
    };
    switch (v.hairStyle) {
      case 'none':
        return;
      case 'short':
        cap();
        if (!hatCovers) box('head', 8.6, 1.2, 1, 0, 7.6, 4.1, h);
        return;
      case 'swept':
        cap();
        box('head', 6, 1.6, 1.4, -1.3, 7.9, 4.2, h, [0, 0, 0.12]);
        box('head', 3, 1.6, 4, 2.6, 9.4, 1.8, darken(h, 0.9), [0.3, 0, -0.25]);
        box('head', 2.4, 1.2, 3, -2.2, 9.3, 0.4, h, [0.2, 0, 0.2]);
        box('head', 1, 4, 3, -4.4, 6.4, 1.2, h);
        box('head', 1, 4, 3, 4.4, 6.4, 1.2, h);
        return;
      case 'spiky':
      case 'flame': {
        cap();
        const tall = v.hairStyle === 'flame' ? 1.5 : 1;
        const spikes: Array<[number, number, number, number, number]> = [
          [0, 10, 0.5, 0, 0], [-2.6, 9.6, 1.6, 0.35, 0.4], [2.6, 9.6, 1.6, 0.35, -0.4],
          [-2.4, 9.4, -2, -0.4, 0.4], [2.4, 9.4, -2, -0.4, -0.4], [0, 9.6, -2.6, -0.5, 0],
          [0, 9.2, 3.2, 0.6, 0], [-3.6, 8.4, 2.8, 0.5, 0.8], [3.6, 8.4, 2.8, 0.5, -0.8],
        ];
        spikes.forEach(([x, y, z, rx, rz], i) => {
          box('head', 3, 2.6 * tall, 3, x, y, z, i % 2 ? h : h2, [rx, 0, rz]);
          box('head', 1.6, 1.8 * tall, 1.6, x + Math.sin(rz) * -1.6, y + 1.8 * tall, z + Math.sin(rx) * 1.6, v.hairStyle === 'flame' ? (v.hair2 ?? 0xf2c230) : h, [rx, 0, rz]);
        });
        return;
      }
      case 'ponytail':
        cap();
        box('head', 8.6, 1.2, 1, 0, 7.6, 4.1, h);
        box('head', 2.2, 2.2, 2, 0, 7.4, -5, 0xf2c230);
        box('head', 3, 3, 3, 0, 7.2, -6.6, h, [0.5, 0, 0]);
        box('head', 2.6, 4, 2.6, 0, 4.6, -7.8, h, [0.25, 0, 0]);
        box('head', 2, 3, 2, 0, 1.8, -8.2, h2);
        return;
      case 'buns':
        cap();
        box('head', 8.6, 1.2, 1, 0, 7.6, 4.1, h);
        box('head', 3.6, 3.6, 3.6, -3.4, 9.6, -0.6, h);
        box('head', 3.6, 3.6, 3.6, 3.4, 9.6, -0.6, h);
        box('head', 1.2, 4, 1.2, -4.3, 5, 3.4, h);
        box('head', 1.2, 4, 1.2, 4.3, 5, 3.4, h);
        return;
      case 'curly':
        cap();
        for (let i = 0; i < 9; i++) {
          const a = (i / 9) * Math.PI * 2;
          box('head', 2.8, 2.6, 2.8, Math.cos(a) * 3.6, 8.8 + (i % 2) * 0.6, Math.sin(a) * 3.6, i % 2 ? h : darken(h, 0.85));
        }
        box('head', 4, 2, 4, 0, 9.8, 0, h);
        return;
      case 'afro':
        box('head', 11, 6, 11, 0, 9.2, -0.6, h);
        box('head', 9, 2, 9, 0, 12.6, -0.6, h);
        box('head', 12, 4, 8, 0, 9, -0.6, darken(h, 0.9));
        box('head', 8, 4, 12, 0, 9, -0.6, darken(h, 0.9));
        box('head', 10.4, 6, 3, 0, 5, -4.2, h);
        return;
      case 'braids':
        cap();
        box('head', 8.6, 1.2, 1, 0, 7.6, 4.1, h);
        for (const sx of [-1, 1]) {
          for (let k = 0; k < 4; k++) box('head', 2, 2, 2, sx * 4.6, 4 - k * 2, 2.2, k % 2 ? h : darken(h, 0.85));
          box('head', 1.6, 1, 1.6, sx * 4.6, -3.4, 2.2, 0x6aa8e0);
        }
        return;
      case 'long':
        cap();
        box('head', 8.6, 1.2, 1, 0, 7.6, 4.1, h);
        box('head', 9.4, 11, 1.6, 0, 3, -4.4, h);
        box('head', 1.4, 9, 6, -4.6, 3.6, -0.6, h2);
        box('head', 1.4, 9, 6, 4.6, 3.6, -0.6, h2);
        if (v.flower) box('head', 2, 2, 1, 3.4, 7.8, 4.4, v.flower);
        return;
    }
  }

  // -------------------------------------------------------------- hats & face gear
  private buildHeadwear(box: (bone: BoneName, w: number, h: number, d: number, x: number, y: number, z: number, faces: number | FaceRects, rot?: [number, number, number], isGlow?: boolean) => void): void {
    const v = this.variant;
    const c = v.hatColor ?? 0x8a5a2e, c2 = v.hatColor2 ?? darken(c, 0.7);
    const hood = (trim: number, thick = 1.2) => {
      box('head', 9.8, 1.4, 9.8, 0, 8.6, -0.2, c);
      box('head', 9.8, 9.2, 1.4, 0, 4.2, -4.6, c);
      box('head', 1.4, 9.2, 9.2, -4.6, 4.2, -0.2, c);
      box('head', 1.4, 9.2, 9.2, 4.6, 4.2, -0.2, c);
      box('head', 9.8, thick, thick, 0, 8.4, 4.5, trim);
      box('head', thick, 8.4, thick, -4.5, 4.4, 4.5, trim);
      box('head', thick, 8.4, thick, 4.5, 4.4, 4.5, trim);
    };
    switch (v.hat) {
      case 'explorer':
        box('head', 13, 0.8, 13, 0, 8.3, 0, c);
        box('head', 9, 3.6, 9, 0, 10.4, 0, c);
        box('head', 9.2, 1, 9.2, 0, 9.2, 0, c2);
        box('head', 7, 0.8, 7, 0, 12.4, 0, darken(c, 0.92));
        break;
      case 'cowboy':
        box('head', 13, 0.8, 12, 0, 8.4, 0, c);
        box('head', 2, 0.8, 12, -7, 9.2, 0, c, [0, 0, 0.5]);
        box('head', 2, 0.8, 12, 7, 9.2, 0, c, [0, 0, -0.5]);
        box('head', 8.4, 4, 8, 0, 10.6, 0, c);
        box('head', 8.6, 1, 8.2, 0, 9.4, 0, c2);
        box('head', 3, 1, 6, 0, 12.6, 0, darken(c, 0.85));
        break;
      case 'straw':
        box('head', 15, 0.7, 15, 0, 8.4, 0, c);
        box('head', 8.6, 3, 8.6, 0, 10.2, 0, c);
        box('head', 8.8, 1, 8.8, 0, 9.2, 0, 0x4a9a3a);
        if (v.flower) {
          box('head', 2.4, 2.4, 1, 3.4, 9.6, 4.6, v.flower);
          box('head', 1, 1, 1.2, 3.4, 9.6, 4.8, 0xf2d230);
          box('head', 2, 2, 1, 1.4, 9.4, 4.6, 0xf8f8f8);
        }
        break;
      case 'tricorn':
        box('head', 12, 1, 5, 0, 9, 3.4, c, [0.35, 0, 0]);
        box('head', 5, 1, 12, -4.4, 9, -0.6, c, [0, 0.55, -0.35]);
        box('head', 5, 1, 12, 4.4, 9, -0.6, c, [0, -0.55, 0.35]);
        box('head', 9, 3.6, 9, 0, 10.4, 0, c);
        box('head', 12.2, 0.5, 0.6, 0, 9.6, 5.4, c2, [0.35, 0, 0]);
        box('head', 2.4, 2.4, 0.6, 0, 10.8, 4.6, 0xf2f2f2);
        if (v.feather) {
          box('head', 1.4, 7, 1, -3.4, 13, -0.4, v.feather, [-0.3, 0, 0.5]);
          box('head', 0.8, 5, 1.2, -4.2, 13.4, -1.4, darken(v.feather, 0.8), [-0.3, 0, 0.6]);
        }
        break;
      case 'chef':
        box('head', 9, 2.4, 9, 0, 9, 0, c);
        box('head', 10.4, 5, 10.4, 0, 12.4, 0, c);
        box('head', 4, 3, 4, -3, 14.8, -2, darken(c, 0.96));
        box('head', 4, 3, 4, 3, 14.8, 2, darken(c, 0.96));
        box('head', 4, 3, 4, 2, 15.2, -2.4, c);
        break;
      case 'cap':
        box('head', 9, 2.8, 9, 0, 9.2, 0, c);
        box('head', 8, 0.8, 4.6, 0, 8.2, 6, darken(c, 0.85));
        box('head', 3.6, 2, 0.4, 0, 9.4, 4.6, c2);
        box('head', 1.6, 1, 0.5, 0, 10.2, 4.65, 0x5a8a3a);
        break;
      case 'helmet':
        box('head', 10, 1, 10, 0, 8.4, 0, darken(c, 0.85));
        box('head', 9.4, 4, 9.4, 0, 10.4, 0, c);
        box('head', 7, 1, 7, 0, 12.8, 0, c);
        box('head', 3.2, 3.2, 1.6, 0, 10.2, 5, 0x3a3a42);
        box('head', 2.2, 2.2, 0.6, 0, 10.2, 5.9, c2, undefined, true);
        break;
      case 'hood':
        hood(c2, 0.8);
        break;
      case 'catHood':
        hood(c, 1);
        box('head', 3, 3, 1.6, -3, 10.6, 0.4, c, [0, 0, 0.3]);
        box('head', 3, 3, 1.6, 3, 10.6, 0.4, c, [0, 0, -0.3]);
        box('head', 1.6, 1.6, 0.6, -3, 10.6, 1.3, c2, [0, 0, 0.3]);
        box('head', 1.6, 1.6, 0.6, 3, 10.6, 1.3, c2, [0, 0, -0.3]);
        break;
      case 'furHood':
        hood(c2, 2);
        box('head', 11, 2.4, 2.4, 0, 9, 4.2, c2);
        break;
      case 'none':
        break;
    }

    const ec = v.eyewearColor ?? 0x3a3a46;
    switch (v.eyewear) {
      case 'gogglesUp':
      case 'gogglesDown': {
        const y = v.eyewear === 'gogglesUp' ? 8.4 : 5;
        const lens = v.eyewear === 'gogglesDown' ? (ec === 0x3ab8f0 ? 0x6ad8ff : 0xf0a830) : 0x7ad0f0;
        box('head', 8.6, 1.4, 8.6, 0, y, 0, ec);
        for (const sx of [-1, 1]) {
          box('head', 3.4, 2.8, 1.2, sx * 2, y, 4.5, ec);
          box('head', 2.4, 1.8, 0.4, sx * 2, y, 5.15, lens);
        }
        break;
      }
      case 'glasses':
        for (const sx of [-1, 1]) {
          box('head', 3, 0.5, 0.5, sx * 2.3, 5.6, 4.25, ec);
          box('head', 3, 0.5, 0.5, sx * 2.3, 3.4, 4.25, ec);
          box('head', 0.5, 2.6, 0.5, sx * 3.8, 4.5, 4.25, ec);
          box('head', 0.5, 2.6, 0.5, sx * 0.8, 4.5, 4.25, ec);
          box('head', 0.4, 0.5, 4, sx * 4.2, 5.4, 2.2, ec);
        }
        break;
      case 'eyepatch':
        box('head', 2.8, 2.6, 0.5, -2.3, 4.4, 4.25, ec);
        box('head', 8.6, 0.6, 8.6, 0, 6, 0, ec, [0, 0, 0.18]);
        break;
      case 'diveMask':
        box('head', 8.6, 1.2, 8.6, 0, 4.6, 0, 0x2a2a32);
        box('head', 7.4, 3.6, 1.2, 0, 4.6, 4.6, ec);
        box('head', 6.4, 2.6, 0.4, 0, 4.6, 5.25, 0x8ad8f8);
        box('head', 1, 7, 1, 4.6, 6, 2.6, 0xf2c230);
        box('head', 1.4, 1.4, 1.4, 4.6, 9.6, 2.6, 0xf07a1e);
        break;
      case 'none':
        break;
    }
    if (v.headband) {
      box('head', 8.6, 1.4, 8.6, 0, 7, 0, v.headband);
      box('head', 1.2, 3, 0.8, -1, 6, -4.6, v.headband, [0.3, 0, 0.4]);
    }
    if (v.headphones) {
      box('head', 9.6, 1, 2, 0, 9.4, 0, v.headphones);
      box('head', 1, 4, 2, -4.8, 7.6, 0, v.headphones);
      box('head', 1, 4, 2, 4.8, 7.6, 0, v.headphones);
      box('head', 1.6, 3.4, 3.4, -5, 4.6, 0, 0x5ad8f0);
      box('head', 1.6, 3.4, 3.4, 5, 4.6, 0, 0x5ad8f0);
    }
    if (v.mask) {
      box('head', 8.4, 3.8, 0.6, 0, 2, 4.2, v.mask);
      box('head', 0.6, 3.8, 8.4, -4.2, 2, 0, v.mask);
      box('head', 0.6, 3.8, 8.4, 4.2, 2, 0, v.mask);
    }
    if (v.mustache) {
      box('head', 5, 1.1, 0.6, 0, 2.7, 4.3, v.mustache);
      box('head', 1.2, 1.6, 0.6, -2.8, 2.2, 4.3, v.mustache);
      box('head', 1.2, 1.6, 0.6, 2.8, 2.2, 4.3, v.mustache);
    }
  }

  /** World position of a hand's palm centre. */
  handWorld(side: 'L' | 'R', out: THREE.Vector3): THREE.Vector3 {
    const h = this.bones[side === 'L' ? 'handL' : 'handR'];
    out.set(0, -1.3 * P, 0.1 * P);
    return h.localToWorld(out);
  }

  dispose(): void {
    this.geos.forEach((g) => g.dispose());
    this.texture.dispose();
    this.material.dispose();
    this.glowMaterial.dispose();
    this.root.removeFromParent();
  }
}

export function darken(hex: number, f: number): number {
  const r = Math.round(((hex >> 16) & 255) * f), g = Math.round(((hex >> 8) & 255) * f), b = Math.round((hex & 255) * f);
  return (Math.min(255, r) << 16) | (Math.min(255, g) << 8) | Math.min(255, b);
}
export function lighten(hex: number, f: number): number {
  return darken(hex, f);
}
export function blend(a: number, b: number, t: number): number {
  const ar = (a >> 16) & 255, ag = (a >> 8) & 255, ab = a & 255;
  const br = (b >> 16) & 255, bg = (b >> 8) & 255, bb = b & 255;
  return (Math.round(ar + (br - ar) * t) << 16) | (Math.round(ag + (bg - ag) * t) << 8) | Math.round(ab + (bb - ab) * t);
}
