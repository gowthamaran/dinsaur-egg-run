import * as THREE from 'three';
import { PlayerConfig } from './PlayerConfig';
import { PlayerModel } from './PlayerModel';
import { PlayerPhysics } from './PlayerPhysics';
import { Animator, type AnimContext } from './PlayerAnimations';
import { PlayerStateMachine } from './PlayerStateMachine';
import { PlayerController } from './PlayerController';
import { PlayerInteraction } from './PlayerInteraction';
import { getVariant } from './CharacterVariants';
import type { InputSnapshot } from '../core/InputManager';
import type { EventBus } from '../core/EventBus';
import type { CollisionManager } from '../world/CollisionManager';
import type { DinosaurEgg } from '../entities/DinosaurEgg';
import type { ParticleManager } from '../effects/ParticleManager';
import type { ThirdPersonCamera } from '../camera/ThirdPersonCamera';

export interface Hazard { x: number; z: number; r: number; top: number }

/** Aggregates the player's model, physics, controller, animation & interaction. */
export class Player {
  model: PlayerModel;
  readonly physics: PlayerPhysics;
  readonly animator: Animator;
  readonly state = new PlayerStateMachine();
  readonly controller = new PlayerController();
  readonly interaction: PlayerInteraction;
  health: number = PlayerConfig.maxHealth;
  facing = 0;
  private turnRate = 0;
  private phase = 0;
  private time = 0;
  private override: THREE.Vector3 | null = null;
  private hitCooldown = 0;
  private dustTimer = 0;
  private stepSide = 0;
  readonly position = new THREE.Vector3();
  private tmpF = new THREE.Vector3();
  private tmpR = new THREE.Vector3();
  hazards: Hazard[] = [];
  /** Knocked out (health hit zero) — waiting to respawn at the base. */
  defeated = false;

  constructor(
    private scene: THREE.Scene,
    world: CollisionManager,
    private bus: EventBus,
    private particles: ParticleManager,
    eggs: () => DinosaurEgg[],
    inDeposit: (p: THREE.Vector3) => boolean,
    variantId: number,
    private spawn: { pos: THREE.Vector3; yaw: number },
  ) {
    this.model = new PlayerModel(getVariant(variantId));
    this.scene.add(this.model.root);
    this.physics = new PlayerPhysics(world);
    this.animator = new Animator(this.model);
    this.interaction = new PlayerInteraction(this, eggs, bus, inDeposit);
    this.respawn(false);
  }

  setVariant(id: number): void {
    const old = this.model;
    this.model = new PlayerModel(getVariant(id));
    this.model.root.position.copy(old.root.position);
    this.model.root.rotation.copy(old.root.rotation);
    old.dispose();
    this.scene.add(this.model.root);
    this.animator.setModel(this.model);
  }

  forward(out: THREE.Vector3): THREE.Vector3 {
    return out.set(Math.sin(this.facing), 0, Math.cos(this.facing));
  }

  faceTowards(p: THREE.Vector3): void {
    this.targetFacing = Math.atan2(p.x - this.physics.pos.x, p.z - this.physics.pos.z);
  }
  private targetFacing = 0;

  /** Walk gently to `dist` metres from target (used by the steal sequence). */
  approachPoint(target: THREE.Vector3, dist: number, _dt: number): void {
    const p = this.physics.pos;
    const dx = target.x - p.x, dz = target.z - p.z;
    const d = Math.hypot(dx, dz) || 1;
    const err = d - dist;
    const sp = Math.max(-2, Math.min(2, err * 6));
    this.override = new THREE.Vector3((dx / d) * sp, 0, (dz / d) * sp);
    this.targetFacing = Math.atan2(dx, dz);
  }
  holdStill(): void { this.override = new THREE.Vector3(); }

  spawnPickupParticles(p: THREE.Vector3): void {
    this.particles.burst(p, 18, [0xfff2a0, 0xffffff, 0xf2c230], 2.2, 0.7, 0.07);
  }

  respawn(emit = true): void {
    this.interaction?.forceReturnEgg();
    const s = this.spawn;
    this.physics.teleport({ x: s.pos.x, y: s.pos.y + 0.05, z: s.pos.z });
    this.facing = this.targetFacing = s.yaw;
    this.health = PlayerConfig.maxHealth;
    this.defeated = false;
    this.hitCooldown = 2; // brief spawn protection
    this.physics.height = PlayerConfig.height;
    this.controller.reset();
    this.state.reset();
    this.syncModel();
    if (emit) this.bus.emit('player:reset', {});
  }

  /** Apply a hit with knockback from a world point. */
  hit(damage: number, fromX: number, fromZ: number): void {
    if (this.hitCooldown > 0 || ['fallDown', 'lying', 'getUp'].includes(this.state.action)) return;
    this.hitCooldown = 1.0;
    this.health = Math.max(0, this.health - damage);
    const dx = this.physics.pos.x - fromX, dz = this.physics.pos.z - fromZ;
    const d = Math.hypot(dx, dz) || 1;
    this.physics.vel.x = (dx / d) * 6;
    this.physics.vel.z = (dz / d) * 6;
    this.physics.vel.y = 4.5;
    this.physics.grounded = false;
    this.state.startAction('hit');
    this.particles.burst(this.position.clone().setY(this.position.y + 1.1), 10, [0xff6a6a, 0xffffff], 2.5, 0.5, 0.06);
    this.bus.emit('player:hit', { damage });
  }

  update(dt: number, input: InputSnapshot, cam: ThirdPersonCamera): void {
    this.time += dt;
    this.hitCooldown -= dt;
    const st = this.state;

    // ---- discrete actions
    if (input.interactPressed && st.canInteract() && !this.interaction.busy) this.interaction.interact();
    if (input.dropPressed) this.interaction.drop();
    if (input.emotePressed && st.action === 'none' && this.physics.grounded && this.physics.horizontalSpeed < 0.5) {
      st.startAction(input.emotePressed === 'wave' ? 'wave' : 'celebrate');
    }
    if (input.jumpPressed && st.canJump()) this.physics.queueJump();

    // ---- locomotion intent
    cam.forward(this.tmpF);
    cam.right(this.tmpR);
    // Crouch: can't stand up under a low ceiling (tunnel) — stay crouched.
    this.controller.forceCrouch = this.physics.height < PlayerConfig.height && !this.physics.canStand();
    this.controller.compute(input, this.tmpF, this.tmpR, !!this.interaction.carried, this.physics.inWater, dt, st.canMove());
    this.physics.height = this.controller.gait === 'sneak' && this.physics.grounded ? PlayerConfig.crouchHeight : (this.physics.height < PlayerConfig.height && !this.physics.canStand() ? PlayerConfig.crouchHeight : PlayerConfig.height);
    let wish = this.controller.wish;
    if (st.actionLocksMovement) wish = this.override ?? new THREE.Vector3();
    if (st.action === 'stumble') wish = wish.clone().multiplyScalar(0.4);
    this.override = null;

    // ---- physics (fixed sub-steps for frame-rate independence)
    const steps = Math.max(1, Math.ceil(dt / (1 / 60)));
    const h = dt / steps;
    let landed = false, landSpeed = 0, jumped = false;
    for (let i = 0; i < steps; i++) {
      this.physics.step(h, wish.x, wish.z, input.jumpHeld, st.canJump());
      if (this.physics.landedThisStep) { landed = true; landSpeed = Math.max(landSpeed, this.physics.landingSpeed); }
      if (this.physics.jumpedThisStep) jumped = true;
    }
    if (jumped) {
      st.notifyJump();
      if (st.action === 'celebrate' || st.action === 'wave') st.action = 'none';
      this.particles.burst(this.feet(), 6, [0xd8c8a0, 0xc8b890], 1.2, 0.4, 0.06);
    }
    if (landed) this.onLand(landSpeed, cam);

    // ---- facing
    const hs = Math.hypot(wish.x, wish.z);
    if (hs > 0.1 && !st.actionLocksMovement) this.targetFacing = Math.atan2(wish.x, wish.z);
    const prev = this.facing;
    let diff = this.targetFacing - this.facing;
    diff = Math.atan2(Math.sin(diff), Math.cos(diff));
    const turnK = 1 - Math.exp(-PlayerConfig.turnSpeed * (this.physics.grounded ? 1 : 0.5) * dt);
    this.facing += diff * turnK;
    const rate = Math.atan2(Math.sin(this.facing - prev), Math.cos(this.facing - prev)) / Math.max(dt, 1e-4);
    this.turnRate += (rate - this.turnRate) * Math.min(1, dt * 10);

    // ---- hazards
    for (const hz of this.hazards) {
      const d = Math.hypot(this.physics.pos.x - hz.x, this.physics.pos.z - hz.z);
      if (d < hz.r + PlayerConfig.radius * 0.5 && this.physics.pos.y < hz.top) this.hit(10, hz.x, hz.z);
    }

    // ---- action bookkeeping
    this.updateActions();

    // ---- recovery: fell out of the map or ran out of health
    if (this.physics.pos.y < PlayerConfig.killY) this.respawn();
    if (this.health <= 0 && !this.defeated) {
      // Defeat: drop the egg (it returns to its nest), fall over, then get up at the base.
      this.defeated = true;
      this.interaction.forceReturnEgg();
      st.startAction('fallDown');
      this.bus.emit('player:defeated', {});
    }

    // ---- animation
    const speed = this.physics.horizontalSpeed;
    const stride = 1.4 + speed * 0.17;
    if (this.physics.grounded) this.phase = (this.phase + (speed * dt) / stride) % 1;
    st.update({
      grounded: this.physics.grounded, speed, verticalVel: this.physics.vel.y, turnRate: this.turnRate,
      gait: this.controller.gait, hasMoveInput: this.controller.hasMoveInput, carrying: !!this.interaction.carried, inWater: this.physics.inWater, dt,
    });
    this.animator.play(st.animName, st.animBlend, st.restartAnim);
    st.restartAnim = false;
    this.animator.approachTarget = !this.interaction.carried && this.interaction.nearEggDistance() < 2.6 && st.action === 'none' ? 1 : 0;
    this.animator.facingLean = Math.max(-0.14, Math.min(0.14, -this.turnRate * speed * 0.012));
    const ctx: AnimContext = { time: this.time, phase: this.phase, speed, turnRate: this.turnRate, verticalVel: this.physics.vel.y };
    this.animator.update(dt, ctx);

    this.syncModel();
    this.model.root.updateMatrixWorld(true);
    this.interaction.update(dt);
    this.effects(dt, speed);
  }

  private onLand(v: number, cam: ThirdPersonCamera): void {
    const c = PlayerConfig;
    this.bus.emit('player:landed', { impact: v });
    const n = Math.min(22, 4 + Math.floor(v * 0.9));
    this.particles.burst(this.feet(), n, [0xd8c8a0, 0xc8b890, 0xb8a878], 1 + v * 0.08, 0.5, 0.07);
    if (v > c.hardLandingVelocity) cam.addShake(Math.min(1, v / 25));
    if (v > c.fallDamageVelocity) {
      this.health = Math.max(0, this.health - c.fallDamage);
      this.interaction.drop();
      this.state.startAction('fallDown');
    } else if (v > c.stumbleVelocity && this.state.action === 'none') {
      this.state.startAction('stumble');
    } else {
      this.state.notifyLand(v);
    }
  }

  private updateActions(): void {
    const st = this.state;
    if (st.action === 'none' || st.action === 'pickup' || st.action === 'place') return;
    if (st.actionDuration > 0 && st.actionTime >= st.actionDuration) {
      if (st.action === 'fallDown') { st.startAction('lying'); return; }
      st.action = 'none';
    }
    if (st.action === 'lying' && st.actionTime > (this.defeated ? 1.5 : 0.7)) {
      if (this.defeated) this.respawn();
      st.startAction('getUp');
    }
  }

  private feet(): THREE.Vector3 {
    return new THREE.Vector3(this.physics.pos.x, this.physics.pos.y + 0.05, this.physics.pos.z);
  }

  private effects(dt: number, speed: number): void {
    // Running dust: small puffs on footfalls.
    if (this.physics.grounded && speed > 4.6) {
      this.dustTimer -= dt;
      if (this.dustTimer <= 0) {
        this.dustTimer = 0.62 / (speed / 2.2);
        this.stepSide ^= 1;
        const side = this.tmpR.set(Math.cos(this.facing), 0, -Math.sin(this.facing)).multiplyScalar(this.stepSide ? 0.12 : -0.12);
        const p = this.feet().add(side);
        if (this.physics.inWater) this.particles.burst(p.setY(-0.15), 4, [0xbfe8ff, 0xffffff], 1.4, 0.45, 0.06);
        else this.particles.burst(p, speed > 7 ? 3 : 2, [0xd8c8a0, 0xc8b890], 0.6, 0.45, 0.06);
      }
    } else this.dustTimer = 0;
  }

  syncModel(): void {
    const r = this.model.root;
    const p = this.physics.pos;
    r.position.set(p.x, p.y, p.z);
    this.position.set(p.x, p.y, p.z);
    this.model.visual.position.y = this.physics.stepSmoothing;
    r.rotation.y = this.facing;
  }

  get sneaking(): boolean { return this.controller.gait === 'sneak' && this.physics.grounded; }

  get isSprinting(): boolean { return this.controller.sprinting && this.physics.horizontalSpeed > 6; }

  /** Expose movement speed config used by the debug panel. */
  get debugSpeed(): number { return this.physics.horizontalSpeed; }

  dispose(): void {
    this.model.dispose();
  }
}

