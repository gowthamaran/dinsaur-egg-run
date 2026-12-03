import * as THREE from 'three';

interface Particle { x: number; y: number; z: number; vx: number; vy: number; vz: number; life: number; max: number; size: number; color: THREE.Color; active: boolean }

/**
 * Pooled voxel particles drawn with a single InstancedMesh (one draw call)
 * for running dust, landing puffs, splashes and egg pickup sparkles.
 */
export class ParticleManager {
  readonly mesh: THREE.InstancedMesh;
  private pool: Particle[] = [];
  private cursor = 0;
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private s = new THREE.Vector3();
  private v = new THREE.Vector3();
  private geo = new THREE.BoxGeometry(1, 1, 1);
  private mat = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.85, depthWrite: false });

  constructor(scene: THREE.Scene, private capacity = 256) {
    this.mesh = new THREE.InstancedMesh(this.geo, this.mat, capacity);
    this.mesh.frustumCulled = false;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    for (let i = 0; i < capacity; i++) {
      this.pool.push({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, life: 0, max: 1, size: 0.1, color: new THREE.Color(), active: false });
      this.mesh.setColorAt(i, new THREE.Color(1, 1, 1));
    }
    this.mesh.count = 0;
    scene.add(this.mesh);
  }

  burst(p: THREE.Vector3, count: number, colors: number[], speed: number, life: number, size: number): void {
    for (let i = 0; i < count; i++) {
      const pt = this.pool[this.cursor];
      this.cursor = (this.cursor + 1) % this.capacity;
      const a = Math.random() * Math.PI * 2;
      const up = 0.4 + Math.random() * 0.8;
      const sp = speed * (0.4 + Math.random() * 0.6);
      pt.x = p.x + (Math.random() - 0.5) * 0.2;
      pt.y = p.y + Math.random() * 0.1;
      pt.z = p.z + (Math.random() - 0.5) * 0.2;
      pt.vx = Math.cos(a) * sp;
      pt.vz = Math.sin(a) * sp;
      pt.vy = up * sp;
      pt.max = pt.life = life * (0.7 + Math.random() * 0.6);
      pt.size = size * (0.7 + Math.random() * 0.6);
      pt.color.setHex(colors[i % colors.length]);
      pt.active = true;
    }
  }

  update(dt: number): void {
    let n = 0;
    for (let i = 0; i < this.capacity; i++) {
      const p = this.pool[i];
      if (!p.active) continue;
      p.life -= dt;
      if (p.life <= 0) { p.active = false; continue; }
      p.vy -= 6 * dt;
      const drag = Math.exp(-3 * dt);
      p.vx *= drag; p.vz *= drag;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      const k = p.life / p.max;
      const sz = p.size * (0.4 + 0.6 * k);
      this.m.compose(this.v.set(p.x, p.y, p.z), this.q, this.s.set(sz, sz, sz));
      this.mesh.setMatrixAt(n, this.m);
      this.mesh.setColorAt(n, p.color);
      n++;
    }
    this.mesh.count = n;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }

  get activeCount(): number { return this.mesh.count; }

  dispose(): void {
    this.geo.dispose();
    this.mat.dispose();
    this.mesh.removeFromParent();
  }
}
