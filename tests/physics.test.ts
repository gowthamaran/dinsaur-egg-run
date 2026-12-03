import { describe, it, expect } from 'vitest';
import { CollisionManager } from '../src/world/CollisionManager';
import { PlayerPhysics } from '../src/player/PlayerPhysics';
import { PlayerConfig } from '../src/player/PlayerConfig';
import { EventBus } from '../src/core/EventBus';
import { PlayerStateMachine } from '../src/player/PlayerStateMachine';

function flatWorld(): CollisionManager {
  const w = new CollisionManager();
  w.addBox({ minX: -50, maxX: 50, minY: -1, maxY: 0, minZ: -50, maxZ: 50 });
  return w;
}
const DT = 1 / 60;
function run(p: PlayerPhysics, seconds: number, wx = 0, wz = 0, jumpHeld = false): void {
  for (let i = 0; i < Math.round(seconds * 60); i++) p.step(DT, wx, wz, jumpHeld);
}

describe('PlayerPhysics', () => {
  it('lands and stays on the ground without penetrating', () => {
    const p = new PlayerPhysics(flatWorld());
    p.teleport({ x: 0, y: 3, z: 0 });
    run(p, 2);
    expect(p.grounded).toBe(true);
    expect(p.pos.y).toBeCloseTo(0, 5);
  });

  it('reaches the configured jump height (~1.5)', () => {
    const p = new PlayerPhysics(flatWorld());
    p.teleport({ x: 0, y: 0, z: 0 });
    run(p, 0.2);
    p.queueJump();
    let peak = 0;
    for (let i = 0; i < 90; i++) { p.step(DT, 0, 0, true); peak = Math.max(peak, p.pos.y); }
    expect(peak).toBeGreaterThan(PlayerConfig.jumpHeight * 0.9);
    expect(peak).toBeLessThan(PlayerConfig.jumpHeight * 1.05);
  });

  it('is frame-rate independent (30 vs 120 Hz end positions match)', () => {
    const a = new PlayerPhysics(flatWorld()), b = new PlayerPhysics(flatWorld());
    a.teleport({ x: 0, y: 0, z: 0 }); b.teleport({ x: 0, y: 0, z: 0 });
    for (let i = 0; i < 30; i++) a.step(1 / 30, 6, 0, false);
    for (let i = 0; i < 120; i++) b.step(1 / 120, 6, 0, false);
    expect(Math.abs(a.pos.x - b.pos.x)).toBeLessThan(0.15);
  });

  it('accelerates smoothly to the wish speed', () => {
    const p = new PlayerPhysics(flatWorld());
    p.teleport({ x: 0, y: 0, z: 0 });
    p.step(DT, 6, 0, false);
    expect(p.vel.x).toBeLessThan(6);
    run(p, 0.5, 6, 0);
    expect(p.vel.x).toBeCloseTo(6, 3);
  });

  it('supports coyote time and jump buffering', () => {
    const w = new CollisionManager();
    w.addBox({ minX: -10, maxX: 0, minY: -1, maxY: 0, minZ: -5, maxZ: 5 });
    const p = new PlayerPhysics(w);
    p.teleport({ x: -0.5, y: 0, z: 0 });
    run(p, 0.1);
    // walk off the ledge, then jump shortly after leaving it
    let left = false;
    for (let i = 0; i < 120 && !left; i++) { p.step(DT, 4, 0, false); if (!p.grounded) left = true; }
    expect(left).toBe(true);
    p.step(DT, 4, 0, false);
    p.queueJump();
    p.step(DT, 4, 0, true);
    expect(p.vel.y).toBeGreaterThan(0);

    // Buffered jump: press just before landing.
    const q = new PlayerPhysics(flatWorld());
    q.teleport({ x: 0, y: 0.3, z: 0 });
    q.queueJump();
    let jumped = false;
    for (let i = 0; i < 12; i++) { q.step(DT, 0, 0, true); if (q.jumpedThisStep) jumped = true; }
    expect(jumped).toBe(true);
  });

  it('blocks walls and slides along them', () => {
    const w = flatWorld();
    w.addBox({ minX: 2, maxX: 3, minY: 0, maxY: 3, minZ: -40, maxZ: 40 });
    const p = new PlayerPhysics(w);
    p.teleport({ x: 0, y: 0, z: 0 });
    run(p, 2, 6, 3);
    expect(p.pos.x).toBeLessThanOrEqual(2 - PlayerConfig.radius + 1e-3);
    expect(p.pos.z).toBeGreaterThan(2); // slid along
  });

  it('steps up small obstacles but not tall ones', () => {
    const w = flatWorld();
    w.addBox({ minX: 1, maxX: 2, minY: 0, maxY: 0.4, minZ: -1, maxZ: 1 });
    w.addBox({ minX: 1, maxX: 2, minY: 0, maxY: 1, minZ: 4, maxZ: 6 });
    const a = new PlayerPhysics(w);
    a.teleport({ x: 0, y: 0, z: 0 });
    run(a, 1, 4, 0);
    expect(a.pos.x).toBeGreaterThan(2);
    const b = new PlayerPhysics(w);
    b.teleport({ x: 0, y: 0, z: 5 });
    run(b, 1, 4, 0);
    expect(b.pos.x).toBeLessThan(1);
  });

  it('walks up and down ramps staying grounded', () => {
    const w = flatWorld();
    w.addRamp({ minX: 0, maxX: 6, minZ: -2, maxZ: 2, axis: 'x', dir: 1, y0: 0, y1: 2 });
    w.addBox({ minX: 6, maxX: 10, minY: 0, maxY: 2, minZ: -2, maxZ: 2 });
    const p = new PlayerPhysics(w);
    p.teleport({ x: -1, y: 0, z: 0 });
    let airborne = 0;
    for (let i = 0; i < 120; i++) { p.step(DT, 5, 0, false); if (!p.grounded) airborne++; }
    expect(p.pos.y).toBeCloseTo(2, 3);
    expect(airborne).toBeLessThan(3);
    for (let i = 0; i < 120; i++) { p.step(DT, -5, 0, false); if (!p.grounded) airborne++; }
    expect(p.pos.y).toBeCloseTo(0, 3);
    expect(airborne).toBeLessThan(6);
  });

  it('never ends up inside a box after fast diagonal movement', () => {
    const w = flatWorld();
    for (let i = 0; i < 10; i++) w.addBox({ minX: i * 2, maxX: i * 2 + 1, minY: 0, maxY: 3, minZ: i, maxZ: i + 1 });
    const p = new PlayerPhysics(w);
    p.teleport({ x: -2, y: 0, z: -2 });
    for (let i = 0; i < 300; i++) {
      p.step(DT, 8 * Math.cos(i * 0.05), 8 * Math.sin(i * 0.03 + 1), false);
      for (const b of w.boxes) {
        if (b.maxY <= 0.01) continue;
        const inside = p.pos.x > b.minX + 0.01 && p.pos.x < b.maxX - 0.01 && p.pos.z > b.minZ + 0.01 && p.pos.z < b.maxZ - 0.01;
        expect(inside).toBe(false);
      }
    }
  });
});

describe('CollisionManager', () => {
  it('raycast hits the nearest box', () => {
    const w = new CollisionManager();
    w.addBox({ minX: 5, maxX: 6, minY: -1, maxY: 1, minZ: -1, maxZ: 1 });
    w.addBox({ minX: 3, maxX: 4, minY: -1, maxY: 1, minZ: -1, maxZ: 1 });
    expect(w.raycast(0, 0, 0, 1, 0, 0, 20)).toBeCloseTo(3, 5);
    expect(w.raycast(0, 0, 0, -1, 0, 0, 20)).toBe(Infinity);
  });
});

describe('EventBus', () => {
  it('delivers and unsubscribes', () => {
    const bus = new EventBus();
    let n = 0;
    const off = bus.on('player:landed', ({ impact }) => { n += impact; });
    bus.emit('player:landed', { impact: 2 });
    off();
    bus.emit('player:landed', { impact: 5 });
    expect(n).toBe(2);
  });
});

describe('PlayerStateMachine', () => {
  const base = { grounded: true, speed: 0, verticalVel: 0, turnRate: 0, gait: 'run' as const, hasMoveInput: false, carrying: false, inWater: false, dt: 1 / 60 };
  it('maps speed to locomotion clips', () => {
    const sm = new PlayerStateMachine();
    sm.update({ ...base, speed: 4 }); expect(sm.animName).toBe('walk');
    sm.update({ ...base, speed: 6 }); expect(sm.animName).toBe('run');
    sm.update({ ...base, speed: 8 }); expect(sm.animName).toBe('sprint');
    sm.update({ ...base, speed: 6, carrying: true }); expect(sm.displayAnim).toBe('carryRun');
  });
  it('locks movement and interaction during pickup', () => {
    const sm = new PlayerStateMachine();
    sm.startAction('pickup');
    expect(sm.canMove()).toBe(false);
    expect(sm.canInteract()).toBe(false);
    expect(sm.canJump()).toBe(false);
  });
  it('emotes cancel when the player moves', () => {
    const sm = new PlayerStateMachine();
    sm.startAction('wave');
    sm.update({ ...base, hasMoveInput: true, speed: 1 });
    expect(sm.action).toBe('none');
  });
});
