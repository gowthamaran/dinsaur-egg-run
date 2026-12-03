/**
 * Hold-to-act state machine (steal / drop). Progress advances only by active
 * simulation time (dt), the target is locked at press start, any invalid
 * condition cancels and resets, and completion fires exactly once.
 */
export type HoldResult = 'idle' | 'holding' | 'complete' | 'cancelled';

export class HoldAction<T = string> {
  target: T | null = null;
  duration = 0;
  elapsed = 0;
  private done = false;

  get active(): boolean { return this.target !== null && !this.done; }
  get progress(): number { return this.duration > 0 ? Math.min(1, this.elapsed / this.duration) : 0; }

  begin(target: T, duration: number): boolean {
    if (this.active) return false;
    this.target = target;
    this.duration = duration;
    this.elapsed = 0;
    this.done = false;
    return true;
  }

  /** Advance one tick. `valid` is false when held input, range, state etc. fail. */
  update(dt: number, valid: boolean): HoldResult {
    if (!this.target) return 'idle';
    if (this.done) { this.reset(); return 'idle'; }
    if (!valid) { this.reset(); return 'cancelled'; }
    this.elapsed += dt;
    if (this.elapsed >= this.duration) { this.done = true; return 'complete'; }
    return 'holding';
  }

  /** Mark the completion as consumed so it cannot fire again. */
  finish(): void { this.reset(); }

  cancel(): void { this.reset(); }

  private reset(): void {
    this.target = null;
    this.elapsed = 0;
    this.duration = 0;
    this.done = false;
  }
}
