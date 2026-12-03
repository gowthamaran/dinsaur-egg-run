import type { EggTypeDef } from '../entities/EggTypes';

/** All gameplay events. Dinosaur AI (Phase 2) will subscribe to egg events. */
export interface GameEvents {
  'egg:approached': { eggId: number };
  'egg:pickupStarted': { eggId: number; type: EggTypeDef };
  /** Fired only once the grab actually succeeds — guardian monsters react to this. */
  'egg:stolen': { eggId: number; nestId: number; type: EggTypeDef; position: { x: number; y: number; z: number } };
  'egg:dropped': { eggId: number; nestId: number; position: { x: number; y: number; z: number } };
  'egg:placed': { eggId: number; nestId: number; position: { x: number; y: number; z: number } };
  'egg:deposited': { eggId: number; nestId: number; type: EggTypeDef; total: number };
  'player:landed': { impact: number };
  'player:hit': { damage: number };
  'player:defeated': { cause: string };
  'player:shield': { cause: string };
  'player:reset': Record<string, never>;
  'game:paused': { paused: boolean };
  'monster:alert': { nestId: number; name: string };
  'chase:start': { nestId: number; name: string; rarity: string };
  'chase:end': { nestId: number; reason: 'base' | 'egg' | 'timeout' | 'escaped' | 'unreachable' };
  'monster:attack': { nestId: number; hit: boolean };
  'monster:hatched': { uid: string; monsterId: number };
}

type Handler<T> = (payload: T) => void;

export class EventBus {
  private handlers = new Map<keyof GameEvents, Set<Handler<never>>>();

  on<K extends keyof GameEvents>(event: K, handler: Handler<GameEvents[K]>): () => void {
    let set = this.handlers.get(event);
    if (!set) {
      set = new Set();
      this.handlers.set(event, set);
    }
    set.add(handler as Handler<never>);
    return () => this.off(event, handler);
  }

  off<K extends keyof GameEvents>(event: K, handler: Handler<GameEvents[K]>): void {
    this.handlers.get(event)?.delete(handler as Handler<never>);
  }

  emit<K extends keyof GameEvents>(event: K, payload: GameEvents[K]): void {
    const set = this.handlers.get(event);
    if (!set) return;
    for (const h of [...set]) (h as Handler<GameEvents[K]>)(payload);
  }

  clear(): void {
    this.handlers.clear();
  }
}
