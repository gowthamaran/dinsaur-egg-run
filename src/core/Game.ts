import { staminaLevel, maxStaminaForLevel, STAMINA_TRAIN, STAMINA_BONUS as PHASE4_STAMINA_BONUS_FN } from '../config/Phase4Config';
const PHASE4_STAMINA_BONUS = (xp: number): number => PHASE4_STAMINA_BONUS_FN(xp);
import * as THREE from 'three';
import { GameConfig } from '../config/GameConfig';
import { EventBus } from './EventBus';
import { InputManager } from './InputManager';
import { GameLoop } from './GameLoop';
import { AssetManager } from './AssetManager';
import { AudioManager } from './AudioManager';
import { WorldMap } from '../world/WorldMap';
import { DayNight } from '../world/DayNight';
import { ParticleManager } from '../effects/ParticleManager';
import { Player, type Mount } from '../player/Player';
import { PlayerModel } from '../player/PlayerModel';
import { getVariant, CHARACTER_VARIANTS } from '../player/CharacterVariants';
import { SKINS, skinVariant } from '../player/Skins';
import { ThirdPersonCamera } from '../camera/ThirdPersonCamera';
import { DinosaurEgg, disposeEggMaterials } from '../entities/DinosaurEgg';
import { EGG_HEIGHT, getEggGeometry, getEggType, RARITY_COLORS, disposeEggGeometries } from '../entities/EggTypes';
import { MonsterManager } from '../monsters/MonsterManager';
import type { MonsterHooks, PlayerView, WildMonster } from '../monsters/WildMonster';
import { MonsterAnimator } from '../monsters/MonsterAnimator';
import { buildOwnedMonster } from '../monsters/OwnedModel';
import { getMonster } from '../monsters/MonsterRegistry';
import { rarityRank, RARITY } from '../config/RarityConfig';
import {
  TREADMILLS, ENCLOSURE_COSTS, INCUBATOR_COSTS, TERRITORIES, MOUNT_SPEED, POWERUPS, BOSSES, DAYNIGHT, WHEEL_ENABLED,
  mutationDef, xpForLevel, type MutationId, type PowerUpId,
} from '../config/Phase3Config';
import { PlayerBase, type Station } from '../base/PlayerBase';
import { Economy, fmtCash, fmtNum } from '../economy/Economy';
import { SaveManager, freshSave, type SaveData, type OwnedMonster } from '../economy/SaveManager';
import { Progression, TUTORIAL } from '../progression/Progression';
import { PowerUps, PickupField } from '../progression/PowerUps';
import { HUD, type MenuAction, type PowerChip } from '../ui/HUD';
import { Radar, type RadarBlip } from '../ui/Radar';
import { MobileControls } from '../ui/MobileControls';
import { PauseMenu, type Settings } from '../ui/PauseMenu';
import { Panels, type View } from '../ui/Panels';
import { DebugPanel } from '../ui/DebugPanel';
import type { PlatformAdapter } from '../platform/PlatformAdapter';

interface Gate { id: number; pos: THREE.Vector3 }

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
  readonly progression: Progression;
  readonly powerups = new PowerUps();
  readonly pickups: PickupField;
  readonly dayNight: DayNight;
  private saves: SaveManager;
  private data: SaveData;
  private loop: GameLoop;
  private hud: HUD;
  private radar: Radar;
  private mobile: MobileControls;
  private pause: PauseMenu;
  private panels: Panels;
  private debug: DebugPanel;
  private sun!: THREE.DirectionalLight;
  private hemi!: THREE.HemisphereLight;
  private ambient!: THREE.AmbientLight;
  private skyMat!: THREE.ShaderMaterial;
  private paused = false;
  private time = 0;
  private settings: Settings;
  private eggThumbs = new Map<number, string>();
  private monThumbs = new Map<string, string>();
  private charThumbs = new Map<string, string>();
  private isMobile: boolean;
  private wasLocked = false;
  private pausedAt = 0;
  private clock = 0;
  private skipRender = false;
  private view: PlayerView;
  private station: Station | null = null;
  private gate: Gate | null = null;
  private chaseInfo: { name: string; rarity: string; speed: number; t: number } | null = null;
  private stepTimer = 0;
  private fullToastAt = -99;
  private lockToastAt = -99;
  private v3 = new THREE.Vector3();
  private lastSafe = new THREE.Vector3();
  private trainIndex = -1;
  private trainAcc = 0;
  private trainPop = 0;
  private mountRig: { uid: string; dispose(): void } | null = null;
  private slowZones: Array<{ x: number; z: number; r: number; t: number }> = [];
  private dustT = 0;
  private progT = 0;
  private gates: Gate[] = [];
  /** Exposed for automated browser tests. */
  readonly stats = { stolen: 0, dropped: 0, placed: 0, deposited: 0, landed: 0, defeats: 0, shields: 0, chases: 0, escapes: 0, hatched: 0, attacks: 0, warns: 0, pickups: 0, levelUps: 0, pushbacks: 0 };

  constructor(private canvas: HTMLCanvasElement, private ui: HTMLElement, private platform: PlatformAdapter) {
    this.isMobile = matchMedia('(pointer: coarse)').matches;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: !this.isMobile, powerPreference: 'high-performance' });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.renderer.shadowMap.enabled = GameConfig.render.shadowsEnabled;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;

    // ---- persistence (v3, migrates v2/v1 exactly once)
    this.saves = new SaveManager(platform);
    this.data = this.saves.load();
    this.settings = this.data.settings;
    this.economy = new Economy(this.data);
    this.economy.onSave = (d) => this.saves.save(d);
    this.progression = new Progression(this.data, this.economy);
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
    this.dayNight = new DayNight(this.scene, this.hemi, this.ambient, this.sun, this.skyMat, this.base.lanterns);
    this.pickups = new PickupField((x, z) => Math.max(0, this.map.world.groundHeight(x, z, 0.3, 30)));
    this.scene.add(this.pickups.group);
    this.gates = this.map.gates.map((g) => ({ id: g.id, pos: g.pos }));

    const hooks: MonsterHooks = {
      onAlert: (m) => { this.audio.play('alert', this.falloff(m, 40)); this.bus.emit('monster:alert', { nestId: m.nestId, name: m.def.name }); },
      onChaseStart: (m) => {
        this.stats.chases++;
        this.chaseInfo = { name: m.def.name, rarity: m.def.rarity, speed: m.chaseSpeed, t: 0 };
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
      onAttackWarn: (m) => { this.stats.warns++; this.audio.play('warn', Math.max(0.3, this.falloff(m, 25))); },
      onHazard: (x, z, r, seconds) => { this.slowZones.push({ x, z, r, t: seconds }); this.particles.burst(new THREE.Vector3(x, 0.4, z), 16, [0xbfe8ff, 0xffffff], 2, 0.8, 0.08); },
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
    this.monsters.applyBossTimers(this.data.bosses);
    this.monsters.territoryUnlocked = (i) => !!this.data.territories[i];

    this.player = new Player(
      this.scene, this.map.world, this.bus, this.particles,
      () => this.monsters.eggs(),
      (p) => this.base.inDeposit(p),
      0,
      { pos: this.base.spawn, yaw: this.base.spawnYaw },
    );
    this.player.setVariantDef(skinVariant(this.data.skin, this.data.classicVariant));
    this.player.hazards = this.map.hazards;
    this.player.interaction.onDeposit = (egg) => this.onDeposit(egg);
    this.player.onShield = () => this.powerups.consumeShield();
    this.lastSafe.copy(this.base.spawn);

    const pl = this.player;
    const base = this.base;
    const pw = this.powerups;
    this.view = {
      pos: pl.position,
      get sneaking() { return pl.sneaking; },
      get inBase() { return base.inBase(pl.position); },
      get carryingNest() { return pl.interaction.carried?.nestId ?? 0; },
      get defeated() { return pl.defeated; },
      get stealth() { return pw.stealth; },
      kill: (x, z, cause) => pl.kill(x, z, cause),
    };

    this.cam = new ThirdPersonCamera(1, this.map.world);
    this.cam.snapTo(this.player.position, this.base.spawnYaw - Math.PI);

    // ---- UI
    this.hud = new HUD(ui, (id) => this.eggThumb(id));
    this.hud.onPause = () => this.setPaused(true);
    this.hud.onMenu = (a) => this.menu(a);
    this.hud.onSound = () => this.toggleSound();
    this.hud.onStopTraining = () => this.stopTraining();
    this.hud.setSound(this.settings.sfx);
    this.radar = new Radar(this.hud.radarSlot);
    this.mobile = new MobileControls(ui, this.input);
    this.mobile.onAux = () => { if (this.player.training) this.stopTraining(); else if (this.player.mount) this.dismount(); };
    this.pause = new PauseMenu(ui, this.settings, (id) => this.charThumb(getVariant(id), `c${id}`), (id) => this.eggThumb(id), () => new Set(this.data.discoveredEggs), () => this.data.classicVariant);
    this.pause.monsterThumb = (id) => this.monsterThumb({ monsterId: id, mutation: 'normal', stage: 0 });
    this.pause.discoveredMonsters = () => new Set(this.data.discoveredMonsters);
    this.pause.onResume = () => this.setPaused(false);
    this.pause.onReset = () => this.resetPlayer();
    this.pause.onSelectCharacter = (id) => this.selectCharacter(id);
    this.pause.onSettings = (s) => { Object.assign(this.settings, s); this.applySettings(); this.economy.commit(true); };
    this.pause.onResetProgress = () => this.resetProgress();
    this.panels = new Panels(ui, this.economy, this.progression, (m) => this.monsterThumb(m), (id) => this.eggThumb(id), (id) => this.charThumb(SKINS[id].variant, `s${id}`));
    this.panels.onOpen = () => { this.stopTraining(); this.input.setEnabled(false); this.input.releasePointer(); this.mobile.releaseAll(); };
    this.panels.onClose = () => { if (!this.paused) this.input.setEnabled(true); };
    this.panels.onSfx = (s) => this.audio.play(s);
    this.panels.onToast = (h) => this.hud.toast(h, 1.8);
    this.panels.onHatch = (uid) => this.tryHatch(uid, true);
    this.panels.onRide = (uid) => (uid ? this.ride(uid) : this.dismount());
    this.panels.onPower = (id) => this.activatePower(id);
    this.panels.onSkin = () => this.player.setVariantDef(skinVariant(this.data.skin, this.data.classicVariant));
    this.panels.onEvent = () => { this.progression.event(); this.checkTutorialEvents(); };
    this.panels.onEvolved = (m) => {
      this.audio.play('evolve');
      this.particles.burst(new THREE.Vector3(-19.6, 1.2, 52.5), 40, [0xd8b0ff, 0xffffff, 0xf2c230], 3.5, 1, 0.09);
      this.panels.open({ kind: 'reveal', monster: m, isNew: false, title: 'EVOLUTION COMPLETE!' });
    };
    this.economy.onChange = () => this.syncBase();
    this.economy.onCashPop = (i, amt) => this.cashPop(i, amt);
    this.economy.onEggReady = (e) => {
      const def = getMonster(e.monsterId);
      this.hud.toast(`Egg ready to hatch!<small>${def.rarity} egg at the Hatchery — press E there</small>`, 2.2);
      this.audio.play('crack');
    };
    this.progression.onAchievement = (a) => { this.audio.play('levelUp'); this.hud.toast(`Achievement: ${a.name}!<small>${a.desc}</small>`, 2.6, 'rar-Legendary'); };
    this.progression.onQuestDone = (q) => this.hud.toast(`Quest complete!<small>${q.text} — claim it in Menu → Quests</small>`, 2.4);
    this.progression.onTutorialStep = (s) => { if (s < TUTORIAL.length) this.audio.play('unlock'); else this.hud.toast('Tutorial complete!<small>Quests are now available in the menu</small>', 2.6); };
    this.powerups.onChange = () => undefined;
    this.debug = new DebugPanel(ui);
    if (GameConfig.debug.startVisible || location.hash.includes('debug')) this.debug.toggle(true);

    this.applySettings();
    this.syncBase();
    this.wireEvents();
    window.addEventListener('resize', this.onResize);
    window.visualViewport?.addEventListener('resize', this.onResize);
    window.addEventListener('pagehide', () => { this.economy.flush(); this.saves.save(this.data); });
    document.addEventListener('visibilitychange', () => { if (document.hidden) { this.stopTraining(); this.economy.flush(); } });
    this.onResize();
    this.loop = new GameLoop((dt, t) => this.tick(dt, t));
    if (this.data.migrationNote) {
      setTimeout(() => this.hud.toast(`Welcome back!<small>${this.data.migrationNote}</small>`, 5), 700);
      this.data.migrationNote = '';
      this.economy.commit(true);
    } else if (this.data.tutorialStep === 0) setTimeout(() => this.hud.toast('Welcome, dinosaur egg robber!<small>Train your speed, steal eggs and build a dinosaur park.</small>', 3.5), 600);
  }

  start(): void {
    this.loop.start();
    this.platform.gameplayStart();
  }

  // ------------------------------------------------------------ setup
  private setupSkyAndLights(): void {
    const skyGeo = new THREE.SphereGeometry(260, 24, 12);
    this.skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false,
      uniforms: { top: { value: new THREE.Color(0x4a9ae8) }, horizon: { value: new THREE.Color(0xcdeeff) }, bottom: { value: new THREE.Color(0x9ad0f0) } },
      vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: 'uniform vec3 top; uniform vec3 horizon; uniform vec3 bottom; varying vec3 vP; void main(){ float h = vP.y; vec3 c = h > 0.0 ? mix(horizon, top, pow(h, 0.6)) : mix(horizon, bottom, min(1.0, -h * 3.0)); gl_FragColor = vec4(c, 1.0); }',
    });
    const sky = new THREE.Mesh(skyGeo, this.skyMat);
    sky.frustumCulled = false;
    sky.renderOrder = -1;
    this.scene.add(sky);
    this.scene.fog = new THREE.Fog(0xcdeeff, 55, this.isMobile ? 120 : 170);
    this.hemi = new THREE.HemisphereLight(0xdff2ff, 0x6a8a4a, 1.35);
    this.ambient = new THREE.AmbientLight(0xffffff, 0.35);
    this.scene.add(this.hemi, this.ambient);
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
      this.progression.advance(1);
    });
    this.bus.on('egg:dropped', () => { this.stats.dropped++; });
    this.bus.on('egg:placed', () => { this.stats.placed++; });
    this.bus.on('player:landed', () => { this.stats.landed++; });
    this.bus.on('player:shield', () => {
      this.stats.shields++;
      this.audio.play('shield');
      this.hud.flash('shield');
      this.hud.toast('Shield absorbed the hit!', 1.6);
    });
    this.bus.on('player:defeated', ({ cause }) => {
      this.stats.defeats++;
      this.data.stats.defeats++;
      this.audio.play('defeat');
      this.hud.flash('dmg');
      this.cam.addShake(0.35);
      if (this.player.mount) this.dismount(true);
      this.hud.toast(`${cause === 'lava' ? 'Too hot!' : 'Caught!'}<small>Back to base — only the carried egg returned to its nest. Cash, speed and dinosaurs are safe.</small>`, 2.6);
    });
    this.bus.on('player:reset', () => { this.cam.snapTo(this.player.position, this.base.spawnYaw - Math.PI); this.lastSafe.copy(this.base.spawn); });
    this.bus.on('egg:deposited', ({ type }) => {
      this.stats.deposited++;
      this.platform.celebrate();
      this.audio.play('deposit');
      this.hud.toast(`ROBBERY COMPLETE!<small>${type.name} (<span style="color:${RARITY_COLORS[type.rarity]}">${type.rarity}</span>) sent to the Hatchery</small>`, 2.6, `rar-${type.rarity}`);
    });

    document.addEventListener('pointerlockchange', () => {
      const locked = document.pointerLockElement === this.canvas;
      if (this.wasLocked && !locked && !this.paused && !this.panels.isOpen) this.setPaused(true);
      this.wasLocked = locked;
    });
    window.addEventListener('blur', () => { this.input.releaseAll(); this.stopTraining(); });
  }

  private falloff(m: WildMonster, range: number): number {
    const d = m.pos.distanceTo(this.player.position);
    return Math.max(0, 1 - d / range);
  }

  // ------------------------------------------------------------ economy hooks
  private onDeposit(egg: DinosaurEgg): void {
    const nest = this.monsters.nestOfEgg(egg);
    const r = this.economy.addEgg(egg.type.id, nest?.site.boss ? 'boss' : 'nest');
    if ('ok' in r && !r.ok) this.hud.toast(r.reason, 2);
    this.data.stats.deposited++;
    if (egg.type.rarity === 'Common') this.data.stats.depositedCommon++;
    this.particles.burst(this.base.depositCenter.clone().setY(0.9), 28, [0x8af06a, 0xfff2a0, 0xffffff], 3, 0.9, 0.08);
    egg.group.removeFromParent();
    egg.dispose();
    this.progression.advance(2);
    this.progression.event();
    this.economy.commit(true);
  }

  private tryHatch(eggUid: string, fromPanel: boolean): void {
    if (this.base.hatchery.isBusy(eggUid)) return;
    const egg = this.data.hatchery.find((h) => h.uid === eggUid);
    const r = this.economy.hatch(eggUid);
    if ('ok' in r) {
      if (!r.ok && (fromPanel || this.time - this.fullToastAt > 4)) { this.fullToastAt = this.time; this.hud.toast(r.reason, 2.2); this.audio.play('deny'); }
      return;
    }
    const def = getMonster(r.monsterId);
    const isNew = this.data.monsters.filter((m) => m.monsterId === def.id).length === 1;
    this.stats.hatched++;
    if (egg) this.base.hatchery.playHatch(egg.uid, def.id, r.mutation);
    this.audio.play('hatch');
    this.bus.emit('monster:hatched', { uid: r.uid, monsterId: def.id });
    // Auto-place into a free enclosure so it starts earning right away.
    const free = this.economy.firstFreeEnclosure();
    if (free >= 0) this.economy.assign(free, r.uid);
    this.panels.open({ kind: 'reveal', monster: r, isNew });
    this.progression.event();
    this.checkTutorialEvents();
  }

  private syncBase(): void {
    const d = this.data;
    this.base.treadmills.forEach((t, i) => t.setState(d.treadmills[i], i === 0 || d.treadmills[i - 1], fmtCash));
    this.base.hatchery.setUnlocked(d.incubators, INCUBATOR_COSTS, fmtCash);
    this.base.park.sync(d.enclosures, (u) => this.economy.monster(u), (i) => this.economy.enclosureIncome(i) || (d.enclosures[i].uid ? this.economy.incomeOf(this.economy.monster(d.enclosures[i].uid!)!) : 0), (i) => fmtCash(ENCLOSURE_COSTS[i]), this.economy.riddenUid, fmtCash);
    this.map.setTerritoryState(d.territories, fmtCash);
  }

  private cashPop(i: number, amount: number): void {
    const plot = this.base.park.plots[i];
    if (!plot) return;
    const p = this.v3.set(plot.center.x, 1.6, plot.center.z);
    const d = p.distanceTo(this.player.position);
    if (d > 26) return;
    if (!this.settings.reduceFx) this.particles.burst(p, 3, [0x5ae07a, 0xc8ffb0], 1.2, 0.6, 0.07);
    this.audio.play('coin', Math.max(0.1, 1 - d / 26) * 0.4);
    this.screenText(p, `+${fmtCash(amount)}`, '#8aff9a');
  }

  private screenText(p: THREE.Vector3, text: string, color: string): void {
    const q = p.clone().project(this.cam.camera);
    if (q.z > 1 || Math.abs(q.x) > 1 || Math.abs(q.y) > 1) return;
    this.hud.floatText((q.x * 0.5 + 0.5) * window.innerWidth, (-q.y * 0.5 + 0.5) * window.innerHeight, text, color);
  }

  // ------------------------------------------------------------ power-ups
  private activatePower(id: PowerUpId): void {
    if (id === 'stamina') this.player.controller.stamina = this.player.controller.maxStamina;
    else this.powerups.activate(id);
    this.audio.play('powerup');
    this.hud.toast(`${POWERUPS[id].name}!${POWERUPS[id].duration ? `<small>${id === 'shield' ? 'Absorbs one hit · ' : ''}${POWERUPS[id].duration}s</small>` : ''}`, 1.6);
  }

  // ------------------------------------------------------------ training
  private startTraining(i: number): void {
    const t = this.base.treadmills[i];
    if (!t?.unlocked || this.player.training) return;
    if (this.player.mount) { this.hud.toast('Dismount before training', 1.6); this.audio.play('deny'); return; }
    if (this.player.interaction.carried) { this.hud.toast('Deposit your egg first', 1.6); return; }
    this.trainIndex = i;
    this.trainAcc = 0;
    this.trainPop = 0;
    this.player.training = { deck: t.deck.clone(), speed: this.economy.runSpeed };
    this.audio.play('click');
  }

  stopTraining(): void {
    if (this.trainIndex < 0) return;
    const t = this.base.treadmills[this.trainIndex];
    if (t) t.beltSpeed = 0;
    this.trainIndex = -1;
    if (this.player.training) {
      this.player.training = null;
      const e = this.base.treadmills[0] ? t.entry : this.base.spawn;
      this.player.physics.teleport({ x: e.x, y: 0.05, z: e.z });
      this.player.syncModel();
    }
    this.economy.commit();
  }

  private updateTraining(dt: number): void {
    const i = this.trainIndex;
    if (i < 0 || !this.player.training) return;
    const t = this.base.treadmills[i];
    const sp = this.economy.runSpeed;
    this.player.training.speed = sp;
    t.beltSpeed = sp;
    const xp = TREADMILLS[i].rate * dt;
    const gained = this.economy.addSpeedXP(xp);
    this.data.trainSeconds += dt;
    const sl0 = staminaLevel(this.data.staminaXP);
    this.data.staminaXP += TREADMILLS[i].rate * dt * STAMINA_TRAIN.xpPerRate;
    if (staminaLevel(this.data.staminaXP) > sl0) this.hud.toast(`STAMINA LEVEL ${staminaLevel(this.data.staminaXP)}!<small>Max stamina ${maxStaminaForLevel(staminaLevel(this.data.staminaXP))}</small>`, 1.6, 'rar-Uncommon');
    this.trainAcc += xp;
    this.trainPop += dt;
    if (this.trainPop >= 1) {
      this.trainPop -= 1;
      this.screenText(this.v3.copy(t.deck).setY(2.2), `+${fmtNum(this.trainAcc)} SPEED XP`, '#5ae8ff');
      this.audio.play('xp', 0.5);
      this.trainAcc = 0;
    }
    if (gained > 0) this.onLevelUp();
  }

  private onLevelUp(): void {
    this.stats.levelUps++;
    this.audio.play('levelUp');
    const lv = this.economy.speedLevel;
    this.hud.toast(`SPEED LEVEL ${lv}!<small>Run speed ${this.economy.runSpeed.toFixed(2)} m/s</small>`, 1.8, 'rar-Rare');
    this.particles.burst(this.player.position.clone().setY(this.player.position.y + 1.4), 22, [0x5ae8ff, 0xffffff, 0xb88aff], 2.6, 0.8, 0.08);
    this.progression.event();
  }

  // ------------------------------------------------------------ riding
  ride(uid: string): void {
    const m = this.economy.monster(uid);
    if (!m) return;
    const deny = (msg: string) => { this.audio.play('deny'); this.hud.toast(msg, 1.8); };
    if (!this.economy.isRideable(m)) return deny('This dinosaur can’t be ridden');
    if (this.player.interaction.carried) return deny('You can’t ride while carrying an egg');
    if (this.monsters.chasing().length) return deny('You can’t mount during a chase');
    if (this.player.training) return deny('Stop training first');
    if (!this.base.inBase(this.player.position)) return deny('Mount your dinosaur at the base');
    if (this.player.mount) this.dismount();
    const def = getMonster(m.monsterId);
    const rig = buildOwnedMonster(def, m.mutation, m.stage, false);
    const k = Math.min(1.6, Math.max(0.35, 1.9 / rig.height));
    rig.root.scale.multiplyScalar(k);
    rig.scale *= k; rig.height *= k; rig.length *= k; rig.radius *= k;
    const anim = new MonsterAnimator(rig);
    this.scene.add(rig.root);
    const speed = MOUNT_SPEED[def.rarity];
    const mount: Mount = {
      uid, root: rig.root, seat: rig.height * 0.62, radius: Math.max(0.45, Math.min(0.85, rig.radius)), speed,
      animate: (dt, sp, sprinting, t) => anim.update(dt, { anim: sp > 0.3 ? 'move' : 'idle', speed: sp, sprintSpeed: sprinting ? sp : speed * 1.25, t, turn: 0 }),
    };
    this.player.mount = mount;
    this.mountRig = { uid, dispose: () => { rig.root.removeFromParent(); rig.dispose(); } };
    this.economy.riddenUid = uid;
    this.data.stats.rides++;
    this.syncBase();
    this.panels.close();
    this.audio.play('roar', 0.5);
    this.hud.toast(`Riding ${def.name}!<small>${speed} m/s · income from this dinosaur pauses while riding · F / blue button to dismount</small>`, 2.4);
    this.progression.event();
  }

  dismount(silent = false): void {
    if (!this.player.mount) return;
    this.player.mount = null;
    this.mountRig?.dispose();
    this.mountRig = null;
    this.economy.riddenUid = null;
    this.player.physics.radius = 0.34;
    this.syncBase();
    if (!silent) this.hud.toast('Your dinosaur went back to its enclosure', 1.6);
  }

  // ------------------------------------------------------------ menus / stations
  private openPanel(v: View): void {
    if (this.paused) return;
    this.panels.open(v);
  }

  private menu(a: MenuAction): void {
    switch (a) {
      case 'dinos': this.openPanel({ kind: 'dinos', assignTo: null }); break;
      case 'shop': this.openPanel({ kind: 'shop', tab: 'train' }); this.progression.advance(7); break;
      case 'hatchery': this.openPanel({ kind: 'hatchery' }); break;
      case 'quests': this.openPanel({ kind: 'quests' }); break;
      case 'wheel': if (WHEEL_ENABLED) this.openPanel({ kind: 'wheel' }); break;
      case 'records': this.openPanel({ kind: 'records' }); break;
      case 'skins': this.openPanel({ kind: 'skins' }); break;
      case 'map': this.radar.setVisible(!this.radar.visible); break;
      case 'sound': this.toggleSound(); break;
      case 'help': this.hud.toggleGuide(); break;
    }
  }

  private useStation(s: Station): void {
    const id = s.id;
    if (id === 'hatchery') {
      const ready = this.data.hatchery.find((h) => this.economy.eggState(h) === 'READY_TO_HATCH');
      if (ready) this.tryHatch(ready.uid, true); else this.openPanel({ kind: 'hatchery' });
    } else if (id === 'market') this.openPanel({ kind: 'market' });
    else if (id === 'shop') { this.openPanel({ kind: 'shop', tab: 'train' }); this.progression.advance(7); }
    else if (id === 'evolution') this.openPanel({ kind: 'evolution' });
    else if (id === 'wheel') { if (WHEEL_ENABLED) this.openPanel({ kind: 'wheel' }); }
    else if (id === 'wardrobe') this.openPanel({ kind: 'skins' });
    else if (id === 'records') this.openPanel({ kind: 'records' });
    else if (id.startsWith('treadmill')) {
      const i = Number(id.slice(9));
      if (this.data.treadmills[i]) this.startTraining(i);
      else this.openPanel({ kind: 'shop', tab: 'train' });
    } else if (id.startsWith('pen')) this.openPanel({ kind: 'pen', index: Number(id.slice(3)) });
  }

  private stationPrompt(s: Station): { text: string; icon: string } {
    const id = s.id;
    if (id.startsWith('treadmill')) {
      const i = Number(id.slice(9));
      const t = TREADMILLS[i];
      return this.data.treadmills[i] ? { text: `Train on ${t.name} (+${t.rate} XP/s)`, icon: 'train' } : { text: `${t.name} treadmill · ${fmtCash(t.cost)}`, icon: 'lock' };
    }
    if (id.startsWith('pen')) {
      const i = Number(id.slice(3));
      const e = this.data.enclosures[i];
      return { text: !e.unlocked ? `Unlock Enclosure ${i + 1} · ${fmtCash(ENCLOSURE_COSTS[i])}` : e.uid ? `Manage Enclosure ${i + 1}` : `Place a dinosaur in Enclosure ${i + 1}`, icon: e.unlocked ? 'park' : 'lock' };
    }
    if (id === 'hatchery') {
      const ready = this.data.hatchery.some((h) => this.economy.eggState(h) === 'READY_TO_HATCH');
      return { text: ready ? 'Hatch your egg!' : 'Open Hatchery', icon: 'hatch' };
    }
    const map: Record<string, [string, string]> = {
      market: ['Sell dinosaurs', 'sell'], shop: ['Open Shop', 'cart'], evolution: ['Evolution Lab', 'evolve'],
      wheel: [this.data.wheel.available >= 1 ? 'Spin the Lucky Wheel!' : 'Lucky Wheel', 'wheel'], wardrobe: ['Change skin', 'shirt'], records: ['Speed records', 'trophy'],
    };
    const [text, ic] = map[id] ?? [`Open ${s.label}`, 'hand'];
    return { text, icon: ic };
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

  private monsterThumb(m: { monsterId: number; mutation: string; stage: number }): string {
    const key = `${m.monsterId}|${m.mutation}|${m.stage}`;
    const hit = this.monThumbs.get(key);
    if (hit) return hit;
    const rig = buildOwnedMonster(getMonster(m.monsterId), m.mutation as MutationId, m.stage, true);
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
    this.monThumbs.set(key, url);
    return url;
  }

  private charThumb(v: ReturnType<typeof getVariant>, key: string): Promise<string> {
    const hit = this.charThumbs.get(key);
    if (hit) return Promise.resolve(hit);
    return new Promise((resolve) => {
      setTimeout(() => {
        const m = new PlayerModel(v);
        m.bones.upperArmL.rotation.z = 0.15; m.bones.upperArmR.rotation.z = -0.15;
        m.bones.head.rotation.y = 0.15;
        m.root.rotation.y = 0.45;
        const url = this.renderThumb(m.root, 128, new THREE.Vector3(0, 1.25, 4.4), new THREE.Vector3(0, 1.02, 0), 1);
        m.dispose();
        this.charThumbs.set(key, url);
        resolve(url);
      }, 16 * (this.charThumbs.size % 8));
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
    this.mobile?.setScale(s.buttonScale);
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
    this.data.classicVariant = Math.max(0, Math.min(CHARACTER_VARIANTS.length - 1, id));
    this.player.setVariantDef(skinVariant(this.data.skin, this.data.classicVariant));
    this.economy.commit(true);
  }

  resetPlayer(): void {
    this.stopTraining();
    this.dismount(true);
    this.player.respawn();
    this.cam.snapTo(this.player.position, this.base.spawnYaw - Math.PI);
  }

  private resetProgress(): void {
    const keep = { settings: { ...this.settings } };
    this.dismount(true);
    Object.assign(this.data, freshSave(), keep);
    this.monsters.applyBossTimers(this.data.bosses);
    this.economy.commit(true);
    this.syncBase();
    this.player.setVariantDef(skinVariant(this.data.skin, this.data.classicVariant));
    this.resetPlayer();
    this.hud.toast('Progress reset', 1.5);
  }

  setPaused(p: boolean): void {
    if (p === this.paused) return;
    this.paused = p;
    if (p) { this.pausedAt = this.clock; this.panels.close(); this.stopTraining(); this.hud.toggleMenu(false); }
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
    this.radar?.resize();
  };

  private checkTutorialEvents(): void {
    this.progression.checkTutorial();
    if (this.data.tutorialStep === 8 && this.data.stats.spins > 0) this.progression.advance(8);
  }

  // ------------------------------------------------------------ frame
  private tick(dt: number, _t: number): void {
    this.clock += dt;
    const raw = (c: string) => this.input.wasPressedRaw(c);
    if (raw('Backquote')) this.debug.toggle();
    if (!this.paused) {
      if (raw('KeyH')) this.hud.toggleGuide();
      if (raw('KeyM')) this.toggleSound();
      if (raw('Tab')) this.hud.toggleMenu();
      if (raw('KeyI')) { if (this.panels.current?.kind === 'dinos') this.panels.close(); else this.openPanel({ kind: 'dinos', assignTo: null }); }
      if (raw('KeyU')) { if (this.panels.current?.kind === 'shop') this.panels.close(); else this.menu('shop'); }
      if (!this.panels.isOpen) {
        if (raw('KeyR')) this.resetPlayer();
        if (raw('KeyF') && this.player.mount) this.dismount();
        if (raw('KeyX')) { this.settings.walkToggle = !this.settings.walkToggle; this.applySettings(); this.hud.toast(this.settings.walkToggle ? 'Walk mode' : 'Run mode', 1); }
        if (raw('KeyT') && this.debug.visible) this.player.kill(this.player.position.x + 1, this.player.position.z, 'debug');
        if (raw('KeyK') && this.debug.visible) { this.economy.addCash(10000); this.economy.commit(true); }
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

    // ---- training exit conditions (exit input, jump, drop, any non-forward movement)
    if (this.player.training) {
      const mv = Math.hypot(input.moveX, input.moveY);
      if (input.interactPressed || input.jumpPressed || input.dropPressed || (mv > 0.5 && input.moveY < 0.3)) {
        input.interactPressed = input.jumpPressed = false;
        this.stopTraining();
      }
    }

    // ---- contextual action: egg actions first, then gates, then base stations
    const pr = this.player.interaction.prompt();
    const free = !this.player.interaction.carried && pr.kind === 'none' && this.player.physics.grounded && !this.player.training && this.player.alive;
    this.station = free ? this.base.nearestStation(this.player.position, this.station?.id ?? null) : null;
    if (this.station?.id.startsWith('treadmill') && this.player.mount) this.station = null;
    this.gate = null;
    if (free && !inBase) {
      for (const g of this.gates) if (!this.data.territories[g.id] && Math.hypot(g.pos.x - this.player.position.x, g.pos.z - this.player.position.z) < 4) { this.gate = g; break; }
    }
    if (input.interactPressed && this.player.state.action === 'none') {
      if (this.station) { input.interactPressed = false; this.useStation(this.station); }
      else if (this.gate) { input.interactPressed = false; this.openPanel({ kind: 'territory', id: this.gate.id }); }
    }

    // ---- player speed model (trained speed × power-ups, slowed by frost hazards)
    const c = this.player.controller;
    c.baseRun = this.economy.runSpeed;
    c.bonusStamina = PHASE4_STAMINA_BONUS(this.data.staminaXP);
    let pm = this.powerups.speedMul;
    for (const z of this.slowZones) if (Math.hypot(z.x - this.player.position.x, z.z - this.player.position.z) < z.r) pm *= 0.55;
    c.powerMul = pm;
    c.sprintBoost = this.powerups.sprintMul;
    this.economy.cashBoost = this.powerups.cashMul;
    this.slowZones = this.slowZones.filter((z) => (z.t -= dt) > 0);

    this.player.update(dt, input, this.cam);
    this.updateTraining(dt);
    this.enforceTerritory();
    this.monsters.night = this.dayNight.night;
    this.monsters.update(dt, this.view, this.time);
    this.economy.tick(dt);
    this.powerups.update(dt);
    const got = this.pickups.update(dt, this.time, this.player.position, this.player.alive && !this.player.training);
    if (got) { this.stats.pickups++; this.data.stats.powerups++; this.activatePower(got); }
    this.particles.update(dt);
    this.map.update(dt, this.time);
    this.dayNight.update(dt, this.time);
    this.base.update(dt, this.time, this.dayNight.night, this.player.position);
    this.base.hatchery.update(dt, this.time, this.data.hatchery, (e) => this.economy.progress(e), (e) => this.economy.remainingMs(e), this.data.incubators);
    this.panels.update(dt);
    this.cam.update(dt, this.player.position, this.player.isSprinting, this.player.physics.grounded);
    this.monsterDust(dt);

    // Progress checks are event-driven; this cheap periodic pass covers accumulating values.
    this.progT += dt;
    if (this.progT > 0.5) { this.progT = 0; this.checkTutorialEvents(); }

    const p = this.player.position;
    this.sun.position.set(p.x + 14, p.y + 26, p.z + 10);
    this.sun.target.position.set(p.x, p.y, p.z);

    // Player footsteps: crouching is much quieter.
    const speed = this.player.physics.horizontalSpeed;
    if ((this.player.physics.grounded && speed > 0.8) || this.player.training) {
      this.stepTimer -= dt;
      if (this.stepTimer <= 0) {
        const s = this.player.training ? this.player.training.speed : speed;
        this.stepTimer = 0.62 / Math.max(1, s / 2.2);
        this.audio.play(this.player.mount ? 'stepHeavy' : 'step', this.player.sneaking ? 0.12 : this.player.mount ? 0.25 : 0.35);
      }
    }

    // Chase music + banner
    const chasing = this.monsters.chasing();
    this.audio.setChase(chasing.length > 0);
    this.audio.update(dt);
    if (!chasing.length) this.chaseInfo = null;
    else {
      const top = chasing.reduce((a, b) => (b.chaseSpeed > a.chaseSpeed ? b : a));
      this.chaseInfo = { name: top.def.name, rarity: top.def.rarity, speed: top.chaseSpeed, t: (this.chaseInfo?.t ?? 0) + dt };
    }

    this.updateHud(dt, inBase, pr.kind, pr.egg?.type.name ?? '');
    if (!this.skipRender) this.renderer.render(this.scene, this.cam.camera);
    if (this.debug.visible) this.updateDebug(dt);
  }

  /** Locked territories: visible boundary posts + push back to the last safe position. */
  private enforceTerritory(): void {
    const p = this.player.physics.pos;
    if (this.base.inBase(this.player.position)) { this.lastSafe.set(p.x, p.y, p.z); return; }
    const t = this.map.territoryAt(p.x, p.z);
    if (t < 0 || this.data.territories[t]) { this.lastSafe.set(p.x, p.y, p.z); return; }
    this.stats.pushbacks++;
    const dx = p.x - this.lastSafe.x, dz = p.z - this.lastSafe.z;
    const d = Math.hypot(dx, dz) || 1;
    p.x = this.lastSafe.x - (dx / d) * 0.3;
    p.z = this.lastSafe.z - (dz / d) * 0.3;
    p.y = Math.max(p.y, this.lastSafe.y);
    this.player.physics.vel.x = this.player.physics.vel.z = 0;
    this.player.syncModel();
    if (this.time - this.lockToastAt > 3) {
      this.lockToastAt = this.time;
      const td = TERRITORIES[t];
      this.hud.toast(`${td.name} is locked<small>${fmtCash(td.cost)} · recommended speed ${td.speed} m/s — unlock it at the gate or in the Shop</small>`, 2.4);
      this.audio.play('deny');
    }
  }

  private monsterDust(dt: number): void {
    if (this.settings.reduceFx) return;
    this.dustT -= dt;
    if (this.dustT > 0) return;
    this.dustT = 0.08;
    for (const m of this.monsters.chasing()) {
      if (m.speed < 4.5 || m.pos.distanceTo(this.player.position) > 40) continue;
      const big = m.def.anim.heavy;
      this.particles.burst(this.v3.set(m.pos.x, m.pos.y + 0.1, m.pos.z), big ? 4 : 2, [0xd8c8a0, 0xc8b890, 0xb8a878], big ? 1.6 : 1, 0.5, big ? 0.12 : 0.07);
    }
  }

  private tutorialTarget(step: number): THREE.Vector3 | null {
    const t = TUTORIAL[step]?.target;
    if (!t) return null;
    if (t === 'treadmill') return this.base.treadmills[0].entry;
    if (t === 'nest') return this.map.nests.find((n) => n.tutorial)?.center ?? null;
    if (t === 'deposit') return this.base.depositCenter;
    if (t === 'hatchery') return this.base.hatcheryCenter;
    if (t === 'park') { const i = Math.max(0, this.data.enclosures.findIndex((e) => !e.uid)); return this.base.park.plots[i]?.front ?? null; }
    if (t === 'shop') return this.base.stations.find((s) => s.id === 'shop')!.pos;
    if (t === 'wheel') return this.base.stations.find((s) => s.id === 'wheel')!.pos;
    return null;
  }

  private updateHud(dt: number, inBase: boolean, prKind: string, eggName: string): void {
    const p = this.player.position;
    const carried = this.player.interaction.carried;
    const step = this.data.tutorialStep;
    // Objective: tutorial step, else the first unfinished quest.
    let objective = '';
    if (step < TUTORIAL.length) objective = TUTORIAL[step].text;
    else {
      const q = this.progression.activeQuests()[0];
      if (q) objective = `${q.text} (${Math.floor(this.progression.questProgress(q) * 100)}%)`;
    }
    // Direction arrow: deposit when carrying; tutorial target; base when far.
    let target: THREE.Vector3 | null = carried ? this.base.depositCenter : this.tutorialTarget(step);
    let label = carried ? 'to deposit' : 'to objective';
    if (!target && !inBase && Math.hypot(p.x - this.base.spawn.x, p.z - this.base.spawn.z) > 30) { target = this.base.spawn; label = 'to base'; }
    let arrow: number | null = null, dist = 0;
    if (target && !this.player.training) {
      const dx = target.x - p.x, dz = target.z - p.z;
      dist = Math.hypot(dx, dz);
      if (dist > 4 && !(carried && inBase && dist < 10)) {
        const f = this.cam.forward(this.v3);
        const sx = dx * -f.z + dz * f.x, sy = dx * f.x + dz * f.z;
        arrow = Math.atan2(-sx, sy);
      }
    }
    // Prompt + mobile action icon
    let prompt: { text: string; key: string; icon: string } | null = null;
    let mobileLabel = '', mobileIcon = 'hand';
    if (prKind === 'steal') { prompt = { key: 'E', text: `Hold to steal ${eggName}`, icon: 'hand' }; mobileLabel = 'HOLD'; }
    else if (prKind === 'deposit') { prompt = { key: 'E', text: `Deposit ${eggName}!`, icon: 'egg' }; mobileLabel = 'DEPOSIT'; mobileIcon = 'egg'; }
    else if (prKind === 'place') { prompt = { key: 'E', text: 'Put egg down  ·  Hold Q to drop', icon: 'drop' }; mobileLabel = 'PLACE'; mobileIcon = 'drop'; }
    else if (this.station) { const sp = this.stationPrompt(this.station); prompt = { key: 'E', text: sp.text, icon: sp.icon }; mobileLabel = sp.text.split(' ')[0].toUpperCase().slice(0, 8); mobileIcon = sp.icon; }
    else if (this.gate) { const t = TERRITORIES[this.gate.id]; prompt = { key: 'E', text: `Unlock ${t.name} · ${fmtCash(t.cost)}`, icon: 'lock' }; mobileLabel = 'UNLOCK'; mobileIcon = 'lock'; }

    const powers: PowerChip[] = [];
    for (const [id, remain] of this.powerups.active) if (remain > 0) powers.push({ id, icon: POWERUPS[id].icon, color: POWERUPS[id].color, remain, total: POWERUPS[id].duration, label: POWERUPS[id].name });
    const lv = this.economy.speedLevel;
    const a = xpForLevel(lv), b = xpForLevel(lv + 1);
    const dn = this.dayNight;
    const phaseLeft = (() => {
      const d = DAYNIGHT; const t = dn.t;
      const ends = [d.day, d.day + d.sunset, d.day + d.sunset + d.night, dn.total];
      const e = ends.find((x) => t < x) ?? dn.total;
      return Math.max(0, Math.ceil(e - t));
    })();
    const tz = this.map.territoryAt(p.x, p.z);
    const ti = this.trainIndex >= 0 ? TREADMILLS[this.trainIndex] : null;
    const c = this.player.controller;
    this.hud.update(dt, {
      cash: fmtCash(this.economy.cash), income: fmtCash(this.economy.incomePerSecond),
      level: lv, speed: this.player.mount ? this.player.mount.speed : this.economy.runSpeed * c.powerMul,
      xpProgress: this.economy.levelProgress, xpText: `${fmtNum(this.data.speedXP - a)} / ${fmtNum(b - a)} XP`,
      stamina: c.stamina, maxStamina: c.maxStamina,
      powerups: powers,
      carrying: carried?.type ?? null,
      mounted: this.player.mount ? getMonster(this.economy.monster(this.player.mount.uid)?.monsterId ?? 1).name : null,
      prompt: this.panels.isOpen || this.player.training ? null : prompt,
      hold: this.player.interaction.holdSteal.active ? this.player.interaction.holdSteal.progress : this.player.interaction.holdDrop.active ? this.player.interaction.holdDrop.progress : -1,
      chase: this.chaseInfo,
      baseArrow: arrow, baseDist: dist, arrowLabel: label,
      objective,
      sneaking: this.player.sneaking,
      inBase,
      day: { night: dn.night > 0.5, label: `${dn.phase === 'day' ? 'Day' : dn.phase === 'night' ? 'Night' : dn.phase === 'sunset' ? 'Sunset' : 'Sunrise'} ${Math.floor(phaseLeft / 60)}:${String(phaseLeft % 60).padStart(2, '0')}` },
      training: ti ? { name: ti.name, rate: ti.rate, speed: this.economy.runSpeed } : null,
      wheelReady: WHEEL_ENABLED && this.data.wheel.available >= 1,
      questsReady: this.progression.tutorialDone ? this.progression.activeQuests().filter((q) => this.progression.questProgress(q) >= 1).length : 0,
      zone: inBase ? 'Base · safe' : tz >= 0 ? TERRITORIES[tz].name : '',
    });
    const aux = this.player.training ? 'stop' : this.player.mount ? 'dismount' : '';
    const moving = Math.hypot(this.input.virtual.moveX, this.input.virtual.moveY) > 0.15;
    this.mobile.updateSprint(dt, moving && !this.player.training && !this.player.mount && this.player.alive && !this.panels.isOpen);
    this.mobile.update(this.panels.isOpen || this.player.training ? '' : mobileLabel, mobileIcon, !!carried, aux);
    this.radar.update(dt, this.data.radar, p.x, p.z, this.cam.yaw, this.radarBlips(), (x, z) => this.map.territoryAt(x, z));
  }

  private radarBlips(): RadarBlip[] {
    const out: RadarBlip[] = [{ x: this.base.depositCenter.x, z: this.base.depositCenter.z, kind: 'base' }];
    for (const n of this.monsters.nests) {
      if (n.site.boss) { if (n.egg) out.push({ x: n.site.center.x, z: n.site.center.z, kind: 'boss' }); continue; }
      out.push({ x: n.site.center.x, z: n.site.center.z, kind: n.egg ? 'egg' : 'nest', rarity: n.species.rarity, rank: n.site.territoryId });
      const g = n.guardian;
      out.push({ x: g.pos.x, z: g.pos.z, kind: g.isChasing ? 'chaser' : 'dino' });
    }
    for (const q of this.pickups.positions()) if (q.ready) out.push({ x: q.x, z: q.z, kind: 'pickup' });
    return out;
  }

  private updateDebug(dt: number): void {
    const p = this.player.position;
    const info = this.renderer.info;
    const near = this.monsters.guardians().reduce<WildMonster | null>((b, m) => (!b || m.pos.distanceTo(p) < b.pos.distanceTo(p) ? m : b), null);
    this.debug.update(dt, {
      FPS: Math.round(this.loop.fps),
      'Frame ms': this.loop.frameMs,
      Animation: this.player.state.displayAnim,
      Life: this.player.life,
      Speed: this.player.physics.horizontalSpeed,
      'Run speed': this.economy.runSpeed,
      'Draw calls': info.render.calls,
      Triangles: info.render.triangles,
      Position: `${p.x.toFixed(1)}, ${p.y.toFixed(2)}, ${p.z.toFixed(1)}`,
      Monsters: `${this.monsters.activeCount} active / ${this.monsters.nests.length}`,
      Nearest: near ? `${near.def.name} ${near.state} ${near.pos.distanceTo(p).toFixed(0)}m ${near.speed.toFixed(1)}m/s` : '-',
      Night: this.dayNight.night,
      Cash: fmtCash(this.economy.cash),
      Particles: this.particles.activeCount,
    });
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
    this.lastSafe.set(x, gy + 0.05, z);
  }

  /** Snapshot for automated tests / debugging. */
  debugState(): Record<string, unknown> {
    const p = this.player;
    const d = this.data;
    return {
      pos: { ...p.physics.pos }, vel: { ...p.physics.vel }, grounded: p.physics.grounded, move: p.state.move, action: p.state.action,
      anim: p.state.displayAnim, carrying: p.interaction.carried?.type.name ?? null, carryingNest: p.interaction.carried?.nestId ?? 0,
      stamina: p.controller.stamina, life: p.life, defeated: p.defeated, sneaking: p.sneaking, collider: p.physics.height, radius: p.physics.radius,
      inBase: this.base.inBase(p.position), training: this.trainIndex, mounted: p.mount?.uid ?? null, mountSpeed: p.mount?.speed ?? 0,
      eggs: this.monsters.eggs().map((e) => ({ id: e.id, type: e.type.id, nest: e.nestId, state: e.state, pos: e.group.position.toArray().map((v) => +v.toFixed(2)) })),
      nests: this.monsters.nests.map((n) => ({ id: n.site.id, territory: n.site.territoryId, boss: n.site.boss ?? 0, species: n.species.name, rarity: n.species.rarity, state: n.guardian.state, egg: n.egg?.state ?? null, respawn: +n.respawnTimer.toFixed(1), chaseSpeed: n.guardian.chaseSpeed, mpos: n.guardian.pos.toArray().map((v) => +v.toFixed(1)), center: n.site.center.toArray().map((v) => +v.toFixed(1)) })),
      cash: d.cash, totalEarned: d.totalEarned, income: this.economy.incomePerSecond, speedXP: d.speedXP, speedLevel: this.economy.speedLevel, runSpeed: this.economy.runSpeed,
      monsters: d.monsters.map((m) => ({ uid: m.uid, id: m.monsterId, mutation: m.mutation, stage: m.stage })),
      enclosures: d.enclosures.map((e) => ({ ...e })), treadmills: [...d.treadmills], territories: [...d.territories], incubators: d.incubators, radar: d.radar,
      hatchery: d.hatchery.map((h) => ({ uid: h.uid, egg: h.eggId, slot: h.slot, state: this.economy.eggState(h), p: +this.economy.progress(h).toFixed(2), mutation: h.mutation })),
      wheel: { ...d.wheel }, achievements: [...d.achievements], tutorial: d.tutorialStep, skins: [...d.skins], skin: d.skin,
      powerups: [...this.powerups.active.entries()], night: +this.dayNight.night.toFixed(2), dayPhase: this.dayNight.phase, bosses: JSON.parse(JSON.stringify(d.bosses)),
      panel: this.panels.current?.kind ?? null, station: this.station?.id ?? null, gate: this.gate?.id ?? null,
      stats: { ...this.stats }, saveStats: { ...d.stats }, fps: this.loop.fps, calls: this.renderer.info.render.calls, tris: this.renderer.info.render.triangles,
      camYaw: this.cam.yaw, facing: p.facing, paused: this.paused, activeMonsters: this.monsters.activeCount,
      chasing: this.monsters.chasing().map((m) => m.nestId),
    };
  }

  /** Test-only access to internals (used by the browser test suite). */
  get internals(): { panels: Panels; eggType: typeof getEggType; rank: typeof rarityRank; data: SaveData; economy: Economy; monsters: MonsterManager; dayNight: DayNight; powerups: PowerUps; base: PlayerBase; bosses: typeof BOSSES; rarity: typeof RARITY; mutation: typeof mutationDef; owned: (uid: string) => OwnedMonster | undefined; startTraining: (i: number) => void; hatch: (uid: string) => void; ride: (uid: string) => void } {
    return {
      panels: this.panels, eggType: getEggType, rank: rarityRank, data: this.data, economy: this.economy, monsters: this.monsters, dayNight: this.dayNight,
      powerups: this.powerups, base: this.base, bosses: BOSSES, rarity: RARITY, mutation: mutationDef, owned: (u) => this.economy.monster(u),
      startTraining: (i) => this.startTraining(i), hatch: (u) => this.tryHatch(u, true), ride: (u) => this.ride(u),
    };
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
