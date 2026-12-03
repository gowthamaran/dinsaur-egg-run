/**
 * Central tuning values for the player. Every movement parameter lives here
 * so designers can tweak feel without touching gameplay code.
 */
export const PlayerConfig = {
  // Speeds (units / second)
  walkSpeed: 4,
  runSpeed: 6,
  sprintSpeed: 8,
  sneakSpeed: 2.4, // ~40% of run speed
  carrySpeed: 5,
  carrySprintSpeed: 6.5,
  backwardMultiplier: 0.85,
  /** Analog stick magnitude below this walks, above it runs. */
  runThreshold: 0.65,

  // Acceleration (units / second^2)
  groundAccel: 38,
  groundDecel: 30,
  airAccel: 12,
  airDecel: 2,
  turnSpeed: 14, // radians-ish smoothing rate for facing

  // Jumping / gravity
  jumpHeight: 1.5,
  gravity: 28,
  maxFallSpeed: 30,
  fallGravityMultiplier: 1.35,
  coyoteTime: 0.12,
  jumpBuffer: 0.15,
  /** Release jump early to cut upward velocity (variable jump). */
  jumpCutMultiplier: 0.55,

  // Collision shape (vertical capsule approximated as cylinder w/ rounded step)
  radius: 0.34,
  height: 1.72,
  /** Collider height while crouched (must clear the 1.4 m tunnel). */
  crouchHeight: 1.3,
  stepHeight: 0.55,
  groundSnap: 0.35,
  maxSlopeDeg: 50,

  // Stats
  maxHealth: 100,
  maxStamina: 100,
  staminaDrainPerSec: 22,
  staminaRegenPerSec: 18,
  staminaRegenDelay: 0.8,
  minStaminaToSprint: 12,
  eggCapacity: 1,

  // Landing
  hardLandingVelocity: 14,
  stumbleVelocity: 19,
  fallDamageVelocity: 22,
  fallDamage: 15,

  // Interaction
  interactRadius: 1.7,
  pickupDuration: 1.05,
  placeDuration: 0.8,
  dropDuration: 0.35,

  // World recovery
  killY: -12,
} as const;

export type PlayerConfigType = typeof PlayerConfig;
