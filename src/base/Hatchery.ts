import * as THREE from 'three';
import { BoxBatch, propMaterial, makeLabel, setLabel } from '../core/Props';
import { getEggGeometry, EGG_HEIGHT } from '../entities/EggTypes';
import type { MonsterRig } from '../monsters/MonsterModel';
import { buildOwnedMonster } from '../monsters/OwnedModel';
import type { MutationId } from '../config/Phase3Config';
import { MonsterAnimator } from '../monsters/MonsterAnimator';
import { getMonster } from '../monsters/MonsterRegistry';
import { RARITY, rarityRank } from '../config/RarityConfig';
import type { HatchEgg } from '../economy/SaveManager';
import type { ParticleManager } from '../effects/ParticleManager';

const eggMat = new THREE.MeshLambertMaterial({ vertexColors: true });
const eggGlow = new THREE.MeshBasicMaterial({ vertexColors: true });
const crackMat = new THREE.MeshBasicMaterial({ color: 0x1a1212 });

/** Three crack stages: thin dark voxel lines that appear as incubation progresses. */
function crackGeometry(stage: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const r = 0.225, h = EGG_HEIGHT;
  const seeds = [[0.2, 0.55], [2.4, 0.62], [4.3, 0.5]];
  for (let s = 0; s <= stage; s++) {
    const [a0, y0] = seeds[s];
    for (let i = 0; i < 5; i++) {
      const a = a0 + (i % 2 ? 0.12 : -0.08) * i * 0.6;
      const y = h * (y0 - 0.1 + i * 0.045);
      const g = new THREE.BoxGeometry(0.035, 0.05, 0.02);
      g.rotateZ(i % 2 ? 0.7 : -0.7);
      g.rotateY(-a);
      g.translate(Math.sin(a) * r, y, Math.cos(a) * r);
      parts.push(g);
    }
  }
  const merged = new THREE.BufferGeometry();
  const pos: number[] = [];
  for (const p of parts) { const q = p.toNonIndexed(); const arr = q.attributes.position.array; for (let i = 0; i < arr.length; i++) pos.push(arr[i]); p.dispose(); q.dispose(); }
  merged.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  return merged;
}
const CRACKS = [crackGeometry(0), crackGeometry(1), crackGeometry(2)];

interface Slot {
  pos: THREE.Vector3;
  eggUid: string | null;
  egg: THREE.Group | null;
  cracks: THREE.Mesh[];
  label: THREE.Sprite;
  labelText: string;
  phase: 'idle' | 'incubating' | 'burst' | 'baby';
  t: number;
  baby: MonsterRig | null;
  babyAnim: MonsterAnimator | null;
}

/** Visual incubators. Game logic (timers, rewards) lives in Economy. */
export class Hatchery {
  readonly group = new THREE.Group();
  readonly slots: Slot[] = [];
  /** Called once per egg when its timer completes and the hatch should play. */

  private lockLabels: THREE.Sprite[] = [];
  private lamps: THREE.MeshBasicMaterial[] = [];

  constructor(center: THREE.Vector3, private particles: ParticleManager) {
    const b = new BoxBatch();
    for (let i = 0; i < 6; i++) {
      const x = center.x + ((i % 3) - 1) * 2.6, z = center.z + (i < 3 ? 0 : 2.8);
      b.box(1.4, 0.5, 1.4, x, 0.25, z, 0x8a6a4a);
      b.box(1.1, 0.08, 1.1, x, 0.54, z, 0xe8c070);
      b.box(0.12, 2.2, 0.12, x + 0.62, 1.1, z - 0.62, 0x5a5a62);
      b.box(0.7, 0.1, 0.1, x + 0.3, 2.2, z - 0.62, 0x5a5a62);
      const lampMat = new THREE.MeshBasicMaterial({ color: 0x3a3a3a });
      const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.2, 0.36), lampMat);
      lamp.position.set(x, 2.05, z - 0.62);
      this.group.add(lamp);
      this.lamps.push(lampMat);
      const label = makeLabel('Empty', { width: 288, size: 0.4 });
      label.position.set(x, 1.55, z);
      this.group.add(label);
      const lock = makeLabel('', { width: 288, size: 0.36, color: '#ffd84a' });
      lock.position.set(x, 0.95, z);
      this.group.add(lock);
      this.lockLabels.push(lock);
      this.slots.push({ pos: new THREE.Vector3(x, 0.58, z), eggUid: null, egg: null, cracks: [], label, labelText: '', phase: 'idle', t: 0, baby: null, babyAnim: null });
    }
    b.box(8.4, 0.3, 0.4, center.x, 0.15, center.z - 1.4, 0x6a4a2a);
    this.group.add(b.build(propMaterial));
    const sign = makeLabel('HATCHERY', { icon: '\u{1F95A}', width: 320, size: 0.6, color: '#ffe08a' });
    sign.position.set(center.x, 3.0, center.z - 1.4);
    this.group.add(sign);
  }

  /** Show locked incubators and their prices. */
  setUnlocked(n: number, prices: number[], fmtCash: (v: number) => string): void {
    this.lockLabels.forEach((l, i) => {
      l.visible = i >= n;
      if (i >= n) setLabel(l, i === n ? `\u{1F512} ${fmtCash(prices[i])}` : '\u{1F512} Locked', '#ffd84a');
    });
  }

  private makeEgg(eggId: number): THREE.Group {
    const g = getEggGeometry(eggId);
    const grp = new THREE.Group();
    const body = new THREE.Mesh(g.body, eggMat);
    body.castShadow = true;
    grp.add(body);
    if (g.glow) grp.add(new THREE.Mesh(g.glow, eggGlow));
    return grp;
  }

  /** Sync visuals with the economy's hatchery list (timers keep running when the player is away). */
  update(dt: number, time: number, eggs: HatchEgg[], progress: (e: HatchEgg) => number, remainingMs: (e: HatchEgg) => number, unlocked: number): void {
    for (let s = 0; s < this.slots.length; s++) {
      const slot = this.slots[s];
      const e = eggs.find((h) => h.slot === s) ?? null;
      if (slot.phase === 'burst' || slot.phase === 'baby') { this.animateHatch(slot, dt); continue; }
      if (!e) {
        if (slot.egg) { slot.egg.removeFromParent(); slot.egg = null; slot.cracks = []; }
        slot.eggUid = null;
        slot.phase = 'idle';
        this.lamps[s].color.setHex(s < unlocked ? 0x6a5030 : 0x2a2a2a);
        this.setText(slot, s < unlocked ? 'Empty' : '');
        slot.label.visible = s < unlocked;
        continue;
      }
      slot.label.visible = true;
      if (slot.eggUid !== e.uid) {
        if (slot.egg) slot.egg.removeFromParent();
        slot.egg = this.makeEgg(e.eggId);
        slot.egg.position.copy(slot.pos);
        slot.cracks = CRACKS.map((g) => { const m = new THREE.Mesh(g, crackMat); m.visible = false; slot.egg!.add(m); return m; });
        this.group.add(slot.egg);
        slot.eggUid = e.uid;
        slot.phase = 'incubating';
      }
      const p = progress(e);
      const ready = p >= 1;
      const shake = ready ? 0.12 : p > 0.3 ? (p - 0.3) * 0.2 : 0;
      slot.egg!.rotation.z = Math.sin(time * (10 + p * 20)) * shake;
      slot.egg!.position.y = slot.pos.y + Math.abs(Math.sin(time * 14)) * shake * 0.12;
      slot.cracks.forEach((m, i) => (m.visible = p > 0.4 + i * 0.22));
      const def = getMonster(e.monsterId);
      const col = RARITY[def.rarity].color;
      this.lamps[s].color.set(ready ? (Math.sin(time * 6) > 0 ? '#8aff6a' : col) : '#ff9a3a');
      const remain = Math.ceil(remainingMs(e) / 1000);
      const mm = Math.floor(remain / 60), ss = remain % 60;
      this.setText(slot, ready ? 'READY! Press E' : `${def.rarity} · ${mm > 0 ? `${mm}m ${ss}s` : `${ss}s`}`, ready ? '#8aff9a' : col);
    }
  }

  private setText(slot: Slot, text: string, color = '#ffffff'): void {
    if (slot.labelText === text) return;
    slot.labelText = text;
    setLabel(slot.label, text, color);
  }

  /** Play the shell-break + baby reveal for a slot (reward already granted). */
  playHatch(eggUid: string, monsterId: number, mutation: MutationId = 'normal'): void {
    const slot = this.slots.find((s) => s.eggUid === eggUid);
    if (!slot) return;
    slot.phase = 'burst';
    slot.t = 0;
    const def = getMonster(monsterId);
    const rank = rarityRank(def.rarity);
    // Bigger celebration for rarer eggs, but still a single pooled particle system.
    const cols = [0xf2e6cc, 0xfff2a0, 0xffffff, Number.parseInt(RARITY[def.rarity].color.slice(1), 16)];
    this.particles.burst(slot.pos.clone().setY(slot.pos.y + 0.3), 14 + rank * 6, cols, 2.2 + rank * 0.3, 0.9, 0.08);
    const rig = buildOwnedMonster(def, mutation, 0, true);
    rig.root.position.copy(slot.pos);
    rig.root.rotation.y = Math.PI * 0.15;
    rig.root.scale.setScalar(0.01);
    this.group.add(rig.root);
    slot.baby = rig;
    slot.babyAnim = new MonsterAnimator(rig);
    this.setText(slot, `${def.name}!`, RARITY[def.rarity].color);
  }

  private animateHatch(slot: Slot, dt: number): void {
    slot.t += dt;
    if (slot.phase === 'burst') {
      const k = Math.min(1, slot.t / 0.35);
      if (slot.egg) { slot.egg.scale.setScalar(1 + k * 0.4); if (k >= 1) { slot.egg.removeFromParent(); slot.egg = null; } }
      if (slot.baby) slot.baby.root.scale.setScalar(slot.baby.scale * k);
      if (k >= 1) { slot.phase = 'baby'; slot.t = 0; }
    }
    if (slot.baby && slot.babyAnim) {
      slot.babyAnim.update(dt, { anim: 'hatch', speed: 0, sprintSpeed: 1, t: slot.t, turn: 0 });
      if (slot.phase === 'baby' && slot.t > 2.4) {
        const k = Math.min(1, (slot.t - 2.4) / 0.4);
        slot.baby.root.scale.setScalar(slot.baby.scale * (1 - k));
        if (k >= 1) {
          slot.baby.dispose();
          slot.baby = null;
          slot.babyAnim = null;
          slot.phase = 'idle';
          slot.eggUid = null;
          slot.cracks = [];
        }
      }
    }
  }

  isBusy(eggUid: string): boolean {
    return this.slots.some((s) => s.eggUid === eggUid && (s.phase === 'burst' || s.phase === 'baby'));
  }
}
