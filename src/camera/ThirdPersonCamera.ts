import * as THREE from 'three';
import { GameConfig } from '../config/GameConfig';
import type { CollisionManager } from '../world/CollisionManager';

/**
 * Orbit-style third person camera: mouse / touch rotate yaw & pitch, wheel zooms,
 * a ray cast against the world pulls the camera in front of walls, and it eases
 * back out once the view clears.
 */
export class ThirdPersonCamera {
  readonly camera: THREE.PerspectiveCamera;
  yaw = 0;
  pitch: number = GameConfig.camera.initialPitch;
  distance: number = GameConfig.camera.distance;
  private currentDist: number = GameConfig.camera.distance;
  private target = new THREE.Vector3();
  private initialized = false;
  sensitivity = 1;
  invertY = false;
  shakeEnabled: boolean = GameConfig.camera.shakeEnabled;
  private shake = 0;
  private fovBoost = 0;
  private portraitBoost = 0;

  constructor(aspect: number, private world: CollisionManager) {
    this.camera = new THREE.PerspectiveCamera(GameConfig.camera.fov, aspect, 0.1, 400);
  }

  rotate(dx: number, dy: number, touch = false): void {
    const c = GameConfig.camera;
    const s = (touch ? c.touchSensitivity : c.mouseSensitivity) * this.sensitivity;
    this.yaw -= dx * s;
    this.pitch += dy * s * (this.invertY ? -1 : 1);
    this.pitch = Math.max(c.minPitch, Math.min(c.maxPitch, this.pitch));
  }

  zoom(steps: number): void {
    const c = GameConfig.camera;
    this.distance = Math.max(c.minDistance, Math.min(c.maxDistance, this.distance + steps * c.zoomStep));
  }

  addShake(amount: number): void {
    if (this.shakeEnabled) this.shake = Math.min(1, this.shake + amount);
  }

  snapTo(pos: THREE.Vector3, yaw: number): void {
    this.yaw = yaw;
    this.target.set(pos.x, pos.y + GameConfig.camera.height, pos.z);
    this.initialized = true;
    this.currentDist = this.distance;
  }

  /** Forward direction on the ground plane (for camera-relative movement). */
  forward(out: THREE.Vector3): THREE.Vector3 {
    return out.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
  }
  right(out: THREE.Vector3): THREE.Vector3 {
    return out.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
  }

  update(dt: number, playerPos: THREE.Vector3, sprinting: boolean, grounded: boolean): void {
    const c = GameConfig.camera;
    const desired = new THREE.Vector3(playerPos.x, playerPos.y + c.height, playerPos.z);
    if (!this.initialized) { this.target.copy(desired); this.initialized = true; }
    // Horizontal follow is tight; vertical follow is softer so jumps don't bob the view.
    const kh = 1 - Math.exp(-c.followLerp * dt);
    const kv = 1 - Math.exp(-(grounded ? c.verticalFollowLerp : c.verticalFollowLerp * 0.5) * dt);
    this.target.x += (desired.x - this.target.x) * kh;
    this.target.z += (desired.z - this.target.z) * kh;
    this.target.y += (desired.y - this.target.y) * kv;
    // Keep the player within a small vertical band even when falling fast.
    this.target.y = Math.max(desired.y - 1.2, Math.min(desired.y + 1.2, this.target.y));

    // Orbit offset
    const cp = Math.cos(this.pitch), sp = Math.sin(this.pitch);
    const dir = new THREE.Vector3(Math.sin(this.yaw) * cp, sp, Math.cos(this.yaw) * cp);

    // Collision: cast from the pivot toward the desired camera position.
    const hit = this.world.raycast(this.target.x, this.target.y, this.target.z, dir.x, dir.y, dir.z, this.distance + c.collisionPadding);
    const allowed = Math.max(0.6, Math.min(this.distance, hit - c.collisionPadding));
    if (allowed < this.currentDist) this.currentDist = allowed; // snap in instantly — never see through walls
    else this.currentDist += (allowed - this.currentDist) * (1 - Math.exp(-c.recoverLerp * dt));

    const cam = this.camera;
    cam.position.copy(this.target).addScaledVector(dir, this.currentDist);
    // Never dip under the floor directly below the camera.
    const floor = this.world.groundHeight(cam.position.x, cam.position.z, 0.1, cam.position.y + 0.5);
    if (cam.position.y < floor + 0.3) cam.position.y = floor + 0.3;

    if (this.shake > 0) {
      const s = this.shake * c.shakeIntensity;
      cam.position.x += (Math.random() - 0.5) * s;
      cam.position.y += (Math.random() - 0.5) * s;
      this.shake = Math.max(0, this.shake - dt * 3);
    }
    cam.lookAt(this.target);

    // Subtle sprint FOV
    const fovTarget = sprinting ? c.sprintFovBoost : 0;
    this.fovBoost += (fovTarget - this.fovBoost) * (1 - Math.exp(-c.fovLerp * dt));
    const fov = c.fov + this.fovBoost + this.portraitBoost;
    if (Math.abs(cam.fov - fov) > 0.01) { cam.fov = fov; cam.updateProjectionMatrix(); }
  }

  get pivot(): THREE.Vector3 { return this.target; }

  resize(aspect: number): void {
    this.camera.aspect = aspect;
    // Portrait: widen vertical FOV a little so the character stays readable.
    this.portraitBoost = aspect < 1 ? 14 : 0;
    this.camera.updateProjectionMatrix();
  }
}
