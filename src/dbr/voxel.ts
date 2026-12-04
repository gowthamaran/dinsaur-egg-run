import * as THREE from 'three';
import { Rng } from './rng';

/** Original voxel construction helpers: everything is built from boxes and a procedural pixel atlas. */
const matCache = new Map<number, THREE.MeshLambertMaterial>();
export function mat(color: number): THREE.MeshLambertMaterial {
  let m = matCache.get(color);
  if (!m) { m = new THREE.MeshLambertMaterial({ color }); matCache.set(color, m); }
  return m;
}
const boxGeo = new THREE.BoxGeometry(1, 1, 1);
export function box(w: number, h: number, d: number, color: number, x = 0, y = 0, z = 0, parent?: THREE.Object3D): THREE.Mesh {
  const m = new THREE.Mesh(boxGeo, mat(color));
  m.scale.set(w, h, d);
  m.position.set(x, y, z);
  m.castShadow = true;
  parent?.add(m);
  return m;
}

/** Procedural nearest-filtered pixel texture (original; no external art). */
export function pixelTexture(base: number, accents: number[], seed: number, repeat = 1): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 16;
  const g = c.getContext('2d')!;
  const r = new Rng(seed);
  g.fillStyle = '#' + base.toString(16).padStart(6, '0');
  g.fillRect(0, 0, 16, 16);
  for (let i = 0; i < 70; i++) {
    g.fillStyle = '#' + r.pick(accents).toString(16).padStart(6, '0');
    g.fillRect(Math.floor(r.next() * 16), Math.floor(r.next() * 16), 1, 1);
  }
  const t = new THREE.CanvasTexture(c);
  t.magFilter = THREE.NearestFilter;
  t.minFilter = THREE.NearestFilter;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeat, repeat);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export interface Humanoid { root: THREE.Group; body: THREE.Group; armL: THREE.Mesh; armR: THREE.Mesh; legL: THREE.Mesh; legR: THREE.Mesh; head: THREE.Mesh }
const SKIN = [0xf1c9a5, 0xe0ac84, 0xc68a60, 0x8d5a3b];
const HAIR = [0x5a3418, 0x2a1a10, 0xd23a2a, 0xe8c050, 0x3a2a4a];
const SHIRT = [0x4a8ae0, 0xe85a9a, 0xf0c030, 0x5ac05a, 0x9a6ae0, 0xf08a3a];

/** Chibi voxel person; `adult` makes partner proportions, `seed` varies hair/clothes/palette. */
export function makeHumanoid(seed: number, adult: boolean): Humanoid {
  const r = new Rng(seed);
  const skin = r.pick(SKIN), hair = r.pick(HAIR), shirt = r.pick(SHIRT);
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);
  const s = adult ? 1 : 1;
  const legL = box(0.28, 0.6 * s, 0.28, 0x3a3a5a, -0.17, 0.3 * s, 0, body);
  const legR = box(0.28, 0.6 * s, 0.28, 0x3a3a5a, 0.17, 0.3 * s, 0, body);
  box(0.7, 0.75 * s, 0.4, shirt, 0, 0.97 * s, 0, body);
  const armL = box(0.22, 0.65 * s, 0.22, skin, -0.47, 1.0 * s, 0, body);
  const armR = box(0.22, 0.65 * s, 0.22, skin, 0.47, 1.0 * s, 0, body);
  const head = box(0.62, 0.62, 0.58, skin, 0, 1.68 * s, 0, body);
  box(0.66, 0.24, 0.62, hair, 0, 1.95 * s, -0.02, body);
  box(0.66, 0.5, 0.18, hair, 0, 1.75 * s, -0.22, body);
  box(0.09, 0.09, 0.05, 0x1a1a2a, -0.14, 1.7 * s, 0.3, body);
  box(0.09, 0.09, 0.05, 0x1a1a2a, 0.14, 1.7 * s, 0.3, body);
  if (r.next() > 0.5) box(0.18, 0.18, 0.1, 0xffffff, 0.3, 2.05 * s, 0.1, body); // hair flower/clip
  return { root, body, armL, armR, legL, legR, head };
}

export interface Dino { root: THREE.Group; sling: THREE.Object3D; head: THREE.Group; tail: THREE.Group; legs: THREE.Mesh[] }
/** Original "Mossback": low barrel body, moss-green back plates, long swaying tail, padded back sling socket. */
export function makeDino(color = 0x6a9a4a, belly = 0xd8cfa0, plate = 0xc9a43a): Dino {
  const root = new THREE.Group();
  box(2.0, 1.1, 1.3, color, 0, 1.25, 0, root);
  box(1.6, 0.5, 1.1, belly, 0, 0.85, 0, root);
  for (let i = 0; i < 4; i++) box(0.35, 0.4, 0.2, plate, -0.6 + i * 0.4, 1.95 - (i % 2) * 0.1, 0, root);
  const head = new THREE.Group();
  head.position.set(1.25, 1.55, 0);
  root.add(head);
  box(0.8, 0.7, 0.75, color, 0.2, 0, 0, head);
  box(0.5, 0.35, 0.6, belly, 0.55, -0.15, 0, head);
  box(0.12, 0.12, 0.1, 0x1a1a1a, 0.4, 0.15, 0.4, head);
  box(0.12, 0.12, 0.1, 0x1a1a1a, 0.4, 0.15, -0.4, head);
  const tail = new THREE.Group();
  tail.position.set(-1.0, 1.2, 0);
  root.add(tail);
  box(1.0, 0.7, 0.7, color, -0.5, 0, 0, tail);
  box(0.9, 0.45, 0.45, color, -1.4, -0.05, 0, tail);
  box(0.7, 0.28, 0.28, plate, -2.1, -0.1, 0, tail);
  const legs: THREE.Mesh[] = [];
  for (const [x, z] of [[0.6, 0.45], [0.6, -0.45], [-0.6, 0.45], [-0.6, -0.45]]) legs.push(box(0.4, 0.8, 0.4, color, x, 0.4, z, root));
  const sling = new THREE.Object3D();
  sling.position.set(-0.1, 2.0, 0);   // padded back pose: child rests supported, face up
  root.add(sling);
  box(1.0, 0.18, 0.8, 0xe86a8a, -0.1, 1.82, 0, root); // soft sling pad
  return { root, sling, head, tail, legs };
}

export function tree(x: number, z: number, h = 4, parent?: THREE.Object3D): THREE.Group {
  const g = new THREE.Group();
  box(0.7, h, 0.7, 0x7a5230, 0, h / 2, 0, g);
  box(3, 1.6, 3, 0x4a9a3a, 0, h + 0.5, 0, g);
  box(2, 1.2, 2, 0x5ab04a, 0, h + 1.7, 0, g);
  g.position.set(x, 0, z);
  parent?.add(g);
  return g;
}
