import * as THREE from 'three';
import { WildMonster, type MonsterHooks, type PlayerView } from './WildMonster';
import { NavGrid } from './NavGrid';
import { getMonster, pickMonsterForRarity, MONSTERS, type MonsterDef } from './MonsterRegistry';
import { DinosaurEgg } from '../entities/DinosaurEgg';
import { EGG_HEIGHT } from '../entities/EggTypes';
import { RARITY } from '../config/RarityConfig';
import { BOSSES } from '../config/Phase3Config';
import { MAP, type NestSite, type WorldMap } from '../world/WorldMap';
import { makeLabel, setLabel } from '../core/Props';
import type { EventBus } from '../core/EventBus';

export interface NestRuntime {
  site: NestSite;
  species: MonsterDef;
  egg: DinosaurEgg | null;
  guardian: WildMonster;
  respawnTimer: number;
  label: THREE.Sprite;
  labelText: string;
}

const ACTIVE_RADIUS = 52; // full AI + animation
const VISIBLE_RADIUS = 85; // beyond this the monster is hidden

/**
 * Owns every fixed nest: one egg + one guardian per nest. Nests never move or
 * disappear; an empty nest shows a replenishment countdown. Boss arenas use an
 * active-play schedule. Distance-based activation + a small guardian pool.
 */
export class MonsterManager {
  readonly nav: NavGrid;
  readonly nests: NestRuntime[] = [];
  private pool = new Map<number, WildMonster[]>();
  private rngState = 1234567;
  activeCount = 0;
  /** Night factor 0..1 (set by Game from the day/night system). */
  night = 0;
  /** Persisted boss timers (seconds of active play until the boss egg appears). */
  bossTimers: Record<string, { timer: number; escaped: number }> = {};
  territoryUnlocked: (id: number) => boolean = () => true;

  constructor(private scene: THREE.Scene, private map: WorldMap, bus: EventBus, private hooks: MonsterHooks, seed = Date.now() % 100000) {
    this.rngState = seed || 1;
    this.nav = new NavGrid(MAP.minX, MAP.minZ, MAP.maxX - MAP.minX + 1, MAP.maxZ - MAP.minZ + 1);
    this.nav.build(map.world, (x, z) => map.inIsland(x, z), (cx, cz) => map.blockedForMonsters.has(`${cx},${cz}`) || map.isInBase(cx + 0.5, cz + 0.5, 2.5));
    for (const site of map.nests) {
      const species = this.pickSpecies(site);
      const guardian = this.takeGuardian(species, site);
      const label = makeLabel('', { width: 320, size: 0.5, color: '#ffffff' });
      label.position.set(site.center.x, 2.4, site.center.z);
      label.visible = false;
      scene.add(label);
      const rt: NestRuntime = { site, species, egg: null, guardian, respawnTimer: 0, label, labelText: '' };
      this.nests.push(rt);
      if (!site.boss) this.spawnEgg(rt, false);
      else rt.respawnTimer = 60; // boss eggs appear on a schedule
    }
    bus.on('egg:stolen', ({ nestId }) => {
      const n = this.nests.find((x) => x.site.id === nestId);
      n?.guardian.onEggStolen();
    });
    bus.on('egg:deposited', ({ nestId }) => {
      const n = this.nests.find((x) => x.site.id === nestId);
      if (!n) return;
      n.egg = null;
      if (n.site.boss) {
        const b = BOSSES.find((x) => x.monsterId === n.site.boss)!;
        const st = this.bossState(n.site.boss);
        st.timer = b.cycleMinutes * 60;
        st.escaped++;
        n.respawnTimer = st.timer;
      } else n.respawnTimer = RARITY[n.species.rarity].respawnSeconds;
    });
  }

  private bossState(id: number): { timer: number; escaped: number } {
    const k = String(id);
    return (this.bossTimers[k] ??= { timer: 60, escaped: 0 });
  }

  /** Restore persisted boss schedules (call after the save is loaded). */
  applyBossTimers(t: Record<string, { timer: number; escaped: number }>): void {
    this.bossTimers = t;
    for (const n of this.nests) if (n.site.boss && !n.egg) n.respawnTimer = this.bossState(n.site.boss).timer;
  }

  rng(): number {
    let x = this.rngState;
    x ^= x << 13; x ^= x >>> 17; x ^= x << 5;
    this.rngState = x >>> 0;
    return (this.rngState % 100000) / 100000;
  }

  private nightSpecies(site: NestSite): MonsterDef {
    // Fixed nocturnal species for this nest: the glowing species of its rarity.
    const list = MONSTERS.filter((m) => m.id <= 60 && m.rarity === site.rarity && m.features.glow);
    return list.length ? list[site.id % list.length] : pickMonsterForRarity(site.rarity, () => this.rng());
  }

  private pickSpecies(site: NestSite): MonsterDef {
    if (site.boss) return getMonster(site.boss);
    if (site.tutorial) return getMonster(1); // gentle Grass Raptor for the tutorial
    if (site.night && this.night > 0.5) return this.nightSpecies(site);
    return pickMonsterForRarity(site.rarity, () => this.rng());
  }

  private isBlocked = (x: number, z: number): boolean => {
    if (this.map.isInBase(x, z, 1.5)) return true;
    if (!this.map.inIsland(x, z)) return true;
    return this.map.blockedForMonsters.has(`${Math.floor(x)},${Math.floor(z)}`);
  };

  private takeGuardian(def: MonsterDef, site: NestSite): WildMonster {
    const list = this.pool.get(def.id);
    let m = list?.pop();
    if (m) { m.nestId = site.id; m.territory = site.territory; m.resetAt(site.center); }
    else m = new WildMonster(def, site.id, site.center.clone(), site.territory, this.nav, this.map.world, this.hooks, this.isBlocked);
    this.scene.add(m.object);
    return m;
  }

  private releaseGuardian(m: WildMonster): void {
    m.object.removeFromParent();
    const list = this.pool.get(m.def.id) ?? [];
    if (list.length < 2) { list.push(m); this.pool.set(m.def.id, list); }
    else m.dispose();
  }

  private spawnEgg(n: NestRuntime, fade: boolean): void {
    if (n.egg) return; // never two active eggs from the same nest
    const egg = new DinosaurEgg(n.species.eggId, n.site.id);
    const c = n.site.center;
    egg.homePosition.set(c.x, c.y + EGG_HEIGHT / 2, c.z);
    egg.group.position.copy(egg.homePosition);
    egg.group.rotation.y = this.rng() * Math.PI * 2;
    if (fade) egg.beginRespawn();
    n.egg = egg;
    this.scene.add(egg.group);
  }

  eggs(): DinosaurEgg[] {
    const out: DinosaurEgg[] = [];
    for (const n of this.nests) if (n.egg) out.push(n.egg);
    return out;
  }

  guardians(): WildMonster[] { return this.nests.map((n) => n.guardian); }
  chasing(): WildMonster[] { return this.nests.filter((n) => n.guardian.isChasing).map((n) => n.guardian); }

  update(dt: number, player: PlayerView, time: number): void {
    let active = 0;
    const actives: WildMonster[] = [];
    WildMonster.night = this.night;
    for (const n of this.nests) {
      const g = n.guardian;
      const d = g.pos.distanceTo(player.pos);
      const isActive = d < ACTIVE_RADIUS || g.isChasing;
      g.object.visible = d < VISIBLE_RADIUS || g.isChasing;
      g.dormant = !isActive;
      if (isActive) { g.update(dt, player); active++; actives.push(g); }
      else g.updateDormant(dt, player);

      const egg = n.egg;
      if (egg) {
        egg.update(dt, this.map.world, time);
        if (egg.state === 'DROPPED' && !egg.falling && egg.timeDropped > 25 && egg.group.position.distanceTo(player.pos) > 6) egg.setState('RESPAWNING');
      } else {
        const bossLocked = n.site.boss && !this.territoryUnlocked(n.site.territoryId);
        if (!bossLocked) n.respawnTimer -= dt;
        if (n.site.boss) this.bossState(n.site.boss).timer = Math.max(0, n.respawnTimer);
        const far = Math.hypot(player.pos.x - n.site.center.x, player.pos.z - n.site.center.z) > 18;
        if (n.respawnTimer <= 0 && far && !g.isChasing) {
          if (!n.site.boss && !n.site.tutorial && Math.hypot(player.pos.x - g.pos.x, player.pos.z - g.pos.z) > 35) {
            const next = this.pickSpecies(n.site);
            if (next.id !== n.species.id) { this.releaseGuardian(g); n.species = next; n.guardian = this.takeGuardian(next, n.site); }
          }
          this.spawnEgg(n, true);
        }
      }
      // Empty-nest / boss availability indicator (only near the player).
      const near = Math.hypot(player.pos.x - n.site.center.x, player.pos.z - n.site.center.z) < (n.site.boss ? 40 : 26);
      let text = '';
      if (!n.egg && near) {
        const sec = Math.max(0, Math.ceil(n.respawnTimer));
        text = n.site.boss ? `${n.species.name} egg in ${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}` : `Empty nest · egg in ${sec}s`;
      } else if (n.egg && near && n.site.boss) text = `${n.species.name} egg available!`;
      n.label.visible = !!text;
      if (text && text !== n.labelText) { n.labelText = text; setLabel(n.label, text, n.site.boss ? '#ffb04a' : '#d8e0ff'); }
    }
    for (let i = 0; i < actives.length; i++) for (let j = i + 1; j < actives.length; j++) {
      actives[i].separate(actives[j]);
      actives[j].separate(actives[i]);
    }
    this.activeCount = active;
  }

  nestOfEgg(egg: DinosaurEgg): NestRuntime | undefined {
    return this.nests.find((n) => n.site.id === egg.nestId);
  }

  dispose(): void {
    for (const n of this.nests) { n.guardian.dispose(); n.egg?.dispose(); }
    for (const l of this.pool.values()) l.forEach((m) => m.dispose());
  }
}
