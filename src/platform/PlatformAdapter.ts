/**
 * Thin abstraction over publishing-platform SDKs (CrazyGames, YouTube Playables).
 * Gameplay code only talks to this interface; Phase 1 ships the no-op local
 * adapter. Real SDK adapters can be added later without touching gameplay.
 */
export interface PlatformAdapter {
  readonly name: string;
  init(): Promise<void>;
  loadingProgress(fraction: number): void;
  loadingComplete(): void;
  gameplayStart(): void;
  gameplayStop(): void;
  /** Celebration moment (e.g. CrazyGames "happytime"). */
  celebrate(): void;
  /** Persist small save data (platform cloud saves where supported). */
  save(key: string, value: string): void;
  load(key: string): string | null;
}

export class LocalPlatformAdapter implements PlatformAdapter {
  readonly name = 'local';
  async init(): Promise<void> { /* nothing to initialise */ }
  loadingProgress(): void { /* no-op */ }
  loadingComplete(): void { /* no-op */ }
  gameplayStart(): void { /* no-op */ }
  gameplayStop(): void { /* no-op */ }
  celebrate(): void { /* no-op */ }
  save(key: string, value: string): void {
    try { localStorage.setItem(`rad:${key}`, value); } catch { /* storage unavailable */ }
  }
  load(key: string): string | null {
    try { return localStorage.getItem(`rad:${key}`); } catch { return null; }
  }
}

/** Pick an adapter based on the runtime environment. */
export function createPlatformAdapter(): PlatformAdapter {
  // Future: detect CrazyGames / YouTube Playables SDK globals here.
  return new LocalPlatformAdapter();
}
