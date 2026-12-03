import * as THREE from 'three';
import { PlayerConfig } from './PlayerConfig';
import type { DinosaurEgg } from '../entities/DinosaurEgg';
import type { EventBus } from '../core/EventBus';
import type { Player } from './Player';
import { EGG_HEIGHT } from '../entities/EggTypes';

export type InteractionKind = 'none' | 'steal' | 'place' | 'deposit';

/**
 * Egg interaction rules: finding the nearest egg, the steal sequence, carrying,
 * placing, dropping and depositing. Kept separate from movement/animation.
 */
export class PlayerInteraction {
  carried: DinosaurEgg | null = null;
  focus: DinosaurEgg | null = null;
  private pending: DinosaurEgg | null = null;
  private grabStart = new THREE.Vector3();
  private grabbed = false;
  private released = false;
  private depositing = false;
  private v1 = new THREE.Vector3();
  private v2 = new THREE.Vector3();
  private q = new THREE.Quaternion();
  depositedCount = 0;
  /** Short lockout after an interaction so button mashing can't chain actions. */
  cooldown = 0;
  onDeposit?: (egg: DinosaurEgg) => void;

  constructor(private player: Player, private eggs: () => DinosaurEgg[], private bus: EventBus, private inDeposit: (p: THREE.Vector3) => boolean) {}

  get busy(): boolean { return this.pending !== null || this.depositing; }

  /** What pressing E would do right now (for the contextual prompt). */
  prompt(): { kind: InteractionKind; egg: DinosaurEgg | null } {
    if (this.carried && this.player.state.canInteract() && this.player.physics.grounded) {
      return { kind: this.inDeposit(this.player.position) ? 'deposit' : 'place', egg: this.carried };
    }
    if (!this.carried && this.focus && this.player.state.canInteract()) return { kind: 'steal', egg: this.focus };
    return { kind: 'none', egg: null };
  }

  private findFocus(): DinosaurEgg | null {
    if (this.carried || this.pending) return null;
    const p = this.player.position;
    let best: DinosaurEgg | null = null;
    let bestD: number = PlayerConfig.interactRadius;
    for (const e of this.eggs()) {
      if (!e.canBePickedUp) continue;
      const ep = e.group.position;
      if (Math.abs(ep.y - EGG_HEIGHT / 2 - p.y) > 1.1) continue;
      const d = Math.hypot(ep.x - p.x, ep.z - p.z);
      if (d < bestD) { bestD = d; best = e; }
    }
    return best;
  }

  /** Is any free egg near (for the "approach" reach animation)? */
  nearEggDistance(): number {
    if (this.carried) return Infinity;
    const p = this.player.position;
    let best = Infinity;
    for (const e of this.eggs()) {
      if (!e.canBePickedUp) continue;
      best = Math.min(best, Math.hypot(e.group.position.x - p.x, e.group.position.z - p.z));
    }
    return best;
  }

  interact(): void {
    if (this.cooldown > 0) return;
    const pr = this.prompt();
    if (pr.kind === 'steal' && pr.egg && this.player.physics.grounded) this.beginPickup(pr.egg);
    else if (pr.kind === 'place' || pr.kind === 'deposit') this.beginPlace(pr.kind === 'deposit');
  }

  private beginPickup(egg: DinosaurEgg): void {
    if (!egg.canBePickedUp || this.pending || this.carried) return; // duplicate guard
    this.pending = egg;
    this.grabbed = false;
    egg.state = 'carried'; // reserved: nobody else can take it
    egg.setHighlighted(false);
    this.grabStart.copy(egg.group.position);
    this.player.state.startAction('pickup');
    this.player.faceTowards(egg.group.position);
    this.bus.emit('egg:pickupStarted', { eggId: egg.id, type: egg.type });
  }

  private beginPlace(deposit: boolean): void {
    if (!this.carried) return;
    this.released = false;
    this.depositing = deposit;
    this.player.state.startAction('place');
    this.player.animator.carryWeight = 0;
    this.player.animator.carryTarget = 0;
  }

  drop(): void {
    const egg = this.carried;
    if (!egg || this.depositing || !this.player.state.canInteract() && this.player.state.action !== 'stumble' && this.player.state.action !== 'fallDown') return;
    this.carried = null;
    egg.state = 'falling';
    const fwd = this.player.forward(this.v1);
    egg.vel.set(this.player.physics.vel.x + fwd.x * 1.6, 2.2, this.player.physics.vel.z + fwd.z * 1.6);
    this.player.animator.carryTarget = 0;
    this.player.animator.carryWeight = 0;
    if (this.player.state.action === 'none') this.player.state.startAction('drop');
    const p = egg.group.position;
    this.bus.emit('egg:dropped', { eggId: egg.id, position: { x: p.x, y: p.y, z: p.z } });
  }

  /** Force-release without animation (reset / respawn). Egg returns home. */
  forceReturnEgg(): void {
    const egg = this.carried ?? this.pending;
    if (egg) {
      egg.group.position.copy(egg.homePosition);
      egg.group.quaternion.identity();
      egg.vel.set(0, 0, 0);
      egg.state = 'ground';
    }
    this.carried = null;
    this.pending = null;
    this.depositing = false;
    this.player.animator.carryTarget = 0;
    this.player.animator.carryWeight = 0;
  }

  /** Midpoint between the palms — the egg's attachment point. */
  private handMid(out: THREE.Vector3): THREE.Vector3 {
    const m = this.player.model;
    m.handWorld('L', this.v1);
    m.handWorld('R', this.v2);
    out.copy(this.v1).add(this.v2).multiplyScalar(0.5);
    // Keep the dedicated attach node in sync (torso space) for other systems.
    const torso = m.bones.torso;
    m.eggAttach.position.copy(torso.worldToLocal(this.v2.copy(out)));
    return out;
  }

  private attachEggToHands(egg: DinosaurEgg): void {
    this.handMid(egg.group.position);
    this.player.model.bones.torso.getWorldQuaternion(this.q);
    egg.group.quaternion.copy(this.q);
  }

  /** Called after animation has been applied for this frame. */
  update(dt: number): void {
    const st = this.player.state;
    if (this.cooldown > 0) this.cooldown -= dt;
    // Focus / highlight
    const f = this.findFocus();
    if (f !== this.focus) {
      this.focus?.setHighlighted(false);
      f?.setHighlighted(true);
      if (f) this.bus.emit('egg:approached', { eggId: f.id });
      this.focus = f;
    }

    // Pickup sequence
    if (this.pending) {
      const egg = this.pending;
      if (st.action !== 'pickup') {
        // Interrupted (e.g. got hit): put the egg back.
        egg.state = 'ground';
        egg.group.quaternion.identity();
        this.pending = null;
        return;
      }
      const t = st.actionProgress;
      // Shuffle into a comfortable grabbing distance during the anticipation.
      if (t < 0.4) this.player.approachPoint(this.grabStart, 0.62, dt);
      else this.player.holdStill();
      if (t >= 0.38) {
        const k = Math.min(1, (t - 0.38) / 0.17);
        const e = k * k * (3 - 2 * k);
        this.handMid(this.v1);
        egg.group.position.lerpVectors(this.grabStart, this.v1, e);
        this.player.model.bones.torso.getWorldQuaternion(this.q);
        egg.group.quaternion.slerp(this.q, e);
        if (!this.grabbed && t >= 0.45) {
          this.grabbed = true;
          egg.homePosition.copy(this.grabStart);
          this.player.spawnPickupParticles(this.grabStart);
          const p = this.grabStart;
          this.bus.emit('egg:stolen', { eggId: egg.id, type: egg.type, position: { x: p.x, y: p.y, z: p.z } });
        }
      }
      if (t >= 1) {
        this.carried = egg;
        this.pending = null;
        this.cooldown = 0.6;
        st.action = 'none';
        this.player.animator.carryTarget = 1;
        this.player.animator.carryWeight = 1;
      }
    }

    // Place / deposit sequence
    if (this.carried && st.action === 'place') {
      const egg = this.carried;
      const t = st.actionProgress;
      this.player.holdStill();
      if (!this.released) {
        this.attachEggToHands(egg);
        if (t >= 0.5) {
          this.released = true;
          const p = egg.group.position;
          if (this.depositing) {
            this.carried = null;
            egg.state = 'deposited';
            this.depositedCount++;
            this.onDeposit?.(egg);
            this.bus.emit('egg:deposited', { eggId: egg.id, type: egg.type, total: this.depositedCount });
          } else {
            const ground = this.player.physics.world.groundHeight(p.x, p.z, 0.15, p.y + 0.5);
            p.y = Math.max(ground, -50) + EGG_HEIGHT / 2;
            egg.group.quaternion.identity();
            egg.state = 'ground';
            this.carried = null;
            this.bus.emit('egg:placed', { eggId: egg.id, position: { x: p.x, y: p.y, z: p.z } });
          }
        }
      }
    }
    if (st.action === 'place' && st.actionProgress >= 1) {
      st.action = 'none';
      this.cooldown = 0.6;
      if (this.depositing) {
        this.depositing = false;
        st.startAction('celebrate');
      }
    }

    // Carrying: egg rides between the hands every frame.
    if (this.carried && st.action !== 'place') this.attachEggToHands(this.carried);
  }
}

