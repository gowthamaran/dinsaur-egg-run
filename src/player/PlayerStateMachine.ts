import { GameConfig } from '../config/GameConfig';
import { CLIPS } from './PlayerAnimations';

export type MoveState = 'idle' | 'walk' | 'run' | 'sprint' | 'sneak' | 'jump' | 'fall' | 'land' | 'wade';
export type ActionState = 'none' | 'pickup' | 'place' | 'drop' | 'hit' | 'stumble' | 'fallDown' | 'lying' | 'getUp' | 'celebrate' | 'wave';
export type Gait = 'walk' | 'run' | 'sprint' | 'sneak';

/** Which actions freeze locomotion input. */
const LOCKING: Record<ActionState, boolean> = {
  none: false, pickup: true, place: true, drop: false, hit: true, stumble: false, fallDown: true, lying: true, getUp: true, celebrate: false, wave: false,
};
/** Actions that cancel immediately when the player moves. */
const CANCEL_ON_MOVE: Partial<Record<ActionState, boolean>> = { celebrate: true, wave: true };

export interface StateInputs {
  grounded: boolean;
  speed: number;
  verticalVel: number;
  turnRate: number;
  gait: Gait;
  hasMoveInput: boolean;
  carrying: boolean;
  inWater: boolean;
  dt: number;
}

/**
 * Separates *what the player is doing* (movement + action state) from *how it
 * looks* (animation clip). Gameplay code queries canMove/canJump/canInteract.
 */
export class PlayerStateMachine {
  move: MoveState = 'idle';
  action: ActionState = 'none';
  actionTime = 0;
  private landTimer = 0;
  private takeoffTimer = 0;
  private idleTime = 0;
  private idleLookPlaying = false;
  animName = 'idle';
  animBlend: number = GameConfig.animation.defaultBlend;
  restartAnim = false;
  /** Name shown in the debug panel, e.g. "carry:run". */
  displayAnim = 'idle';

  get actionLocksMovement(): boolean { return LOCKING[this.action]; }
  canMove(): boolean { return !LOCKING[this.action]; }
  canJump(): boolean { return this.action === 'none' || this.action === 'drop' || !!CANCEL_ON_MOVE[this.action]; }
  canInteract(): boolean { return this.action === 'none' || !!CANCEL_ON_MOVE[this.action]; }

  startAction(a: ActionState): void {
    this.action = a;
    this.actionTime = 0;
    this.restartAnim = true;
  }

  get actionDuration(): number {
    const clip = CLIPS[this.action];
    return clip?.duration ?? 0;
  }

  /** Progress 0..1 of the current one-shot action. */
  get actionProgress(): number {
    const d = this.actionDuration;
    return d > 0 ? Math.min(1, this.actionTime / d) : 0;
  }

  notifyJump(): void {
    this.takeoffTimer = 0.18;
    this.restartAnim = true;
  }
  notifyLand(impact: number): void {
    this.landTimer = impact > 8 ? 0.3 : 0.16;
  }

  update(s: StateInputs): void {
    const a = GameConfig.animation;
    this.actionTime += s.dt;
    if (this.takeoffTimer > 0) this.takeoffTimer -= s.dt;
    if (this.landTimer > 0) this.landTimer -= s.dt;

    if (CANCEL_ON_MOVE[this.action] && s.hasMoveInput) this.action = 'none';

    // ---- movement state
    if (!s.grounded) {
      this.move = this.takeoffTimer > 0 || s.verticalVel > 0 ? 'jump' : 'fall';
    } else if (this.landTimer > 0 && s.speed < 2.5) {
      this.move = 'land';
    } else if (s.speed < 0.3) {
      this.move = s.gait === 'sneak' ? 'sneak' : 'idle';
    } else if (s.inWater) {
      this.move = 'wade';
    } else {
      this.move = s.gait;
    }

    // ---- animation choice
    let name: string;
    let blend: number = a.defaultBlend;
    if (this.action !== 'none') {
      name = this.action;
      blend = this.action === 'hit' || this.action === 'drop' ? a.fastBlend : a.defaultBlend;
    } else if (!s.grounded) {
      if (this.takeoffTimer > 0) { name = 'jumpTakeoff'; blend = a.fastBlend; }
      else if (s.verticalVel > -4) { name = 'airborne'; blend = a.defaultBlend; }
      else { name = 'fall'; blend = a.slowBlend; }
    } else if (this.landTimer > 0 && s.speed < 2.5) {
      name = 'land'; blend = a.fastBlend;
    } else if (s.speed < 0.3) {
      if (s.gait === 'sneak') name = 'sneakIdle';
      else if (Math.abs(s.turnRate) > 2.2) name = s.turnRate > 0 ? 'turnLeft' : 'turnRight';
      else name = 'idle';
    } else if (s.gait === 'sneak') {
      name = 'sneak';
    } else {
      // Pick locomotion clip from actual speed so animation matches movement.
      name = s.speed > 6.8 ? 'sprint' : s.speed > (s.carrying ? 4.4 : 4.8) ? 'run' : 'walk';
      blend = a.defaultBlend;
    }

    // Occasional idle look-around
    if (name === 'idle') {
      this.idleTime += s.dt;
      if (this.idleTime > a.idleLookDelay && !this.idleLookPlaying) {
        this.idleLookPlaying = true;
        this.idleTime = -CLIPS.idleLook.duration!;
      }
      if (this.idleLookPlaying) {
        if (this.idleTime >= 0) { this.idleLookPlaying = false; this.idleTime = 0; }
        else { name = 'idleLook'; blend = a.slowBlend; }
      }
    } else {
      this.idleTime = 0;
      this.idleLookPlaying = false;
    }

    this.animName = name;
    this.animBlend = blend;
    const carryNames: Record<string, string> = {
      idle: 'carryIdle', idleLook: 'carryIdle', walk: 'carryWalk', run: 'carryRun', sprint: 'carrySprint',
      jumpTakeoff: 'carryJump', airborne: 'carryJump', fall: 'carryFall', land: 'carryLand', sneak: 'carrySneak', sneakIdle: 'carrySneak',
    };
    this.displayAnim = s.carrying && carryNames[name] ? carryNames[name] : name;
  }

  reset(): void {
    this.move = 'idle';
    this.action = 'none';
    this.actionTime = 0;
    this.landTimer = this.takeoffTimer = 0;
    this.idleTime = 0;
  }
}
