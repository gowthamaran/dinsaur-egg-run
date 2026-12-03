import * as THREE from 'three';
import { EGG_HEIGHT, getEggGeometry, getEggType, type EggTypeDef } from './EggTypes';
import { RARITY } from '../config/RarityConfig';
import type { CollisionManager } from '../world/CollisionManager';

/** Explicit egg ownership states (Phase 2). */
export type EggState = 'AT_NEST' | 'PICKING_UP' | 'CARRIED' | 'DROPPED' | 'DEPOSITED' | 'INCUBATING' | 'HATCHED' | 'RESPAWNING';

const TRANSITIONS: Record<EggState, EggState[]> = {
  AT_NEST: ['PICKING_UP'],
  PICKING_UP: ['CARRIED', 'AT_NEST', 'DROPPED'],
  CARRIED: ['DROPPED', 'DEPOSITED', 'RESPAWNING'],
  DROPPED: ['PICKING_UP', 'RESPAWNING'],
  DEPOSITED: ['INCUBATING'],
  INCUBATING: ['HATCHED'],
  HATCHED: [],
  RESPAWNING: ['AT_NEST'],
};

let nextId = 1;

const bodyMat = new THREE.MeshLambertMaterial({ vertexColors: true });
const glowMat = new THREE.MeshBasicMaterial({ vertexColors: true });
const ringGeo = new THREE.RingGeometry(0.34, 0.46, 24).rotateX(-Math.PI / 2);
const beamGeo = new THREE.CylinderGeometry(0.12, 0.3, 6, 8, 1, true).translate(0, 3, 0);

export class DinosaurEgg {
  readonly id = nextId++;
  readonly group = new THREE.Group();
  readonly model = new THREE.Group();
  private ring: THREE.Mesh;
  private ringMaterial: THREE.MeshBasicMaterial;
  private beam: THREE.Mesh;
  private beamMaterial: THREE.MeshBasicMaterial;
  private _state: EggState = 'AT_NEST';
  type: EggTypeDef;
  vel = new THREE.Vector3();
  falling = false;
  highlight = 0;
  private highlightTarget = 0;
  private wobbleT = Math.random() * 10;
  private droppedTime = 0;
  private respawnT = 0;
  homePosition = new THREE.Vector3();
  /** Nest that owns this egg (guardian AI listens for its theft). */
  nestId: number;

  constructor(typeId: number, nestId = 0) {
    this.type = getEggType(typeId);
    this.nestId = nestId;
    const geo = getEggGeometry(typeId);
    const body = new THREE.Mesh(geo.body, bodyMat);
    body.castShadow = true;
    this.model.add(body);
    if (geo.glow) this.model.add(new THREE.Mesh(geo.glow, glowMat));
    this.model.position.y = -EGG_HEIGHT / 2;
    this.group.add(this.model);
    const col = new THREE.Color(RARITY[this.type.rarity].color);
    this.ringMaterial = new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.35, depthWrite: false });
    this.ring = new THREE.Mesh(ringGeo, this.ringMaterial);
    this.ring.position.y = -EGG_HEIGHT / 2 + 0.02;
    this.ring.renderOrder = 2;
    this.group.add(this.ring);
    // Rarity-coloured light beam makes nest eggs visible from afar.
    this.beamMaterial = new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.18, depthWrite: false, side: THREE.DoubleSide });
    this.beam = new THREE.Mesh(beamGeo, this.beamMaterial);
    this.beam.position.y = -EGG_HEIGHT / 2;
    this.beam.renderOrder = 1;
    this.group.add(this.beam);
    this.group.name = `egg_${this.id}`;
  }

  get state(): EggState { return this._state; }

  /** Guarded transition. Returns false (and changes nothing) for invalid moves. */
  setState(next: EggState): boolean {
    if (!TRANSITIONS[this._state].includes(next)) {
      console.warn(`[egg ${this.id}] invalid transition ${this._state} → ${next}`);
      return false;
    }
    this._state = next;
    if (next === 'DROPPED') this.droppedTime = 0;
    if (next === 'RESPAWNING') this.respawnT = 0;
    return true;
  }

  /** Freshly spawned nest egg: start directly in the fade-in respawn state. */
  beginRespawn(): void { this._state = 'RESPAWNING'; this.respawnT = 0; }

  setHighlighted(v: boolean): void { this.highlightTarget = v ? 1 : 0; }

  get canBePickedUp(): boolean {
    return this._state === 'AT_NEST' || (this._state === 'DROPPED' && !this.falling);
  }

  get isCarried(): boolean { return this._state === 'CARRIED' || this._state === 'PICKING_UP'; }

  update(dt: number, world: CollisionManager, time: number): void {
    this.highlight += (this.highlightTarget - this.highlight) * Math.min(1, dt * 10);
    const showRing = !this.isCarried;
    this.ring.visible = showRing;
    this.ringMaterial.opacity = 0.3 + this.highlight * (0.45 + Math.sin(time * 6) * 0.2);
    this.beam.visible = this._state === 'AT_NEST' || this._state === 'DROPPED';
    this.beamMaterial.opacity = 0.12 + Math.sin(time * 2 + this.id) * 0.05 + this.highlight * 0.15;
    this.model.scale.setScalar(1 + this.highlight * 0.08);

    if (this._state === 'AT_NEST') {
      this.wobbleT += dt;
      const w = Math.max(0, Math.sin(this.wobbleT * 0.9)) ** 12;
      this.model.rotation.z = Math.sin(this.wobbleT * 18) * 0.06 * w;
    } else if (this._state === 'DROPPED') {
      this.droppedTime += dt;
      if (this.falling) this.fall(dt, world);
    } else if (this._state === 'RESPAWNING') {
      // Fade back in at the nest.
      this.respawnT += dt;
      const k = Math.min(1, this.respawnT / 0.8);
      this.group.position.copy(this.homePosition);
      this.group.quaternion.identity();
      this.model.scale.setScalar(Math.max(0.05, k));
      if (k >= 1) this.setState('AT_NEST');
    }
  }

  /** Seconds an egg has lain dropped (used to return it to its nest). */
  get timeDropped(): number { return this._state === 'DROPPED' ? this.droppedTime : 0; }

  private fall(dt: number, world: CollisionManager): void {
    const p = this.group.position;
    this.vel.y -= 22 * dt;
    p.addScaledVector(this.vel, dt);
    const ground = world.groundHeight(p.x, p.z, 0.15, p.y + 0.3);
    if (p.y - EGG_HEIGHT / 2 <= ground) {
      p.y = ground + EGG_HEIGHT / 2;
      if (this.vel.y < -3) { this.vel.y *= -0.25; this.vel.x *= 0.5; this.vel.z *= 0.5; }
      else { this.vel.set(0, 0, 0); this.falling = false; this.model.rotation.set(0, 0, 0); }
    }
    this.model.rotation.x += this.vel.z * dt * 2;
    this.model.rotation.z -= this.vel.x * dt * 2;
    if (p.y < -15) { this.falling = false; this.vel.set(0, 0, 0); this.setState('RESPAWNING'); }
  }

  dispose(): void {
    this.ringMaterial.dispose();
    this.beamMaterial.dispose();
    this.group.removeFromParent();
  }
}

export function disposeEggMaterials(): void {
  bodyMat.dispose(); glowMat.dispose(); ringGeo.dispose(); beamGeo.dispose();
}
