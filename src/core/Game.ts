import * as THREE from 'three';
import { GameConfig } from '../config/GameConfig';
import { EventBus } from './EventBus';
import { InputManager } from './InputManager';
import { GameLoop } from './GameLoop';
import { AssetManager } from './AssetManager';
import { TestEnvironment } from '../world/TestEnvironment';
import { ParticleManager } from '../effects/ParticleManager';
import { Player } from '../player/Player';
import { PlayerConfig } from '../player/PlayerConfig';
import { PlayerModel } from '../player/PlayerModel';
import { getVariant, CHARACTER_VARIANTS } from '../player/CharacterVariants';
import { ThirdPersonCamera } from '../camera/ThirdPersonCamera';
import { DinosaurEgg, disposeEggMaterials } from '../entities/DinosaurEgg';
import { EGG_HEIGHT, EGG_TYPES, getEggGeometry, RARITY_COLORS, disposeEggGeometries } from '../entities/EggTypes';
import { HUD } from '../ui/HUD';
import { MobileControls } from '../ui/MobileControls';
import { PauseMenu, type Settings } from '../ui/PauseMenu';
import { DebugPanel } from '../ui/DebugPanel';
import type { PlatformAdapter } from '../platform/PlatformAdapter';

export class Game {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly bus = new EventBus();
  readonly assets = new AssetManager();
  readonly input: InputManager;
  readonly env: TestEnvironment;
  readonly particles: ParticleManager;
  readonly player: Player;
  readonly cam: ThirdPersonCamera;
  readonly eggs: DinosaurEgg[] = [];
  private loop: GameLoop;
  private hud: HUD;
  private mobile: MobileControls;
  private pause: PauseMenu;
  private debug: DebugPanel;
  private sun!: THREE.DirectionalLight;
  private paused = false;
  private time = 0;
  private discovered = new Set<number>();
  private variantId = 0;
  private settings: Settings = { sensitivity: 1, invertY: false, renderScale: 1, shadows: true, cameraShake: false, walkToggle: false };
  private respawnQueue: number[] = [];
  private eggThumbs = new Map<number, string>();
  private charThumbs = new Map<number, string>();
  private isMobile: boolean;
  private wasLocked = false;
  private pausedAt = 0;
  private clock = 0;
  private skipRender = false;
  /** Exposed for automated browser tests. */
  readonly stats = { stolen: 0, dropped: 0, placed: 0, deposited: 0, landed: 0, hits: 0 };

  constructor(private canvas: HTMLCanvasElement, private ui: HTMLElement, private platform: PlatformAdapter) {
    this.isMobile = matchMedia('(pointer: coarse)').matches;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: !this.isMobile, powerPreference: 'high-performance' });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.renderer.shadowMap.enabled = GameConfig.render.shadowsEnabled;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;

    this.loadSave();
    this.input = new InputManager(canvas);
    this.env = new TestEnvironment();
    this.scene.add(this.env.group);
    this.setupSkyAndLights();
    this.particles = new ParticleManager(this.scene);

    this.player = new Player(
      this.scene, this.env.world, this.bus, this.particles,
      () => this.eggs,
      (p) => !!this.env.world.volumeAt(p.x, p.y + 0.5, p.z, 'deposit'),
      this.variantId,
      { pos: this.env.spawn, yaw: this.env.spawnYaw },
    );
    this.player.hazards = this.env.hazards;
    this.player.interaction.onDeposit = (egg) => this.onDeposit(egg);
    this.player.controller.walkToggle = this.settings.walkToggle;

    this.cam = new ThirdPersonCamera(1, this.env.world);
    this.cam.snapTo(this.player.position, this.env.spawnYaw - Math.PI);
    this.applySettings();

    // Initial nest eggs
    for (let i = 0; i < 3; i++) this.spawnNestEgg();

    // UI
    this.hud = new HUD(ui, (id) => this.eggThumb(id));
    this.hud.onPause = () => this.setPaused(true);
    this.hud.onReset = () => this.resetPlayer();
    this.mobile = new MobileControls(ui, this.input);
    this.pause = new PauseMenu(ui, this.settings, (id) => this.charThumb(id), (id) => this.eggThumb(id), () => this.discovered, () => this.variantId);
    this.pause.onResume = () => this.setPaused(false);
    this.pause.onReset = () => this.resetPlayer();
    this.pause.onSelectCharacter = (id) => this.selectCharacter(id);
    this.pause.onSettings = (s) => { this.settings = s; this.applySettings(); this.save(); };
    this.debug = new DebugPanel(ui);
    if (GameConfig.debug.startVisible || location.hash.includes('debug')) this.debug.toggle(true);

    this.wireEvents();
    window.addEventListener('resize', this.onResize);
    window.visualViewport?.addEventListener('resize', this.onResize);
    this.onResize();
    this.loop = new GameLoop((dt, t) => this.tick(dt, t));
  }

  start(): void {
    this.loop.start();
    this.platform.gameplayStart();
  }

  // ------------------------------------------------------------ setup
  private setupSkyAndLights(): void {
    const skyGeo = new THREE.SphereGeometry(300, 24, 12);
    const skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false,
      uniforms: { top: { value: new THREE.Color(0x4a9ae8) }, horizon: { value: new THREE.Color(0xcdeeff) }, bottom: { value: new THREE.Color(0x9ad0f0) } },
      vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: 'uniform vec3 top; uniform vec3 horizon; uniform vec3 bottom; varying vec3 vP; void main(){ float h = vP.y; vec3 c = h > 0.0 ? mix(horizon, top, pow(h, 0.6)) : mix(horizon, bottom, min(1.0, -h * 3.0)); gl_FragColor = vec4(c, 1.0); }',
    });
    const sky = new THREE.Mesh(skyGeo, skyMat);
    sky.frustumCulled = false;
    sky.renderOrder = -1;
    this.scene.add(sky);
    this.scene.fog = new THREE.Fog(0xcdeeff, 45, 140);

    this.scene.add(new THREE.HemisphereLight(0xdff2ff, 0x6a8a4a, 1.35));
    this.scene.add(new THREE.AmbientLight(0xffffff, 0.35));
    this.sun = new THREE.DirectionalLight(0xfff4e0, 2.1);
    this.sun.position.set(14, 26, 10);
    this.sun.castShadow = true;
    const s = this.sun.shadow;
    s.mapSize.set(GameConfig.render.shadowMapSize, GameConfig.render.shadowMapSize);
    s.camera.left = -22; s.camera.right = 22; s.camera.top = 22; s.camera.bottom = -22;
    s.camera.near = 1; s.camera.far = 80;
    s.bias = -0.0006;
    s.normalBias = 0.02;
    this.scene.add(this.sun, this.sun.target);
  }

  private wireEvents(): void {
    this.bus.on('egg:stolen', ({ type }) => {
      this.stats.stolen++;
      this.hud.toast(`You stole an egg!<small>${type.name} · <span style="color:${RARITY_COLORS[type.rarity]}">${type.rarity}</span></small>`, 1.8);
    });
    this.bus.on('egg:dropped', () => { this.stats.dropped++; });
    this.bus.on('egg:placed', () => { this.stats.placed++; });
    this.bus.on('player:landed', () => { this.stats.landed++; });
    this.bus.on('player:hit', () => { this.stats.hits++; });
    this.bus.on('egg:deposited', ({ type, total }) => {
      this.stats.deposited++;
      const isNew = !this.discovered.has(type.id);
      this.discovered.add(type.id);
      this.save();
      this.platform.celebrate();
      this.hud.toast(isNew ? `NEW EGG DISCOVERED!<small>${type.name} — ${this.discovered.size}/60</small>` : `Egg stashed! (${total})<small>${type.name}</small>`, 2.4);
    });

    // Pointer lock lost (browser Esc) → pause.
    document.addEventListener('pointerlockchange', () => {
      const locked = document.pointerLockElement === this.canvas;
      if (this.wasLocked && !locked && !this.paused) this.setPaused(true);
      this.wasLocked = locked;
    });
    window.addEventListener('blur', () => this.input.releaseAll());
  }

  // ------------------------------------------------------------ eggs
  private pickEggType(): number {
    const inNest = new Set(this.eggs.filter((e) => e.state !== 'deposited').map((e) => e.type.id));
    const undiscovered = EGG_TYPES.filter((t) => !this.discovered.has(t.id) && !inNest.has(t.id));
    const pool = undiscovered.length && Math.random() < 0.75 ? undiscovered : EGG_TYPES.filter((t) => !inNest.has(t.id));
    // Rarer eggs show up less often.
    const weight = { Common: 5, Rare: 3, Epic: 2, Legendary: 1 } as const;
    const total = pool.reduce((s, t) => s + weight[t.rarity], 0);
    let r = Math.random() * total;
    for (const t of pool) { r -= weight[t.rarity]; if (r <= 0) return t.id; }
    return pool[0].id;
  }

  private spawnNestEgg(): void {
    const slot = this.env.nestSlots.find((s) => !this.eggs.some((e) => e.state !== 'deposited' && e.group.position.distanceTo(new THREE.Vector3(s.x, s.y + EGG_HEIGHT / 2, s.z)) < 0.5));
    if (!slot) return;
    const egg = new DinosaurEgg(this.pickEggType());
    egg.group.position.set(slot.x, slot.y + EGG_HEIGHT / 2, slot.z);
    egg.group.rotation.y = Math.random() * Math.PI * 2;
    egg.homePosition.copy(egg.group.position);
    this.eggs.push(egg);
    this.scene.add(egg.group);
    this.particles.burst(egg.group.position, 10, [0xfff2a0, 0xffffff], 1.5, 0.6, 0.06);
  }

  private onDeposit(egg: DinosaurEgg): void {
    // Move into the stash pile (stacked pyramid), keep the newest 10 visible.
    const pile = this.env.depositPile;
    const idx = this.eggs.filter((e) => e.state === 'deposited').length - 1;
    const layer = idx < 4 ? 0 : idx < 7 ? 1 : 2;
    const inLayer = idx < 4 ? idx : idx < 7 ? idx - 4 : idx - 7;
    const ring = [[-0.25, -0.25], [0.25, -0.25], [-0.25, 0.25], [0.25, 0.25]][inLayer % 4];
    egg.group.removeFromParent();
    egg.group.position.set(ring[0] * (1 - layer * 0.5), EGG_HEIGHT / 2 + layer * 0.38, ring[1] * (1 - layer * 0.5));
    egg.group.quaternion.identity();
    egg.group.rotation.y = Math.random() * 6;
    egg.setHighlighted(false);
    if (idx >= 9) {
      // Recycle: remove the oldest stashed egg to keep memory flat.
      const oldest = this.eggs.find((e) => e.state === 'deposited' && e !== egg);
      if (oldest) { oldest.dispose(); this.eggs.splice(this.eggs.indexOf(oldest), 1); }
      for (const e of this.eggs.filter((x) => x.state === 'deposited')) e.group.position.y += 0;
    }
    pile.add(egg.group);
    this.particles.burst(this.env.depositCenter.clone().setY(0.8), 24, [0x8af06a, 0xfff2a0, 0xffffff], 3, 0.9, 0.08);
    this.respawnQueue.push(1.6);
  }

  private eggThumb(id: number): string {
    const hit = this.eggThumbs.get(id);
    if (hit) return hit;
    const g = getEggGeometry(id);
    const grp = new THREE.Group();
    const body = new THREE.Mesh(g.body, new THREE.MeshLambertMaterial({ vertexColors: true }));
    grp.add(body);
    if (g.glow) grp.add(new THREE.Mesh(g.glow, new THREE.MeshBasicMaterial({ vertexColors: true })));
    grp.position.y = -EGG_HEIGHT / 2;
    grp.rotation.y = -0.5;
    const url = this.renderThumb(grp, 96, new THREE.Vector3(0.42, 0.22, 1.3), new THREE.Vector3(0, 0.02, 0), 0.92);
    grp.traverse((o) => { if ((o as THREE.Mesh).isMesh) ((o as THREE.Mesh).material as THREE.Material).dispose(); });
    this.eggThumbs.set(id, url);
    return url;
  }

  private charThumb(id: number): Promise<string> {
    const hit = this.charThumbs.get(id);
    if (hit) return Promise.resolve(hit);
    return new Promise((resolve) => {
      setTimeout(() => {
        const m = new PlayerModel(getVariant(id));
        m.bones.upperArmL.rotation.z = 0.15; m.bones.upperArmR.rotation.z = -0.15;
        m.bones.head.rotation.y = 0.15;
        m.root.rotation.y = 0.45;
        const url = this.renderThumb(m.root, 128, new THREE.Vector3(0, 1.25, 4.4), new THREE.Vector3(0, 1.02, 0), 1);
        m.dispose();
        this.charThumbs.set(id, url);
        resolve(url);
      }, 16 * (id % 8));
    });
  }

  private thumbRT: THREE.WebGLRenderTarget | null = null;
  private renderThumb(obj: THREE.Object3D, size: number, camPos: THREE.Vector3, target: THREE.Vector3, zoom: number): string {
    const scene = new THREE.Scene();
    scene.add(new THREE.HemisphereLight(0xffffff, 0x8a9aaa, 2.2));
    const d = new THREE.DirectionalLight(0xffffff, 1.6);
    d.position.set(2, 3, 4);
    scene.add(d, obj);
    const cam = new THREE.PerspectiveCamera(30 / zoom, 1, 0.05, 20);
    cam.position.copy(camPos);
    cam.lookAt(target);
    if (!this.thumbRT || this.thumbRT.width !== size) {
      this.thumbRT?.dispose();
      this.thumbRT = new THREE.WebGLRenderTarget(size, size);
      this.thumbRT.texture.colorSpace = THREE.SRGBColorSpace;
    }
    const prevColor = new THREE.Color();
    this.renderer.getClearColor(prevColor);
    const prevAlpha = this.renderer.getClearAlpha();
    const prevShadow = this.renderer.shadowMap.enabled;
    this.renderer.shadowMap.enabled = false;
    this.renderer.setRenderTarget(this.thumbRT);
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.clear();
    this.renderer.render(scene, cam);
    const px = new Uint8Array(size * size * 4);
    this.renderer.readRenderTargetPixels(this.thumbRT, 0, 0, size, size, px);
    this.renderer.setRenderTarget(null);
    this.renderer.setClearColor(prevColor, prevAlpha);
    this.renderer.shadowMap.enabled = prevShadow;
    scene.remove(obj);
    const c = document.createElement('canvas');
    c.width = c.height = size;
    const ctx = c.getContext('2d')!;
    const img = ctx.createImageData(size, size);
    for (let y = 0; y < size; y++) img.data.set(px.subarray((size - 1 - y) * size * 4, (size - y) * size * 4), y * size * 4);
    ctx.putImageData(img, 0, 0);
    return c.toDataURL();
  }

  // ------------------------------------------------------------ state
  private loadSave(): void {
    try {
      const d = this.platform.load('discovered');
      if (d) (JSON.parse(d) as number[]).forEach((n) => this.discovered.add(n));
      const v = this.platform.load('variant');
      if (v) this.variantId = Math.max(0, Math.min(CHARACTER_VARIANTS.length - 1, Number(v) || 0));
      const s = this.platform.load('settings');
      if (s) this.settings = { ...this.settings, ...JSON.parse(s) };
    } catch { /* corrupted save: ignore */ }
  }
  private save(): void {
    this.platform.save('discovered', JSON.stringify([...this.discovered]));
    this.platform.save('variant', String(this.variantId));
    this.platform.save('settings', JSON.stringify(this.settings));
  }

  private applySettings(): void {
    const s = this.settings;
    this.cam.sensitivity = s.sensitivity;
    this.cam.invertY = s.invertY;
    this.cam.shakeEnabled = s.cameraShake;
    this.renderer.shadowMap.enabled = s.shadows;
    this.sun.castShadow = s.shadows;
    this.player.controller.walkToggle = s.walkToggle;
    this.onResize();
  }

  selectCharacter(id: number): void {
    this.variantId = id;
    this.player.setVariant(id);
    this.save();
  }

  resetPlayer(): void {
    this.player.respawn();
    this.cam.snapTo(this.player.position, this.env.spawnYaw - Math.PI);
  }

  setPaused(p: boolean): void {
    if (p === this.paused) return;
    this.paused = p;
    if (p) this.pausedAt = this.clock;
    this.input.setEnabled(!p);
    this.mobile.releaseAll();
    if (p) {
      this.input.releasePointer();
      this.pause.open();
      this.platform.gameplayStop();
    } else {
      this.pause.close();
      this.platform.gameplayStart();
    }
    this.bus.emit('game:paused', { paused: p });
  }

  private onResize = (): void => {
    const w = window.innerWidth, h = window.innerHeight;
    const maxDpr = this.isMobile ? GameConfig.render.maxPixelRatioMobile : GameConfig.render.maxPixelRatioDesktop;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, maxDpr) * this.settings.renderScale);
    this.renderer.setSize(w, h, false);
    this.cam?.resize(w / h);
  };

  // ------------------------------------------------------------ frame
  private tick(dt: number, _t: number): void {
    this.clock += dt;
    // Global hotkeys (read before poll consumes them)
    const raw = (c: string) => this.input.wasPressedRaw(c);
    if (raw('Backquote')) this.debug.toggle();
    if (!this.paused) {
      if (raw('KeyH')) this.hud.toggleGuide();
      if (raw('KeyR')) this.resetPlayer();
      if (raw('KeyX')) { this.settings.walkToggle = !this.settings.walkToggle; this.applySettings(); this.hud.toast(this.settings.walkToggle ? 'Walk mode' : 'Run mode', 1); }
      if (raw('KeyT') && this.debug.visible) this.player.hit(10, this.player.position.x + 1, this.player.position.z);
    }
    const input = this.input.poll();
    if (input.pausePressed) {
      // Escape also exits pointer lock (which auto-pauses); avoid an instant resume.
      if (!this.paused) this.setPaused(true);
      else if (this.clock - this.pausedAt > 0.25) this.setPaused(false);
    }
    if (this.paused) {
      if (!this.skipRender) this.renderer.render(this.scene, this.cam.camera);
      return;
    }
    this.time += dt;

    if (input.lookDX || input.lookDY) this.cam.rotate(input.lookDX, input.lookDY, this.input.isTouch && !this.input.pointerLocked);
    if (input.zoomDelta) this.cam.zoom(input.zoomDelta);

    this.player.update(dt, input, this.cam);
    for (const e of this.eggs) if (e.state !== 'deposited') e.update(dt, this.env.world);
    for (let i = this.respawnQueue.length - 1; i >= 0; i--) {
      this.respawnQueue[i] -= dt;
      if (this.respawnQueue[i] <= 0) { this.respawnQueue.splice(i, 1); this.spawnNestEgg(); }
    }
    this.particles.update(dt);
    this.env.update(dt, this.time);
    this.cam.update(dt, this.player.position, this.player.isSprinting, this.player.physics.grounded);

    // Shadow camera follows the player for crisp, cheap shadows.
    const p = this.player.position;
    this.sun.position.set(p.x + 14, p.y + 26, p.z + 10);
    this.sun.target.position.set(p.x, p.y, p.z);

    const pr = this.player.interaction.prompt();
    const carrying = this.player.interaction.carried?.type ?? null;
    this.hud.update(dt, {
      health: this.player.health, maxHealth: PlayerConfig.maxHealth,
      stamina: this.player.controller.stamina, maxStamina: PlayerConfig.maxStamina,
      carrying, stash: this.player.interaction.depositedCount, discovered: this.discovered.size,
      prompt: { kind: pr.kind, name: pr.egg?.type.name },
    });
    this.mobile.update(pr.kind, !!carrying);

    if (!this.skipRender) this.renderer.render(this.scene, this.cam.camera);

    if (this.debug.visible) {
      const info = this.renderer.info;
      this.debug.update(dt, {
        FPS: Math.round(this.loop.fps),
        'Frame ms': this.loop.frameMs,
        Animation: this.player.state.displayAnim,
        Movement: this.player.state.move,
        Action: this.player.state.action,
        Speed: this.player.physics.horizontalSpeed,
        Grounded: this.player.physics.grounded,
        Carrying: carrying ? carrying.name : 'no',
        'Draw calls': info.render.calls,
        Triangles: info.render.triangles,
        Position: `${p.x.toFixed(1)}, ${p.y.toFixed(2)}, ${p.z.toFixed(1)}`,
        Particles: this.particles.activeCount,
      });
    }
  }

  /**
   * Deterministic stepping for automated tests: stops the rAF loop and
   * advances the simulation by `seconds` at a fixed 60 Hz, rendering once.
   */
  advance(seconds: number): void {
    this.loop.stop();
    const n = Math.max(1, Math.round(seconds * 60));
    this.skipRender = true;
    for (let i = 0; i < n; i++) {
      if (i === n - 1) this.skipRender = false;
      this.tick(1 / 60, 0);
    }
  }

  /** Snapshot for automated tests / debugging. */
  debugState(): Record<string, unknown> {
    const p = this.player;
    return {
      pos: { ...p.physics.pos }, vel: { ...p.physics.vel }, grounded: p.physics.grounded, move: p.state.move, action: p.state.action,
      anim: p.state.displayAnim, carrying: p.interaction.carried?.type.name ?? null, stamina: p.controller.stamina, health: p.health,
      eggs: this.eggs.map((e) => ({ id: e.id, state: e.state, pos: e.group.position.toArray().map((v) => +v.toFixed(2)) })),
      stats: { ...this.stats }, fps: this.loop.fps, calls: this.renderer.info.render.calls, tris: this.renderer.info.render.triangles,
      camYaw: this.cam.yaw, facing: p.facing, paused: this.paused, discovered: this.discovered.size,
    };
  }

  dispose(): void {
    this.loop.dispose();
    this.input.dispose();
    window.removeEventListener('resize', this.onResize);
    this.eggs.forEach((e) => e.dispose());
    disposeEggGeometries();
    disposeEggMaterials();
    this.player.dispose();
    this.particles.dispose();
    this.env.dispose();
    this.assets.dispose();
    this.thumbRT?.dispose();
    this.renderer.dispose();
    this.ui.innerHTML = '';
  }
}
