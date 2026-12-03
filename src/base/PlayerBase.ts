import * as THREE from 'three';
import { BoxBatch, propMaterial, glowPropMaterial, makeLabel, setLabel } from '../core/Props';
import { Treadmill } from './Treadmill';
import { Hatchery } from './Hatchery';
import { BASE_RECT } from '../world/WorldMap';
import type { CollisionManager } from '../world/CollisionManager';
import type { ParticleManager } from '../effects/ParticleManager';

export type StationId = 'deposit' | 'hatchery' | 'market' | 'shop' | 'vault' | 'collection' | 'expansion' | `treadmill${number}`;

export interface Station {
  id: StationId;
  label: string;
  icon: string;
  pos: THREE.Vector3;
  radius: number;
}

/**
 * The player's safe base: tiled floor (from WorldMap), a fence with three gates,
 * and every station. Layout is grid-based so future expansions slot in without
 * moving anything (two locked expansion plots are already reserved).
 */
export class PlayerBase {
  readonly group = new THREE.Group();
  readonly treadmills: Treadmill[] = [];
  readonly hatchery: Hatchery;
  readonly stations: Station[] = [];
  readonly spawn = new THREE.Vector3(0, 0, 61.5);
  readonly spawnYaw = Math.PI; // face north toward the gate
  readonly depositCenter = new THREE.Vector3(0, 0, 44.6);
  readonly depositRadius = 2.6;
  private ring: THREE.Mesh;
  private vaultLabel: THREE.Sprite;
  private vaultText = '';
  private coinPile: THREE.Group;

  constructor(world: CollisionManager, particles: ParticleManager) {
    this.group.name = 'PlayerBase';
    const b = new BoxBatch();
    const { minX, maxX, minZ, maxZ } = BASE_RECT;
    const gates = (x: number, z: number) =>
      (z <= minZ + 0.01 && x > -3.2 && x < 3.2) || ((x <= minX + 0.01 || x >= maxX - 0.01) && z > 46.8 && z < 51.2) || (z >= maxZ - 0.01 && x > -2.2 && x < 2.2);

    // ---- Fence (posts every 2 m, two rails) with collision per segment
    const seg = (x0: number, z0: number, x1: number, z1: number) => {
      const len = Math.hypot(x1 - x0, z1 - z0);
      const n = Math.round(len / 2);
      for (let i = 0; i < n; i++) {
        const ax = x0 + ((x1 - x0) * i) / n, az = z0 + ((z1 - z0) * i) / n;
        const bx = x0 + ((x1 - x0) * (i + 1)) / n, bz = z0 + ((z1 - z0) * (i + 1)) / n;
        const mx = (ax + bx) / 2, mz = (az + bz) / 2;
        if (gates(mx, mz)) continue;
        const horiz = Math.abs(bz - az) < 0.01;
        b.box(0.22, 1.25, 0.22, ax, 0.62, az, 0xf2f2f2);
        b.box(0.22, 1.25, 0.22, bx, 0.62, bz, 0xf2f2f2);
        b.box(horiz ? 2 : 0.1, 0.12, horiz ? 0.1 : 2, mx, 0.95, mz, 0x4a9ad8);
        b.box(horiz ? 2 : 0.1, 0.12, horiz ? 0.1 : 2, mx, 0.5, mz, 0x4a9ad8);
        world.addBox({ minX: Math.min(ax, bx) - 0.12, maxX: Math.max(ax, bx) + 0.12, minY: 0, maxY: 1.25, minZ: Math.min(az, bz) - 0.12, maxZ: Math.max(az, bz) + 0.12, tag: 'fence' });
      }
    };
    seg(minX, minZ, maxX, minZ);
    seg(minX, maxZ, maxX, maxZ);
    seg(minX, minZ, minX, maxZ);
    seg(maxX, minZ, maxX, maxZ);
    // Gate arches
    for (const [x, z, rotY] of [[0, minZ, 0], [minX, 49, Math.PI / 2], [maxX, 49, Math.PI / 2]] as const) {
      const w = 6.4;
      const dx = rotY ? 0 : w / 2, dz = rotY ? w / 2 : 0;
      b.box(0.4, 3.2, 0.4, x - dx, 1.6, z - dz, 0x3a7ab8);
      b.box(0.4, 3.2, 0.4, x + dx, 1.6, z + dz, 0x3a7ab8);
      b.box(rotY ? 0.4 : w + 0.4, 0.4, rotY ? w + 0.4 : 0.4, x, 3.2, z, 0x3a7ab8);
      world.addBox({ minX: x - dx - 0.2, maxX: x - dx + 0.2, minY: 0, maxY: 3.2, minZ: z - dz - 0.2, maxZ: z - dz + 0.2 });
      world.addBox({ minX: x + dx - 0.2, maxX: x + dx + 0.2, minY: 0, maxY: 3.2, minZ: z + dz - 0.2, maxZ: z + dz + 0.2 });
    }
    const baseSign = makeLabel('MY BASE · SAFE ZONE', { icon: '🛡', width: 448, size: 0.7, color: '#8af0ff' });
    baseSign.position.set(0, 4.0, minZ);
    this.group.add(baseSign);

    // ---- Deposit station
    const d = this.depositCenter;
    b.box(5, 0.12, 4.6, d.x, 0.06, d.z, 0x3a8a4a);
    for (const [sx, sz] of [[-2.3, -2.1], [2.3, -2.1], [-2.3, 2.1], [2.3, 2.1]]) b.box(0.25, 2.2, 0.25, d.x + sx, 1.1, d.z + sz, 0xf2c230);
    const ringGeo = new THREE.RingGeometry(1.7, 2.1, 32).rotateX(-Math.PI / 2);
    this.ring = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: 0x8aff6a, transparent: true, opacity: 0.6 }));
    this.ring.position.set(d.x, 0.14, d.z);
    this.group.add(this.ring);
    const depSign = makeLabel('DEPOSIT EGGS HERE', { icon: '⬇', width: 384, size: 0.6, color: '#c8ff8a' });
    depSign.position.set(d.x, 2.7, d.z - 2.1);
    this.group.add(depSign);
    this.stations.push({ id: 'deposit', label: 'Deposit eggs', icon: 'egg', pos: d.clone(), radius: this.depositRadius });

    // ---- Hatchery (west)
    this.hatchery = new Hatchery(new THREE.Vector3(-10, 0, 45.4), particles);
    this.group.add(this.hatchery.group);
    this.stations.push({ id: 'hatchery', label: 'Hatchery', icon: 'egg', pos: new THREE.Vector3(-10, 0, 45.4), radius: 4.2 });
    for (let i = 0; i < 3; i++) world.addBox({ minX: -10 + (i - 1) * 2.6 - 0.7, maxX: -10 + (i - 1) * 2.6 + 0.7, minY: 0, maxY: 0.55, minZ: 45.4 - 0.7, maxZ: 45.4 + 0.7, tag: 'pedestal' });

    // ---- Monster Market (east) — stall with striped awning
    this.stall(b, 10.5, 45.2, 0xe84a4a, 0xf8f8f8);
    this.sign('MONSTER MARKET', '💰', 10.5, 3.4, 45.2 - 0.9, '#ffd84a');
    this.stations.push({ id: 'market', label: 'Monster Market', icon: 'coin', pos: new THREE.Vector3(10.5, 0, 46.6), radius: 3 });
    world.addBox({ minX: 9, maxX: 12, minY: 0, maxY: 1.1, minZ: 44.6, maxZ: 45.8, tag: 'counter' });

    // ---- Upgrade shop (south-east)
    this.stall(b, 12.5, 60.6, 0x3a7ad8, 0xf8f8f8);
    this.sign('UPGRADE SHOP', '⚡', 12.5, 3.4, 60.6 - 0.9, '#8ad8ff');
    this.stations.push({ id: 'shop', label: 'Upgrade Shop', icon: 'bolt', pos: new THREE.Vector3(12.5, 0, 62), radius: 2.8 });
    world.addBox({ minX: 11, maxX: 14, minY: 0, maxY: 1.1, minZ: 60, maxZ: 61.2, tag: 'counter' });

    // ---- Coin vault (south-west): chest + coin pile + live total
    b.box(1.8, 1, 1.2, -12.5, 0.5, 61, 0x8a5a2a);
    b.box(1.9, 0.35, 1.3, -12.5, 1.15, 61, 0xa86a2a);
    b.box(0.3, 0.3, 0.1, -12.5, 0.85, 61.66, 0xf2c230);
    for (const sx of [-0.9, 0.9]) b.box(0.08, 1.4, 1.3, -12.5 + sx, 0.7, 61, 0xf2c230);
    world.addBox({ minX: -13.4, maxX: -11.6, minY: 0, maxY: 1.3, minZ: 60.4, maxZ: 61.6, tag: 'vault' });
    this.coinPile = new THREE.Group();
    const coinG = new THREE.CylinderGeometry(0.18, 0.18, 0.05, 10);
    const coinM = new THREE.MeshLambertMaterial({ color: 0xf2c230, emissive: 0x3a2a00 });
    for (let i = 0; i < 14; i++) {
      const c = new THREE.Mesh(coinG, coinM);
      c.position.set(-12.5 + Math.cos(i * 2.4) * 0.5 * (i / 14), 1.35 + i * 0.03, 61 + Math.sin(i * 2.4) * 0.4 * (i / 14));
      this.coinPile.add(c);
    }
    this.group.add(this.coinPile);
    this.vaultLabel = makeLabel('0 coins', { icon: '🪙', width: 320, size: 0.55, color: '#ffd84a' });
    this.vaultLabel.position.set(-12.5, 2.6, 61);
    this.group.add(this.vaultLabel);
    this.stations.push({ id: 'vault', label: 'Coin Vault', icon: 'coin', pos: new THREE.Vector3(-12.5, 0, 62.2), radius: 2.6 });

    // ---- Collection board (inventory access)
    b.box(2.6, 1.6, 0.15, -6, 1.3, 63.2, 0x8a5a2a);
    b.box(2.3, 1.3, 0.05, -6, 1.3, 63.1, 0xf4ecd8);
    for (let i = 0; i < 6; i++) b.box(0.45, 0.4, 0.04, -6.8 + (i % 3) * 0.8, 1.55 - Math.floor(i / 3) * 0.55, 63.06, [0x5cb83a, 0x3a7ae0, 0xe08a4a, 0xc06af0, 0xf2b62a, 0x9a9aa2][i]);
    for (const sx of [-1.2, 1.2]) b.box(0.15, 2.1, 0.15, -6 + sx, 1.05, 63.25, 0x6a4422);
    this.sign('MY MONSTERS', '🦖', -6, 2.6, 63.2, '#ffffff');
    this.stations.push({ id: 'collection', label: 'My Monsters', icon: 'bag', pos: new THREE.Vector3(-6, 0, 62.2), radius: 2.2 });

    // ---- Treadmills: two rows of four (slot index = unlock order)
    const xs = [-9, -3, 3, 9];
    for (let i = 0; i < 8; i++) {
      const t = new Treadmill(i, xs[i % 4], i < 4 ? 50.6 : 56.6);
      this.treadmills.push(t);
      this.group.add(t.group);
      this.stations.push({ id: `treadmill${i}`, label: `Treadmill ${i + 1}`, icon: 'run', pos: t.entry.clone(), radius: 1.4 });
      const p = t.group.position;
      world.addBox({ minX: p.x - 0.95, maxX: p.x + 0.95, minY: 0, maxY: 0.38, minZ: p.z - 1.55, maxZ: p.z + 1.55, tag: 'treadmill' });
      world.addBox({ minX: p.x - 0.7, maxX: p.x + 0.7, minY: 0, maxY: 1.8, minZ: p.z - 1.75, maxZ: p.z - 1.45, tag: 'console' });
    }
    this.sign('TREADMILL GYM', '🏃', 0, 4.4, 53.6, '#8aff9a', 0.45);

    // ---- Locked expansion plots (reserved space for future features)
    for (const x of [-14, 14]) {
      for (const [ax, az, bx, bz] of [[x - 1.4, 51, x + 1.4, 51], [x - 1.4, 58, x + 1.4, 58], [x - 1.4, 51, x - 1.4, 58], [x + 1.4, 51, x + 1.4, 58]]) {
        const horiz = az === bz;
        b.box(horiz ? 2.8 : 0.06, 0.06, horiz ? 0.06 : 7, (ax + bx) / 2, 0.55, (az + bz) / 2, 0xd8b060);
      }
      for (const [px, pz] of [[x - 1.4, 51], [x + 1.4, 51], [x - 1.4, 58], [x + 1.4, 58]]) b.box(0.12, 0.7, 0.12, px, 0.35, pz, 0x8a5a2a);
      this.sign('EXPANSION', '🔒', x, 1.6, 54.5, '#d8d8e0', 0.45);
      this.stations.push({ id: 'expansion', label: 'Expansion plot', icon: 'lock', pos: new THREE.Vector3(x, 0, 54.5), radius: 2.2 });
    }

    // ---- Spawn pad
    b.box(2.4, 0.06, 2.4, this.spawn.x, 0.03, this.spawn.z, 0xf2c230);
    b.box(1.6, 0.07, 1.6, this.spawn.x, 0.04, this.spawn.z, 0x3a7ab8);

    const mesh = b.build(propMaterial);
    this.group.add(mesh);
    const glow = new BoxBatch();
    glow.box(0.5, 0.5, 0.5, d.x, 2.45, d.z - 2.1, 0x8aff6a);
    this.group.add(glow.build(glowPropMaterial));
  }

  private stall(b: BoxBatch, x: number, z: number, c1: number, c2: number): void {
    b.box(3, 1.1, 1.2, x, 0.55, z, 0xa8784a);
    b.box(3.1, 0.1, 1.3, x, 1.12, z, 0xd8a868);
    for (const sx of [-1.4, 1.4]) { b.box(0.12, 2.6, 0.12, x + sx, 1.3, z - 0.5, 0x6a4422); b.box(0.12, 2.3, 0.12, x + sx, 1.15, z + 0.9, 0x6a4422); }
    for (let i = 0; i < 6; i++) b.box(0.5, 0.12, 1.8, x - 1.25 + i * 0.5, 2.5 - 0.15, z + 0.2, i % 2 ? c2 : c1, [-0.25, 0, 0]);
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

  nearestStation(p: THREE.Vector3): Station | null {
    let best: Station | null = null, bd = Infinity;
    for (const s of this.stations) {
      if (s.id === 'deposit') continue;
      const d = Math.hypot(p.x - s.pos.x, p.z - s.pos.z);
      if (d < s.radius && d < bd) { bd = d; best = s; }
    }
    return best;
  }

  update(dt: number, time: number, coins: number, fmtCoins: (n: number) => string): void {
    (this.ring.material as THREE.MeshBasicMaterial).opacity = 0.45 + Math.sin(time * 3) * 0.2;
    this.ring.rotation.y += dt * 0.5;
    const t = `${fmtCoins(coins)} coins`;
    if (t !== this.vaultText) { this.vaultText = t; setLabel(this.vaultLabel, t); }
    this.coinPile.rotation.y += dt * 0.3;
  }
}
