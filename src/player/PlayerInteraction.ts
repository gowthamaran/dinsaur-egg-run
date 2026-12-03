import * as THREE from 'three';
import { PlayerConfig } from './PlayerConfig';
import type { DinosaurEgg } from '../entities/DinosaurEgg';
import type { EventBus } from '../core/EventBus';
import type { Player } from './Player';
import { EGG_HEIGHT } from '../entities/EggTypes';
import { HoldAction } from './HoldAction';
import { HOLD_STEAL_SECONDS, HOLD_DROP_SECONDS } from '../config/Phase4Config';

export type InteractionKind = 'none' | 'steal' | 'place' | 'deposit';

/**
 * Egg interaction rules: finding the nearest egg, the steal sequence, carrying,
 * placing, dropping and depositing. Every change of egg ownership goes through
 * DinosaurEgg.setState(), which rejects invalid transitions (no duplication).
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
  /** Deposit station: auto-deposit when the player walks onto it carrying an egg. */
  autoDeposit = true;
  onDeposit?: (egg: DinosaurEgg) => void;
  /** Hold-to-steal (rarity duration, target locked at press) and hold-to-drop (2 s). */
  readonly holdSteal = new HoldAction<DinosaurEgg>();
  readonly holdDrop = new HoldAction<DinosaurEgg>();

  constructor(private player: Player, private eggs: () => DinosaurEgg[], private bus: EventBus, private inDeposit: (p: THREE.Vector3) => boolean) {}

  get busy(): boolean { return this.pending !== null || this.depositing; }

  /** What pressing E would do right now (for the contextual prompt). */
  prompt(): { kind: InteractionKind; egg: DinosaurEgg | null } {
    if (this.carried && this.player.state.canInteract() && this.player.physics.grounded) {
      return { kind: this.inDeposit(this.player.position) ? 'deposit' : 'place', egg: this.carried };
    }
    if (!this.carried && !this.pending && this.focus && this.player.state.canInteract()) return { kind: 'steal', egg: this.focus };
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
    if (this.pending || this.carried || !egg.canBePickedUp) return;
    if (!egg.setState('PICKING_UP')) return; // ownership reserved — no duplicate grabs
    this.pending = egg;
    this.grabbed = false;
    egg.setHighlighted(false);
    this.grabStart.copy(egg.group.position);
    this.player.state.startAction('pickup');
    this.player.faceTowards(egg.group.position);
    this.bus.emit('egg:pickupStarted', { eggId: egg.id, type: egg.type });
  }

  private beginPlace(deposit: boolean): void {
    if (!this.carried || this.depositing) return;
    this.released = false;
    this.depositing = deposit;
    this.player.state.startAction('place');
    this.player.animator.carryWeight = 0;
    this.player.animator.carryTarget = 0;
  }

  /** Begin a hold-steal on the focused egg (press of E). Place/deposit stay instant. */
  pressInteract(): void {
    if (this.cooldown > 0) return;
    const pr = this.prompt();
    if (pr.kind === 'steal' && pr.egg && this.player.physics.grounded) {
      if (this.holdSteal.begin(pr.egg, HOLD_STEAL_SECONDS[pr.egg.type.rarity])) pr.egg.setHighlighted(true);
    } else if (pr.kind === 'place' || pr.kind === 'deposit') this.beginPlace(pr.kind === 'deposit');
  }

  /** Begin a hold-drop (press of Q while carrying). */
  pressDrop(): void {
    if (this.carried && !this.depositing) this.holdDrop.begin(this.carried, HOLD_DROP_SECONDS);
  }

  /** Advance holds by simulation time; cancel on any invalid condition. */
  updateHolds(dt: number, interactHeld: boolean, dropHeld: boolean, canAct: boolean): void {
    const st = this.holdSteal;
    if (st.target) {
      const e = st.target;
      const ok = canAct && interactHeld && !this.carried && !this.pending && e.canBePickedUp &&
        this.focus === e && this.player.state.canInteract() && this.player.physics.grounded;
      const r = st.update(dt, ok);
      if (r === 'complete') { st.finish(); this.beginPickup(e); }
    }
    const dr = this.holdDrop;
    if (dr.target) {
      const ok = canAct && dropHeld && this.carried === dr.target && !this.depositing;
      const r = dr.update(dt, ok);
      if (r === 'complete') { dr.finish(); this.drop(); }
    }
  }

  cancelHolds(): void { this.holdSteal.cancel(); this.holdDrop.cancel(); }

  drop(): void {
    const egg = this.carried;
    if (!egg || this.depositing) return;
    const st = this.player.state;
    if (!st.canInteract() && !['stumble', 'fallDown', 'hit', 'lying'].includes(st.action)) return;
    if (!egg.setState('DROPPED')) return;
    this.carried = null;
    egg.falling = true;
    const fwd = this.player.forward(this.v1);
    egg.vel.set(this.player.physics.vel.x + fwd.x * 1.6, 2.2, this.player.physics.vel.z + fwd.z * 1.6);
    this.player.animator.carryTarget = 0;
    this.player.animator.carryWeight = 0;
    if (st.action === 'none') st.startAction('drop');
    const p = egg.group.position;
    this.bus.emit('egg:dropped', { eggId: egg.id, nestId: egg.nestId, position: { x: p.x, y: p.y, z: p.z } });
  }

  /** Release without animation (defeat / reset): the egg goes back to its nest. */
  forceReturnEgg(): void {
    this.cancelHolds();
    const egg = this.carried ?? this.pending;
    if (egg) {
      const st = egg.state;
      if (st === 'PICKING_UP') { egg.setState('AT_NEST'); egg.group.position.copy(this.grabStart); egg.group.quaternion.identity(); }
      else if (st === 'CARRIED') egg.setState('RESPAWNING');
      egg.vel.set(0, 0, 0);
      egg.falling = false;
      this.bus.emit('egg:dropped', { eggId: egg.id, nestId: egg.nestId, position: { x: egg.homePosition.x, y: egg.homePosition.y, z: egg.homePosition.z } });
    }
    this.carried = null;
    this.pending = null;
    this.depositing = false;
    this.player.animator.carryTarget = 0;
    this.player.animator.carryWeight = 0;
  }

  private handMid(out: THREE.Vector3): THREE.Vector3 {
    const m = this.player.model;
    m.handWorld('L', this.v1);
    m.handWorld('R', this.v2);
    out.copy(this.v1).add(this.v2).multiplyScalar(0.5);
    const torso = m.bones.torso;
    m.eggAttach.position.copy(torso.worldToLocal(this.v2.copy(out)));
    return out;
  }

  private attachEggToHands(egg: DinosaurEgg): void {
    this.handMid(egg.group.position);
    this.player.model.bones.torso.getWorldQuaternion(this.q);
    egg.group.quaternion.copy(this.q);
  }

  update(dt: number): void {
    const st = this.player.state;
    if (this.cooldown > 0) this.cooldown -= dt;
    const f = this.findFocus();
    if (f !== this.focus) {
      this.focus?.setHighlighted(false);
      f?.setHighlighted(true);
      if (f) this.bus.emit('egg:approached', { eggId: f.id });
      this.focus = f;
    }

    // Auto-deposit: stepping onto the deposit station while carrying banks the egg.
    if (this.autoDeposit && this.carried && !this.depositing && st.action === 'none' && this.player.physics.grounded && this.inDeposit(this.player.position)) {
      this.beginPlace(true);
    }

    // ---- Pickup sequence
    if (this.pending) {
      const egg = this.pending;
      if (st.action !== 'pickup') {
        // Interrupted (hit) before the grab completed: egg stays where it was.
        if (!this.grabbed) { egg.setState('AT_NEST'); egg.group.position.copy(this.grabStart); }
        else egg.setState('DROPPED');
        egg.group.quaternion.identity();
        if (this.grabbed) egg.falling = true;
        this.pending = null;
        return;
      }
      const t = st.actionProgress;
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
          // The grab succeeded — only now is the egg "stolen" (guardian AI listens for this).
          this.grabbed = true;
          this.player.spawnPickupParticles(this.grabStart);
          const p = this.grabStart;
          this.bus.emit('egg:stolen', { eggId: egg.id, nestId: egg.nestId, type: egg.type, position: { x: p.x, y: p.y, z: p.z } });
        }
      }
      if (t >= 1) {
        egg.setState('CARRIED');
        this.carried = egg;
        this.pending = null;
        this.cooldown = 0.6;
        st.action = 'none';
        this.player.animator.carryTarget = 1;
        this.player.animator.carryWeight = 1;
      }
    }

    // ---- Place / deposit sequence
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
            if (egg.setState('DEPOSITED')) {
              this.carried = null;
              this.depositedCount++;
              this.onDeposit?.(egg);
              this.bus.emit('egg:deposited', { eggId: egg.id, nestId: egg.nestId, type: egg.type, total: this.depositedCount });
            }
          } else if (egg.setState('DROPPED')) {
            const ground = this.player.physics.world.groundHeight(p.x, p.z, 0.15, p.y + 0.5);
            p.y = Math.max(ground, -50) + EGG_HEIGHT / 2;
            egg.group.quaternion.identity();
            this.carried = null;
            this.bus.emit('egg:placed', { eggId: egg.id, nestId: egg.nestId, position: { x: p.x, y: p.y, z: p.z } });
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

    // Carrying: the egg rides between the hands every frame (also while crouched).
    if (this.carried && st.action !== 'place') this.attachEggToHands(this.carried);
  }
}
