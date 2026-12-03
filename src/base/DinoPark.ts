import * as THREE from 'three';
import { BoxBatch, propMaterial, makeLabel, setLabel } from '../core/Props';
import { buildOwnedMonster } from '../monsters/OwnedModel';
import { MonsterAnimator, type MonsterAnim } from '../monsters/MonsterAnimator';
import type { MonsterRig } from '../monsters/MonsterModel';
import { getMonster } from '../monsters/MonsterRegistry';
import { RARITY } from '../config/RarityConfig';
import { mutationDef, EVOLUTION } from '../config/Phase3Config';
import type { CollisionManager } from '../world/CollisionManager';
import type { OwnedMonster } from '../economy/SaveManager';

const SIZE = 4;

interface Plot {
  index: number;
  center: THREE.Vector3;
  front: THREE.Vector3;
  plate: THREE.Sprite;
  plateText: string;
  income: THREE.Sprite;
  incomeText: string;
  uid: string | null;
  rig: MonsterRig | null;
  anim: MonsterAnimator | null;
  // roaming state
  target: THREE.Vector2;
  heading: number;
  mode: MonsterAnim;
  modeT: number;
  animAcc: number;
}

/**
 * The dinosaur park: twenty fenced enclosures. Each assigned baby roams its
 * pen (walk, idle, eat, look around, play, nap, happy hops) with simple local
 * steering; far-away pens animate at a reduced rate.
 */
export class DinoPark {
  readonly group = new THREE.Group();
  readonly plots: Plot[] = [];

  constructor(centers: THREE.Vector3[], world: CollisionManager) {
    const b = new BoxBatch();
    const h = SIZE / 2;
    centers.forEach((c, i) => {
      // Grass floor, wooden fence (front opening), food bowl, water trough, shelter.
      b.box(SIZE - 0.1, 0.04, SIZE - 0.1, c.x, 0.02, c.z, 0x7ad04a);
      for (const [x0, z0, x1, z1] of [[-h, -h, h, -h], [-h, -h, -h, h], [h, -h, h, h], [-h, h, -0.7, h], [0.7, h, h, h]]) {
        const horiz = z0 === z1;
        const len = horiz ? Math.abs(x1 - x0) : Math.abs(z1 - z0);
        const mx = c.x + (x0 + x1) / 2, mz = c.z + (z0 + z1) / 2;
        b.box(horiz ? len : 0.08, 0.1, horiz ? 0.08 : len, mx, 0.55, mz, 0xa8743a);
        b.box(horiz ? len : 0.08, 0.1, horiz ? 0.08 : len, mx, 0.25, mz, 0xa8743a);
        world.addBox({ minX: mx - (horiz ? len / 2 : 0.1), maxX: mx + (horiz ? len / 2 : 0.1), minY: 0, maxY: 0.7, minZ: mz - (horiz ? 0.1 : len / 2), maxZ: mz + (horiz ? 0.1 : len / 2), tag: 'pen' });
      }
      for (const [px, pz] of [[-h, -h], [h, -h], [-h, h], [h, h], [-0.7, h], [0.7, h]]) b.box(0.16, 0.8, 0.16, c.x + px, 0.4, c.z + pz, 0x7a4e24);
      b.box(0.5, 0.14, 0.5, c.x + 1.2, 0.07, c.z + 1.2, 0xc83a2a); // food bowl
      b.box(0.36, 0.06, 0.36, c.x + 1.2, 0.15, c.z + 1.2, 0x8a5a2a);
      b.box(0.9, 0.2, 0.4, c.x - 1.1, 0.1, c.z + 1.4, 0x6a6a72); // water trough
      b.box(0.8, 0.05, 0.3, c.x - 1.1, 0.21, c.z + 1.4, 0x3a9ae0);
      b.box(1.5, 0.08, 1.3, c.x - 1.0, 1.1, c.z - 1.2, 0x9a5a2a); // shelter roof
      for (const [sx, sz] of [[-0.6, -0.5], [0.6, -0.5], [-0.6, 0.5], [0.6, 0.5]]) b.box(0.08, 1.1, 0.08, c.x - 1.0 + sx, 0.55, c.z - 1.2 + sz, 0x7a4e24);
      const plate = makeLabel('', { width: 320, size: 0.38 });
      plate.position.set(c.x, 1.15, c.z + h + 0.1);
      const income = makeLabel('', { width: 224, size: 0.36, color: '#8aff9a', bg: 'rgba(16,40,20,0.85)' });
      income.position.set(c.x, 1.9, c.z);
      income.visible = false;
      this.group.add(plate, income);
      this.plots.push({ index: i, center: c.clone(), front: new THREE.Vector3(c.x, 0, c.z + h + 1.0), plate, plateText: '', income, incomeText: '', uid: null, rig: null, anim: null, target: new THREE.Vector2(c.x, c.z), heading: 0, mode: 'idle', modeT: 0, animAcc: 0 });
    });
    this.group.add(b.build(propMaterial));
  }

  /** Rebuild occupants/labels from the save (call on any economy change). */
  sync(enclosures: Array<{ unlocked: boolean; uid: string | null }>, monster: (uid: string) => OwnedMonster | undefined, income: (i: number) => number, price: (i: number) => string, ridden: string | null, fmtCash: (n: number) => string): void {
    enclosures.forEach((e, i) => {
      const p = this.plots[i];
      if (!p) return;
      const m = e.uid ? monster(e.uid) : undefined;
      if (p.uid !== (m?.uid ?? null)) {
        this.clear(p);
        if (m) {
          const def = getMonster(m.monsterId);
          const rig = buildOwnedMonster(def, m.mutation, m.stage, true);
          rig.root.position.set(p.center.x, 0, p.center.z);
          this.group.add(rig.root);
          p.rig = rig;
          p.anim = new MonsterAnimator(rig);
          p.uid = m.uid;
        }
      }
      if (p.rig) p.rig.root.visible = p.uid !== ridden;
      let plate: string, col = '#ffffff';
      if (!e.unlocked) { const prev = i === 0 || enclosures[i - 1].unlocked; plate = prev ? `\u{1F512} Enclosure ${i + 1} · ${price(i)}` : `\u{1F512} Enclosure ${i + 1}`; col = '#ffd84a'; }
      else if (m) {
        const def = getMonster(m.monsterId);
        const mut = mutationDef(m.mutation);
        plate = `${m.mutation !== 'normal' ? mut.name + ' ' : ''}${m.stage ? EVOLUTION[m.stage].name + ' ' : ''}${def.name}`;
        col = m.mutation !== 'normal' ? mut.color : RARITY[def.rarity].color;
      } else plate = `Enclosure ${i + 1} · empty`;
      if (plate !== p.plateText) { p.plateText = plate; setLabel(p.plate, plate, col); }
      const inc = income(i);
      const it = m && p.uid !== ridden ? `+${fmtCash(inc)}/s` : '';
      p.income.visible = !!it;
      if (it && it !== p.incomeText) { p.incomeText = it; setLabel(p.income, it, '#8aff9a'); }
    });
  }

  private clear(p: Plot): void {
    if (p.rig) { p.rig.dispose(); p.rig.root.removeFromParent(); }
    p.rig = null; p.anim = null; p.uid = null;
  }

  update(dt: number, time: number, player: THREE.Vector3): void {
    for (const p of this.plots) {
      const rig = p.rig;
      if (!rig || !p.anim || !rig.root.visible) continue;
      const near = Math.hypot(player.x - p.center.x, player.z - p.center.z) < 34;
      p.animAcc += dt;
      if (!near && p.animAcc < 0.25) continue; // throttle distant pens
      const step = p.animAcc;
      p.animAcc = 0;
      p.modeT -= step;
      const r = rig.root;
      if (p.modeT <= 0) {
        const roll = Math.random();
        p.mode = roll < 0.4 ? 'move' : roll < 0.55 ? 'idle' : roll < 0.68 ? 'eat' : roll < 0.8 ? 'look' : roll < 0.9 ? 'happy' : 'sleep';
        p.modeT = p.mode === 'sleep' ? 6 + Math.random() * 6 : 2 + Math.random() * 3;
        if (p.mode === 'move') p.target.set(p.center.x + (Math.random() - 0.5) * 2.6, p.center.z + (Math.random() - 0.5) * 2.6);
        if (p.mode === 'eat') p.target.set(p.center.x + 1.0, p.center.z + 0.9);
      }
      let speed = 0;
      if (p.mode === 'move' || p.mode === 'eat') {
        const dx = p.target.x - r.position.x, dz = p.target.y - r.position.z;
        const d = Math.hypot(dx, dz);
        if (d > 0.15) {
          const want = Math.atan2(dx, dz);
          let diff = Math.atan2(Math.sin(want - p.heading), Math.cos(want - p.heading));
          diff = Math.max(-3 * step, Math.min(3 * step, diff));
          p.heading += diff;
          speed = 0.9;
          r.position.x += Math.sin(p.heading) * speed * step;
          r.position.z += Math.cos(p.heading) * speed * step;
        } else if (p.mode === 'move') { p.mode = 'idle'; }
      }
      r.rotation.y = p.heading;
      const anim: MonsterAnim = speed > 0 ? 'move' : p.mode === 'move' ? 'idle' : p.mode;
      p.anim.update(step, { anim, speed, sprintSpeed: 3, t: time, turn: 0 });
    }
  }

  /** Enclosure whose front gate the player stands at. */
  plotAt(pos: THREE.Vector3, radius = 2): Plot | null {
    let best: Plot | null = null, bd = radius;
    for (const p of this.plots) {
      const d = Math.hypot(pos.x - p.front.x, pos.z - p.front.z);
      if (d < bd) { bd = d; best = p; }
    }
    return best;
  }

  /** World position of an enclosure's dinosaur (for mount hand-off effects). */
  occupantPos(i: number, out: THREE.Vector3): THREE.Vector3 {
    const p = this.plots[i];
    return p?.rig ? out.copy(p.rig.root.position) : out.copy(p?.center ?? out);
  }
}
