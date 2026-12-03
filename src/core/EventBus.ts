import type { EggTypeDef } from '../entities/EggTypes';

/** All gameplay events. Dinosaur AI (Phase 2) will subscribe to egg events. */
export interface GameEvents {
  'egg:approached': { eggId: number };
  'egg:pickupStarted': { eggId: number; type: EggTypeDef };
  /** Fired the moment the egg leaves the nest — dinosaurs should react to this. */
  'egg:stolen': { eggId: number; type: EggTypeDef; position: { x: number; y: number; z: number } };
  'egg:dropped': { eggId: number; position: { x: number; y: number; z: number } };
  'egg:placed': { eggId: number; position: { x: number; y: number; z: number } };
  'egg:deposited': { eggId: number; type: EggTypeDef; total: number };
  'player:landed': { impact: number };
  'player:hit': { damage: number };
  'player:reset': Record<string, never>;
  'game:paused': { paused: boolean };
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
