import * as THREE from 'three';
import { POWERUPS, POWERUP_RESPAWN, type PowerUpId } from '../config/Phase3Config';

/**
 * Temporary power-ups.
 * Stacking rules: one instance per type — collecting a type that is already
 * active refreshes it to its full duration (magnitudes never stack). The shield
 * absorbs exactly one hit and expires after 30 s. Timers advance with simulation
 * time only (paused with the game).
 * Save policy: active effects are NOT persisted — they are cleared on reload.
 */
export class PowerUps {
  readonly active = new Map<PowerUpId, number>();
  onChange?: () => void;

  activate(id: PowerUpId): void {
    const d = POWERUPS[id].duration;
    if (d > 0) this.active.set(id, d);
    this.onChange?.();
  }
  has(id: PowerUpId): boolean { return (this.active.get(id) ?? 0) > 0; }
  remaining(id: PowerUpId): number { return this.active.get(id) ?? 0; }
  /** Consume the shield. Returns true when it absorbed the hit. */
  consumeShield(): boolean {
    if (!this.has('shield')) return false;
    this.active.delete('shield');
    this.onChange?.();
    return true;
  }
  get speedMul(): number { return this.has('speed') ? 1.3 : 1; }
  get sprintMul(): number { return this.has('sprint') ? 1.5 : 1; }
  get stealth(): boolean { return this.has('stealth'); }
  get cashMul(): number { return this.has('cash') ? 2 : 1; }

  update(dt: number): void {
    let changed = false;
    for (const [k, v] of this.active) {
      const n = v - dt;
      if (n <= 0) { this.active.delete(k); changed = true; } else this.active.set(k, n);
    }
    if (changed) this.onChange?.();
  }
  clear(): void { this.active.clear(); this.onChange?.(); }
}

/** Fixed world pickup spots (no random spawning). */
export const PICKUP_SPOTS: Array<{ x: number; z: number; id: PowerUpId }> = [
  { x: -6, z: 24, id: 'stamina' }, { x: 16, z: 12, id: 'speed' }, { x: -30, z: 16, id: 'stealth' },
  { x: -44, z: 8, id: 'shield' }, { x: 32, z: 14, id: 'sprint' }, { x: 44, z: 10, id: 'stamina' },
  { x: -32, z: -30, id: 'speed' }, { x: -50, z: -46, id: 'shield' }, { x: 12, z: -26, id: 'stealth' },
  { x: 24, z: -48, id: 'sprint' }, { x: -6, z: -44, id: 'shield' }, { x: 40, z: -38, id: 'speed' },
];

/** Floating voxel pickups placed at fixed spots; respawn on a timer. */
export class PickupField {
  readonly group = new THREE.Group();
  private items: Array<{ id: PowerUpId; mesh: THREE.Group; timer: number; x: number; z: number; y: number }> = [];

  constructor(groundAt: (x: number, z: number) => number) {
    const box = new THREE.BoxGeometry(0.55, 0.55, 0.55);
    const core = new THREE.BoxGeometry(0.28, 0.28, 0.28);
    for (const s of PICKUP_SPOTS) {
      const col = new THREE.Color(POWERUPS[s.id].color);
      const g = new THREE.Group();
      const shell = new THREE.Mesh(box, new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.45, depthWrite: false }));
      const c = new THREE.Mesh(core, new THREE.MeshBasicMaterial({ color: 0xffffff }));
      g.add(shell, c);
      const y = groundAt(s.x, s.z) + 0.9;
      g.position.set(s.x, y, s.z);
      this.group.add(g);
      this.items.push({ id: s.id, mesh: g, timer: 0, x: s.x, z: s.z, y });
    }
  }

  /** Returns the power-up collected this frame (if any). */
  update(dt: number, time: number, p: THREE.Vector3, canCollect: boolean): PowerUpId | null {
    let got: PowerUpId | null = null;
    for (const it of this.items) {
      if (it.timer > 0) { it.timer -= dt; it.mesh.visible = it.timer <= 0; continue; }
      it.mesh.rotation.y = time * 1.6;
      it.mesh.position.y = it.y + Math.sin(time * 2 + it.x) * 0.15;
      if (canCollect && !got && Math.hypot(p.x - it.x, p.z - it.z) < 1.1 && Math.abs(p.y + 0.8 - it.y) < 1.6) {
        got = it.id;
        it.timer = POWERUP_RESPAWN;
        it.mesh.visible = false;
      }
    }
    return got;
  }

  positions(): Array<{ x: number; z: number; id: PowerUpId; ready: boolean }> {
    return this.items.map((i) => ({ x: i.x, z: i.z, id: i.id, ready: i.timer <= 0 }));
  }
}
