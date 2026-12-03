/**
 * requestAnimationFrame loop with clamped delta time. Stops processing while
 * the tab is hidden and resumes without a huge dt spike.
 */
export class GameLoop {
  private raf = 0;
  private last = 0;
  private running = false;
  fps = 60;
  frameMs = 16.7;
  private fpsAcc = 0;
  private fpsFrames = 0;

  constructor(private tick: (dt: number, time: number) => void) {
    document.addEventListener('visibilitychange', this.onVis);
  }

  private onVis = () => {
    if (document.hidden) this.stop();
    else this.start();
  };

  start(): void {
    if (this.running) return;
    this.running = true;
    this.last = performance.now();
    const frame = (now: number) => {
      if (!this.running) return;
      this.raf = requestAnimationFrame(frame);
      const raw = (now - this.last) / 1000;
      this.last = now;
      const dt = Math.min(0.1, Math.max(0, raw));
      this.fpsAcc += raw;
      this.fpsFrames++;
      if (this.fpsAcc >= 0.5) {
        this.fps = this.fpsFrames / this.fpsAcc;
        this.frameMs = (this.fpsAcc / this.fpsFrames) * 1000;
        this.fpsAcc = 0;
        this.fpsFrames = 0;
      }
      this.tick(dt, now / 1000);
    };
    this.raf = requestAnimationFrame(frame);
  }

  stop(): void {
    this.running = false;
    cancelAnimationFrame(this.raf);
  }

  dispose(): void {
    this.stop();
    document.removeEventListener('visibilitychange', this.onVis);
  }
}
