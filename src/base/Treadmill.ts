import * as THREE from 'three';
import { BoxBatch, propMaterial, makeLabel, setLabel } from '../core/Props';
import { buildMonster, type MonsterRig } from '../monsters/MonsterModel';
import { MonsterAnimator } from '../monsters/MonsterAnimator';
import type { MonsterDef } from '../monsters/MonsterRegistry';
import { fmt } from '../economy/Economy';

const FRAME_COLORS = [0x6a6e78, 0x8a929e, 0x3a6ab0, 0x3a9a5a, 0x7a4ab0, 0xb06a2a, 0xc8ccd8, 0xe8b830];
const BELT_TINT = [0x3a3a40, 0x3a3a48, 0x2a3a58, 0x2a4a3a, 0x3a2a58, 0x5a3a22, 0x4a4a52, 0x5a4a1a];
const LIGHT_COLORS = [0x6aff8a, 0x6aff8a, 0x5ac8ff, 0x5aff9a, 0xc88aff, 0xffa84a, 0xffffff, 0xffe04a];

const LEN = 3.1, WID = 1.9, DECK = 0.38;

let beltCanvas: HTMLCanvasElement | null = null;
function beltImage(): HTMLCanvasElement {
  if (beltCanvas) return beltCanvas;
  const c = document.createElement('canvas');
  c.width = c.height = 16;
  const ctx = c.getContext('2d')!;
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    const v = y % 8 === 0 ? 200 : y % 8 === 1 ? 140 : 70 + ((x * 7 + y * 3) % 5) * 6;
    ctx.fillStyle = `rgb(${v},${v},${v})`;
    ctx.fillRect(x, y, 1, 1);
  }
  beltCanvas = c;
  return c;
}

type Phase = 'empty' | 'entering' | 'running' | 'exiting';

/**
 * A voxel exercise treadmill. The belt is animated by texture offset and the
 * rollers spin; the assigned baby monster is pinned to the deck (no world
 * velocity) and its gait phase is driven by the belt speed.
 */
export class Treadmill {
  readonly group = new THREE.Group();
  private frame: THREE.Mesh | null = null;
  private ghost: THREE.Mesh;
  private belt: THREE.Mesh;
  private beltTex: THREE.CanvasTexture;
  private beltMat: THREE.MeshLambertMaterial;
  private rollers: THREE.Mesh[] = [];
  private lights: THREE.Mesh[] = [];
  private lightMat: THREE.MeshBasicMaterial;
  private screen: THREE.Sprite;
  private lockLabel: THREE.Sprite;
  private numberLabel: THREE.Sprite;
  private rig: MonsterRig | null = null;
  private animator: MonsterAnimator | null = null;
  private phase: Phase = 'empty';
  private phaseT = 0;
  private screenText = '';
  private level = 1;
  private unlocked = false;
  monsterUid: string | null = null;
  readonly entry = new THREE.Vector3();

  constructor(readonly index: number, x: number, z: number) {
    this.group.position.set(x, 0, z);
    this.group.name = `treadmill_${index + 1}`;
    // Belt (texture-offset animated)
    this.beltTex = new THREE.CanvasTexture(beltImage());
    this.beltTex.magFilter = THREE.NearestFilter;
    this.beltTex.wrapS = this.beltTex.wrapT = THREE.RepeatWrapping;
    this.beltTex.repeat.set(1, 3);
    this.beltTex.colorSpace = THREE.SRGBColorSpace;
    this.beltMat = new THREE.MeshLambertMaterial({ map: this.beltTex, color: BELT_TINT[0] });
    this.belt = new THREE.Mesh(new THREE.BoxGeometry(WID - 0.5, 0.05, LEN - 0.3), this.beltMat);
    this.belt.position.y = DECK - 0.02;
    this.belt.receiveShadow = true;
    this.group.add(this.belt);
    // Rollers at both ends
    const rg = new THREE.CylinderGeometry(0.13, 0.13, WID - 0.45, 8).rotateZ(Math.PI / 2);
    const rm = new THREE.MeshLambertMaterial({ color: 0x9aa0a8 });
    for (const zz of [-LEN / 2 + 0.12, LEN / 2 - 0.12]) {
      const r = new THREE.Mesh(rg, rm);
      r.position.set(0, DECK - 0.12, zz);
      this.group.add(r);
      this.rollers.push(r);
    }
    // Ghost frame for locked slots
    this.ghost = new THREE.Mesh(new THREE.BoxGeometry(WID, 0.3, LEN), new THREE.MeshLambertMaterial({ color: 0x8a8a9a, transparent: true, opacity: 0.35 }));
    this.ghost.position.y = 0.15;
    this.group.add(this.ghost);
    // Indicator lights
    this.lightMat = new THREE.MeshBasicMaterial({ color: 0x3a3a3a });
    for (const sx of [-0.45, 0.45]) {
      const l = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.12, 0.08), this.lightMat);
      l.position.set(sx, 1.42, -LEN / 2 - 0.08);
      this.group.add(l);
      this.lights.push(l);
    }
    // Control panel screen (income + level)
    this.screen = makeLabel('', { width: 256, size: 0.42, color: '#8aff9a', bg: 'rgba(12,24,18,0.95)' });
    this.screen.position.set(0, 1.85, -LEN / 2 - 0.1);
    this.group.add(this.screen);
    this.lockLabel = makeLabel('🔒 Locked', { width: 256, size: 0.38, color: '#ffd84a' });
    this.lockLabel.position.set(0, 1.3, 0);
    this.group.add(this.lockLabel);
    this.numberLabel = makeLabel(`#${index + 1}`, { width: 96, size: 0.36, color: '#ffffff' });
    this.numberLabel.position.set(-WID / 2 - 0.1, 0.9, LEN / 2);
    this.group.add(this.numberLabel);
    this.entry.set(x, 0, z + LEN / 2 + 1.3);
    this.rebuildFrame();
  }

  private rebuildFrame(): void {
    if (this.frame) { this.frame.geometry.dispose(); this.frame.removeFromParent(); }
    if (!this.unlocked) { this.frame = null; return; }
    const fc = FRAME_COLORS[this.level - 1];
    const b = new BoxBatch();
    // Mechanical base + deck sides
    b.box(WID, 0.22, LEN, 0, 0.11, 0, 0x2a2a30);
    b.box(0.22, 0.18, LEN, -WID / 2 + 0.11, DECK - 0.07, 0, fc);
    b.box(0.22, 0.18, LEN, WID / 2 - 0.11, DECK - 0.07, 0, fc);
    // Side rails (posts + bars)
    for (const sx of [-1, 1]) {
      b.box(0.08, 0.75, 0.08, sx * (WID / 2 - 0.1), DECK + 0.37, -LEN / 2 + 0.2, fc);
      b.box(0.08, 0.75, 0.08, sx * (WID / 2 - 0.1), DECK + 0.37, 0.3, fc);
      b.box(0.07, 0.07, LEN * 0.62, sx * (WID / 2 - 0.1), DECK + 0.74, -LEN * 0.12, this.level >= 4 ? 0xd8dce4 : fc);
    }
    // Front console: upright + angled panel + buttons
    b.box(0.18, 1.2, 0.18, -0.5, 0.75, -LEN / 2 - 0.05, fc);
    b.box(0.18, 1.2, 0.18, 0.5, 0.75, -LEN / 2 - 0.05, fc);
    b.box(1.3, 0.5, 0.14, 0, 1.45, -LEN / 2 - 0.02, this.level >= 6 ? 0x4a4a56 : 0x3a3a42, [-0.35, 0, 0]);
    for (let i = 0; i < Math.min(5, this.level); i++) b.box(0.1, 0.05, 0.05, -0.3 + i * 0.15, 1.3, -LEN / 2 + 0.12, [0xff5a5a, 0xffd84a, 0x5aff8a, 0x5ac8ff, 0xc88aff][i]);
    // Metallic trim for high levels
    if (this.level >= 7) for (const sx of [-1, 1]) b.box(0.05, 0.05, LEN, sx * (WID / 2 + 0.01), 0.24, 0, 0xffe48a);
    this.frame = b.build(propMaterial);
    this.group.add(this.frame);
  }

  setState(unlocked: boolean, level: number, cost: number): void {
    const changed = unlocked !== this.unlocked || level !== this.level;
    this.unlocked = unlocked;
    this.level = level;
    if (changed) this.rebuildFrame();
    this.ghost.visible = !unlocked;
    this.belt.visible = unlocked;
    this.rollers.forEach((r) => (r.visible = unlocked));
    this.screen.visible = unlocked;
    this.lockLabel.visible = !unlocked;
    if (!unlocked) setLabel(this.lockLabel, cost > 0 ? `🔒 ${fmt(cost)} coins` : '🔒 Locked', '#ffd84a');
    this.beltMat.color.setHex(BELT_TINT[level - 1]);
  }

  get beltSpeed(): number { return this.phase === 'running' ? 2.2 * (1 + (this.level - 1) * 0.12) : 0; }

  /** Assign (or clear) the monster running on this treadmill. */
  setMonster(uid: string | null, def: MonsterDef | null): void {
    if (uid === this.monsterUid) return;
    if (this.rig && this.phase !== 'exiting') { this.phase = 'exiting'; this.phaseT = 0; }
    this.pendingUid = uid;
    this.pendingDef = def;
    this.monsterUid = uid;
    if (!this.rig) this.startPending();
  }
  private pendingUid: string | null = null;
  private pendingDef: MonsterDef | null = null;

  private startPending(): void {
    if (!this.pendingUid || !this.pendingDef) { this.phase = 'empty'; return; }
    const rig = buildMonster(this.pendingDef, true);
    // Fit the treadmill: long creatures are scaled down slightly to stay between the rails.
    const fit = Math.min(1, (LEN - 0.6) / Math.max(0.1, rig.length));
    rig.root.scale.multiplyScalar(fit);
    this.rig = rig;
    this.animator = new MonsterAnimator(rig);
    this.group.add(rig.root);
    rig.root.position.set(0, 0, LEN / 2 + 1.3);
    rig.root.rotation.y = Math.PI; // face the console (−z)
    this.phase = 'entering';
    this.phaseT = 0;
    this.pendingUid = null;
    this.pendingDef = null;
  }

  update(dt: number, income: number, time: number): void {
    // Belt + rollers
    const sp = this.beltSpeed;
    this.beltTex.offset.y -= (sp * dt) / (LEN / 3);
    for (const r of this.rollers) r.rotation.x -= (sp * dt) / 0.13;
    const active = sp > 0;
    this.lightMat.color.setHex(active ? (Math.sin(time * 6) > 0 ? LIGHT_COLORS[this.level - 1] : 0x2a6a3a) : 0x3a3a3a);

    const text = this.unlocked ? (this.monsterUid ? `+${fmt(income)}/s  Lv${this.level}` : `EMPTY  Lv${this.level}`) : '';
    if (text !== this.screenText) { this.screenText = text; setLabel(this.screen, text, this.monsterUid ? '#8aff9a' : '#9aa0b0'); }

    const rig = this.rig;
    if (!rig || !this.animator) return;
    this.phaseT += dt;
    const root = rig.root;
    if (this.phase === 'entering') {
      // Walk up the ramp onto the deck, then step into the running pose.
      const k = Math.min(1, this.phaseT / 1.4);
      root.position.z = (LEN / 2 + 1.3) * (1 - k) + 0.1 * k;
      root.position.y = k > 0.55 ? DECK : 0;
      this.animator.update(dt, { anim: 'move', speed: 1.8, sprintSpeed: 5, t: this.phaseT, turn: 0 });
      if (k >= 1) { this.phase = 'running'; this.phaseT = 0; }
    } else if (this.phase === 'running') {
      // Pinned to the belt: no world velocity, legs synced to belt speed.
      root.position.set(0, DECK, 0.1);
      this.animator.update(dt, { anim: 'treadmill', speed: this.beltSpeed, sprintSpeed: 3.2, t: this.phaseT, turn: 0 });
    } else if (this.phase === 'exiting') {
      const k = Math.min(1, this.phaseT / 0.9);
      root.rotation.y = 0;
      root.position.z = 0.1 + k * (LEN / 2 + 1.2);
      root.position.y = k < 0.4 ? DECK : 0;
      root.scale.setScalar(rig.scale * Math.max(0.05, 1 - Math.max(0, k - 0.6) * 2.5));
      this.animator.update(dt, { anim: 'move', speed: 1.8, sprintSpeed: 5, t: this.phaseT, turn: 0 });
      if (k >= 1) {
        rig.dispose();
        this.rig = null;
        this.animator = null;
        this.startPending();
      }
    }
  }

  /** World position of the deck centre (coin effects). */
  deckWorld(out: THREE.Vector3): THREE.Vector3 {
    return out.set(this.group.position.x, DECK + 1.2, this.group.position.z);
  }

  get isRunning(): boolean { return this.phase === 'running'; }
}

export const TREADMILL_SIZE = { LEN, WID };
