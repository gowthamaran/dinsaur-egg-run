import * as THREE from 'three';
import { buildMonster, type MonsterRig } from './MonsterModel';
import { MonsterAnimator, type MonsterAnim } from './MonsterAnimator';
import type { MonsterDef } from './MonsterRegistry';
import type { NavGrid } from './NavGrid';
import type { CollisionManager } from '../world/CollisionManager';
import { BURST_RECOVERY, RARITY, rarityRank } from '../config/RarityConfig';
import { attacksFor, makeTelegraph, type AttackDef } from './Attacks';
import { NIGHT, CROUCH_DETECTION } from '../config/Phase3Config';

export type AIState =
  | 'IDLE' | 'SLEEPING' | 'PATROLLING' | 'INVESTIGATING' | 'ALERT' | 'ROARING'
  | 'CHASING' | 'ATTACKING' | 'RECOVERING' | 'RETURNING' | 'RESETTING';

/** What the AI needs to know about the player each tick. */
export interface PlayerView {
  pos: THREE.Vector3;
  sneaking: boolean;
  inBase: boolean;
  /** nestId of the egg the player is carrying (0 = none). */
  carryingNest: number;
  defeated: boolean;
  stealth: boolean;
  /** A successful attack: fatal unless a shield absorbs it. */
  kill(fromX: number, fromZ: number, cause: string): void;
}

export interface MonsterHooks {
  onAlert(m: WildMonster): void;
  onChaseStart(m: WildMonster): void;
  onChaseEnd(m: WildMonster, reason: 'base' | 'egg' | 'timeout' | 'escaped' | 'unreachable'): void;
  onAttack(m: WildMonster, hit: boolean): void;
  onAttackWarn(m: WildMonster, a: AttackDef): void;
  onHazard(x: number, z: number, r: number, seconds: number): void;
  onRoar(m: WildMonster): void;
  onFootstep(m: WildMonster, heavy: boolean): void;
}

// ---------------------------------------------------------------- icons
const iconTex = new Map<string, THREE.SpriteMaterial>();
function iconMaterial(kind: '!' | '?' | 'z' | '…'): THREE.SpriteMaterial {
  const hit = iconTex.get(kind);
  if (hit) return hit;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const ctx = c.getContext('2d')!;
  const col = kind === '!' ? '#ff3a3a' : kind === '?' ? '#ffd83a' : kind === 'z' ? '#bfe8ff' : '#ffffff';
  ctx.fillStyle = 'rgba(20,14,30,0.85)';
  ctx.beginPath(); ctx.arc(32, 30, 26, 0, Math.PI * 2); ctx.fill();
  ctx.lineWidth = 5; ctx.strokeStyle = col; ctx.stroke();
  ctx.fillStyle = col;
  ctx.font = 'bold 40px system-ui, sans-serif';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(kind === 'z' ? 'Zz' : kind, 32, 32);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  const m = new THREE.SpriteMaterial({ map: t, depthTest: false, depthWrite: false });
  iconTex.set(kind, m);
  return m;
}

/**
 * Reusable wild-monster controller. Every monster runs the same FSM, reading
 * its numbers (speeds, radii, durations, damage) from its MonsterDef.
 */
export class WildMonster {
  rig: MonsterRig;
  animator: MonsterAnimator;
  def: MonsterDef;
  state: AIState = 'IDLE';
  stateTime = 0;
  readonly pos = new THREE.Vector3();
  private vel = new THREE.Vector3();
  heading = 0;
  private grounded = true;
  suspicion = 0;
  private path: Array<{ x: number; z: number }> | null = null;
  private repathTimer = 0;
  private stuckTimer = 0;
  private lastProgressPos = new THREE.Vector3();
  private noPathTime = 0;
  private farTime = 0;
  private chaseTime = 0;
  private burstTime = 0;
  private recoverBurst = 0;
  private attackCooldown = 0;
  private guardChase = false;
  private idleAnim: MonsterAnim = 'idle';
  private idleDuration = 3;
  private turnRate = 0;
  private perceiveTimer = 0;
  private hasLOS = false;
  readonly icon: THREE.Sprite;
  private anim: MonsterAnim = 'idle';
  private animT = 0;
  dormant = false;
  private dormantAcc = 0;
  /** Global night factor 0..1 (set by the day/night system). */
  static night = 0;
  readonly attacks: AttackDef[];
  private attackCd: number[];
  private atk: AttackDef | null = null;
  private atkPhase: 'prep' | 'active' | 'recover' = 'prep';
  private atkResolved = false;
  private atkTarget = new THREE.Vector3();
  private atkDir = 0;
  private telegraph: THREE.Mesh | null = null;
  private rank: number;
  /** Speed (m/s) for external effects (dust trails). */
  get speed(): number { return Math.hypot(this.vel.x, this.vel.z); }
  get isBoss(): boolean { return this.def.id > 60; }
  /** Clearance (cells) this body needs on the nav grid. */
  readonly clearance: number;

  constructor(
    def: MonsterDef,
    public nestId: number,
    public home: THREE.Vector3,
    public territory: number,
    private nav: NavGrid,
    private world: CollisionManager,
    private hooks: MonsterHooks,
    private isBlockedXZ: (x: number, z: number) => boolean,
  ) {
    this.def = def;
    this.rank = rarityRank(def.rarity);
    this.attacks = attacksFor(def);
    this.attackCd = this.attacks.map(() => 0);
    this.rig = buildMonster(def, false);
    this.animator = new MonsterAnimator(this.rig);
    this.animator.onStep = (heavy) => this.hooks.onFootstep(this, heavy);
    this.clearance = this.rig.radius > 0.75 ? 2 : 1;
    this.icon = new THREE.Sprite(iconMaterial('!'));
    this.icon.scale.setScalar(0.9);
    this.icon.visible = false;
    this.icon.renderOrder = 10;
    this.rig.root.add(this.icon);
    this.icon.position.set(0, (this.rig.height / this.rig.scale) + 0.6 / this.rig.scale, 0);
    this.icon.scale.setScalar(0.9 / this.rig.scale);
    const start = this.nav.nearest(home.x + 2.5, home.z + 2.5, this.clearance) ?? { x: home.x + 2.5, z: home.z + 2.5 };
    this.pos.set(start.x, this.groundAt(start.x, start.z), start.z);
    this.heading = Math.random() * Math.PI * 2;
    this.syncRig();
  }

  get object(): THREE.Object3D { return this.rig.root; }
  get isHostile(): boolean { return ['ROARING', 'CHASING', 'ATTACKING', 'RECOVERING'].includes(this.state); }
  get isChasing(): boolean { return this.state === 'CHASING' || this.state === 'ATTACKING' || this.state === 'RECOVERING' || this.state === 'ROARING'; }

  private groundAt(x: number, z: number): number {
    const k = this.nav.index(x, z);
    if (k >= 0 && this.nav.walk[k]) return this.nav.height[k];
    const g = this.world.groundHeight(x, z, 0.3, 40);
    return isFinite(g) ? g : 0;
  }

  private setState(s: AIState): void {
    if (this.state === s) return;
    if (this.state === 'ATTACKING') { this.clearTelegraph(); this.atk = null; }
    this.state = s;
    this.stateTime = 0;
    this.path = null;
    switch (s) {
      case 'IDLE': {
        const r = Math.random();
        this.idleAnim = r < 0.35 ? 'look' : r < 0.6 ? 'eat' : 'idle';
        this.idleDuration = 2 + Math.random() * 3;
        break;
      }
      case 'SLEEPING': this.idleDuration = 8 + Math.random() * 7; break;
      case 'RESETTING': this.suspicion = 0; break;
    }
    this.updateIcon();
  }

  private updateIcon(): void {
    const s = this.state;
    let k: '!' | '?' | 'z' | '…' | null = null;
    if (s === 'ALERT' || s === 'ROARING' || s === 'CHASING' || s === 'ATTACKING') k = '!';
    else if (s === 'INVESTIGATING') k = '?';
    else if (s === 'SLEEPING') k = 'z';
    else if (s === 'RETURNING' && this.stateTime < 2.5) k = '…';
    this.icon.visible = !!k;
    if (k) this.icon.material = iconMaterial(k);
  }

  /** Egg from this monster's nest was successfully stolen → immediate aggression. */
  onEggStolen(): void {
    this.guardChase = false;
    this.chaseTime = 0;
    this.burstTime = 0;
    this.setState('ALERT');
    this.hooks.onAlert(this);
  }

  /** Reset for respawn/pool reuse. */
  resetAt(home: THREE.Vector3): void {
    this.home.copy(home);
    const start = this.nav.nearest(home.x + 2.5, home.z + 2.5, this.clearance) ?? { x: home.x, z: home.z };
    this.pos.set(start.x, this.groundAt(start.x, start.z), start.z);
    this.vel.set(0, 0, 0);
    this.suspicion = 0;
    this.chaseTime = 0;
    this.setState('IDLE');
  }

  // ------------------------------------------------------------ perception
  private perceive(player: PlayerView, dt: number): void {
    const d = this.pos.distanceTo(player.pos);
    const nightK = this.rank >= 1 ? 1 + (NIGHT.detection - 1) * WildMonster.night : 1;
    const det = this.def.detectionRadius * nightK * (player.sneaking ? CROUCH_DETECTION : 1) * (player.stealth ? 0.5 : 1) * (this.state === 'SLEEPING' ? 0.45 : 1);
    this.perceiveTimer -= dt;
    if (this.perceiveTimer <= 0) {
      this.perceiveTimer = 0.25;
      // Line of sight from eye height (cheap ray against the collision boxes).
      const ex = this.pos.x, ey = this.pos.y + this.rig.height * 0.8, ez = this.pos.z;
      const dx = player.pos.x - ex, dy = player.pos.y + 1.2 - ey, dz = player.pos.z - ez;
      const len = Math.hypot(dx, dy, dz) || 1;
      this.hasLOS = this.world.raycast(ex, ey, ez, dx / len, dy / len, dz / len, len) >= len - 0.3;
    }
    const sees = !player.inBase && !player.defeated && d < det && this.hasLOS;
    if (sees) {
      const closeness = 1 - d / det;
      const rate = (0.35 + closeness * 1.2) * (player.sneaking ? 0.35 : 1) * (player.stealth ? 0.5 : 1);
      this.suspicion = Math.min(2, this.suspicion + rate * dt);
    } else {
      this.suspicion = Math.max(0, this.suspicion - 0.25 * dt);
    }
  }

  // ------------------------------------------------------------ main tick
  update(dt: number, player: PlayerView): void {
    this.stateTime += dt;
    this.attackCooldown -= dt;
    for (let i = 0; i < this.attackCd.length; i++) this.attackCd[i] -= dt;
    const calm = ['IDLE', 'SLEEPING', 'PATROLLING', 'RESETTING'].includes(this.state);
    if (!this.isChasing) this.perceive(player, dt);
    const distP = Math.hypot(player.pos.x - this.pos.x, player.pos.z - this.pos.z);
    const nearNest = Math.hypot(player.pos.x - this.home.x, player.pos.z - this.home.z) < Math.max(4.5, this.territory * 0.55);

    let wish = 0; // desired speed
    let target: { x: number; z: number } | null = null;
    let faceTarget: { x: number; z: number } | null = null;

    switch (this.state) {
      case 'IDLE':
        this.setAnim(this.idleAnim);
        if (this.stateTime > this.idleDuration) {
          const r = Math.random();
          if (r < 0.15) this.setState('SLEEPING');
          else this.setState('PATROLLING');
        }
        break;
      case 'SLEEPING':
        this.setAnim('sleep');
        if (this.stateTime > this.idleDuration) this.setState('IDLE');
        if (this.suspicion > 0.5) this.setState('INVESTIGATING');
        break;
      case 'PATROLLING': {
        if (!this.path) {
          const a = Math.random() * Math.PI * 2, r = 1.5 + Math.random() * this.territory;
          const pt = this.nav.nearest(this.home.x + Math.cos(a) * r, this.home.z + Math.sin(a) * r, this.clearance, 4);
          this.path = pt ? this.nav.findPath(this.pos.x, this.pos.z, pt.x, pt.z, this.clearance, 1500) : null;
          if (!this.path) { this.setState('IDLE'); break; }
        }
        wish = this.def.walkSpeed;
        target = this.followPath();
        if (!target) this.setState('IDLE');
        break;
      }
      case 'INVESTIGATING':
        // Suspicious: turn toward the player and creep a little closer.
        faceTarget = player.pos;
        this.setAnim(distP > 4 && this.stateTime > 0.8 ? 'move' : 'look');
        if (distP > 4 && this.stateTime > 0.8) {
          wish = this.def.walkSpeed * 0.7;
          target = this.chaseTarget(player, dt);
        }
        if (this.suspicion > 1.6 && nearNest && !player.inBase) {
          // Guarding: too close to the egg for too long → short warning chase.
          this.guardChase = true;
          this.chaseTime = 0;
          this.setState('ALERT');
          this.hooks.onAlert(this);
        } else if (this.suspicion < 0.15 || player.inBase) this.setState('RETURNING');
        break;
      case 'ALERT':
        faceTarget = player.pos;
        this.setAnim('alert');
        if (this.stateTime > 0.35) { this.setState('ROARING'); this.hooks.onRoar(this); }
        break;
      case 'ROARING':
        faceTarget = player.pos;
        this.setAnim('roar');
        if (this.stateTime > 0.9) { this.burstTime = 0; this.setState('CHASING'); this.hooks.onChaseStart(this); }
        break;
      case 'CHASING': {
        this.chaseTime += dt;
        const endReason = this.chaseEndReason(player, distP, dt);
        if (endReason) { this.hooks.onChaseEnd(this, endReason); this.setState('RETURNING'); break; }
        // Burst / recover cycle keeps very fast monsters escapable.
        const burst = RARITY[this.def.rarity].burst;
        if (this.recoverBurst > 0) this.recoverBurst -= dt;
        else { this.burstTime += dt; if (this.burstTime > burst) { this.burstTime = 0; this.recoverBurst = BURST_RECOVERY.seconds; } }
        const maxChase = this.chaseSpeed * (this.guardChase ? 0.85 : 1);
        wish = this.recoverBurst > 0 ? maxChase * BURST_RECOVERY.speedFactor : maxChase;
        target = this.chaseTarget(player, dt);
        faceTarget = distP < 3 ? player.pos : null;
        if (this.attackCooldown <= 0 && Math.abs(player.pos.y - this.pos.y) < 1.8 && !player.inBase) this.tryStartAttack(player, distP);
        break;
      }
      case 'ATTACKING': {
        const r = this.runAttack(dt, player, distP);
        wish = r.wish; target = r.target; faceTarget = r.face;
        break;
      }
      case 'RECOVERING':
        this.setAnim('recover');
        if (this.stateTime > 0.3) {
          const endReason = this.chaseEndReason(player, distP, 0);
          if (endReason) { this.hooks.onChaseEnd(this, endReason); this.setState('RETURNING'); }
          else this.setState('CHASING');
        }
        break;
      case 'RETURNING': {
        if (this.stateTime > 2.5) this.updateIcon();
        if (!this.path || this.repathTimer <= 0) {
          this.repathTimer = 2;
          const pt = this.nav.nearest(this.home.x + 2, this.home.z + 2, this.clearance, 5);
          this.path = pt ? this.nav.findPath(this.pos.x, this.pos.z, pt.x, pt.z, this.clearance, 5000) : null;
        }
        this.repathTimer -= dt;
        wish = this.def.walkSpeed * 1.25;
        target = this.followPath();
        if (!target || Math.hypot(this.pos.x - this.home.x, this.pos.z - this.home.z) < 3.2) this.setState('RESETTING');
        if (this.stateTime > 25) { this.resetAt(this.home); }
        break;
      }
      case 'RESETTING':
        this.setAnim('look');
        if (this.stateTime > 1.2) this.setState('IDLE');
        break;
    }

    if (calm && this.suspicion > 0.45 && this.state !== 'SLEEPING' && !player.inBase) this.setState('INVESTIGATING');

    this.move(dt, wish, target, faceTarget, this.state === 'ATTACKING' && this.atkPhase === 'active' && (this.atk?.lunge ?? 0) > 0);
    if (this.state === 'PATROLLING' || this.state === 'RETURNING' || this.state === 'CHASING' || (this.state === 'INVESTIGATING' && wish > 0)) this.setAnim('move');
    this.animT += dt;
    if (!this.dormant) {
      this.animator.update(dt, { anim: this.anim, speed: Math.hypot(this.vel.x, this.vel.z), sprintSpeed: this.chaseSpeed, t: this.animT, turn: this.turnRate });
    }
    this.syncRig();
  }

  /** Cheap update for far-away monsters: no animation, coarse AI ticks. */
  updateDormant(dt: number, player: PlayerView): void {
    this.dormantAcc += dt;
    if (this.dormantAcc < 0.5) return;
    const step = this.dormantAcc;
    this.dormantAcc = 0;
    if (this.isChasing) { this.update(step, player); return; }
    // Far away and calm: just drift back home if needed.
    if (this.state !== 'IDLE' && this.state !== 'SLEEPING') this.update(step, player);
    else this.stateTime += step;
  }

  /** Peak chase speed (rarity table × family; +10% at night outside the beginner valley). */
  get chaseSpeed(): number {
    return this.def.chaseSpeed * (this.rank >= 1 ? 1 + (NIGHT.chase - 1) * WildMonster.night : 1);
  }

  private tryStartAttack(player: PlayerView, distP: number): void {
    for (let i = 0; i < this.attacks.length; i++) {
      const a = this.attacks[i];
      if (this.attackCd[i] > 0 || distP < a.minRange || distP > a.range) continue;
      if (a.kind === 'charge' && distP > 3 && !this.hasLineTo(player.pos)) continue;
      this.attackCd[i] = a.cooldown;
      this.atk = a;
      this.atkPhase = 'prep';
      this.atkResolved = false;
      this.atkTarget.copy(player.pos);
      this.atkDir = Math.atan2(player.pos.x - this.pos.x, player.pos.z - this.pos.z);
      this.setState('ATTACKING');
      this.telegraph = makeTelegraph(a, this.rig.radius);
      this.rig.root.parent?.add(this.telegraph);
      this.placeTelegraph();
      this.hooks.onAttackWarn(this, a);
      return;
    }
  }

  private hasLineTo(p: THREE.Vector3): boolean {
    return this.nav.lineClear(this.pos.x, this.pos.z, p.x, p.z, this.clearance);
  }

  private placeTelegraph(): void {
    const t = this.telegraph, a = this.atk;
    if (!t || !a) return;
    if (a.shape === 'point') t.position.set(this.atkTarget.x, this.atkTarget.y + 0.06, this.atkTarget.z);
    else t.position.set(this.pos.x, this.pos.y + 0.06, this.pos.z);
    t.rotation.y = a.shape === 'body' ? this.atkDir : this.heading;
    const m = t.material as THREE.MeshBasicMaterial;
    m.opacity = this.atkPhase === 'prep' ? 0.25 + 0.25 * Math.abs(Math.sin(this.stateTime * 14)) : 0.55;
  }

  private clearTelegraph(): void {
    if (!this.telegraph) return;
    this.telegraph.removeFromParent();
    this.telegraph.geometry.dispose();
    (this.telegraph.material as THREE.Material).dispose();
    this.telegraph = null;
  }

  /** Hitbox test against the visible attack (never just "model nearby"). */
  private hits(player: PlayerView): boolean {
    const a = this.atk!;
    if (player.inBase || player.defeated) return false;
    if (Math.abs(player.pos.y - this.pos.y) > (a.kind === 'swoop' ? 2.4 : 1.7)) return false;
    const pr = 0.34;
    if (a.shape === 'point') return Math.hypot(player.pos.x - this.atkTarget.x, player.pos.z - this.atkTarget.z) < a.reach + pr * 0.5;
    const dx = player.pos.x - this.pos.x, dz = player.pos.z - this.pos.z;
    const d = Math.hypot(dx, dz);
    if (a.shape === 'circle') return d < a.reach + pr * 0.5;
    if (a.shape === 'body') return d < this.rig.radius * 0.8 + a.reach * 0.6 + pr;
    // cone: in front of the head within reach
    const ang = Math.abs(Math.atan2(Math.sin(Math.atan2(dx, dz) - this.heading), Math.cos(Math.atan2(dx, dz) - this.heading)));
    return d < a.reach + this.rig.radius * 0.5 + pr && ang < a.half + 0.15;
  }

  private runAttack(dt: number, player: PlayerView, distP: number): { wish: number; target: { x: number; z: number } | null; face: { x: number; z: number } | null } {
    const a = this.atk;
    if (!a) { this.setState('CHASING'); return { wish: 0, target: null, face: null }; }
    let wish = 0, target: { x: number; z: number } | null = null, face: { x: number; z: number } | null = null;
    if (this.atkPhase === 'prep') {
      this.setAnim(a.anim);
      // Track the player while winding up (charges lock direction at the end of prep).
      face = player.pos;
      if (a.shape === 'point') this.atkTarget.lerp(player.pos, Math.min(1, dt * 1.5));
      this.atkDir = Math.atan2(player.pos.x - this.pos.x, player.pos.z - this.pos.z);
      if (this.stateTime >= a.prep) { this.atkPhase = 'active'; this.stateTime = 0; this.setAnim(a.kind === 'stomp' || a.kind === 'hazard' ? 'roar' : 'bite'); }
    } else if (this.atkPhase === 'active') {
      if (a.lunge > 0) {
        wish = this.chaseSpeed * a.lunge;
        target = { x: this.pos.x + Math.sin(this.atkDir) * 10, z: this.pos.z + Math.cos(this.atkDir) * 10 };
      }
      if (!this.atkResolved && this.hits(player)) {
        this.atkResolved = true;
        player.kill(this.pos.x, this.pos.z, a.kind);
        this.hooks.onAttack(this, true);
      }
      if (this.stateTime >= a.active) {
        if (a.slow) this.hooks.onHazard(this.atkTarget.x, this.atkTarget.z, a.reach, 2.5);
        if (!this.atkResolved) this.hooks.onAttack(this, false);
        this.atkPhase = 'recover';
        this.stateTime = 0;
        this.clearTelegraph();
      }
    } else {
      this.setAnim('recover');
      if (this.stateTime >= a.recover) {
        this.atk = null;
        this.attackCooldown = 0.35;
        const endReason = this.chaseEndReason(player, distP, 0);
        if (endReason) { this.hooks.onChaseEnd(this, endReason); this.setState('RETURNING'); }
        else this.setState('CHASING');
      }
    }
    this.placeTelegraph();
    return { wish, target, face };
  }

  private chaseEndReason(player: PlayerView, distP: number, dt: number): 'base' | 'egg' | 'timeout' | 'escaped' | 'unreachable' | null {
    if (player.inBase) return 'base';
    if (player.defeated) return 'egg';
    if (!this.guardChase && player.carryingNest !== this.nestId) return 'egg';
    const dur = this.guardChase ? Math.min(6, this.def.chaseDuration * 0.4) : this.def.chaseDuration;
    if (this.chaseTime > dur) return 'timeout';
    if (distP > this.def.detectionRadius * 2.2) { this.farTime += dt; if (this.farTime > 2.5) return 'escaped'; } else this.farTime = 0;
    if (this.noPathTime > 3) return 'unreachable';
    return null;
  }

  /** Steering target toward the player: direct when clear, else A* (throttled). */
  private chaseTarget(player: PlayerView, dt: number): { x: number; z: number } | null {
    const px = player.pos.x, pz = player.pos.z;
    const d = Math.hypot(px - this.pos.x, pz - this.pos.z);
    const pk = this.nav.index(px, pz);
    const reachable = this.nav.ok(pk, this.clearance) && Math.abs(this.nav.height[pk] - player.pos.y) < 1.2;
    if (d < 7 && reachable && this.nav.lineClear(this.pos.x, this.pos.z, px, pz, this.clearance)) {
      this.noPathTime = 0;
      this.path = null;
      return { x: px, z: pz };
    }
    this.repathTimer -= dt;
    if (!this.path || this.repathTimer <= 0) {
      this.repathTimer = 0.45;
      this.path = this.nav.findPath(this.pos.x, this.pos.z, px, pz, this.clearance, 3500);
      if (!this.path || !reachable) this.noPathTime += 0.45; else this.noPathTime = 0;
    }
    return this.followPath();
  }

  private followPath(): { x: number; z: number } | null {
    if (!this.path || !this.path.length) return null;
    let wp = this.path[0];
    while (wp && Math.hypot(wp.x - this.pos.x, wp.z - this.pos.z) < Math.max(0.6, this.rig.radius)) {
      this.path.shift();
      wp = this.path[0];
    }
    return wp ?? null;
  }

  // ------------------------------------------------------------ locomotion
  private move(dt: number, wish: number, target: { x: number; z: number } | null, face: { x: number; z: number } | null, lunging = false): void {
    let dx = 0, dz = 0;
    if (target && wish > 0) {
      dx = target.x - this.pos.x; dz = target.z - this.pos.z;
      const l = Math.hypot(dx, dz);
      if (l > 0.05) { dx /= l; dz /= l; } else { dx = dz = 0; }
    }
    // Turn toward travel direction; big monsters turn more slowly.
    const fam = this.def.family;
    const turnSpeed = lunging ? 0.6 : this.def.id === 62 ? 1.4 : this.def.id > 60 ? 2.6 : fam === 'raptor' ? 7.5 : fam === 'rex' || fam === 'horned' ? 3.6 : this.rig.def.anim.heavy ? 3.2 : 5.5;
    let desired = this.heading;
    if (dx || dz) desired = Math.atan2(dx, dz);
    else if (face) desired = Math.atan2(face.x - this.pos.x, face.z - this.pos.z);
    let diff = Math.atan2(Math.sin(desired - this.heading), Math.cos(desired - this.heading));
    const maxTurn = turnSpeed * dt;
    diff = Math.max(-maxTurn, Math.min(maxTurn, diff));
    this.heading += diff;
    this.turnRate += (diff / Math.max(dt, 1e-4) - this.turnRate) * Math.min(1, dt * 8);
    // Move along heading (slower while still turning sharply → no moonwalking).
    const align = Math.max(0, Math.cos(Math.atan2(Math.sin(desired - this.heading), Math.cos(desired - this.heading))));
    const sp = (dx || dz) ? wish * (0.35 + 0.65 * align) : 0;
    // Realistic acceleration (m/s²): big dinosaurs build momentum, raptors snap to speed.
    const accel = lunging ? 40 : fam === 'raptor' ? 24 : this.rig.def.anim.heavy ? 9 : 15;
    const tvx = Math.sin(this.heading) * sp, tvz = Math.cos(this.heading) * sp;
    const ddx = tvx - this.vel.x, ddz = tvz - this.vel.z;
    const dl = Math.hypot(ddx, ddz), maxDv = accel * dt;
    if (dl <= maxDv) { this.vel.x = tvx; this.vel.z = tvz; } else { this.vel.x += (ddx / dl) * maxDv; this.vel.z += (ddz / dl) * maxDv; }

    const prev = this.pos.clone();
    this.pos.x += this.vel.x * dt;
    this.pos.z += this.vel.z * dt;
    // Solid collision (trees, walls, fences) with a simplified cylinder.
    const r = Math.min(0.9, this.rig.radius * 0.8);
    this.world.resolveCylinder(this.pos, r, this.rig.height, this.pos.y + 0.65);
    // Never enter forbidden cells (player base, water, lava, cliff edges).
    if (this.isBlockedXZ(this.pos.x, this.pos.z)) { this.pos.x = prev.x; this.pos.z = prev.z; this.vel.multiplyScalar(0.2); this.path = null; }
    // Terrain height awareness: snap to walkable ground (slopes/steps).
    const g = this.groundAt(this.pos.x, this.pos.z);
    if (g > this.pos.y + 0.7) { this.pos.x = prev.x; this.pos.z = prev.z; }
    else {
      const targetY = g;
      if (this.pos.y > targetY + 0.05) { this.pos.y = Math.max(targetY, this.pos.y - 9 * dt); this.grounded = false; }
      else { this.pos.y += (targetY - this.pos.y) * Math.min(1, dt * 16); this.grounded = true; }
    }
    if (this.pos.y < -6) this.resetAt(this.home); // never fall endlessly
    // Swooping flyers leave the ground briefly during the active window.
    if (this.state === 'ATTACKING' && this.atk?.kind === 'swoop') this.pos.y += Math.sin(Math.min(1, this.stateTime / (this.atk.prep + this.atk.active)) * Math.PI) * 0.6;

    // Stuck detection → repath / give up current leg.
    this.stuckTimer += dt;
    if (this.stuckTimer > 1.5) {
      const moved = this.pos.distanceTo(this.lastProgressPos);
      if (sp > 0.5 && moved < 0.35) { this.path = null; this.repathTimer = 0; if (this.state === 'PATROLLING') this.setState('IDLE'); }
      this.lastProgressPos.copy(this.pos);
      this.stuckTimer = 0;
    }
    void this.grounded;
  }

  /** Push this monster away from another (separation). */
  separate(o: WildMonster): void {
    const dx = this.pos.x - o.pos.x, dz = this.pos.z - o.pos.z;
    const d = Math.hypot(dx, dz);
    const min = this.rig.radius + o.rig.radius;
    if (d > 0.001 && d < min) {
      const push = (min - d) * 0.5;
      const nx = this.pos.x + (dx / d) * push, nz = this.pos.z + (dz / d) * push;
      if (!this.isBlockedXZ(nx, nz)) { this.pos.x = nx; this.pos.z = nz; }
    }
  }

  private setAnim(a: MonsterAnim): void {
    if (this.anim !== a) { this.anim = a; this.animT = 0; }
  }

  private syncRig(): void {
    this.rig.root.position.copy(this.pos);
    this.rig.root.rotation.y = this.heading;
    this.icon.position.y = this.rig.height / this.rig.scale + 0.5 / this.rig.scale + Math.sin(this.stateTime * 6) * 0.05;
  }

  dispose(): void {
    this.clearTelegraph();
    this.rig.dispose();
  }
}
