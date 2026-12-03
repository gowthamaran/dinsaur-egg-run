import * as THREE from 'three';
import { BoxBatch, propMaterial, glowPropMaterial, makeLabel, setLabel } from '../core/Props';
import { TREADMILLS } from '../config/Phase3Config';

const LEN = 3.2, WID = 1.9, DECK = 0.38;

let beltCanvas: HTMLCanvasElement | null = null;
function beltImage(): HTMLCanvasElement {
  if (beltCanvas) return beltCanvas;
  const c = document.createElement('canvas');
  c.width = c.height = 16;
  const ctx = c.getContext('2d')!;
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    const v = y % 8 === 0 ? 190 : y % 8 === 1 ? 130 : 60 + ((x * 7 + y * 3) % 5) * 6;
    ctx.fillStyle = `rgb(${v},${v},${v})`;
    ctx.fillRect(x, y, 1, 1);
  }
  beltCanvas = c;
  return c;
}

/**
 * A player training treadmill (seven visually distinct tiers). The belt is a
 * texture-offset animation synced to the trainee's running speed; the player is
 * pinned to the deck centre (no world velocity) while training.
 */
export class Treadmill {
  readonly group = new THREE.Group();
  readonly tier: (typeof TREADMILLS)[number];
  private belt: THREE.Mesh;
  private beltTex: THREE.CanvasTexture;
  private rollers: THREE.Mesh[] = [];
  private frame: THREE.Group;
  private ghost: THREE.Mesh;
  private label: THREE.Sprite;
  private labelText = '';
  private fx: THREE.Mesh | null = null;
  private lightMat: THREE.MeshBasicMaterial;
  unlocked = false;
  beltSpeed = 0;
  /** Where the player stands to start training (behind the belt). */
  readonly entry = new THREE.Vector3();
  /** Centre of the running deck (world). */
  readonly deck = new THREE.Vector3();

  constructor(readonly index: number, x: number, z: number) {
    this.tier = TREADMILLS[index];
    const t = this.tier;
    this.group.position.set(x, 0, z);
    this.group.name = `treadmill_${t.name}`;
    this.entry.set(x, 0, z + LEN / 2 + 1.0);
    this.deck.set(x, DECK, z + 0.15);

    this.frame = new THREE.Group();
    const b = new BoxBatch();
    const big = index >= 2; // Professional+ have larger rollers / better panel
    b.box(WID, 0.22, LEN, 0, 0.11, 0, t.frame);
    b.box(0.2, 0.18, LEN, -WID / 2 + 0.1, DECK - 0.07, 0, t.accent);
    b.box(0.2, 0.18, LEN, WID / 2 - 0.1, DECK - 0.07, 0, t.accent);
    for (const sx of [-1, 1]) {
      b.box(0.08, 0.78, 0.08, sx * (WID / 2 - 0.1), DECK + 0.39, -LEN / 2 + 0.25, t.frame);
      b.box(0.08, 0.78, 0.08, sx * (WID / 2 - 0.1), DECK + 0.39, 0.25, t.frame);
      b.box(0.07, 0.07, LEN * 0.62, sx * (WID / 2 - 0.1), DECK + 0.78, -LEN * 0.12, index >= 1 ? t.accent : t.frame);
    }
    // Console: uprights + angled panel (bigger for higher tiers) + buttons.
    b.box(0.16, 1.25, 0.16, -0.52, 0.78, -LEN / 2 - 0.05, t.frame);
    b.box(0.16, 1.25, 0.16, 0.52, 0.78, -LEN / 2 - 0.05, t.frame);
    b.box(big ? 1.5 : 1.1, big ? 0.6 : 0.42, 0.14, 0, 1.48, -LEN / 2 - 0.02, index === 2 ? 0x1a1a1e : 0x34343c, [-0.35, 0, 0]);
    for (let i = 0; i < Math.min(5, 1 + index); i++) b.box(0.1, 0.05, 0.05, -0.3 + i * 0.15, 1.3, -LEN / 2 + 0.12, [0xff5a5a, 0xffd84a, 0x5aff8a, 0x5ac8ff, 0xc88aff][i]);
    if (index >= 3) for (const sx of [-1, 1]) { // Turbo+: mechanical side housings
      b.box(0.18, 0.3, 0.7, sx * (WID / 2 + 0.08), 0.2, LEN / 2 - 0.4, t.accent);
      b.box(0.05, 0.05, LEN, sx * (WID / 2 + 0.01), 0.26, 0, 0x8a8a92);
    }
    if (index >= 5) b.box(WID + 0.2, 0.08, 0.2, 0, 0.04, LEN / 2 + 0.05, t.accent); // Hyper/Quantum front lip
    if (index === 6) for (const sx of [-1, 1]) b.box(0.12, 1.6, 0.12, sx * (WID / 2 + 0.2), 0.8, -LEN / 2 + 0.2, 0xa85af0);
    const frameMesh = b.build(propMaterial);
    this.frame.add(frameMesh);
    // Digital display (Advanced+) + status lights.
    this.lightMat = new THREE.MeshBasicMaterial({ color: t.accent });
    if (index >= 1) {
      const disp = new THREE.Mesh(new THREE.BoxGeometry(big ? 1.0 : 0.7, 0.22, 0.03), this.lightMat);
      disp.position.set(0, 1.52, -LEN / 2 + 0.06);
      disp.rotation.x = -0.35;
      this.frame.add(disp);
    }
    this.group.add(this.frame);

    // Belt (texture offset) + rollers.
    this.beltTex = new THREE.CanvasTexture(beltImage());
    this.beltTex.magFilter = THREE.NearestFilter;
    this.beltTex.wrapS = this.beltTex.wrapT = THREE.RepeatWrapping;
    this.beltTex.repeat.set(1, 3);
    this.beltTex.colorSpace = THREE.SRGBColorSpace;
    this.belt = new THREE.Mesh(new THREE.BoxGeometry(WID - 0.5, 0.05, LEN - 0.3), new THREE.MeshLambertMaterial({ map: this.beltTex, color: t.belt === 0x26262a ? 0xffffff : 0xd8d8e8 }));
    this.belt.position.y = DECK - 0.02;
    this.belt.receiveShadow = true;
    this.group.add(this.belt);
    const rg = new THREE.CylinderGeometry(big ? 0.17 : 0.12, big ? 0.17 : 0.12, WID - 0.45, 8).rotateZ(Math.PI / 2);
    const rm = new THREE.MeshLambertMaterial({ color: 0x9aa0a8 });
    for (const zz of [-LEN / 2 + 0.14, LEN / 2 - 0.14]) {
      const r = new THREE.Mesh(rg, rm);
      r.position.set(0, DECK - 0.12, zz);
      this.group.add(r);
      this.rollers.push(r);
    }
    // Subtle energy effects for Electric / Hyper / Quantum (no post-processing).
    if (t.fx !== 'none') {
      this.fx = new THREE.Mesh(new THREE.BoxGeometry(WID - 0.3, 0.04, LEN - 0.2), new THREE.MeshBasicMaterial({ color: t.accent, transparent: true, opacity: 0.25, depthWrite: false }));
      this.fx.position.y = DECK + 0.03;
      this.group.add(this.fx);
    }
    this.ghost = new THREE.Mesh(new THREE.BoxGeometry(WID, 0.32, LEN), new THREE.MeshBasicMaterial({ color: 0x1a1a2a, transparent: true, opacity: 0.35, depthWrite: false }));
    this.ghost.position.y = 0.5;
    this.group.add(this.ghost);
    this.label = makeLabel('', { width: 384, size: 0.42, color: '#ffffff' });
    this.label.position.set(0, 2.35, -LEN / 2);
    this.group.add(this.label);
    void glowPropMaterial;
  }

  setState(unlocked: boolean, canUnlockNext: boolean, fmtCash: (n: number) => string): void {
    this.unlocked = unlocked;
    this.ghost.visible = !unlocked;
    const t = this.tier;
    const text = unlocked ? `${t.name} · ${t.rate} XP/s` : canUnlockNext ? `\u{1F512} ${t.name} · ${fmtCash(t.cost)} · ${t.rate} XP/s` : `\u{1F512} ${t.name} · ${t.rate} XP/s`;
    if (text !== this.labelText) { this.labelText = text; setLabel(this.label, text, unlocked ? '#8aff9a' : '#ffd84a'); }
  }

  update(dt: number, time: number): void {
    const sp = this.beltSpeed;
    // Belt surface moves backward (toward +z) under the runner.
    this.beltTex.offset.y += (sp * dt) / (LEN / 3);
    for (const r of this.rollers) r.rotation.x += (sp * dt) / 0.13;
    const on = sp > 0;
    this.lightMat.color.setHex(on ? (Math.sin(time * 8) > 0 ? this.tier.accent : 0xffffff) : this.unlocked ? this.tier.accent : 0x333338);
    if (this.fx) {
      const m = this.fx.material as THREE.MeshBasicMaterial;
      m.opacity = this.unlocked ? (on ? 0.25 + 0.2 * Math.abs(Math.sin(time * (this.tier.fx === 'energy' ? 5 : 11))) : 0.12) : 0;
    }
  }
}

export const TREADMILL_DIMS = { LEN, WID, DECK };
