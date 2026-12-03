import * as THREE from 'three';
import { GameConfig } from '../config/GameConfig';
import { EventBus } from './EventBus';
import { InputManager } from './InputManager';
import { GameLoop } from './GameLoop';
import { AssetManager } from './AssetManager';
import { AudioManager } from './AudioManager';
import { WorldMap } from '../world/WorldMap';
import { ParticleManager } from '../effects/ParticleManager';
import { Player } from '../player/Player';
import { PlayerConfig } from '../player/PlayerConfig';
import { PlayerModel } from '../player/PlayerModel';
import { getVariant, CHARACTER_VARIANTS } from '../player/CharacterVariants';
import { ThirdPersonCamera } from '../camera/ThirdPersonCamera';
import { DinosaurEgg, disposeEggMaterials } from '../entities/DinosaurEgg';
import { EGG_HEIGHT, getEggGeometry, getEggType, RARITY_COLORS, disposeEggGeometries } from '../entities/EggTypes';
import { MonsterManager } from '../monsters/MonsterManager';
import type { MonsterHooks, PlayerView, WildMonster } from '../monsters/WildMonster';
import { buildMonster } from '../monsters/MonsterModel';
import { MonsterAnimator } from '../monsters/MonsterAnimator';
import { getMonster } from '../monsters/MonsterRegistry';
import { rarityRank } from '../config/RarityConfig';
import { PlayerBase, type Station } from '../base/PlayerBase';
import { Economy, fmt } from '../economy/Economy';
import { SaveManager, freshSave, type SaveData } from '../economy/SaveManager';
import { HUD } from '../ui/HUD';
import { MobileControls } from '../ui/MobileControls';
import { PauseMenu, type Settings } from '../ui/PauseMenu';
import { Panels } from '../ui/Panels';
import { DebugPanel } from '../ui/DebugPanel';
import type { PlatformAdapter } from '../platform/PlatformAdapter';
import type { HatchEgg } from '../economy/SaveManager';

const TUTORIAL = [
  'Sneak to the glowing nest ahead and steal the egg (E)',
  'Run back to your base — follow the arrow!',
  'Visit the Hatchery to hatch your egg',
  'Put your monster on a treadmill to earn coins',
  'Steal rarer eggs from nests farther away!',
];

export class Game {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly bus = new EventBus();
  readonly assets = new AssetManager();
  readonly audio = new AudioManager();
  readonly input: InputManager;
  readonly map: WorldMap;
  readonly particles: ParticleManager;
  readonly base: PlayerBase;
  readonly monsters: MonsterManager;
  readonly player: Player;
  readonly cam: ThirdPersonCamera;
  readonly economy: Economy;
  private saves: SaveManager;
  private data: SaveData;
  private loop: GameLoop;
  private hud: HUD;
  private mobile: MobileControls;
  private pause: PauseMenu;
  private panels: Panels;
  private debug: DebugPanel;
  private sun!: THREE.DirectionalLight;
  private paused = false;
  private time = 0;
  private settings: Settings;
  private eggThumbs = new Map<number, string>();
  private monThumbs = new Map<number, string>();
  private charThumbs = new Map<number, string>();
  private isMobile: boolean;
  private wasLocked = false;
  private pausedAt = 0;
  private clock = 0;
  private skipRender = false;
  private view: PlayerView;
  private station: Station | null = null;
  private chaseInfo: { name: string; rarity: string; t: number } | null = null;
  private stepTimer = 0;
  private fullToastAt = -99;
  private tutorialTimer = 0;
  private v3 = new THREE.Vector3();
  /** Exposed for automated browser tests. */
  readonly stats = { stolen: 0, dropped: 0, placed: 0, deposited: 0, landed: 0, hits: 0, chases: 0, escapes: 0, defeats: 0, hatched: 0, attacks: 0 };

  constructor(private canvas: HTMLCanvasElement, private ui: HTMLElement, private platform: PlatformAdapter) {
    this.isMobile = matchMedia('(pointer: coarse)').matches;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: !this.isMobile, powerPreference: 'high-performance' });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.renderer.shadowMap.enabled = GameConfig.render.shadowsEnabled;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;

    // ---- persistence
    this.saves = new SaveManager(platform);
    this.data = this.saves.load();
    this.data.variant = Math.max(0, Math.min(CHARACTER_VARIANTS.length - 1, this.data.variant));
    this.settings = this.data.settings;
    this.economy = new Economy(this.data);
    this.economy.onSave = (d) => this.saves.save(d);
    this.audio.sfxOn = this.settings.sfx;
    this.audio.musicOn = this.settings.music;

    // ---- world
    this.input = new InputManager(canvas);
    this.map = new WorldMap();
    this.scene.add(this.map.group);
    this.setupSkyAndLights();
    this.particles = new ParticleManager(this.scene);
    this.base = new PlayerBase(this.map.world, this.particles);
    this.scene.add(this.base.group);

    const hooks: MonsterHooks = {
      onAlert: (m) => { this.audio.play('alert', this.falloff(m, 40)); this.bus.emit('monster:alert', { nestId: m.nestId, name: m.def.name }); },
      onChaseStart: (m) => {
        this.stats.chases++;
        this.chaseInfo = { name: m.def.name, rarity: m.def.rarity, t: 0 };
        this.bus.emit('chase:start', { nestId: m.nestId, name: m.def.name, rarity: m.def.rarity });
      },
      onChaseEnd: (m, reason) => {
        this.bus.emit('chase:end', { nestId: m.nestId, reason });
        if (reason === 'base' || reason === 'escaped') {
          this.stats.escapes++;
          this.data.stats.escapes++;
          if (this.player.interaction.carried) { this.audio.play('escape'); this.hud.toast(reason === 'base' ? `Safe! The ${m.def.name} can't enter your base` : `You escaped the ${m.def.name}!`, 2); }
        }
      },
      onAttack: (m, hit) => { this.stats.attacks++; this.bus.emit('monster:attack', { nestId: m.nestId, hit }); },
      onRoar: (m) => {
        const v = this.falloff(m, 55);
        this.audio.play(m.def.anim.heavy ? 'roarBig' : 'roar', v);
        if (v > 0.5) this.cam.addShake(0.25 * v);
      },
      onFootstep: (m, heavy) => {
        const v = this.falloff(m, heavy ? 30 : 16);
        this.audio.play(heavy ? 'stepHeavy' : 'step', v * (heavy ? 1 : 0.6));
        if (heavy && v > 0.6 && m.isChasing) this.cam.addShake(0.05);
      },
    };
    this.monsters = new MonsterManager(this.scene, this.map, this.bus, hooks);

    this.player = new Player(
      this.scene, this.map.world, this.bus, this.particles,
      () => this.monsters.eggs(),
      (p) => this.base.inDeposit(p),
      this.data.variant,
      { pos: this.base.spawn, yaw: this.base.spawnYaw },
    );
    this.player.hazards = this.map.hazards;
    this.player.interaction.onDeposit = (egg) => this.onDeposit(egg);
    this.applyUpgrades();

    const pl = this.player;
    const base = this.base;
    this.view = {
      pos: pl.position,
      get sneaking() { return pl.sneaking; },
      get inBase() { return base.inBase(pl.position); },
      get carryingNest() { return pl.interaction.carried?.nestId ?? 0; },
      get defeated() { return pl.defeated; },
      hit: (d, x, z) => pl.hit(d, x, z),
    };

    this.cam = new ThirdPersonCamera(1, this.map.world);
    this.cam.snapTo(this.player.position, this.base.spawnYaw - Math.PI);

    // ---- UI
    this.hud = new HUD(ui, (id) => this.eggThumb(id));
    this.hud.onPause = () => this.setPaused(true);
    this.hud.onInventory = () => this.openPanel({ kind: 'inventory', assignTo: null });
    this.hud.onShop = () => this.openPanel({ kind: 'shop' });
    this.hud.onSound = () => this.toggleSound();
    this.hud.setSound(this.settings.sfx);
    this.mobile = new MobileControls(ui, this.input);
    this.pause = new PauseMenu(ui, this.settings, (id) => this.charThumb(id), (id) => this.eggThumb(id), () => new Set(this.data.discoveredEggs), () => this.data.variant);
    this.pause.monsterThumb = (id) => this.monsterThumb(id);
    this.pause.discoveredMonsters = () => new Set(this.data.discoveredMonsters);
    this.pause.onResume = () => this.setPaused(false);
    this.pause.onReset = () => this.resetPlayer();
    this.pause.onSelectCharacter = (id) => this.selectCharacter(id);
    this.pause.onSettings = (s) => { Object.assign(this.settings, s); this.applySettings(); this.economy.commit(true); };
    this.pause.onResetProgress = () => this.resetProgress();
    this.panels = new Panels(ui, this.economy, (id) => this.monsterThumb(id), (id) => this.eggThumb(id));
    this.panels.onOpen = () => { this.input.setEnabled(false); this.input.releasePointer(); this.mobile.releaseAll(); };
    this.panels.onClose = () => { if (!this.paused) this.input.setEnabled(true); };
    this.panels.onSfx = (s) => this.audio.play(s);
    this.panels.onToast = (h) => this.hud.toast(h, 1.8);
    this.panels.onHatch = (uid) => this.tryHatch(uid, true);
    this.economy.onChange = () => { this.syncTreadmills(); this.advanceTutorialOnChange(); };
    this.economy.onCoinPop = (i, amt) => this.coinPop(i, amt);
    this.base.hatchery.onReady = (e) => this.tryHatch(e.uid, false);
    this.debug = new DebugPanel(ui);
    if (GameConfig.debug.startVisible || location.hash.includes('debug')) this.debug.toggle(true);

    this.applySettings();
    this.syncTreadmills();
    this.wireEvents();
    window.addEventListener('resize', this.onResize);
    window.visualViewport?.addEventListener('resize', this.onResize);
    window.addEventListener('pagehide', () => this.saves.save(this.data));
    this.onResize();
    this.loop = new GameLoop((dt, t) => this.tick(dt, t));
    if (!this.data.firstEggDone && this.data.tutorialStep === 0) setTimeout(() => this.hud.toast('Welcome, egg robber! Steal eggs, dodge the guardians and raise monsters.', 3.5), 600);
  }

  start(): void {
    this.loop.start();
    this.platform.gameplayStart();
  }

  // ------------------------------------------------------------ setup
  private setupSkyAndLights(): void {
    const skyGeo = new THREE.SphereGeometry(260, 24, 12);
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
    this.scene.fog = new THREE.Fog(0xcdeeff, 55, this.isMobile ? 120 : 170);

    this.scene.add(new THREE.HemisphereLight(0xdff2ff, 0x6a8a4a, 1.35));
    this.scene.add(new THREE.AmbientLight(0xffffff, 0.35));
    this.sun = new THREE.DirectionalLight(0xfff4e0, 2.1);
    this.sun.position.set(14, 26, 10);
    this.sun.castShadow = true;
    const s = this.sun.shadow;
    s.mapSize.set(GameConfig.render.shadowMapSize, GameConfig.render.shadowMapSize);
    s.camera.left = -26; s.camera.right = 26; s.camera.top = 26; s.camera.bottom = -26;
    s.camera.near = 1; s.camera.far = 90;
    s.bias = -0.0006;
    s.normalBias = 0.02;
    this.scene.add(this.sun, this.sun.target);
  }

  private wireEvents(): void {
    this.bus.on('egg:stolen', ({ type }) => {
      this.stats.stolen++;
      this.data.stats.stolen++;
      this.audio.play('steal');
      this.hud.toast(`You stole an egg!<small>${type.name} · <span style="color:${RARITY_COLORS[type.rarity]}">${type.rarity}</span></small>`, 2, `rar-${type.rarity}`);
      if (this.data.tutorialStep === 0) this.setTutorial(1);
    });
    this.bus.on('egg:dropped', () => { this.stats.dropped++; });
    this.bus.on('egg:placed', () => { this.stats.placed++; });
    this.bus.on('player:landed', () => { this.stats.landed++; });
    this.bus.on('player:hit', ({ damage }) => {
      this.stats.hits++;
      this.audio.play('hit');
      this.hud.flashDamage();
      if (damage >= 10) this.cam.addShake(0.3);
    });
    this.bus.on('player:defeated', () => {
      this.stats.defeats++;
      this.audio.play('defeat');
      this.hud.toast('Ouch! You were knocked out.<small>The egg went back to its nest — your coins and monsters are safe.</small>', 3);
    });
    this.bus.on('player:reset', () => this.cam.snapTo(this.player.position, this.base.spawnYaw - Math.PI));
    this.bus.on('egg:deposited', ({ type }) => {
      this.stats.deposited++;
      this.data.stats.deposited++;
      this.platform.celebrate();
      this.audio.play('deposit');
      this.hud.toast(`ROBBERY COMPLETE!<small>${type.name} (<span style="color:${RARITY_COLORS[type.rarity]}">${type.rarity}</span>) sent to the Hatchery</small>`, 2.6, `rar-${type.rarity}`);
      if (this.data.tutorialStep <= 1) this.setTutorial(2);
    });

    document.addEventListener('pointerlockchange', () => {
      const locked = document.pointerLockElement === this.canvas;
      if (this.wasLocked && !locked && !this.paused && !this.panels.isOpen) this.setPaused(true);
      this.wasLocked = locked;
    });
    window.addEventListener('blur', () => this.input.releaseAll());
  }

  private falloff(m: WildMonster, range: number): number {
    const d = m.pos.distanceTo(this.player.position);
    return Math.max(0, 1 - d / range);
  }

  // ------------------------------------------------------------ economy hooks
  private onDeposit(egg: DinosaurEgg): void {
    const fast = !this.data.firstEggDone;
    this.data.firstEggDone = true;
    this.economy.addEgg(egg.type.id, fast);
    this.particles.burst(this.base.depositCenter.clone().setY(0.9), 28, [0x8af06a, 0xfff2a0, 0xffffff], 3, 0.9, 0.08);
    egg.group.removeFromParent();
    egg.dispose();
  }

  private tryHatch(eggUid: string, fromPanel: boolean): void {
    if (this.base.hatchery.isBusy(eggUid)) return;
    const egg = this.data.hatchery.find((h) => h.uid === eggUid);
    const r = this.economy.hatch(eggUid);
    if ('ok' in r) {
      if (!r.ok && r.reason.startsWith('Collection full') && (fromPanel || this.time - this.fullToastAt > 6)) {
        this.fullToastAt = this.time;
        this.hud.toast(`${(r as { reason: string }).reason}<small>Visit the Monster Market</small>`, 2.4);
      }
      return;
    }
    const def = getMonster(r.monsterId);
    const isNew = this.data.discoveredMonsters.filter((id) => id === def.id).length === 1 && this.data.monsters.filter((m) => m.monsterId === def.id).length === 1;
    this.stats.hatched++;
    if (egg) this.base.hatchery.playHatch(egg.uid, def.id);
    this.audio.play('hatch');
    this.bus.emit('monster:hatched', { uid: r.uid, monsterId: def.id });
    this.openPanel({ kind: 'reveal', monster: r, isNew });
    if (this.data.tutorialStep <= 2) this.setTutorial(3);
  }

  private syncTreadmills(): void {
    const ts = this.data.treadmills;
    for (let i = 0; i < 8; i++) {
      const t = ts[i];
      const tm = this.base.treadmills[i];
      const nextUp = i > 0 && ts[i - 1].unlocked;
      tm.setState(t.unlocked, t.level, nextUp ? [0, 0, 500, 2000, 7500, 25000, 75000, 200000][i] : 0);
      const m = t.monsterUid ? this.economy.monster(t.monsterUid) : undefined;
      tm.setMonster(m ? m.uid : null, m ? getMonster(m.monsterId) : null);
    }
    this.applyUpgrades();
  }

  private advanceTutorialOnChange(): void {
    if (this.data.tutorialStep === 3 && this.data.treadmills.some((t) => t.monsterUid)) this.setTutorial(4);
    // Players who skip ahead (e.g. migrated saves) still progress sensibly.
    if (this.data.tutorialStep < 3 && this.data.monsters.length > 0 && !this.panels.isOpen) this.setTutorial(3);
  }

  private setTutorial(step: number): void {
    if (step <= this.data.tutorialStep) return;
    this.data.tutorialStep = step;
    this.tutorialTimer = 0;
    this.economy.commit(true);
  }

  private coinPop(i: number, amount: number): void {
    const tm = this.base.treadmills[i];
    const p = tm.deckWorld(this.v3);
    const d = p.distanceTo(this.player.position);
    if (d > 28) return;
    this.particles.burst(p, 3, [0xf2c230, 0xffe48a], 1.4, 0.6, 0.07);
    this.audio.play('coin', Math.max(0.1, 1 - d / 28) * 0.6);
    p.project(this.cam.camera);
    if (p.z > 1 || Math.abs(p.x) > 1 || Math.abs(p.y) > 1) return;
    this.hud.floatText((p.x * 0.5 + 0.5) * window.innerWidth, (-p.y * 0.5 + 0.5) * window.innerHeight, `+${fmt(amount)}`);
  }

  private applyUpgrades(): void {
    if (!this.player) return;
    this.player.controller.speedMult = this.economy.speedMultiplier;
    this.player.controller.bonusStamina = this.economy.bonusStamina;
  }

  private openPanel(v: Parameters<Panels['open']>[0]): void {
    if (this.paused) return;
    this.panels.open(v);
  }

  private useStation(s: Station): void {
    const id = s.id;
    if (id === 'hatchery') this.openPanel({ kind: 'hatchery' });
    else if (id === 'market') this.openPanel({ kind: 'market' });
    else if (id === 'shop') this.openPanel({ kind: 'shop' });
    else if (id === 'collection') this.openPanel({ kind: 'inventory', assignTo: null });
    else if (id === 'vault') this.hud.toast(`Coin Vault: ${fmt(this.economy.coins)} coins<small>Earning ${fmt(this.economy.incomePerSecond)}/s · ${fmt(this.data.totalEarned)} earned in total</small>`, 2.4);
    else if (id === 'expansion') this.hud.toast('Expansion plot<small>Reserved for future base upgrades</small>', 2);
    else if (id.startsWith('treadmill')) this.openPanel({ kind: 'treadmill', index: Number(id.slice(9)) });
  }

  private stationVerb(s: Station): string {
    if (s.id.startsWith('treadmill')) {
      const i = Number(s.id.slice(9));
      const t = this.data.treadmills[i];
      return !t.unlocked ? `Unlock ${s.label}` : t.monsterUid ? `Manage ${s.label}` : `Assign monster to ${s.label}`;
    }
    if (s.id === 'hatchery') {
      const ready = this.data.hatchery.some((h) => this.economy.progress(h) >= 1);
      return ready ? 'Hatch your egg!' : 'Open Hatchery';
    }
    return s.id === 'vault' ? 'Check Coin Vault' : s.id === 'expansion' ? 'Inspect plot' : `Open ${s.label}`;
  }

  // ------------------------------------------------------------ thumbnails
  private eggThumb(id: number): string {
    const hit = this.eggThumbs.get(id);
    if (hit) return hit;
    const g = getEggGeometry(id);
    const grp = new THREE.Group();
    grp.add(new THREE.Mesh(g.body, new THREE.MeshLambertMaterial({ vertexColors: true })));
    if (g.glow) grp.add(new THREE.Mesh(g.glow, new THREE.MeshBasicMaterial({ vertexColors: true })));
    grp.position.y = -EGG_HEIGHT / 2;
    grp.rotation.y = -0.5;
    const url = this.renderThumb(grp, 96, new THREE.Vector3(0.42, 0.22, 1.3), new THREE.Vector3(0, 0.02, 0), 0.92);
    grp.traverse((o) => { if ((o as THREE.Mesh).isMesh) ((o as THREE.Mesh).material as THREE.Material).dispose(); });
    this.eggThumbs.set(id, url);
    return url;
  }

  private monsterThumb(id: number): string {
    const hit = this.monThumbs.get(id);
    if (hit) return hit;
    const rig = buildMonster(getMonster(id), true);
    const anim = new MonsterAnimator(rig);
    anim.update(0.5, { anim: 'idle', speed: 0, sprintSpeed: 1, t: 0.3, turn: 0 });
    rig.root.rotation.y = 0.65;
    rig.root.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(rig.root, true);
    const size = box.getSize(new THREE.Vector3());
    const c = box.getCenter(new THREE.Vector3());
    const r = Math.max(size.x, size.y, size.z) * 0.5 + 0.04;
    const dist = r / Math.tan((15 * Math.PI) / 180);
    const url = this.renderThumb(rig.root, 128, new THREE.Vector3(c.x + dist * 0.15, c.y + dist * 0.2, c.z + dist), c, 1);
    rig.dispose();
    this.monThumbs.set(id, url);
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
    const parent = obj.parent;
    scene.add(d, obj);
    const cam = new THREE.PerspectiveCamera(30 / zoom, 1, 0.05, 100);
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
    if (parent) parent.add(obj);
    const c = document.createElement('canvas');
    c.width = c.height = size;
    const ctx = c.getContext('2d')!;
    const img = ctx.createImageData(size, size);
    for (let y = 0; y < size; y++) img.data.set(px.subarray((size - 1 - y) * size * 4, (size - y) * size * 4), y * size * 4);
    ctx.putImageData(img, 0, 0);
    return c.toDataURL();
  }

  // ------------------------------------------------------------ state
  private applySettings(): void {
    const s = this.settings;
    this.cam.sensitivity = s.sensitivity;
    this.cam.invertY = s.invertY;
    this.cam.shakeEnabled = s.cameraShake;
    this.renderer.shadowMap.enabled = s.shadows;
    this.sun.castShadow = s.shadows;
    this.player.controller.walkToggle = s.walkToggle;
    this.audio.sfxOn = s.sfx;
    this.audio.musicOn = s.music;
    this.hud?.setSound(s.sfx);
    this.onResize();
  }

  private toggleSound(): boolean {
    const on = !this.settings.sfx;
    this.settings.sfx = on;
    this.settings.music = on;
    this.applySettings();
    this.economy.commit(true);
    return on;
  }

  selectCharacter(id: number): void {
    this.data.variant = id;
    this.player.setVariant(id);
    this.economy.commit(true);
  }

  resetPlayer(): void {
    this.player.respawn();
    this.cam.snapTo(this.player.position, this.base.spawnYaw - Math.PI);
  }

  private resetProgress(): void {
    const keep = { variant: this.data.variant, settings: { ...this.settings } };
    Object.assign(this.data, freshSave(), keep);
    this.economy.commit(true);
    this.syncTreadmills();
    this.resetPlayer();
    this.hud.toast('Progress reset', 1.5);
  }

  setPaused(p: boolean): void {
    if (p === this.paused) return;
    this.paused = p;
    if (p) this.pausedAt = this.clock;
    if (p) this.panels.close();
    this.input.setEnabled(!p);
    this.mobile.releaseAll();
    this.audio.setPaused(p);
    if (p) {
      this.input.releasePointer();
      this.pause.open();
      this.platform.gameplayStop();
      this.economy.flush();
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
    const raw = (c: string) => this.input.wasPressedRaw(c);
    if (raw('Backquote')) this.debug.toggle();
    if (!this.paused) {
      if (raw('KeyH')) this.hud.toggleGuide();
      if (raw('KeyM')) this.toggleSound();
      if (raw('KeyI')) { if (this.panels.current?.kind === 'inventory') this.panels.close(); else this.openPanel({ kind: 'inventory', assignTo: null }); }
      if (raw('KeyU')) { if (this.panels.current?.kind === 'shop') this.panels.close(); else this.openPanel({ kind: 'shop' }); }
      if (!this.panels.isOpen) {
        if (raw('KeyR')) this.resetPlayer();
        if (raw('KeyX')) { this.settings.walkToggle = !this.settings.walkToggle; this.applySettings(); this.hud.toast(this.settings.walkToggle ? 'Walk mode' : 'Run mode', 1); }
        if (raw('KeyT') && this.debug.visible) this.player.hit(10, this.player.position.x + 1, this.player.position.z);
        if (raw('KeyK') && this.debug.visible) { this.economy.data.coins += 10000; this.economy.commit(true); }
      }
    }
    const escRaw = this.panels.isOpen && raw('Escape');
    const input = this.input.poll();
    if (escRaw) { this.panels.close(); input.pausePressed = false; }
    if (input.pausePressed) {
      if (!this.paused) this.setPaused(true);
      else if (this.clock - this.pausedAt > 0.25) this.setPaused(false);
    }
    if (this.paused) {
      if (!this.skipRender) this.renderer.render(this.scene, this.cam.camera);
      return;
    }
    const inBase = this.base.inBase(this.player.position);
    // Menus opened in the wild freeze the world (the base is a safe zone, so it keeps running there).
    if (this.panels.isOpen && !inBase) {
      this.panels.update(dt);
      if (!this.skipRender) this.renderer.render(this.scene, this.cam.camera);
      return;
    }
    this.time += dt;

    if (input.lookDX || input.lookDY) this.cam.rotate(input.lookDX, input.lookDY, this.input.isTouch && !this.input.pointerLocked);
    if (input.zoomDelta) this.cam.zoom(input.zoomDelta);

    // Base stations take E when there is no egg action available.
    const pr = this.player.interaction.prompt();
    this.station = !this.player.interaction.carried && pr.kind === 'none' && this.player.physics.grounded ? this.base.nearestStation(this.player.position) : null;
    if (this.station && input.interactPressed && this.player.state.action === 'none') {
      input.interactPressed = false;
      this.useStation(this.station);
    }

    this.player.update(dt, input, this.cam);
    this.monsters.update(dt, this.view, this.time);
    this.economy.tick(dt);
    this.particles.update(dt);
    this.map.update(dt, this.time);
    this.base.update(dt, this.time, this.economy.coins, fmt);
    for (let i = 0; i < 8; i++) this.base.treadmills[i].update(dt, this.economy.treadmillIncome(i), this.time);
    const nearHatch = Math.hypot(this.player.position.x + 10, this.player.position.z - 45.4) < 14 && !this.panels.isOpen;
    this.base.hatchery.update(dt, this.time, this.data.hatchery, (e: HatchEgg) => this.economy.progress(e), nearHatch);
    this.panels.update(dt);
    this.cam.update(dt, this.player.position, this.player.isSprinting, this.player.physics.grounded);

    const p = this.player.position;
    this.sun.position.set(p.x + 14, p.y + 26, p.z + 10);
    this.sun.target.position.set(p.x, p.y, p.z);

    // Player footsteps: sneaking is much quieter.
    const speed = this.player.physics.horizontalSpeed;
    if (this.player.physics.grounded && speed > 0.8) {
      this.stepTimer -= dt;
      if (this.stepTimer <= 0) {
        this.stepTimer = 0.62 / Math.max(1, speed / 2.2);
        this.audio.play('step', this.player.sneaking ? 0.12 : 0.35);
      }
    }

    // Chase music + banner
    const chasing = this.monsters.chasing();
    this.audio.setChase(chasing.length > 0);
    this.audio.update(dt);
    if (!chasing.length) this.chaseInfo = null;
    else if (this.chaseInfo) this.chaseInfo.t += dt;

    // Tutorial
    this.tutorialTimer += dt;
    let objective = this.data.tutorialStep < TUTORIAL.length ? TUTORIAL[this.data.tutorialStep] : '';
    if (this.data.tutorialStep === 4 && this.tutorialTimer > 10) this.setTutorial(5);
    if (this.data.tutorialStep === 2 && !this.data.hatchery.length && this.data.monsters.length) objective = '';

    // Base direction arrow (when carrying an egg or far away)
    const carried = this.player.interaction.carried;
    const target = carried ? this.base.depositCenter : this.base.spawn;
    const dx = target.x - p.x, dz = target.z - p.z;
    const dist = Math.hypot(dx, dz);
    let arrow: number | null = null;
    if (!inBase && (carried || dist > 30)) {
      const f = this.cam.forward(this.v3);
      const fx = f.x, fz = f.z;
      const sx = dx * -fz + dz * fx; // right component
      const sy = dx * fx + dz * fz; // forward component
      arrow = Math.atan2(-sx, sy);
    }

    // Prompt
    let prompt: { text: string; key: string } | null = null;
    let mobileLabel = '';
    if (pr.kind === 'steal') { prompt = { key: 'E', text: `Steal ${pr.egg?.type.name}` }; mobileLabel = 'STEAL'; }
    else if (pr.kind === 'deposit') { prompt = { key: 'E', text: `Deposit ${pr.egg?.type.name}!` }; mobileLabel = 'STASH'; }
    else if (pr.kind === 'place') { prompt = { key: 'E', text: 'Put egg down  ·  Q drop' }; mobileLabel = 'PLACE'; }
    else if (this.station) { prompt = { key: 'E', text: this.stationVerb(this.station) }; mobileLabel = 'USE'; }

    const st = this.player.controller;
    this.hud.update(dt, {
      health: this.player.health, maxHealth: PlayerConfig.maxHealth,
      stamina: st.stamina, maxStamina: st.maxStamina,
      carrying: carried?.type ?? null,
      coins: fmt(this.economy.coins), income: fmt(this.economy.incomePerSecond),
      prompt: this.panels.isOpen ? null : prompt,
      chase: this.chaseInfo,
      baseArrow: arrow, baseDist: dist,
      objective,
      sneaking: this.player.sneaking,
      inBase,
    });
    this.mobile.update(this.panels.isOpen ? '' : mobileLabel, !!carried);

    if (!this.skipRender) this.renderer.render(this.scene, this.cam.camera);

    if (this.debug.visible) {
      const info = this.renderer.info;
      const near = this.monsters.guardians().reduce<WildMonster | null>((b, m) => (!b || m.pos.distanceTo(p) < b.pos.distanceTo(p) ? m : b), null);
      this.debug.update(dt, {
        FPS: Math.round(this.loop.fps),
        'Frame ms': this.loop.frameMs,
        Animation: this.player.state.displayAnim,
        Movement: this.player.state.move,
        Action: this.player.state.action,
        Speed: this.player.physics.horizontalSpeed,
        Collider: this.player.physics.height,
        Carrying: carried ? carried.type.name : 'no',
        'Draw calls': info.render.calls,
        Triangles: info.render.triangles,
        Position: `${p.x.toFixed(1)}, ${p.y.toFixed(2)}, ${p.z.toFixed(1)}`,
        Monsters: `${this.monsters.activeCount} active / ${this.monsters.nests.length}`,
        Nearest: near ? `${near.def.name} ${near.state} ${near.pos.distanceTo(p).toFixed(0)}m` : '-',
        Suspicion: near ? near.suspicion : 0,
        Coins: fmt(this.economy.coins),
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

  /** Test helper: teleport the player. */
  teleport(x: number, z: number, y?: number): void {
    const gy = y ?? Math.max(0, this.map.world.groundHeight(x, z, 0.3, 30));
    this.player.physics.teleport({ x, y: gy + 0.05, z });
    this.player.physics.vel.x = this.player.physics.vel.y = this.player.physics.vel.z = 0;
    this.player.syncModel();
  }

  /** Snapshot for automated tests / debugging. */
  debugState(): Record<string, unknown> {
    const p = this.player;
    return {
      pos: { ...p.physics.pos }, vel: { ...p.physics.vel }, grounded: p.physics.grounded, move: p.state.move, action: p.state.action,
      anim: p.state.displayAnim, carrying: p.interaction.carried?.type.name ?? null, carryingNest: p.interaction.carried?.nestId ?? 0,
      stamina: p.controller.stamina, health: p.health, defeated: p.defeated, sneaking: p.sneaking, collider: p.physics.height,
      inBase: this.base.inBase(p.position),
      eggs: this.monsters.eggs().map((e) => ({ id: e.id, type: e.type.id, nest: e.nestId, state: e.state, pos: e.group.position.toArray().map((v) => +v.toFixed(2)) })),
      nests: this.monsters.nests.map((n) => ({ id: n.site.id, zone: n.site.zone, species: n.species.name, rarity: n.species.rarity, state: n.guardian.state, egg: n.egg?.state ?? null, mpos: n.guardian.pos.toArray().map((v) => +v.toFixed(1)), center: n.site.center.toArray().map((v) => +v.toFixed(1)) })),
      coins: this.economy.coins, income: this.economy.incomePerSecond, monsters: this.data.monsters.map((m) => ({ uid: m.uid, id: m.monsterId })),
      hatchery: this.data.hatchery.map((h) => ({ uid: h.uid, egg: h.eggId, slot: h.slot, p: +this.economy.progress(h).toFixed(2) })),
      treadmills: this.data.treadmills.map((t) => ({ ...t })), upgrades: { ...this.data.upgrades }, tutorial: this.data.tutorialStep,
      panel: this.panels.current?.kind ?? null, station: this.station?.id ?? null,
      stats: { ...this.stats }, fps: this.loop.fps, calls: this.renderer.info.render.calls, tris: this.renderer.info.render.triangles,
      camYaw: this.cam.yaw, facing: p.facing, paused: this.paused, discovered: this.data.discoveredEggs.length, activeMonsters: this.monsters.activeCount,
      chasing: this.monsters.chasing().map((m) => m.nestId),
    };
  }

  /** Test-only access to internals (used by the browser test suite). */
  get internals(): { panels: Panels; eggType: typeof getEggType; rank: typeof rarityRank } {
    return { panels: this.panels, eggType: getEggType, rank: rarityRank };
  }

  dispose(): void {
    this.loop.dispose();
    this.input.dispose();
    window.removeEventListener('resize', this.onResize);
    this.monsters.dispose();
    disposeEggGeometries();
    disposeEggMaterials();
    this.player.dispose();
    this.particles.dispose();
    this.map.dispose();
    this.assets.dispose();
    this.thumbRT?.dispose();
    this.renderer.dispose();
    this.ui.innerHTML = '';
  }
}
