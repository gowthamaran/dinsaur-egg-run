import * as THREE from 'three';
import { Terrain } from './Terrain';
import { CollisionManager } from './CollisionManager';
import { hash2 } from '../core/AssetManager';

/**
 * Small floating-island voxel playground for testing movement:
 * stairs, ramps, a bridge over a pond, low/high obstacles, an arch and a
 * tunnel for camera collision, trees, a nest and a deposit zone.
 */
export class TestEnvironment {
  readonly group = new THREE.Group();
  readonly world = new CollisionManager();
  readonly terrain = new Terrain();
  readonly spawn = new THREE.Vector3(0, 0, 14);
  readonly spawnYaw = Math.PI; // face -z (toward the nest)
  readonly nestCenter = new THREE.Vector3(0, 0.2, -15);
  readonly nestSlots: THREE.Vector3[] = [];
  readonly depositCenter = new THREE.Vector3(-9, 0, 12);
  readonly depositRadius = 2.1;
  readonly hazards: Array<{ x: number; z: number; r: number; top: number }> = [];
  private water!: THREE.Mesh;
  private waterTex!: THREE.CanvasTexture;
  private clouds!: THREE.InstancedMesh;
  private cloudData: Array<{ x: number; y: number; z: number; parts: Array<[number, number, number, number, number, number]> }> = [];
  private beam!: THREE.Mesh;
  private disposables: Array<{ dispose(): void }> = [];
  readonly depositPile = new THREE.Group();

  constructor() {
    this.group.name = 'TestEnvironment';
    this.buildTerrain();
    this.buildNest();
    this.buildDeposit();
    this.terrain.build(this.world);
    this.group.add(this.terrain.group);
    this.buildRamps();
    this.buildWater();
    this.buildDecor();
    this.buildClouds();
  }

  private buildTerrain(): void {
    const t = this.terrain;
    // Floating island with tapered underside
    t.fill(-22, -1, -22, 21, -1, 21, 'grass');
    t.fill(-22, -2, -22, 21, -2, 21, 'dirt');
    t.fill(-21, -3, -21, 20, -3, 20, 'dirt');
    t.fill(-19, -4, -19, 18, -4, 18, 'stone');
    t.fill(-16, -5, -16, 15, -5, 15, 'stone');
    t.fill(-12, -6, -12, 11, -6, 11, 'darkStone');
    t.fill(-7, -7, -7, 6, -7, 6, 'darkStone');
    // Ragged edges for a less boxy silhouette
    for (let i = -22; i <= 21; i++) {
      for (const [x, z] of [[i, -22], [i, 21], [-22, i], [21, i]]) {
        if (hash2(x, z, 4) > 0.65) t.set(x, -3, z, 'dirt');
        if (hash2(x, z, 5) > 0.75) {
          t.set(x, -2, z, null);
          t.set(x, -1, z, hash2(x, z, 6) > 0.5 ? 'grass' : null);
        }
      }
    }
    // Spawn pad (flush stone)
    t.fill(-1, -1, 13, 1, -1, 15, 'stone');

    // --- Pond (1 deep) with a sand step out on the south side
    t.fill(5, -1, -11, 11, -1, -5, null);
    t.fill(5, -2, -11, 11, -2, -5, 'sand');
    for (let x = 5; x <= 11; x++) t.addScaled('sand', x, -1, -5, 1, 0.5, 1);
    t.fill(4, -1, -12, 12, -1, -12, 'sand');

    // --- Bridge platforms + stairs
    t.fill(1, 0, -9, 3, 1, -6, 'brick');
    for (let x = 1; x <= 3; x++) {
      t.addScaled('stone', x, 0, -3, 1, 0.5, 1);
      t.addScaled('stone', x, 0, -4, 1, 1.0, 1);
      t.addScaled('stone', x, 0, -5, 1, 1.5, 1);
    }
    t.fill(13, 0, -9, 15, 1, -6, 'brick');
    // Bridge deck + rails
    t.addScaled('planks', 4, 1.75, -8, 9, 0.25, 2);
    t.addScaled('log', 4, 2.0, -8, 9, 0.12, 0.15, false);
    t.addScaled('log', 4, 2.0, -6.15, 9, 0.12, 0.15, false);
    for (let x = 4; x <= 12; x += 2) {
      t.addScaled('log', x, 2.0, -8, 0.15, 0.7, 0.15, false);
      t.addScaled('log', x, 2.0, -6.15, 0.15, 0.7, 0.15, false);
    }
    t.addScaled('log', 4, 2.62, -8, 9, 0.1, 0.15, false);
    t.addScaled('log', 4, 2.62, -6.15, 9, 0.1, 0.15, false);
    t.addScaled('log', 8, -1, -7.5, 0.4, 2.75, 0.4, false);
    this.world.addBox({ minX: 4, maxX: 13, minY: 2, maxY: 2.75, minZ: -8.1, maxZ: -7.95, tag: 'rail' });
    this.world.addBox({ minX: 4, maxX: 13, minY: 2, maxY: 2.75, minZ: -6.05, maxZ: -5.9, tag: 'rail' });

    // --- Terraced hill (needs jumping) + slab stairs
    t.fill(12, 0, 8, 21, 0, 21, 'grass');
    t.fill(15, 1, 11, 21, 1, 21, 'grass');
    t.fill(18, 2, 14, 21, 2, 21, 'grass');
    for (const z of [12, 13]) {
      t.addScaled('planks', 14, 1, z, 1, 0.5, 1);
      t.addScaled('planks', 17, 2, z + 3, 1, 0.5, 1);
    }

    // --- Obstacles
    t.fill(-16, 0, 2, -10, 2, 2, 'brick'); // high wall
    t.fill(-7, 0, -2, -7, 3, -2, 'stone'); // pillar
    t.set(-4, 0, 6, 'planks'); t.set(-3, 0, 6, 'planks'); t.set(-3, 1, 6, 'planks'); // crates
    t.addScaled('log', -9, 0, 8, 3, 0.4, 0.8); // low log (step over)
    t.addScaled('stone', -13, 0, 9, 1, 0.5, 1); // rock (step)
    t.addScaled('mossy', -12, 0, 9, 1, 0.75, 1); // needs a jump
    t.addScaled('planks', -6, 0, 10, 4, 0.3, 0.3); // low fence rail

    // --- Arch (camera collision test)
    t.fill(-3, 0, -1, -3, 2, -1, 'brick');
    t.fill(3, 0, -1, 3, 2, -1, 'brick');
    t.fill(-3, 3, -1, 3, 3, -1, 'brick');

    // --- Tunnel
    t.fill(-18, 0, -14, -18, 1, -9, 'stone');
    t.fill(-14, 0, -14, -14, 1, -9, 'stone');
    t.fill(-18, 2, -14, -14, 2, -9, 'mossy');

    // --- Trees
    for (const [x, z, y] of [[-14, -18, 0], [-19, 6, 0], [17, -16, 0], [-6, 17, 0], [19, 18, 3], [6, 17, 0], [-19, -3, 0], [14, 4, 0]]) {
      this.tree(x, y, z);
    }

    // --- Cactus hazards near the nest path
    for (const [x, z] of [[5, -16], [-5, -13]]) {
      t.fill(x, 0, z, x, 1, z, 'cactus');
      t.addScaled('cactus', x + 1, 0.8, z + 0.3, 0.6, 0.4, 0.4, false);
      t.addScaled('cactus', x + 1.2, 1.2, z + 0.3, 0.4, 0.6, 0.4, false);
      this.hazards.push({ x: x + 0.5, z: z + 0.5, r: 0.95, top: 2.1 });
    }
  }

  private tree(x: number, y: number, z: number): void {
    const t = this.terrain;
    const h = 3 + Math.floor(hash2(x, z, 2) * 2);
    t.fill(x, y, z, x, y + h - 1, z, 'log');
    t.fill(x - 2, y + h, z - 2, x + 2, y + h, z + 2, 'leaves');
    t.fill(x - 1, y + h + 1, z - 1, x + 1, y + h + 1, z + 1, 'leaves');
    t.set(x, y + h + 2, z, 'leaves');
    for (const [a, b] of [[-2, -2], [2, 2], [-2, 2], [2, -2]]) if (hash2(x + a, z + b, 9) > 0.5) t.set(x + a, y + h, z + b, null);
  }

  private buildRamps(): void {
    // Ramp down from bridge platform B (rises toward -z)
    this.world.addRamp({ minX: 13, maxX: 16, minZ: -6, maxZ: 0, axis: 'z', dir: -1, y0: 0, y1: 2 });
    this.terrain.rampMesh(13, -6, 16, 0, 0, 2, 'z', -1);
    // Ramp onto the hill's first terrace (rises toward +x)
    this.world.addRamp({ minX: 8, maxX: 12, minZ: 9, maxZ: 12, axis: 'x', dir: 1, y0: 0, y1: 1 });
    this.terrain.rampMesh(8, 9, 12, 12, 0, 1, 'x', 1);
  }

  private buildWater(): void {
    const c = document.createElement('canvas');
    c.width = c.height = 32;
    const ctx = c.getContext('2d')!;
    for (let y = 0; y < 32; y++) for (let x = 0; x < 32; x++) {
      const n = hash2(x, y, 11);
      ctx.fillStyle = n > 0.9 ? '#bfe8ff' : n > 0.6 ? '#5ab4f0' : '#3a9ae0';
      ctx.fillRect(x, y, 1, 1);
    }
    this.waterTex = new THREE.CanvasTexture(c);
    this.waterTex.magFilter = THREE.NearestFilter;
    this.waterTex.wrapS = this.waterTex.wrapT = THREE.RepeatWrapping;
    this.waterTex.repeat.set(3.5, 3.5);
    this.waterTex.colorSpace = THREE.SRGBColorSpace;
    const g = new THREE.PlaneGeometry(7, 7).rotateX(-Math.PI / 2);
    const m = new THREE.MeshLambertMaterial({ map: this.waterTex, transparent: true, opacity: 0.78, depthWrite: false });
    this.water = new THREE.Mesh(g, m);
    this.water.position.set(8.5, -0.18, -7.5);
    this.water.renderOrder = 1;
    this.group.add(this.water);
    this.disposables.push(g, m, this.waterTex);
    this.world.addVolume({ minX: 5, maxX: 12, minY: -1.5, maxY: -0.1, minZ: -11, maxZ: -4, tag: 'water' });
  }

  private buildNest(): void {
    const c = this.nestCenter;
    const t = this.terrain;
    // Straw floor + ring
    t.addScaled('straw', c.x - 2, 0, c.z - 2, 4, 0.2, 4);
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      const x = c.x + Math.cos(a) * 2.6 - 0.45, z = c.z + Math.sin(a) * 2.6 - 0.45;
      t.addScaled('straw', x, 0, z, 0.9, 0.45, 0.9);
    }
    // Eggs sit in a loose cluster
    const slots = [[-0.7, -0.5], [0.7, -0.4], [0, 0.6], [-1.1, 0.7], [1.1, 0.8]];
    for (const [dx, dz] of slots) this.nestSlots.push(new THREE.Vector3(c.x + dx, 0.2, c.z + dz));
    // Bones decoration (non-colliding)
    const boneMat = new THREE.MeshLambertMaterial({ color: 0xf0e6cc });
    const boneGeo = new THREE.BoxGeometry(1.1, 0.14, 0.14);
    const knobGeo = new THREE.BoxGeometry(0.22, 0.22, 0.3);
    this.disposables.push(boneMat, boneGeo, knobGeo);
    for (const [x, z, r] of [[3.6, 1.5, 0.4], [-3.4, 2.6, -0.8], [2.4, -3.2, 1.2]]) {
      const b = new THREE.Group();
      b.add(new THREE.Mesh(boneGeo, boneMat));
      for (const sx of [-0.55, 0.55]) { const k = new THREE.Mesh(knobGeo, boneMat); k.position.x = sx; b.add(k); }
      b.position.set(c.x + x, 0.08, c.z + z);
      b.rotation.y = r;
      b.traverse((o) => { if ((o as THREE.Mesh).isMesh) (o as THREE.Mesh).castShadow = true; });
      this.group.add(b);
    }
  }

  private buildDeposit(): void {
    const c = this.depositCenter;
    const t = this.terrain;
    // Wooden pad + low crate walls (step-over height)
    t.addScaled('planks', c.x - 1.5, 0, c.z - 1.5, 3, 0.12, 3);
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      if (i === 3) continue; // gap facing spawn
      t.addScaled('planks', c.x + Math.cos(a) * 2 - 0.3, 0, c.z + Math.sin(a) * 2 - 0.3, 0.6, 0.35, 0.6, false);
    }
    const beamGeo = new THREE.CylinderGeometry(1.4, 1.6, 8, 16, 1, true);
    const beamMat = new THREE.MeshBasicMaterial({ color: 0x8af06a, transparent: true, opacity: 0.12, depthWrite: false, side: THREE.DoubleSide });
    this.beam = new THREE.Mesh(beamGeo, beamMat);
    this.beam.position.set(c.x, 4, c.z);
    this.group.add(this.beam);
    this.disposables.push(beamGeo, beamMat);
    // Floating label
    const canvas = document.createElement('canvas');
    canvas.width = 256; canvas.height = 64;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = 'rgba(30,40,20,0.75)';
    ctx.fillRect(8, 8, 240, 48);
    ctx.fillStyle = '#c8ff8a';
    ctx.font = 'bold 30px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('EGG STASH', 128, 44);
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    const sm = new THREE.SpriteMaterial({ map: tex, depthWrite: false });
    const sprite = new THREE.Sprite(sm);
    sprite.scale.set(2.4, 0.6, 1);
    sprite.position.set(c.x, 3.2, c.z);
    this.group.add(sprite);
    this.disposables.push(tex, sm);
    this.depositPile.position.set(c.x, 0.12, c.z);
    this.group.add(this.depositPile);
    this.world.addVolume({ minX: c.x - this.depositRadius, maxX: c.x + this.depositRadius, minY: -1, maxY: 3, minZ: c.z - this.depositRadius, maxZ: c.z + this.depositRadius, tag: 'deposit' });
  }

  private buildDecor(): void {
    // Flowers + grass tufts: two instanced meshes total.
    const flowerGeo = new THREE.BoxGeometry(0.16, 0.16, 0.16).translate(0, 0.32, 0);
    const stemGeo = new THREE.BoxGeometry(0.05, 0.3, 0.05).translate(0, 0.15, 0);
    const tuftGeo = new THREE.BoxGeometry(0.08, 0.3, 0.08).translate(0, 0.15, 0);
    const mat = new THREE.MeshLambertMaterial();
    this.disposables.push(flowerGeo, stemGeo, tuftGeo, mat);
    const spots: Array<[number, number]> = [];
    for (let x = -21; x <= 20; x++) for (let z = -21; z <= 20; z++) {
      if (this.terrain.get(x, -1, z) !== 'grass' || this.terrain.get(x, 0, z)) continue;
      if (Math.hypot(x - this.nestCenter.x, z - this.nestCenter.z) < 3.5) continue;
      if (Math.hypot(x - this.depositCenter.x, z - this.depositCenter.z) < 3) continue;
      if (x >= 7 && x <= 13 && z >= 8 && z <= 12) continue;
      if (hash2(x, z, 31) > 0.84) spots.push([x, z]);
    }
    const cols = [0xf04a6a, 0xf2d230, 0xf8f8f8, 0x8a6af0, 0xf08a2a];
    const flowers = new THREE.InstancedMesh(flowerGeo, mat, spots.length);
    const stems = new THREE.InstancedMesh(stemGeo, mat, spots.length);
    const tufts = new THREE.InstancedMesh(tuftGeo, mat, spots.length * 3);
    const m = new THREE.Matrix4();
    const col = new THREE.Color();
    spots.forEach(([x, z], i) => {
      const ox = x + 0.2 + hash2(x, z, 1) * 0.6, oz = z + 0.2 + hash2(x, z, 2) * 0.6;
      m.makeTranslation(ox, 0, oz);
      flowers.setMatrixAt(i, m); stems.setMatrixAt(i, m);
      flowers.setColorAt(i, col.setHex(cols[Math.floor(hash2(x, z, 3) * cols.length)]));
      stems.setColorAt(i, col.setHex(0x3a8a2a));
      for (let k = 0; k < 3; k++) {
        m.makeTranslation(x + hash2(x, z, 10 + k), 0, z + hash2(x, z, 20 + k));
        tufts.setMatrixAt(i * 3 + k, m);
        tufts.setColorAt(i * 3 + k, col.setHex(k % 2 ? 0x5ab83a : 0x4aa032));
      }
    });
    for (const im of [flowers, stems, tufts]) { im.computeBoundingSphere(); this.group.add(im); }
  }

  private buildClouds(): void {
    const geo = new THREE.BoxGeometry(1, 1, 1);
    const mat = new THREE.MeshLambertMaterial({ color: 0xffffff, emissive: 0x9aa8c0, emissiveIntensity: 0.35, transparent: true, opacity: 0.92 });
    this.disposables.push(geo, mat);
    let count = 0;
    for (let i = 0; i < 12; i++) {
      const parts: Array<[number, number, number, number, number, number]> = [];
      const n = 3 + Math.floor(hash2(i, 1, 2) * 3);
      for (let k = 0; k < n; k++) parts.push([(k - n / 2) * 2.2, hash2(i, k, 3) * 0.8, hash2(i, k, 4) * 2 - 1, 3 + hash2(i, k, 5) * 2, 1.2 + hash2(i, k, 6) * 0.8, 2.5 + hash2(i, k, 7) * 1.5]);
      this.cloudData.push({ x: (hash2(i, 9, 1) - 0.5) * 140, y: 18 + hash2(i, 9, 2) * 10, z: (hash2(i, 9, 3) - 0.5) * 140, parts });
      count += n;
    }
    this.clouds = new THREE.InstancedMesh(geo, mat, count);
    this.clouds.frustumCulled = false;
    this.group.add(this.clouds);
    this.updateClouds(0);
  }

  private cloudT = 0;
  private updateClouds(dt: number): void {
    this.cloudT += dt;
    const m = new THREE.Matrix4();
    let idx = 0;
    for (const c of this.cloudData) {
      let x = c.x + this.cloudT * 0.6;
      x = ((x + 80) % 160 + 160) % 160 - 80;
      for (const [px, py, pz, sx, sy, sz] of c.parts) {
        m.compose(new THREE.Vector3(x + px, c.y + py, c.z + pz), new THREE.Quaternion(), new THREE.Vector3(sx, sy, sz));
        this.clouds.setMatrixAt(idx++, m);
      }
    }
    this.clouds.instanceMatrix.needsUpdate = true;
  }

  update(dt: number, time: number): void {
    this.waterTex.offset.set(Math.sin(time * 0.3) * 0.05, time * 0.03);
    (this.beam.material as THREE.MeshBasicMaterial).opacity = 0.1 + Math.sin(time * 2) * 0.04;
    this.updateClouds(dt);
  }

  dispose(): void {
    this.terrain.dispose();
    this.disposables.forEach((d) => d.dispose());
  }
}
