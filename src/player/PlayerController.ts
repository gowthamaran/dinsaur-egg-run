import * as THREE from 'three';
import { PlayerConfig } from './PlayerConfig';
import type { InputSnapshot } from '../core/InputManager';
import type { Gait } from './PlayerStateMachine';

/**
 * Turns raw input into a camera-relative desired velocity, chooses the gait
 * (walk / run / sprint / sneak) and manages stamina.
 */
export class PlayerController {
  stamina: number = PlayerConfig.maxStamina;
  private staminaDelay = 0;
  private exhausted = false;
  /** Keyboard build-up: start walking, settle into a run after a moment. */
  private holdTime = 0;
  walkToggle = false;
  /** Trained run speed (from Speed XP); never multiplied by monsters' speed. */
  baseRun = 6;
  /** Temporary power-up multipliers. */
  powerMul = 1;
  sprintBoost = 1;
  /** Non-zero while riding a dinosaur (mount run speed). */
  mountSpeed = 0;
  bonusStamina = 0;
  /** Set by Player when there is no headroom to stand up. */
  forceCrouch = false;
  get maxStamina(): number { return PlayerConfig.maxStamina + this.bonusStamina; }
  gait: Gait = 'walk';
  sprinting = false;
  readonly wish = new THREE.Vector3();
  hasMoveInput = false;

  compute(input: InputSnapshot, camForward: THREE.Vector3, camRight: THREE.Vector3, carrying: boolean, inWater: boolean, dt: number, canMove: boolean): void {
    const c = PlayerConfig;
    const mag = Math.min(1, Math.hypot(input.moveX, input.moveY));
    this.hasMoveInput = canMove && mag > 0.08;

    // Camera-relative direction (normalised so diagonals are not faster)
    this.wish.set(0, 0, 0);
    if (this.hasMoveInput) {
      this.wish.addScaledVector(camForward, input.moveY).addScaledVector(camRight, input.moveX);
      if (this.wish.lengthSq() > 1e-6) this.wish.normalize();
    }

    // Gait selection
    if (this.hasMoveInput) this.holdTime += dt; else this.holdTime = 0;
    const wantSprint = input.sprint && this.hasMoveInput;
    if (this.stamina <= 0) this.exhausted = true;
    if (this.exhausted && this.stamina > 30) this.exhausted = false;
    const canSprint = !this.exhausted && this.stamina > (this.sprinting ? 0 : c.minStaminaToSprint);

    let gait: Gait;
    if (input.sneak || this.forceCrouch) gait = 'sneak';
    else if (wantSprint && canSprint) gait = 'sprint';
    else if (input.analog) gait = mag > c.runThreshold ? 'run' : 'walk';
    else gait = this.walkToggle || this.holdTime < 0.45 ? 'walk' : 'run';
    this.gait = gait;
    this.sprinting = gait === 'sprint' && this.hasMoveInput;

    // Phase 3 speed model: everything derives from the trained run speed.
    const run = this.mountSpeed > 0 ? this.mountSpeed : this.baseRun * this.powerMul;
    const walk = run * 0.67, sprint = run * 1.25 * this.sprintBoost;
    let speed: number = gait === 'sneak' ? Math.min(run * 0.4, 6) : gait === 'sprint' ? sprint : gait === 'run' ? run : walk;
    if (carrying) speed *= 0.85;
    if (inWater) speed *= 0.6;
    // Backpedalling relative to the camera is a touch slower.
    if (input.moveY < -0.3 && Math.abs(input.moveX) < 0.5) speed *= c.backwardMultiplier;
    if (input.analog && gait !== 'sprint') speed *= Math.max(0.35, mag);

    this.wish.multiplyScalar(this.hasMoveInput ? speed : 0);

    // Stamina
    if (this.sprinting) {
      this.stamina = Math.max(0, this.stamina - c.staminaDrainPerSec * (carrying ? 1.25 : 1) * dt);
      this.staminaDelay = c.staminaRegenDelay;
    } else if (this.staminaDelay > 0) {
      this.staminaDelay -= dt;
    } else {
      this.stamina = Math.min(this.maxStamina, this.stamina + c.staminaRegenPerSec * dt);
    }
  }

  reset(): void {
    this.stamina = this.maxStamina;
    this.exhausted = false;
    this.holdTime = 0;
    this.wish.set(0, 0, 0);
  }
}
