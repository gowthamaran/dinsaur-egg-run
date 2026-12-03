import * as THREE from 'three';
import { BoxBatch, propMaterial, makeLabel } from '../core/Props';
import { Treadmill } from './Treadmill';
import { Hatchery } from './Hatchery';
import { DinoPark } from './DinoPark';
import { BASE_RECT } from '../world/WorldMap';
import { TREADMILLS } from '../config/Phase3Config';
import type { CollisionManager } from '../world/CollisionManager';
import type { ParticleManager } from '../effects/ParticleManager';

export type StationId = 'deposit' | 'hatchery' | 'market' | 'shop' | 'evolution' | 'wheel' | 'wardrobe' | 'records' | `treadmill${number}` | `pen${number}`;

export interface Station { id: StationId; label: string; icon: string; pos: THREE.Vector3; radius: number }

/**
 * The safe base (Phase 3 layout):
 *  north row  — deposit pad, hatchery (6 incubators), market & shop stalls
 *  middle     — training gym with the seven treadmill tiers, spawn pad
 *  sides      — evolution lab, wardrobe, lucky wheel, speed records board
 *  south      — dinosaur park with twenty enclosures
 */
export class PlayerBase {
  readonly group = new THREE.Group();
  readonly treadmills: Treadmill[] = [];
  readonly hatchery: Hatchery;
  readonly park: DinoPark;
  readonly stations: Station[] = [];
  readonly spawn = new THREE.Vector3(0, 0, 52.4);
  readonly spawnYaw = Math.PI;
  readonly depositCenter = new THREE.Vector3(0, 0, 40.6);
  readonly depositRadius = 2.4;
  readonly hatcheryCenter = new THREE.Vector3(-14, 0, 39.4);
  readonly lanterns: THREE.MeshBasicMaterial[] = [];
  readonly wheelDisc: THREE.Group;
  private ring: THREE.Mesh;
  readonly light: THREE.PointLight;

  constructor(world: CollisionManager, particles: ParticleManager) {
    this.group.name = 'PlayerBase';
    const b = new BoxBatch();
    const { minX, maxX, minZ, maxZ } = BASE_RECT;
    const gate = (x: number, z: number) =>
      (z <= minZ + 0.01 && x > -3.2 && x < 3.2) || ((x <= minX + 0.01 || x >= maxX - 0.01) && z > 39.8 && z < 44.2);

    // ---- Fence with collision (posts every 2 m)
    const seg = (x0: number, z0: number, x1: number, z1: number) => {
      const len = Math.hypot(x1 - x0, z1 - z0);
      const n = Math.round(len / 2);
      for (let i = 0; i < n; i++) {
        const ax = x0 + ((x1 - x0) * i) / n, az = z0 + ((z1 - z0) * i) / n;
        const bx = x0 + ((x1 - x0) * (i + 1)) / n, bz = z0 + ((z1 - z0) * (i + 1)) / n;
        const mx = (ax + bx) / 2, mz = (az + bz) / 2;
        if (gate(mx, mz)) continue;
        const horiz = Math.abs(bz - az) < 0.01;
        b.box(0.22, 1.25, 0.22, ax, 0.62, az, 0xf2f2f2);
        b.box(0.22, 1.25, 0.22, bx, 0.62, bz, 0xf2f2f2);
        b.box(horiz ? 2 : 0.1, 0.12, horiz ? 0.1 : 2, mx, 0.95, mz, 0x4a9ad8);
        b.box(horiz ? 2 : 0.1, 0.12, horiz ? 0.1 : 2, mx, 0.5, mz, 0x4a9ad8);
        world.addBox({ minX: Math.min(ax, bx) - 0.12, maxX: Math.max(ax, bx) + 0.12, minY: 0, maxY: 1.25, minZ: Math.min(az, bz) - 0.12, maxZ: Math.max(az, bz) + 0.12, tag: 'fence' });
      }
    };
    seg(minX, minZ, maxX, minZ); seg(minX, maxZ, maxX, maxZ); seg(minX, minZ, minX, maxZ); seg(maxX, minZ, maxX, maxZ);
    for (const [x, z, rotY] of [[0, minZ, 0], [minX, 42, 1], [maxX, 42, 1]] as const) {
      const w = 6.4, dx = rotY ? 0 : w / 2, dz = rotY ? w / 2 : 0;
      b.box(0.4, 3.2, 0.4, x - dx, 1.6, z - dz, 0x3a7ab8);
      b.box(0.4, 3.2, 0.4, x + dx, 1.6, z + dz, 0x3a7ab8);
      b.box(rotY ? 0.4 : w + 0.4, 0.4, rotY ? w + 0.4 : 0.4, x, 3.2, z, 0x3a7ab8);
      world.addBox({ minX: x - dx - 0.2, maxX: x - dx + 0.2, minY: 0, maxY: 3.2, minZ: z - dz - 0.2, maxZ: z - dz + 0.2 });
      world.addBox({ minX: x + dx - 0.2, maxX: x + dx + 0.2, minY: 0, maxY: 3.2, minZ: z + dz - 0.2, maxZ: z + dz + 0.2 });
    }
    this.sign('MY BASE · SAFE ZONE', '\u{1F6E1}', 0, 4.0, minZ, '#8af0ff', 0.6);

    // ---- Warm lanterns (glow brighter at night)
    const lanternMat = new THREE.MeshBasicMaterial({ color: 0xc89040 });
    this.lanterns.push(lanternMat);
    const lg = new THREE.BoxGeometry(0.34, 0.34, 0.34);
    for (const [x, z] of [[-4, 36.6], [4, 36.6], [-21.4, 39], [21.4, 39], [-21.4, 46], [21.4, 46], [-21.4, 60], [21.4, 60], [-8, 67.4], [8, 67.4]]) {
      b.box(0.14, 2.2, 0.14, x, 1.1, z, 0x5a3a22);
      const l = new THREE.Mesh(lg, lanternMat);
      l.position.set(x, 2.35, z);
      this.group.add(l);
    }
    this.light = new THREE.PointLight(0xffb060, 0, 40, 1.4);
    this.light.position.set(0, 6, 52);
    this.group.add(this.light);

    // ---- Deposit pad
    const d = this.depositCenter;
    b.box(4.6, 0.12, 4.2, d.x, 0.06, d.z, 0x3a8a4a);
    for (const [sx, sz] of [[-2.1, -1.9], [2.1, -1.9], [-2.1, 1.9], [2.1, 1.9]]) b.box(0.25, 2.2, 0.25, d.x + sx, 1.1, d.z + sz, 0xf2c230);
    this.ring = new THREE.Mesh(new THREE.RingGeometry(1.6, 2.0, 32).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x8aff6a, transparent: true, opacity: 0.6 }));
    this.ring.position.set(d.x, 0.14, d.z);
    this.group.add(this.ring);
    this.sign('DEPOSIT EGGS', '⬇', d.x, 2.7, d.z - 1.9, '#c8ff8a', 0.55);
    this.stations.push({ id: 'deposit', label: 'Deposit eggs', icon: 'egg', pos: d.clone(), radius: this.depositRadius });

    // ---- Hatchery (6 incubators)
    this.hatchery = new Hatchery(this.hatcheryCenter, particles);
    this.group.add(this.hatchery.group);
    this.stations.push({ id: 'hatchery', label: 'Hatchery', icon: 'hatch', pos: this.hatcheryCenter.clone().setZ(41), radius: 4.4 });
    for (let i = 0; i < 6; i++) {
      const x = this.hatcheryCenter.x + ((i % 3) - 1) * 2.6, z = this.hatcheryCenter.z + (i < 3 ? 0 : 2.8);
      world.addBox({ minX: x - 0.7, maxX: x + 0.7, minY: 0, maxY: 0.55, minZ: z - 0.7, maxZ: z + 0.7, tag: 'pedestal' });
    }

    // ---- Market + shop stalls
    this.stall(b, world, 11, 39.4, 0xe84a4a, 0xf8f8f8);
    this.sign('DINO MARKET', '$', 11, 3.4, 38.5, '#8aff9a');
    this.stations.push({ id: 'market', label: 'Dinosaur Market', icon: 'sell', pos: new THREE.Vector3(11, 0, 41), radius: 2.6 });
    this.stall(b, world, 17.5, 39.4, 0x3a7ad8, 0xf8f8f8);
    this.sign('SHOP', '\u{1F6D2}', 17.5, 3.4, 38.5, '#8ad8ff');
    this.stations.push({ id: 'shop', label: 'Shop', icon: 'cart', pos: new THREE.Vector3(17.5, 0, 41), radius: 2.6 });

    // ---- Training gym (seven tiers in unlock order)
    TREADMILLS.forEach((_, i) => {
      const t = new Treadmill(i, -15 + i * 5, 48);
      this.treadmills.push(t);
      this.group.add(t.group);
      this.stations.push({ id: `treadmill${i}`, label: `${TREADMILLS[i].name} treadmill`, icon: 'treadmill', pos: t.entry.clone(), radius: 1.5 });
      const p = t.group.position;
      world.addBox({ minX: p.x - 0.95, maxX: p.x + 0.95, minY: 0, maxY: 0.38, minZ: p.z - 1.6, maxZ: p.z + 1.6, tag: 'treadmill' });
      world.addBox({ minX: p.x - 0.7, maxX: p.x + 0.7, minY: 0, maxY: 1.8, minZ: p.z - 1.8, maxZ: p.z - 1.5, tag: 'console' });
    });
    this.sign('TRAINING GYM', '⚡', 0, 3.6, 45.6, '#ffd84a', 0.5);

    // ---- Side stations
    // Evolution lab: three pads converging on one.
    b.box(3, 0.1, 2.6, -19.6, 0.05, 52.5, 0x5a3a8a);
    for (const [sx, sz] of [[-0.8, -0.6], [0.8, -0.6], [0, 0.7]]) b.box(0.6, 0.4, 0.6, -19.6 + sx, 0.2, 52.5 + sz, 0x8a5ad8);
    b.box(0.5, 1.4, 0.5, -19.6, 0.7, 51.3, 0xc8a0ff);
    this.sign('EVOLUTION LAB', '✦', -19.6, 2.8, 52.5, '#d8b0ff', 0.45);
    this.stations.push({ id: 'evolution', label: 'Evolution Lab', icon: 'evolve', pos: new THREE.Vector3(-18.4, 0, 52.5), radius: 2.4 });
    // Wardrobe (skins).
    b.box(1.8, 2.4, 0.8, -19.8, 1.2, 45.4, 0x8a5a2e);
    b.box(1.6, 2.1, 0.05, -19.8, 1.2, 45.82, 0xc89a5a);
    world.addBox({ minX: -20.7, maxX: -18.9, minY: 0, maxY: 2.4, minZ: 45, maxZ: 45.8 });
    this.sign('WARDROBE', '\u{1F455}', -19.8, 3.0, 45.4, '#ffffff', 0.42);
    this.stations.push({ id: 'wardrobe', label: 'Wardrobe', icon: 'shirt', pos: new THREE.Vector3(-19.8, 0, 46.8), radius: 1.9 });
    // Speed records board.
    b.box(2.4, 1.6, 0.15, 19.8, 1.4, 45.4, 0x2a2a3a);
    b.box(2.1, 1.3, 0.05, 19.8, 1.4, 45.5, 0x1a4a2a);
    for (const sx of [-1.1, 1.1]) b.box(0.14, 2.2, 0.14, 19.8 + sx, 1.1, 45.4, 0x5a3a22);
    this.sign('SPEED RECORDS', '⏱', 19.8, 2.7, 45.4, '#8aff9a', 0.42);
    this.stations.push({ id: 'records', label: 'Speed Records', icon: 'speedo', pos: new THREE.Vector3(19.8, 0, 46.8), radius: 1.9 });
    // Lucky wheel (free, fictional rewards only).
    b.box(0.3, 2.6, 0.3, 19.6, 1.3, 52.2, 0x5a5a62);
    b.box(1.6, 0.2, 1.0, 19.6, 0.1, 52.4, 0x5a5a62);
    this.wheelDisc = new THREE.Group();
    const segs = 9;
    for (let i = 0; i < segs; i++) {
      const g = new THREE.CircleGeometry(1.3, 8, (i / segs) * Math.PI * 2, (Math.PI * 2) / segs);
      const m = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ color: ['#5ab84a', '#3a9a3a', '#2a7a2a', '#f2c230', '#3ac8e8', '#4a7ae0', '#9ad06a', '#5a7cff', '#f2b62a'][i], side: THREE.DoubleSide }));
      this.wheelDisc.add(m);
    }
    this.wheelDisc.position.set(19.6, 2.4, 52.0);
    this.wheelDisc.rotation.y = -Math.PI / 2;
    this.group.add(this.wheelDisc);
    world.addBox({ minX: 19.2, maxX: 20.1, minY: 0, maxY: 3.6, minZ: 51.6, maxZ: 52.8 });
    this.sign('LUCKY WHEEL', '\u{1F3A1}', 19.6, 4.1, 52.2, '#ffd84a', 0.45);
    this.stations.push({ id: 'wheel', label: 'Lucky Wheel', icon: 'wheel', pos: new THREE.Vector3(18.2, 0, 52.2), radius: 2.2 });

    // ---- Spawn pad
    b.box(2.2, 0.06, 2.2, this.spawn.x, 0.03, this.spawn.z, 0xf2c230);
    b.box(1.5, 0.07, 1.5, this.spawn.x, 0.04, this.spawn.z, 0x3a7ab8);

    // ---- Dinosaur park: 2 rows × 10 enclosures
    const centers: THREE.Vector3[] = [];
    for (let row = 0; row < 2; row++) for (let k = 0; k < 10; k++) centers.push(new THREE.Vector3(-19.35 + k * 4.3, 0, row === 0 ? 56.5 : 62.3));
    this.park = new DinoPark(centers, world);
    this.group.add(this.park.group);
    this.sign('DINOSAUR PARK', '\u{1F996}', 0, 3.4, 54.0, '#9aff6a', 0.5);

    this.group.add(b.build(propMaterial));
  }

  private stall(b: BoxBatch, world: CollisionManager, x: number, z: number, c1: number, c2: number): void {
    b.box(3, 1.1, 1.2, x, 0.55, z, 0xa8784a);
    b.box(3.1, 0.1, 1.3, x, 1.12, z, 0xd8a868);
    for (const sx of [-1.4, 1.4]) { b.box(0.12, 2.6, 0.12, x + sx, 1.3, z - 0.5, 0x6a4422); b.box(0.12, 2.3, 0.12, x + sx, 1.15, z + 0.9, 0x6a4422); }
    for (let i = 0; i < 6; i++) b.box(0.5, 0.12, 1.8, x - 1.25 + i * 0.5, 2.35, z + 0.2, i % 2 ? c2 : c1, [-0.25, 0, 0]);
    world.addBox({ minX: x - 1.5, maxX: x + 1.5, minY: 0, maxY: 1.1, minZ: z - 0.6, maxZ: z + 0.6, tag: 'counter' });
  }

  private sign(text: string, icon: string, x: number, y: number, z: number, color: string, size = 0.48): void {
    const s = makeLabel(text, { icon, width: Math.max(256, text.length * 22 + 80), size, color });
    s.position.set(x, y, z);
    this.group.add(s);
  }

  inDeposit(p: THREE.Vector3): boolean {
    return Math.hypot(p.x - this.depositCenter.x, p.z - this.depositCenter.z) < this.depositRadius && p.y < 1.5;
  }

  inBase(p: THREE.Vector3): boolean {
    return p.x > BASE_RECT.minX && p.x < BASE_RECT.maxX && p.z > BASE_RECT.minZ && p.z < BASE_RECT.maxZ;
  }

  /** Nearest station with hysteresis so the contextual target doesn't flicker. */
  nearestStation(p: THREE.Vector3, current: StationId | null): Station | null {
    let best: Station | null = null, bd = Infinity;
    for (const s of this.stations) {
      if (s.id === 'deposit') continue;
      let d = Math.hypot(p.x - s.pos.x, p.z - s.pos.z);
      if (s.id === current) d -= 0.4; // stickiness
      if (d < s.radius && d < bd) { bd = d; best = s; }
    }
    const pen = this.park.plotAt(p, 1.9);
    if (pen) {
      const d = Math.hypot(p.x - pen.front.x, p.z - pen.front.z) - (current === `pen${pen.index}` ? 0.4 : 0);
      if (d < bd) best = { id: `pen${pen.index}`, label: `Enclosure ${pen.index + 1}`, icon: 'park', pos: pen.front, radius: 1.9 };
    }
    return best;
  }

  update(dt: number, time: number, night: number, player: THREE.Vector3): void {
    (this.ring.material as THREE.MeshBasicMaterial).opacity = 0.45 + Math.sin(time * 3) * 0.2;
    this.ring.rotation.y += dt * 0.5;
    this.light.intensity = night * 60;
    for (const t of this.treadmills) t.update(dt, time);
    this.park.update(dt, time, player);
  }
}
