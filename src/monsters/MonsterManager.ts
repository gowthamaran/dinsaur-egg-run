import * as THREE from 'three';
import { WildMonster, type MonsterHooks, type PlayerView } from './WildMonster';
import { NavGrid } from './NavGrid';
import { pickMonsterForZone, getMonster, type MonsterDef } from './MonsterRegistry';
import { DinosaurEgg } from '../entities/DinosaurEgg';
import { EGG_HEIGHT } from '../entities/EggTypes';
import { RARITY } from '../config/RarityConfig';
import { MAP, type NestSite, type WorldMap } from '../world/WorldMap';
import type { EventBus } from '../core/EventBus';

export interface NestRuntime {
  site: NestSite;
  species: MonsterDef;
  egg: DinosaurEgg | null;
  guardian: WildMonster;
  respawnTimer: number;
}

const ACTIVE_RADIUS = 48; // full AI + animation
const VISIBLE_RADIUS = 80; // beyond this the monster is hidden

/**
 * Owns every wild nest: one egg + one guardian per nest, configurable respawn
 * timers, distance-based activation and a small pool of reusable guardians.
 */
export class MonsterManager {
  readonly nav: NavGrid;
  readonly nests: NestRuntime[] = [];
  private pool = new Map<number, WildMonster[]>();
  private loose: DinosaurEgg[] = []; // eggs dropped away from any nest
  private rngState = 1234567;
  activeCount = 0;

  constructor(private scene: THREE.Scene, private map: WorldMap, bus: EventBus, private hooks: MonsterHooks, seed = Date.now() % 100000) {
    this.rngState = seed || 1;
    this.nav = new NavGrid(MAP.minX, MAP.minZ, MAP.maxX - MAP.minX + 1, MAP.maxZ - MAP.minZ + 1);
    this.nav.build(map.world, (x, z) => map.inIsland(x, z), (cx, cz) => map.blockedForMonsters.has(`${cx},${cz}`) || map.isInBase(cx + 0.5, cz + 0.5, 2.5));
    for (const site of map.nests) {
      const species = this.pickSpecies(site);
      const guardian = this.takeGuardian(species, site);
      const rt: NestRuntime = { site, species, egg: null, guardian, respawnTimer: 0 };
      this.nests.push(rt);
      this.spawnEgg(rt, false);
    }
    bus.on('egg:stolen', ({ nestId }) => {
      const n = this.nests.find((x) => x.site.id === nestId);
      n?.guardian.onEggStolen();
    });
    bus.on('egg:deposited', ({ nestId }) => {
      const n = this.nests.find((x) => x.site.id === nestId);
      if (n) { n.egg = null; n.respawnTimer = RARITY[n.species.rarity].respawnSeconds; }
      this.loose = this.loose.filter((e) => e.state !== 'DEPOSITED');
    });
  }

  rng(): number {
    // xorshift — deterministic per session seed
    let x = this.rngState;
    x ^= x << 13; x ^= x >>> 17; x ^= x << 5;
    this.rngState = x >>> 0;
    return (this.rngState % 100000) / 100000;
  }

  private pickSpecies(site: NestSite): MonsterDef {
    if (site.tutorial) return getMonster(1); // the tutorial nest always holds a gentle Grass Raptor
    return pickMonsterForZone(site.zone, site.maxRank, () => this.rng());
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
    const egg = new DinosaurEgg(n.species.eggId, n.site.id);
    const c = n.site.center;
    egg.homePosition.set(c.x, c.y + EGG_HEIGHT / 2, c.z);
    egg.group.position.copy(egg.homePosition);
    egg.group.rotation.y = this.rng() * Math.PI * 2;
    if (fade) egg.beginRespawn();
    n.egg = egg;
    this.scene.add(egg.group);
  }

  /** All eggs currently in the world (nest + dropped). */
  eggs(): DinosaurEgg[] {
    const out: DinosaurEgg[] = [];
    for (const n of this.nests) if (n.egg) out.push(n.egg);
    return out.concat(this.loose);
  }

  guardians(): WildMonster[] { return this.nests.map((n) => n.guardian); }

  chasing(): WildMonster[] { return this.nests.filter((n) => n.guardian.isChasing).map((n) => n.guardian); }

  update(dt: number, player: PlayerView, time: number): void {
    let active = 0;
    const actives: WildMonster[] = [];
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
        // Eggs left lying around eventually roll home to their nest.
        if (egg.state === 'DROPPED' && !egg.falling && egg.timeDropped > 25 && egg.group.position.distanceTo(player.pos) > 6) {
          egg.setState('RESPAWNING');
        }
      } else {
        n.respawnTimer -= dt;
        const far = Math.hypot(player.pos.x - n.site.center.x, player.pos.z - n.site.center.z) > 18;
        if (n.respawnTimer <= 0 && far) {
          // Re-roll the species when the player isn't watching (guardian swaps via the pool).
          const farther = Math.hypot(player.pos.x - n.guardian.pos.x, player.pos.z - n.guardian.pos.z) > 35;
          if (farther && !n.guardian.isChasing && !n.site.tutorial) {
            const next = this.pickSpecies(n.site);
            if (next.id !== n.species.id) {
              this.releaseGuardian(n.guardian);
              n.species = next;
              n.guardian = this.takeGuardian(next, n.site);
            }
          }
          this.spawnEgg(n, true);
        }
      }
    }
    for (const e of this.loose) e.update(dt, this.map.world, time);
    // Separation between nearby active monsters.
    for (let i = 0; i < actives.length; i++) for (let j = i + 1; j < actives.length; j++) {
      actives[i].separate(actives[j]);
      actives[j].separate(actives[i]);
    }
    this.activeCount = active;
  }

  /** Debug / test helper. */
  nestOfEgg(egg: DinosaurEgg): NestRuntime | undefined {
    return this.nests.find((n) => n.site.id === egg.nestId);
  }

  dispose(): void {
    for (const n of this.nests) { n.guardian.dispose(); n.egg?.dispose(); }
    for (const l of this.pool.values()) l.forEach((m) => m.dispose());
  }
}
