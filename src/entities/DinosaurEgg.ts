import * as THREE from 'three';
import { EGG_HEIGHT, getEggGeometry, getEggType, type EggTypeDef } from './EggTypes';
import type { CollisionManager } from '../world/CollisionManager';

export type EggState = 'nest' | 'ground' | 'carried' | 'falling' | 'deposited';

let nextId = 1;

/** Shared materials for all eggs (vertex coloured voxels). */
const bodyMat = new THREE.MeshLambertMaterial({ vertexColors: true });
const glowMat = new THREE.MeshBasicMaterial({ vertexColors: true });
const ringMat = new THREE.MeshBasicMaterial({ color: 0xfff3a0, transparent: true, opacity: 0.0, depthWrite: false });
const ringGeo = new THREE.RingGeometry(0.34, 0.44, 24).rotateX(-Math.PI / 2);

export class DinosaurEgg {
  readonly id = nextId++;
  readonly group = new THREE.Group();
  readonly model = new THREE.Group();
  private ring: THREE.Mesh;
  private ringMaterial: THREE.MeshBasicMaterial;
  state: EggState = 'nest';
  type: EggTypeDef;
  vel = new THREE.Vector3();
  highlight = 0;
  private highlightTarget = 0;
  private bodyMesh: THREE.Mesh;
  private glowMesh: THREE.Mesh | null = null;
  private wobbleT = Math.random() * 10;
  homePosition = new THREE.Vector3();

  constructor(typeId: number) {
    this.type = getEggType(typeId);
    const geo = getEggGeometry(typeId);
    this.bodyMesh = new THREE.Mesh(geo.body, bodyMat);
    this.bodyMesh.castShadow = true;
    this.model.add(this.bodyMesh);
    if (geo.glow) {
      this.glowMesh = new THREE.Mesh(geo.glow, glowMat);
      this.model.add(this.glowMesh);
    }
    // Model origin is the egg's bottom; shift so group origin is the egg centre.
    this.model.position.y = -EGG_HEIGHT / 2;
    this.group.add(this.model);
    this.ringMaterial = ringMat.clone();
    this.ring = new THREE.Mesh(ringGeo, this.ringMaterial);
    this.ring.position.y = -EGG_HEIGHT / 2 + 0.02;
    this.ring.renderOrder = 2;
    this.group.add(this.ring);
    this.group.name = `egg_${this.id}`;
  }

  setHighlighted(v: boolean): void {
    this.highlightTarget = v ? 1 : 0;
  }

  get canBePickedUp(): boolean {
    return this.state === 'nest' || this.state === 'ground';
  }

  /** Update free-standing behaviour (nest wobble, falling physics, highlight). */
  update(dt: number, world: CollisionManager): void {
    this.highlight += (this.highlightTarget - this.highlight) * Math.min(1, dt * 10);
    this.ringMaterial.opacity = this.highlight * (0.55 + Math.sin(performance.now() * 0.006) * 0.25);
    this.ring.visible = this.highlight > 0.02 && this.state !== 'carried';
    const s = 1 + this.highlight * 0.06;
    this.model.scale.setScalar(s);

    if (this.state === 'nest') {
      this.wobbleT += dt;
      // Occasional tiny wobble — the egg feels alive.
      const w = Math.max(0, Math.sin(this.wobbleT * 0.9)) ** 12;
      this.model.rotation.z = Math.sin(this.wobbleT * 18) * 0.06 * w;
    } else if (this.state === 'falling') {
      const p = this.group.position;
      this.vel.y -= 22 * dt;
      p.addScaledVector(this.vel, dt);
      const ground = world.groundHeight(p.x, p.z, 0.15, p.y + 0.3);
      const bottom = p.y - EGG_HEIGHT / 2;
      if (bottom <= ground) {
        p.y = ground + EGG_HEIGHT / 2;
        if (this.vel.y < -3) {
          this.vel.y *= -0.25; // little bounce
          this.vel.x *= 0.5; this.vel.z *= 0.5;
        } else {
          this.vel.set(0, 0, 0);
          this.state = 'ground';
          this.model.rotation.set(0, 0, 0);
        }
      }
      this.model.rotation.x += this.vel.z * dt * 2;
      this.model.rotation.z -= this.vel.x * dt * 2;
      if (p.y < -15) {
        // Fell out of the world: return to where it was last stolen from.
        p.copy(this.homePosition);
        this.vel.set(0, 0, 0);
        this.state = 'ground';
      }
    }
  }

  dispose(): void {
    this.ringMaterial.dispose();
    this.group.removeFromParent();
  }
}

export function disposeEggMaterials(): void {
  bodyMat.dispose(); glowMat.dispose(); ringMat.dispose(); ringGeo.dispose();
}
