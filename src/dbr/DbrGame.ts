import * as THREE from 'three';
import { InputManager } from '../core/InputManager';
import { ThirdPersonCamera } from '../camera/ThirdPersonCamera';
import { MobileControls } from '../ui/MobileControls';
import { icon } from '../ui/Icons';
import type { PlatformAdapter } from '../platform/PlatformAdapter';
import type { CollisionManager } from '../world/CollisionManager';
import { DbrSim, stageOf, transformStage, validateState, maxStamina, speedLevel, type Child, type SimEvent } from './DbrSim';
import { BANDS, HOMES, RAID, SECURITY, STEP, TRAIN, type SecurityId } from './config';
import { box, makeDino, makeHumanoid, type Dino, type Humanoid } from './voxel';
import { L, buildWorld, collide, type WorldObjects } from './World';
import { applyLegacy, migrateLegacy } from './migrate';

const SAVE_KEY = 'dbr_save_v1';
const STAGE_SCALE = { baby: 0.5, toddler: 0.62, child: 0.8, teen: 0.95, adult: 1.12 } as const;
const STATUS_TEXT: Record<string, string> = {
  HOME: 'At home', RESERVED: 'Being visited', CARRIED_BY_DINO: 'Carried by a dino', MISSING: 'Missing', AT_NEST: 'At the nest',
  RESCUE_HELD: 'Being rescued', RETURNING_HOME: 'Coming home', HOME_RESCUED: 'Home safe', TRANSFORMED_WILD: 'Now a wild dino',
};
interface Actor { h: Humanoid; x: number; z: number; tx: number; tz: number; wait: number; fx: { tail: THREE.Mesh; scales: THREE.Group; horns: THREE.Group }; pop: number; seed: number }
interface Guard { state: 'NONE' | 'CHASE' | 'WINDUP' | 'RECOVER' | 'RETURN'; x: number; z: number; t: number }
interface Spark { m: THREE.Mesh; vx: number; vy: number; vz: number; t: number }

/** Dino Baby Rescue scene + HUD. The simulation (DbrSim) owns state; this class renders snapshots of it. */
export class DbrGame {
  readonly sim: DbrSim;
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private cam: ThirdPersonCamera;
  private input: InputManager;
  private mobile: MobileControls;
  private world: WorldObjects;
  private player: Humanoid;
  private pos = new THREE.Vector3(0, 0, 3);
  private vy = 0; private grounded = true; private facing = 0; private stamina = 100; private exhausted = false;
  private crouch = false; private training = false; private walkT = 0; private defeatT = 0; private dropT = 0;
  private actors = new Map<string, Actor>();
  private partner: Humanoid;
  private pp = { x: 3, z: 6, tx: 3, tz: 6 };
  private dino: Dino; private dinoPos = new THREE.Vector3(0, 0, L.spawn.z); private dinoYaw = 0; private guard: Guard = { state: 'NONE', x: 0, z: 0, t: 0 };
  private wild: THREE.Group[] = [];
  private telegraph: THREE.Mesh;
  private sparks: Spark[] = [];
  private playing = false; private paused = false; private panel: string | null = null;
  private time = 0; private saveT = 0; private readonly ui: HTMLElement;
  private el: Record<string, HTMLElement> = {};
  private lastHtml = new Map<string, string>();
  private toastT = 0; private hintShown = '';
  private audioCtx: AudioContext | null = null;
  settings = { sound: true, reduceMotion: false };
  private frameAcc = 0; private frameN = 0; private scale = 1; private lowQ = false; private last = 0;
  private everTrained = false; private legacyNote = '';
  private v1 = new THREE.Vector3(); private v2 = new THREE.Vector3();

  constructor(private canvas: HTMLCanvasElement, ui: HTMLElement, private platform: PlatformAdapter) {
    this.ui = ui;
    ui.classList.add('dbr');
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.scene.background = new THREE.Color(0x8ad0ff);
    this.scene.fog = new THREE.Fog(0x8ad0ff, 70, 190);
    this.world = buildWorld();
    this.scene.add(this.world.group, this.world.sun, this.world.sun.target, this.world.amb);
    this.sim = this.loadSim();
    this.input = new InputManager(canvas);
    this.input.allowPointerLock = false;
    this.mobile = new MobileControls(ui, this.input);
    this.mobile.onAux = () => { this.stopTraining(); };
    const stub = {
      raycast: (x: number, y: number, z: number, dx: number, dy: number, dz: number, max: number) => this.rayHit(x, y, z, dx, dy, dz, max),
      groundHeight: () => 0,
    } as unknown as CollisionManager;
    this.cam = new ThirdPersonCamera(window.innerWidth / window.innerHeight, stub);
    this.cam.yaw = 0;
    this.player = makeHumanoid(7, false);
    this.player.root.scale.setScalar(1.1);
    this.scene.add(this.player.root);
    this.partner = makeHumanoid(this.sim.s.partner.seed, true);
    this.partner.root.scale.setScalar(1.2);
    this.scene.add(this.partner.root);
    this.dino = makeDino();
    this.dino.root.visible = false;
    this.scene.add(this.dino.root);
    this.telegraph = new THREE.Mesh(new THREE.RingGeometry(0.9, 1.3, 32), new THREE.MeshBasicMaterial({ color: 0xff4040, transparent: true, opacity: 0.8, side: THREE.DoubleSide }));
    this.telegraph.rotation.x = -Math.PI / 2; this.telegraph.visible = false;
    this.scene.add(this.telegraph);
    this.loadSettings();
    this.buildUi();
    this.syncActors(true);
    // restore wild dinosaurs from the save
    for (const w of this.sim.s.wild) this.spawnWild(w.fromChild, false);
    this.resize();
    window.addEventListener('resize', () => this.resize());
    window.addEventListener('blur', () => this.onBlur());
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.onBlur(); });
    window.addEventListener('pagehide', () => this.save());
    this.snapCamera();
  }

  // ------------------------------------------------------------ persistence
  private loadSim(): DbrSim {
    const seed = (Date.now() & 0xffffff) || 1;
    for (const key of [SAVE_KEY, SAVE_KEY + '_bak']) {
      const raw = this.platform.load(key);
      if (!raw) continue;
      try { const v = validateState(JSON.parse(raw)); if (v) return new DbrSim(v.seed, v); } catch { /* try backup */ }
    }
    const sim = new DbrSim(seed);
    const mig = migrateLegacy(this.platform.load('save_v3'), Date.now());
    if (mig) {
      applyLegacy(sim.s, mig);
      this.legacyNote = `Welcome back! $${mig.legacy.originalCash} carried over${mig.legacy.compensation ? ` + $${mig.legacy.compensation} thank-you` : ''}.`;
      this.platform.save(SAVE_KEY, sim.serialize());
    }
    return sim;
  }
  hasSave(): boolean { return !!this.platform.load(SAVE_KEY); }
  save(): void {
    const prev = this.platform.load(SAVE_KEY);
    if (prev) this.platform.save(SAVE_KEY + '_bak', prev);   // keep the last good snapshot
    this.platform.save(SAVE_KEY, this.sim.serialize());
  }
  private loadSettings(): void { try { const s = JSON.parse(this.platform.load('dbr_settings') ?? '{}'); this.settings = { ...this.settings, ...s }; document.body.classList.toggle('reduce-motion', !!this.settings.reduceMotion); } catch { /* defaults */ } }
  private saveSettings(): void { this.platform.save('dbr_settings', JSON.stringify(this.settings)); }
  newGame(): void { this.platform.save(SAVE_KEY + '_bak', this.platform.load(SAVE_KEY) ?? ''); location.reload(); this.platform.save(SAVE_KEY, ''); }

  // ------------------------------------------------------------ lifecycle
  start(): void {
    const loop = (now: number) => {
      requestAnimationFrame(loop);
      const raw = (now - this.last) / 1000; this.last = now;
      this.frame(Math.min(0.1, Math.max(0, raw)), raw);
    };
    this.last = performance.now();
    requestAnimationFrame(loop);
  }
  private onBlur(): void {
    this.input.releaseAll(); this.mobile.releaseAll(); this.stopTraining(); this.sim.setHold(null);
    if (this.playing && !this.panel) this.setPaused(true);
    this.save();
  }
  private setPaused(p: boolean): void {
    this.paused = p;
    this.el.pause.classList.toggle('show', p);
    if (p) { this.input.releaseAll(); this.stopTraining(); this.sim.setHold(null); this.platform.gameplayStop(); } else this.platform.gameplayStart();
  }
  private resize(): void {
    const w = window.innerWidth, h = window.innerHeight;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2) * this.scale);
    this.renderer.setSize(w, h, false);
    this.cam.resize(w / h);
  }

  // ------------------------------------------------------------ main frame
  private frame(dt: number, raw: number): void {
    this.time += dt;
    // adaptive quality: drop render scale and shadows when frames run long
    this.frameAcc += raw; this.frameN++;
    if (this.frameAcc > 2) {
      const ms = (this.frameAcc / this.frameN) * 1000; this.frameAcc = 0; this.frameN = 0;
      if (ms > 24 && this.scale > 0.6) { this.scale = Math.max(0.6, this.scale - 0.15); this.resize(); }
      else if (ms > 30 && !this.lowQ) { this.lowQ = true; this.renderer.shadowMap.enabled = false; this.world.sun.castShadow = false; }
      else if (ms < 15 && this.scale < 1) { this.scale = Math.min(1, this.scale + 0.1); this.resize(); }
      (window as unknown as { dbrPerf?: unknown }).dbrPerf = { ms, scale: this.scale, lowQ: this.lowQ };
    }
    const inp = this.input.poll();
    if (inp.pausePressed && this.playing) { if (this.panel) this.closePanel(); else this.setPaused(!this.paused); }
    const active = this.playing && !this.paused && !this.panel && !document.hidden;
    if (active) this.update(dt, inp);
    this.render(dt);
  }

  private update(dt: number, inp: ReturnType<InputManager['poll']>): void {
    if (inp.lookDX || inp.lookDY) this.cam.rotate(inp.lookDX, inp.lookDY, this.input.isTouch);
    if (inp.zoomDelta) this.cam.zoom(inp.zoomDelta);
    const sim = this.sim;
    // ---- player movement
    const mag = Math.min(1, Math.hypot(inp.moveX, inp.moveY));
    const carrying = !!sim.s.carry;
    const holding = !!sim.s.holdChild;
    if (this.training && (mag > 0.5 || inp.jumpPressed)) this.stopTraining();
    if (this.defeatT > 0) this.defeatT -= dt;
    const frozen = this.training || this.defeatT > 0 || holding;
    this.crouch = inp.sneak || holding;
    const wantSprint = inp.sprint && mag > 0.1 && !frozen && !this.crouch;
    if (this.stamina <= 0) this.exhausted = true;
    if (this.exhausted && this.stamina > 20) this.exhausted = false;
    const sprinting = wantSprint && !this.exhausted && this.stamina > 0;
    const maxSt = maxStamina(sim.s.xp);
    this.stamina = sprinting ? Math.max(0, this.stamina - TRAIN.drain * dt) : Math.min(maxSt, this.stamina + TRAIN.regen * dt);
    if (!frozen && mag > 0.02) {
      const f = this.cam.forward(this.v1), r = this.cam.right(this.v2);
      const dx = f.x * inp.moveY + r.x * inp.moveX, dz = f.z * inp.moveY + r.z * inp.moveX;
      const len = Math.hypot(dx, dz) || 1;
      const speed = sim.speed * (sprinting ? TRAIN.sprint : 1) * (carrying ? TRAIN.carry : 1) * (this.crouch ? 0.5 : 1) * mag;
      this.pos.x += (dx / len) * speed * dt; this.pos.z += (dz / len) * speed * dt;
      this.facing = Math.atan2(dx, dz);
      this.walkT += dt * (4 + speed * 0.9);
    }
    if (inp.jumpPressed && this.grounded && !frozen) { this.vy = 7.2; this.grounded = false; }
    if (!this.grounded) { this.vy -= 22 * dt; this.pos.y += this.vy * dt; if (this.pos.y <= 0) { this.pos.y = 0; this.vy = 0; this.grounded = true; } }
    const c = collide(this.pos.x, this.pos.z, 0.45, this.world.obstacles, this.breached);
    this.pos.x = c.x; this.pos.z = c.z;
    if (this.training) { this.pos.set(L.treadmill.x, 0.35, L.treadmill.z); this.facing = Math.PI; this.walkT += dt * (4 + sim.speed); sim.train(dt); this.everTrained = true; }

    // ---- contextual actions
    const nearNest = this.nestChild();
    const nestDist = nearNest ? Math.hypot(this.pos.x - nearNest.x, this.pos.z - nearNest.z) : Infinity;
    const canHold = !!nearNest && nestDist < 3.4 && !carrying && this.defeatT <= 0 && !this.training;
    if (canHold && inp.interactHeld) sim.setHold(nearNest!.id);
    else if (sim.s.holdChild) sim.setHold(null);
    // drop needs a 2s hold and keeps the deadline
    if (carrying && inp.dropHeld) { this.dropT += dt; if (this.dropT >= 2) { this.dropT = 0; sim.dropCarry(); this.toast('Child set down safely at the nest'); } } else this.dropT = 0;
    const dTreadmill = Math.hypot(this.pos.x - L.treadmill.x, this.pos.z - L.treadmill.z);
    const dStall = Math.hypot(this.pos.x - L.stall.x, this.pos.z - L.stall.z);
    const dSec = Math.hypot(this.pos.x - L.security.x, this.pos.z - L.security.z);
    if (inp.interactPressed && !canHold && !carrying) {
      if (this.training) this.stopTraining();
      else if (dTreadmill < 3.4) { this.training = true; this.crouch = false; }
      else if (dStall < 3.4 || dSec < 3) this.openPanel('home');
    }
    // delivery: bring the child into the green ring at home
    if (carrying && Math.hypot(this.pos.x - L.deliver.x, this.pos.z - L.deliver.z) < L.deliver.r) sim.deliver();

    // ---- simulation + visuals
    this.syncPreferred();
    this.handle(sim.advance(dt));
    this.updateGuard(dt);
    this.stepActors(dt);
    this.saveT += dt;
    if (this.saveT > 5) { this.saveT = 0; this.save(); }
  }

  private get breached(): boolean { return this.sim.activeRaids.some((r) => r.phase === 'CARRY' || r.phase === 'AT_NEST') || this.guard.state !== 'NONE'; }
  private stopTraining(): void { this.training = false; if (this.pos.y > 0 && !this.training) { this.pos.set(L.treadmill.x, 0, L.treadmill.z + 3.2); } }
  private nestChild(): { id: string; x: number; z: number } | null {
    const c = this.sim.s.children.find((x) => x.status === 'AT_NEST');
    return c ? { id: c.id, x: L.nest.x + 1.4, z: L.nest.z + 2.4 } : null;
  }
  private inSafeZone(): boolean { return Math.abs(this.pos.x) < L.gardenHX + 1 && this.pos.z > L.gardenN - 1 && this.pos.z < L.gardenS + 1; }
  private syncPreferred(): void {
    const k = this.sim.s.children.filter((c) => c.status === 'HOME').map((c) => ({ id: c.id, d: this.actors.get(c.id) ? Math.hypot(this.actors.get(c.id)!.x - L.grab.x, this.actors.get(c.id)!.z - L.grab.z) : 99 }));
    k.sort((a, b) => a.d - b.d);
    this.sim.preferred = k.map((x) => x.id);
  }

  // ------------------------------------------------------------ events
  private handle(events: SimEvent[]): void {
    for (const e of events) {
      switch (e.t) {
        case 'arrival': this.toast('A new baby has arrived!'); this.burst(L.door.x, 1.2, L.door.z + 1.5, 0xffe27a); this.beep(660, 0.15); this.save(); break;
        case 'graduated': this.toast('A child has grown up and now helps at home!'); this.beep(520, 0.2); this.save(); break;
        case 'raidStart': this.dino.root.visible = true; this.hintShown = ''; break;
        case 'grab': this.beep(300, 0.2); break;
        case 'discovered': this.toast('A child is missing! Follow the tracks north!'); this.world.clue.visible = true; this.beep(880, 0.25, 'square'); this.beep(660, 0.25, 'square', 0.28); break;
        case 'pickup': this.beep(740, 0.15); this.guard = { state: 'CHASE', x: L.nest.x + 6, z: L.nest.z + 5, t: 0 }; this.dino.root.visible = true; this.toast('Got them! Run home!'); break;
        case 'rescued': this.toast(`Rescued! +$${e.reward}`); this.burst(this.pos.x, 1.5, this.pos.z, 0x5aff9a); this.beep(880, 0.3); this.platform.celebrate(); this.world.clue.visible = false; this.guard.state = this.guard.state === 'NONE' ? 'NONE' : 'RETURN'; this.save(); break;
        case 'transformed': this.toast('The magic finished... they are a wild dino now.'); this.spawnWild(e.child, true); this.world.clue.visible = false; if (this.guard.state !== 'NONE') this.guard.state = 'RETURN'; this.save(); break;
        case 'defeat': this.respawn(); break;
        case 'purchase': this.beep(520, 0.12); this.save(); break;
        default: break;
      }
    }
    if (!this.sim.activeRaids.length && this.guard.state === 'NONE') this.dino.root.visible = false;
    this.world.clue.visible = this.sim.warnings.length > 0;
  }
  private respawn(): void {
    this.pos.set(L.respawn.x, 0, L.respawn.z); this.vy = 0; this.grounded = true; this.defeatT = 1.2; this.training = false;
    this.cam.snapTo(this.pos, 0);
    const f = this.el.fade; f.style.opacity = '0.85'; setTimeout(() => { f.style.opacity = '0'; }, 500);
    this.toast('Whoosh! You are safe at home. The child is back at the nest.');
    this.save();
  }
  private spawnWild(childId: string, fx: boolean): void {
    const d = makeDino(0x58b0a0, 0xf0e8c8, 0xe8c050);
    const n = this.wild.length;
    d.root.position.set(L.nest.x - 6 + (n % 3) * 5, 0, L.nest.z + 8 + Math.floor(n / 3) * 4);
    d.root.scale.setScalar(0.55); d.root.rotation.y = Math.PI * 0.5;
    this.scene.add(d.root); this.wild.push(d.root);
    if (fx) this.burst(d.root.position.x, 1.2, d.root.position.z, 0xc080ff);
    void childId;
  }

  // ------------------------------------------------------------ guardian (attacks are telegraphed: windup, hit window, recovery)
  private updateGuard(dt: number): void {
    const g = this.guard;
    if (g.state === 'NONE') return;
    const band = BANDS[this.sim.activeRaids[0]?.band ?? 'Gentle'];
    const dx = this.pos.x - g.x, dz = this.pos.z - g.z, d = Math.hypot(dx, dz);
    const carrying = !!this.sim.s.carry;
    const step = (tx: number, tz: number, sp: number) => { const ex = tx - g.x, ez = tz - g.z, el = Math.hypot(ex, ez) || 1; const m = Math.min(sp * dt, el); g.x += (ex / el) * m; g.z += (ez / el) * m; this.dinoYaw = Math.atan2(-ez, ex); return el - m; };
    this.telegraph.visible = false;
    if (g.state === 'CHASE') {
      if (!carrying || this.inSafeZone() || d > 60) g.state = 'RETURN';
      else if (d < 2.4) { g.state = 'WINDUP'; g.t = 0; }
      else step(this.pos.x, this.pos.z, band.chase);
    } else if (g.state === 'WINDUP') {
      g.t += dt;
      this.telegraph.visible = true; this.telegraph.position.set(this.pos.x, 0.1, this.pos.z); this.telegraph.scale.setScalar(1 + (g.t / 0.6) * 0.3);
      if (g.t >= 0.6) {
        // active hit window: only a player still inside the marked area is defeated; near misses are safe
        const hit = Math.hypot(this.pos.x - g.x, this.pos.z - g.z) < 2.0 && !this.inSafeZone() && this.defeatT <= 0;
        g.state = 'RECOVER'; g.t = 0;
        if (hit) this.sim.defeat();
        this.handle(this.sim.advance(0));
      }
    } else if (g.state === 'RECOVER') {
      g.t += dt;
      if (g.t > 1.6) g.state = carrying && !this.inSafeZone() ? 'CHASE' : 'RETURN';
    } else if (g.state === 'RETURN') {
      if (step(L.nest.x + 3, L.nest.z + 3, 3.5) < 0.2) { g.state = 'NONE'; if (!this.sim.activeRaids.length) this.dino.root.visible = false; }
    }
  }

  // ------------------------------------------------------------ actors
  private syncActors(initial = false): void {
    for (const c of this.sim.s.children) {
      if (this.actors.has(c.id)) continue;
      const h = makeHumanoid(c.seed, false);
      const tail = box(0.3, 0.3, 0.7, 0x4a9a3a, 0, 0.55, -0.45, h.body); tail.visible = false;
      const scales = new THREE.Group(); scales.visible = false; h.body.add(scales);
      for (const sx of [-0.47, 0.47]) box(0.26, 0.4, 0.26, 0x4aa04a, sx, 1.0, 0, scales);
      box(0.5, 0.35, 0.44, 0x4aa04a, 0, 1.0, 0.02, scales);
      const horns = new THREE.Group(); horns.visible = false; h.body.add(horns);
      for (const sx of [-0.2, 0.2]) box(0.12, 0.3, 0.12, 0xf0e0b0, sx, 2.1, 0, horns);
      this.scene.add(h.root);
      this.actors.set(c.id, { h, x: L.door.x, z: L.door.z + 1.8, tx: L.door.x, tz: L.door.z + 2, wait: 0, fx: { tail, scales, horns }, pop: initial ? 1 : 0, seed: c.seed });
    }
  }
  private wanderPoint(seed: number): [number, number] {
    const r = Math.abs(Math.sin(seed + this.time * 0.37)) , r2 = Math.abs(Math.cos(seed * 1.7 + this.time * 0.51));
    let x = -13 + r * 26; const z = -2 + r2 * 16;
    if (Math.hypot(x - L.treadmill.x, z - L.treadmill.z) < 4 || Math.hypot(x - L.stall.x, z - L.stall.z) < 4) x = x > 0 ? 3 : -3;
    return [x, z];
  }
  private moveActor(a: { x: number; z: number }, tx: number, tz: number, sp: number, dt: number): number {
    const dx = tx - a.x, dz = tz - a.z, d = Math.hypot(dx, dz);
    if (d > 0.05) { const m = Math.min(sp * dt, d); a.x += (dx / d) * m; a.z += (dz / d) * m; }
    return d;
  }
  private stepActors(dt: number): void {
    this.syncActors();
    const sim = this.sim;
    const raid = sim.activeRaids[0];
    const rt = raid ? raid.phaseT + sim.alpha * STEP : 0;
    // ---- dinosaur
    if (this.guard.state !== 'NONE') { this.dinoPos.set(this.guard.x, 0, this.guard.z); this.dino.root.visible = true; }
    else if (raid) {
      this.dino.root.visible = true;
      const tz = L.grab.z - 3.4;
      if (raid.phase === 'APPROACH') { const u = Math.min(1, rt / raid.phaseLen); this.dinoPos.set(L.grab.x, 0, L.spawn.z + (tz - L.spawn.z) * u); this.dinoYaw = -Math.PI / 2; }
      else if (raid.phase === 'BREACH' || raid.phase === 'SELECT_TARGET') { this.dinoPos.set(L.grab.x, 0, tz + Math.sin(this.time * 22) * 0.12); this.dinoYaw = -Math.PI / 2; }
      else if (raid.phase === 'CARRY') {
        const total = RAID.carryToBoundary + sim.nestTravelTime(raid);
        const u = Math.min(1, rt / total);
        this.dinoPos.set(L.grab.x + (L.nest.x - L.grab.x) * u, 0, (L.grab.z + 1.5) + (L.nest.z + 4 - (L.grab.z + 1.5)) * u); this.dinoYaw = Math.atan2(-(L.nest.z - L.grab.z), L.nest.x - L.grab.x);
      } else if (raid.phase === 'AT_NEST') { this.dinoPos.set(L.nest.x + 3, 0, L.nest.z + 3.2); this.dinoYaw = 2.68; }
    }
    // The dino model faces +x; yaw = atan2(-dz, dx) of its heading.
    this.dino.root.position.copy(this.dinoPos);
    this.dino.root.rotation.y = this.dinoYaw;
    this.dino.root.rotation.z = this.guard.state === 'WINDUP' ? -0.4 : 0;
    const gait = this.dino.root.visible ? this.time * 8 : 0;
    this.dino.legs.forEach((l, i) => { l.rotation.z = Math.sin(gait + (i % 2) * Math.PI) * 0.35; });
    this.dino.tail.rotation.y = Math.sin(this.time * 3) * 0.35;
    this.dino.head.rotation.z = Math.sin(this.time * 2) * 0.05 - (this.guard.state === 'WINDUP' ? 0.6 : 0);
    this.world.breachGap.visible = !this.breached;
    // ---- children
    for (const c of sim.s.children) {
      const a = this.actors.get(c.id)!;
      const root = a.h.root;
      const sc = STAGE_SCALE[stageOf(c.ageSec)] * (a.pop > 0 ? 1 - a.pop * 0.9 : 1);
      if (a.pop > 0) a.pop = Math.max(0, a.pop - dt);
      root.scale.setScalar(sc);
      root.visible = c.status !== 'TRANSFORMED_WILD';
      const raidC = c.raidId ? sim.s.raids.find((r) => r.id === c.raidId) : undefined;
      const prog = raidC && raidC.crossed ? 1 - raidC.deadlineLeft / raidC.deadlineTotal : 0;
      const st = transformStage(prog);
      a.fx.tail.visible = st >= 1; a.fx.scales.visible = st >= 2; a.fx.horns.visible = st >= 3;
      a.h.body.rotation.z = 0; a.h.body.position.y = 0;
      let moving = false;
      if (c.status === 'HOME' || c.status === 'HOME_RESCUED') {
        a.wait -= dt;
        const curious = raid && (raid.phase === 'APPROACH' || raid.phase === 'BREACH') && sim.preferred[0] === c.id;
        if (curious) { moving = this.moveActor(a, L.grab.x + (a.seed % 5) - 2, L.grab.z + 2.2, 2.4, dt) > 0.1; a.tx = a.x; a.tz = a.z; }
        else if (a.wait <= 0 && Math.hypot(a.tx - a.x, a.tz - a.z) < 0.3) { const [wx, wz] = this.wanderPoint(a.seed + c.seed * 0.001); a.tx = wx; a.tz = wz; a.wait = 1.5 + (a.seed % 30) / 10; }
        else moving = this.moveActor(a, a.tx, a.tz, 1.2 + (stageOf(c.ageSec) === 'baby' ? -0.4 : 0), dt) > 0.1;
        const o = collide(a.x, a.z, 0.3, this.world.obstacles, false); a.x = o.x; a.z = o.z;
        root.position.set(a.x, 0, a.z);
        if (moving) root.rotation.y = Math.atan2(a.tx - a.x, a.tz - a.z);
      } else if (c.status === 'CARRIED_BY_DINO' || c.status === 'MISSING') {
        this.dino.sling.getWorldPosition(this.v1);
        root.position.copy(this.v1); root.rotation.y = this.dinoYaw; a.h.body.rotation.z = Math.PI / 2; a.h.body.position.y = 0.6; // lying calmly on the padded sling
        a.x = this.v1.x; a.z = this.v1.z;
      } else if (c.status === 'AT_NEST') {
        root.position.set(L.nest.x + 1.4, 0.2, L.nest.z + 2.4); root.rotation.y = Math.PI; a.h.body.position.y = -0.1; a.x = L.nest.x + 1.4; a.z = L.nest.z + 2.4;
      } else if (c.status === 'RESCUE_HELD') {
        root.position.set(this.pos.x + Math.sin(this.facing) * 0.55, this.pos.y + 0.9, this.pos.z + Math.cos(this.facing) * 0.55);
        root.rotation.y = this.facing + Math.PI; a.h.body.rotation.z = Math.PI / 2;
      }
      this.swing(a.h, moving, this.time);
    }
    // ---- partner
    const p = sim.s.partner;
    const pp = this.pp;
    const near = sim.s.children.find((c) => c.status === 'HOME');
    let tx = pp.tx, tz = pp.tz;
    if (p.state === 'CARE' && near) { const na = this.actors.get(near.id)!; tx = na.x + 1.2; tz = na.z + 0.6; }
    else if (p.state === 'BUSINESS') { tx = L.stall.x + 1; tz = L.stall.z + 2; }
    else if (p.state === 'WARN' || p.state === 'INVESTIGATE_MISSING') { tx = L.grab.x + 3; tz = L.gardenN + 2; }
    else if (p.state === 'RETURN_HOME') { tx = L.door.x + 2; tz = L.door.z + 2; }
    const pmoving = this.moveActor(pp, tx, tz, p.state === 'WARN' ? 4 : 2.2, dt) > 0.15;
    const po = collide(pp.x, pp.z, 0.4, this.world.obstacles, false); pp.x = po.x; pp.z = po.z;
    this.partner.root.position.set(pp.x, 0, pp.z);
    if (pmoving) this.partner.root.rotation.y = Math.atan2(tx - pp.x, tz - pp.z);
    this.swing(this.partner, pmoving, this.time);
    if (p.state === 'WARN') this.partner.armR.rotation.x = -2.6 + Math.sin(this.time * 10) * 0.4;
    // ---- player model
    const pr = this.player;
    pr.root.position.copy(this.pos);
    pr.root.rotation.y = this.facing;
    const moving = this.training || (!this.crouch && this.input.virtual.moveX * this.input.virtual.moveY !== 0) || this.vyMoving();
    this.swing(pr, moving, this.walkT);
    pr.body.scale.y = this.crouch ? 0.78 : 1;
    if (this.sim.s.carry) { pr.armL.rotation.x = pr.armR.rotation.x = -1.3; }
    else if (this.sim.s.holdChild) { pr.armL.rotation.x = pr.armR.rotation.x = -1.0 - this.sim.holdProgress() * 1.3; }
    // ---- misc visuals
    this.world.treadmillBelt.position.y = 0.34 + (this.training ? Math.sin(this.time * 30) * 0.01 : 0);
    this.world.deliverRing.visible = !!sim.s.carry || sim.warnings.length > 0;
    (this.world.deliverRing.material as THREE.MeshBasicMaterial).opacity = 0.45 + Math.sin(this.time * 4) * 0.25;
    this.world.guardPost.visible = sim.s.security.includes('guard');
    this.world.cameraPost.visible = sim.s.security.includes('camera');
    const al = this.world.alarmLight.material as THREE.MeshLambertMaterial;
    const alarm = sim.s.security.includes('alarm') && sim.warnings.length > 0;
    al.emissive.setHex(alarm && Math.sin(this.time * 12) > 0 ? 0xff2020 : sim.s.security.includes('alarm') ? 0x401010 : 0);
    const dg = this.world.doorGlow.material as THREE.MeshLambertMaterial;
    dg.opacity = Math.max(0, 1 - (sim.s.arrivalT / sim.arrivalInterval) * 4 < 0 ? (sim.s.arrivalT / sim.arrivalInterval - 0.75) * 4 : 0);
    // sparks
    for (const s of this.sparks) { s.t -= dt; s.m.position.x += s.vx * dt; s.m.position.y += s.vy * dt; s.m.position.z += s.vz * dt; s.vy -= 2 * dt; s.m.scale.setScalar(Math.max(0.01, s.t * 0.25)); }
    this.sparks = this.sparks.filter((s) => { if (s.t <= 0) { this.scene.remove(s.m); return false; } return true; });
  }
  private vyMoving(): boolean { return false; }
  private swing(h: Humanoid, moving: boolean, t: number): void {
    const a = moving ? Math.sin(t * 1.9) * 0.7 : 0;
    h.legL.rotation.x = a; h.legR.rotation.x = -a;
    if (!(this.sim.s.carry && h === this.player)) { h.armL.rotation.x = -a * 0.8; h.armR.rotation.x = a * 0.8; }
  }
  private burst(x: number, y: number, z: number, color: number): void {
    if (this.settings.reduceMotion) return;
    for (let i = 0; i < 12; i++) {
      const m = box(0.25, 0.25, 0.25, color, x, y, z, this.scene); m.castShadow = false;
      this.sparks.push({ m, vx: (Math.random() - 0.5) * 3, vy: 1.5 + Math.random() * 2, vz: (Math.random() - 0.5) * 3, t: 0.9 });
    }
  }
  private rayHit(x: number, y: number, z: number, dx: number, dy: number, dz: number, max: number): number {
    let best = max;
    for (const o of this.world.obstacles) {
      if (o.breach && this.breached) continue;
      let t0 = 0, t1 = best;
      for (const [p, d, lo, hi] of [[x, dx, o.x - o.hx, o.x + o.hx], [y, dy, 0, o.h], [z, dz, o.z - o.hz, o.z + o.hz]] as const) {
        if (Math.abs(d) < 1e-6) { if (p < lo || p > hi) { t1 = -1; break; } }
        else { let a = (lo - p) / d, b = (hi - p) / d; if (a > b) [a, b] = [b, a]; t0 = Math.max(t0, a); t1 = Math.min(t1, b); if (t0 > t1) { t1 = -1; break; } }
      }
      if (t1 >= 0 && t0 < best) best = t0;
    }
    return best;
  }
  private snapCamera(): void { this.cam.snapTo(this.pos, 0); }

  // ------------------------------------------------------------ render
  private render(dt: number): void {
    // day/night: 6 min day, 30 s sunset, 3 min night, 30 s sunrise (active time)
    const T = this.sim.s.time % 600;
    const night = T < 360 ? 0 : T < 390 ? (T - 360) / 30 : T < 570 ? 1 : 1 - (T - 570) / 30;
    const sky = new THREE.Color(0x8ad0ff).lerp(new THREE.Color(0x1c2850), night * 0.8);
    (this.scene.background as THREE.Color).copy(sky);
    (this.scene.fog as THREE.Fog).color.copy(sky);
    this.world.sun.intensity = 1.6 - night * 1.0; this.world.amb.intensity = 0.9 - night * 0.35;
    this.world.sun.position.set(this.pos.x + 14, 26, this.pos.z + 10); this.world.sun.target.position.copy(this.pos);
    this.cam.update(dt, this.pos, false, this.grounded);
    this.updateHud();
    this.renderer.render(this.scene, this.cam.camera);
  }

  // ------------------------------------------------------------ audio
  private beep(freq: number, dur: number, type: OscillatorType = 'triangle', delay = 0): void {
    if (!this.settings.sound) return;
    try {
      this.audioCtx ??= new AudioContext();
      const ctx = this.audioCtx, o = ctx.createOscillator(), g = ctx.createGain();
      o.type = type; o.frequency.value = freq; g.gain.value = 0.05;
      o.connect(g); g.connect(ctx.destination);
      const t = ctx.currentTime + delay;
      g.gain.setValueAtTime(0.05, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.start(t); o.stop(t + dur);
    } catch { /* audio unavailable */ }
  }

  // ------------------------------------------------------------ HUD
  private set(key: string, html: string): void {
    if (this.lastHtml.get(key) === html) return;
    this.lastHtml.set(key, html);
    this.el[key].innerHTML = html;
  }
  private toast(msg: string): void { this.el.toast.textContent = msg; this.el.toast.classList.add('show'); this.toastT = 2.6; }
  private buildUi(): void {
    const ui = this.ui;
    const mk = (cls: string, html = '', key?: string) => { const d = document.createElement('div'); d.className = cls; d.innerHTML = html; ui.appendChild(d); if (key) this.el[key] = d; return d; };
    mk('dbr-top', '<div class="dbr-chip" data-k="cash"></div><div class="dbr-chip" data-k="spd"></div><div class="dbr-chip" data-k="fam"></div>', 'top');
    const q = (k: string) => this.el.top.querySelector(`[data-k=${k}]`) as HTMLElement;
    this.el.cash = q('cash'); this.el.spd = q('spd'); this.el.fam = q('fam');
    mk('dbr-hint', '', 'hint');
    mk('dbr-missing', `<div class="por" data-k="por"></div><div><div class="tm" data-k="tm"></div><div class="st" data-k="st"></div></div><svg class="arrow" data-k="ar" viewBox="0 0 24 24"><path d="M12 2l8 16-8-4-8 4z" fill="#d83a3a" stroke="#5a1010" stroke-width="1.5"/></svg>`, 'missing');
    mk('dbr-action', '<div class="dbr-ring" data-k="ring"></div><div class="pr" data-k="pr"></div>', 'action');
    this.el.ring = this.el.action.querySelector('[data-k=ring]') as HTMLElement; this.el.pr = this.el.action.querySelector('[data-k=pr]') as HTMLElement;
    mk('dbr-toast', '', 'toast');
    mk('dbr-fade', '', 'fade');
    const tr = mk('dbr-tr', `<div class="dbr-row"><button class="dbr-btn pink" data-a="pause" aria-label="Pause">${icon('pause')}</button><button class="dbr-btn blue" data-a="sound" aria-label="Sound">${icon('sound')}</button></div>
      <div class="dbr-menu"><button class="dbr-btn" data-a="family">${icon('heart')}Family</button><button class="dbr-btn" data-a="home">${icon('home')}Home</button><button class="dbr-btn" data-a="map">${icon('map')}Map</button><button class="dbr-btn gray" data-a="quests">${icon('quest')}Quests</button><button class="dbr-btn" data-a="training">${icon('treadmill')}Train</button><button class="dbr-btn gray" data-a="companions">${icon('dino')}Pals</button></div>`);
    tr.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => this.onMenu((b as HTMLElement).dataset.a!)));
    mk('dbr-overlay', '', 'panel');
    mk('dbr-overlay', `<div class="dbr-panel"><h2>Paused</h2><div class="dbr-list">
      <button class="dbr-btn green" data-p="resume">Resume</button>
      <button class="dbr-btn blue" data-p="sound">Sound: <span data-k="sv"></span></button>
      <button class="dbr-btn" data-p="motion">Reduced motion: <span data-k="mv"></span></button>
      <button class="dbr-btn gray" data-p="title">Save &amp; title screen</button></div>
      <p style="font-size:12px;opacity:.75">Move: WASD / left stick · Look: drag · Jump: Space · Sprint: Shift (hold) · Crouch: C · Hold E: rescue / train · Hold Q: set child down</p></div>`, 'pause');
    this.el.sv = this.el.pause.querySelector('[data-k=sv]') as HTMLElement; this.el.mv = this.el.pause.querySelector('[data-k=mv]') as HTMLElement;
    this.el.pause.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => this.onPause((b as HTMLElement).dataset.p!)));
    const has = this.hasSave();
    const t = mk('dbr-title', `<div class="dbr-logo">DINO BABY <span>RESCUE</span></div><div class="dbr-tag">Welcome little ones home, watch them grow, and when a friendly dino sneaks one away, track, sneak and bring them back before the magic finishes!</div>
      <div class="dbr-row"><button class="dbr-btn green" style="font-size:20px;min-height:54px;padding:0 26px" data-t="play">${has ? 'Continue' : 'Play'}</button>${has ? '<button class="dbr-btn gray" data-t="new">New game</button>' : ''}</div>
      <div class="dbr-tag" style="font-size:12px;opacity:.8">${this.legacyNote}</div>`, 'title');
    t.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => {
      if ((b as HTMLElement).dataset.t === 'new') { try { this.platform.save(SAVE_KEY + '_bak', this.platform.load(SAVE_KEY) ?? ''); this.platform.save(SAVE_KEY, ''); } catch { /* ignore */ } location.reload(); return; }
      this.playing = true; t.classList.add('hide'); this.platform.gameplayStart(); this.canvas.focus(); if (this.legacyNote) this.toast(this.legacyNote);
    }));
    ui.addEventListener('contextmenu', (e) => e.preventDefault());
  }
  private onMenu(a: string): void {
    if (!this.playing) return;
    if (a === 'pause') { this.setPaused(!this.paused); return; }
    if (a === 'sound') { this.settings.sound = !this.settings.sound; this.saveSettings(); return; }
    if (a === 'quests' || a === 'companions') { this.toast(a === 'quests' ? 'Quests arrive in a later milestone' : 'Companions unlock after 5 rescues (later milestone)'); return; }
    this.openPanel(a);
  }
  private onPause(a: string): void {
    if (a === 'resume') this.setPaused(false);
    else if (a === 'sound') { this.settings.sound = !this.settings.sound; this.saveSettings(); }
    else if (a === 'motion') { this.settings.reduceMotion = !this.settings.reduceMotion; document.body.classList.toggle('reduce-motion', this.settings.reduceMotion); this.saveSettings(); }
    else if (a === 'title') { this.save(); location.reload(); }
  }
  openPanel(name: string): void { this.panel = name; this.input.releaseAll(); this.mobile.releaseAll(); this.stopTraining(); this.sim.setHold(null); this.renderPanel(); this.el.panel.classList.add('show'); }
  closePanel(): void { this.panel = null; this.el.panel.classList.remove('show'); this.save(); }
  private renderPanel(): void {
    const s = this.sim, p = this.el.panel;
    let body = '';
    if (this.panel === 'family') {
      const rows = s.s.children.map((c: Child) => `<div class="dbr-item"><span>${c.name}<small>${stageOf(c.ageSec)} · ${STATUS_TEXT[c.status]}</small></span><span>♥ ${Math.round(c.happiness)}</span></div>`).join('');
      body = `<h2>Family (${s.dependents}/${s.capacity} at home)</h2><div class="dbr-list">${rows || '<div class="dbr-item">No children yet. The first arrival comes soon!</div>'}</div><p>Partner: ${s.s.partner.name} · Rescued: ${s.s.rescued} · Wild friends: ${s.s.wild.length}</p>`;
    } else if (this.panel === 'home') {
      const next = HOMES[s.s.homeTier + 1];
      const item = (label: string, sub: string, cost: number, act: string, owned: boolean) => `<div class="dbr-item"><span>${label}<small>${sub}</small></span>${owned ? '<b>Owned</b>' : `<button class="dbr-btn ${s.s.cash >= cost ? 'green' : 'gray'}" data-b="${act}">$${cost}</button>`}</div>`;
      const sec = (['fence1', 'fence2', 'gate', 'guard', 'alarm', 'camera'] as SecurityId[]).map((id) => {
        const names: Record<SecurityId, [string, string]> = { fence1: ['Wooden fence', 'Delays raiders 2s'], fence2: ['Reinforced fence', 'Delays raiders 5s'], gate: ['Secure gate', 'Delays raiders 8s'], guard: ['Guard', 'Delays raiders 3s'], alarm: ['Alarm', 'Missing child spotted faster'], camera: ['Camera', 'Shows the route sooner'] };
        return item(names[id][0], names[id][1], SECURITY[id].cost, id, s.s.security.includes(id));
      }).join('');
      body = `<h2>Home & security</h2><div class="dbr-list">${next ? item(`Upgrade to ${next.name}`, `${next.slots} family slots, bigger business`, next.cost, 'home', false) : '<div class="dbr-item">Top home reached</div>'}${sec}</div><p>Raid delay total: ${s.breachDelay}s (max ${SECURITY.maxDelay}s). Security slows raiders, it never stops them.</p>`;
    } else if (this.panel === 'training') {
      const rows = TRAIN.tiers.map((t, i) => `<div class="dbr-item"><span>${t.name} treadmill<small>${t.xp} XP/s</small></span>${i <= s.s.trainTier ? '<b>' + (i === s.s.trainTier ? 'Active' : 'Owned') + '</b>' : `<button class="dbr-btn ${s.s.cash >= t.cost && i === s.s.trainTier + 1 ? 'green' : 'gray'}" data-b="tm${i}">$${t.cost}</button>`}</div>`).join('');
      body = `<h2>Training</h2><p>Speed level ${speedLevel(s.s.xp)} · run ${s.speed.toFixed(2)} m/s · stamina ${maxStamina(s.s.xp)}</p><div class="dbr-list">${rows}</div><p>Stand on the treadmill and press E. Move or jump to stop.</p>`;
    } else if (this.panel === 'map') {
      body = `<h2>Island map</h2><canvas data-k="mapc" width="260" height="260" style="width:min(260px,70vw);border:3px solid #3a2410;background:#8ee06a"></canvas><p>Blue: you · Green: home${s.warnings.length ? ' · Red: missing child / nest' : ''}</p>`;
    }
    p.innerHTML = `<div class="dbr-panel">${body}<div class="dbr-row" style="margin-top:10px"><button class="dbr-btn pink" data-x="close">Close</button></div></div>`;
    p.querySelector('[data-x=close]')!.addEventListener('click', () => this.closePanel());
    p.querySelectorAll('[data-b]').forEach((b) => b.addEventListener('click', () => {
      const a = (b as HTMLElement).dataset.b!;
      if (a === 'home') s.upgradeHome(); else if (a.startsWith('tm')) s.buyTreadmill(Number(a.slice(2))); else s.buySecurity(a as SecurityId);
      this.handle(s.advance(0)); this.renderPanel();
    }));
    const mc = p.querySelector('[data-k=mapc]') as HTMLCanvasElement | null;
    if (mc) {
      const g = mc.getContext('2d')!, sc = 130 / L.islandR, dot = (x: number, z: number, col: string, r = 5) => { g.fillStyle = col; g.beginPath(); g.arc(130 + x * sc, 130 + z * sc, r, 0, 7); g.fill(); };
      dot(L.door.x, L.door.z, '#2a9a3a', 7); dot(this.pos.x, this.pos.z, '#2a6ae0');
      if (s.warnings.length) dot(L.nest.x, L.nest.z, '#d83a3a', 7);
    }
  }
  private updateHud(): void {
    const s = this.sim;
    this.set('cash', `<span>${icon('coin')}</span><b>$${s.s.cash.toLocaleString()}</b> <small>+$${s.incomePerSec.toFixed(1)}/s</small>`);
    this.set('spd', `<span>${icon('run')}</span>Lv ${speedLevel(s.s.xp)} <small>${s.speed.toFixed(1)} m/s</small> <small>⚡${Math.round(this.stamina)}</small>`);
    const arr = s.dependents >= s.capacity ? 'full' : `next ${Math.max(0, Math.ceil(s.arrivalInterval - s.s.arrivalT))}s`;
    this.set('fam', `<span>${icon('heart')}</span>${s.dependents}/${s.capacity} <small>${arr}</small>`);
    // missing-child card: only after boundary crossing AND discovery
    const w = s.warnings[0];
    this.el.missing.classList.toggle('show', !!w);
    if (w) {
      const c = s.child(w.childId)!;
      this.el.missing.querySelector('[data-k=por]')!.textContent = c.name[0];
      const t = Math.ceil(w.deadlineLeft);
      this.el.missing.querySelector('[data-k=tm]')!.textContent = `${c.name}: ${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
      this.el.missing.querySelector('[data-k=st]')!.textContent = s.s.carry ? 'Bring them home to the green ring!' : `Follow the tracks north · hold ${BANDS[w.band].hold}s to rescue`;
      const ang = Math.atan2(L.nest.x - this.pos.x, L.nest.z - this.pos.z);
      const target = s.s.carry ? Math.atan2(L.deliver.x - this.pos.x, L.deliver.z - this.pos.z) : ang;
      (this.el.missing.querySelector('[data-k=ar]') as SVGElement).style.transform = `rotate(${(-(target - Math.PI) - this.cam.yaw) * -1 + Math.PI}rad)`;
    }
    // contextual action
    const nest = this.nestChild();
    const nestD = nest ? Math.hypot(this.pos.x - nest.x, this.pos.z - nest.z) : Infinity;
    let pr = '';
    const hold = s.s.holdChild ? s.holdProgress() : -1;
    if (s.s.carry) pr = this.dropT > 0 ? 'Setting down…' : 'Run to the green ring!  (hold Q: set down)';
    else if (nest && nestD < 3.4 && this.defeatT <= 0) pr = `Hold ${this.input.isTouch ? 'RESCUE' : 'E'} to rescue`;
    else if (Math.hypot(this.pos.x - L.treadmill.x, this.pos.z - L.treadmill.z) < 3.4) pr = this.training ? 'Training… move to stop' : 'E: train on treadmill';
    else if (Math.hypot(this.pos.x - L.stall.x, this.pos.z - L.stall.z) < 3.4) pr = 'E: family stall & upgrades';
    this.el.action.classList.toggle('show', !!pr);
    this.set('pr', pr);
    this.el.ring.classList.toggle('show', hold >= 0);
    if (hold >= 0) { this.el.ring.style.setProperty('--p', String(hold)); this.el.ring.textContent = 'HOLD'; }
    const mobLabel = s.s.carry ? '' : nest && nestD < 3.4 ? 'RESCUE' : Math.hypot(this.pos.x - L.treadmill.x, this.pos.z - L.treadmill.z) < 3.4 ? 'TRAIN' : Math.hypot(this.pos.x - L.stall.x, this.pos.z - L.stall.z) < 3.4 ? 'SHOP' : '';
    this.mobile.update(mobLabel, 'hand', !!s.s.carry, this.training ? 'stop' : '');
    this.mobile.updateSprint(1 / 60, !this.training && !!s.s.carry === !!s.s.carry && (Math.hypot(this.input.virtual.moveX, this.input.virtual.moveY) > 0.15 || !!s.s.carry || s.warnings.length > 0));
    // hint line (short onboarding)
    let hint = '';
    if (s.s.children.length === 0) hint = 'Welcome! A baby will arrive at home soon.';
    else if (s.s.security.length === 0 && s.s.cash >= SECURITY.fence1.cost) hint = 'You can afford a fence! Walk to the stall and press E.';
    else if (!this.everTrained) hint = 'Run to the treadmill and press E to train.';
    else if (s.s.raids.length === 0 && s.s.time > RAID.grace - 20) hint = 'Watch the north fence: dinosaurs may sneak in…';
    else if (s.activeRaids.length && !s.warnings.length) hint = 'Something is happening! Keep an eye on the children.';
    else if (s.warnings.length && !s.s.carry) hint = 'Follow the glowing tracks north to the nest.';
    if (hint !== this.hintShown) { this.hintShown = hint; this.el.hint.textContent = hint; this.el.hint.classList.toggle('off', !hint); }
    this.set('sv', this.settings.sound ? 'On' : 'Off'); this.set('mv', this.settings.reduceMotion ? 'On' : 'Off');
    if (this.toastT > 0) { this.toastT -= 1 / 60; if (this.toastT <= 0) this.el.toast.classList.remove('show'); }
    if (this.panel && this.panel === 'home') { /* static until a purchase re-renders */ }
  }

  // ------------------------------------------------------------ test hooks
  debug(): Record<string, unknown> {
    return {
      time: this.sim.s.time, cash: this.sim.s.cash, children: this.sim.s.children.map((c) => ({ id: c.id, status: c.status, age: c.ageSec })),
      raids: this.sim.s.raids.map((r) => ({ id: r.id, phase: r.phase, crossed: r.crossed, discovered: r.discovered, left: r.deadlineLeft, outcome: r.outcome })),
      carry: this.sim.s.carry, pos: [this.pos.x, this.pos.z], guard: this.guard.state, wild: this.sim.s.wild.length, calls: this.renderer.info.render.calls, tris: this.renderer.info.render.triangles,
    };
  }
  /** Fast-forward active time (QA only). */
  skip(sec: number): void { for (let i = 0; i < sec * 30; i++) { this.sim.tick(STEP); } this.handle(this.sim.advance(0)); this.syncActors(); }
  teleport(x: number, z: number): void { this.pos.set(x, 0, z); this.cam.snapTo(this.pos, this.cam.yaw); }
  startPlaying(): void { this.playing = true; this.el.title.classList.add('hide'); }
}
