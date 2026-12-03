import { PlayerConfig } from './PlayerConfig';
import type { CollisionManager } from '../world/CollisionManager';

export interface Vec3 { x: number; y: number; z: number }

/**
 * Kinematic character body: vertical cylinder with step-up, ground snapping,
 * gravity, coyote time and jump buffering. Pure logic — no rendering.
 */
export class PlayerPhysics {
  pos: Vec3 = { x: 0, y: 0, z: 0 };
  vel: Vec3 = { x: 0, y: 0, z: 0 };
  grounded = false;
  wasGrounded = false;
  timeSinceGrounded = 0;
  jumpBufferTimer = 0;
  jumpedThisStep = false;
  landedThisStep = false;
  landingSpeed = 0;
  hitWall = false;
  /** Visual-only offset that smooths out step-up pops. */
  stepSmoothing = 0;
  inWater = false;
  private jumping = false;

  constructor(readonly world: CollisionManager, private cfg = PlayerConfig) {}
  /** Current collider height (shorter while crouched). */
  height: number = PlayerConfig.height;
  /** Collider radius (larger while mounted). */
  radius: number = PlayerConfig.radius;
  /** Acceleration scale so high trained speeds still feel responsive. */
  accelScale = 1;

  /** True when there is room above to stand at full height. */
  canStand(): boolean {
    const ceil = this.world.ceilingHeight(this.pos.x, this.pos.z, this.radius * 0.95, this.pos.y + 0.05, this.cfg.crouchHeight);
    return ceil - this.pos.y >= this.cfg.height + 0.02;
  }

  get jumpVelocity(): number {
    return Math.sqrt(2 * this.cfg.gravity * this.cfg.jumpHeight);
  }

  teleport(p: Vec3): void {
    this.pos = { ...p };
    this.vel = { x: 0, y: 0, z: 0 };
    this.grounded = false;
    this.stepSmoothing = 0;
  }

  queueJump(): void {
    this.jumpBufferTimer = this.cfg.jumpBuffer;
  }

  /**
   * Advance one fixed step.
   * @param wishX/wishZ desired horizontal velocity (world space)
   */
  step(dt: number, wishX: number, wishZ: number, jumpHeld: boolean, canJump = true): void {
    const c = this.cfg;
    this.jumpedThisStep = false;
    this.landedThisStep = false;
    this.hitWall = false;
    this.wasGrounded = this.grounded;

    // --- Horizontal acceleration
    const wishLen = Math.hypot(wishX, wishZ);
    const accel = this.grounded ? (wishLen > 0.01 ? c.groundAccel * this.accelScale : c.groundDecel * this.accelScale) : (wishLen > 0.01 ? c.airAccel : c.airDecel);
    const dvx = wishX - this.vel.x, dvz = wishZ - this.vel.z;
    const dvl = Math.hypot(dvx, dvz);
    const maxDv = accel * dt;
    if (dvl <= maxDv) { this.vel.x = wishX; this.vel.z = wishZ; }
    else { this.vel.x += (dvx / dvl) * maxDv; this.vel.z += (dvz / dvl) * maxDv; }

    // --- Timers
    if (this.grounded) this.timeSinceGrounded = 0; else this.timeSinceGrounded += dt;
    if (this.jumpBufferTimer > 0) this.jumpBufferTimer -= dt;

    // --- Jump (buffered + coyote)
    if (canJump && this.jumpBufferTimer > 0 && this.timeSinceGrounded <= c.coyoteTime && !this.jumping) {
      this.vel.y = this.jumpVelocity;
      this.grounded = false;
      this.jumping = true;
      this.jumpBufferTimer = 0;
      this.timeSinceGrounded = c.coyoteTime + 1;
      this.jumpedThisStep = true;
    }
    // Variable jump height: releasing early cuts the rise.
    if (this.jumping && !jumpHeld && this.vel.y > 0) {
      this.vel.y *= c.jumpCutMultiplier;
      this.jumping = false;
    }

    // --- Gravity
    if (!this.grounded) {
      const g = this.vel.y < 0 ? c.gravity * c.fallGravityMultiplier : c.gravity;
      this.vel.y = Math.max(this.vel.y - g * dt, -c.maxFallSpeed);
    }

    const prevY = this.pos.y;

    // --- Horizontal move + wall resolution
    this.pos.x += this.vel.x * dt;
    this.pos.z += this.vel.z * dt;
    const stepTop = this.pos.y + (this.grounded ? c.stepHeight : 0.12);
    const res = this.world.resolveCylinder(this.pos, this.radius, this.height, stepTop);
    if (res.hit) {
      this.hitWall = true;
      // Remove velocity into the wall so we slide along it instead of sticking.
      const vn = this.vel.x * res.nx + this.vel.z * res.nz;
      if (vn < 0) { this.vel.x -= vn * res.nx; this.vel.z -= vn * res.nz; }
    }

    // --- Vertical move
    this.pos.y += this.vel.y * dt;

    // Ceiling
    if (this.vel.y > 0) {
      const ceil = this.world.ceilingHeight(this.pos.x, this.pos.z, this.radius, prevY, this.height);
      if (this.pos.y + this.height > ceil) {
        this.pos.y = ceil - this.height;
        this.vel.y = 0;
        this.jumping = false;
      }
    }

    // Ground
    const maxTop = Math.max(prevY, this.pos.y) + (this.wasGrounded ? c.stepHeight : 0.05);
    const ground = this.world.groundHeight(this.pos.x, this.pos.z, this.radius * 0.85, maxTop);
    if (this.vel.y <= 0 && this.pos.y <= ground) {
      if (!this.wasGrounded) {
        this.landedThisStep = true;
        this.landingSpeed = -this.vel.y;
      } else if (ground > prevY + 0.01) {
        // Stepped up: keep visuals smooth.
        this.stepSmoothing -= ground - prevY;
      }
      this.pos.y = ground;
      this.vel.y = 0;
      this.grounded = true;
      this.jumping = false;
    } else if (this.wasGrounded && this.vel.y <= 0 && this.pos.y - ground <= c.groundSnap && !this.jumpedThisStep) {
      // Walking down stairs / slopes: stay glued to the ground.
      this.stepSmoothing += prevY - ground - (prevY - this.pos.y);
      this.pos.y = ground;
      this.vel.y = 0;
      this.grounded = true;
    } else {
      this.grounded = false;
    }

    // Decay visual step smoothing.
    this.stepSmoothing *= Math.exp(-18 * dt);
    if (Math.abs(this.stepSmoothing) < 1e-4) this.stepSmoothing = 0;
    this.stepSmoothing = Math.max(-0.6, Math.min(0.6, this.stepSmoothing));

    this.inWater = !!this.world.volumeAt(this.pos.x, this.pos.y + 0.2, this.pos.z, 'water');
  }

  get horizontalSpeed(): number {
    return Math.hypot(this.vel.x, this.vel.z);
  }
}
