/**
 * Tiny synthesized sound system (WebAudio, no asset downloads). All effects
 * are short procedural blips so the bundle stays small and mobile-friendly.
 * The AudioContext is created lazily on the first user gesture.
 */
export type Sfx = 'steal' | 'roar' | 'roarBig' | 'alert' | 'hatch' | 'crack' | 'coin' | 'buy' | 'sell' | 'hit' | 'step' | 'stepHeavy' | 'deposit' | 'deny' | 'click' | 'escape' | 'defeat' | 'levelUp' | 'powerup' | 'shield' | 'evolve' | 'warn' | 'xp' | 'unlock';

export class AudioManager {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private musicGain: GainNode | null = null;
  private noiseBuf: AudioBuffer | null = null;
  sfxOn = true;
  musicOn = true;
  private chase = false;
  private musicTimer = 0;
  private beat = 0;
  private lastPlay = new Map<Sfx, number>();

  constructor() {
    const unlock = () => {
      this.ensure();
      if (this.ctx?.state === 'suspended') void this.ctx.resume();
    };
    window.addEventListener('pointerdown', unlock, { passive: true });
    window.addEventListener('keydown', unlock);
  }

  private ensure(): AudioContext | null {
    if (this.ctx) return this.ctx;
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return null;
    try {
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.5;
      this.master.connect(this.ctx.destination);
      this.musicGain = this.ctx.createGain();
      this.musicGain.gain.value = 0;
      this.musicGain.connect(this.master);
      const n = this.ctx.sampleRate * 0.5;
      this.noiseBuf = this.ctx.createBuffer(1, n, this.ctx.sampleRate);
      const d = this.noiseBuf.getChannelData(0);
      for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
    } catch { this.ctx = null; }
    return this.ctx;
  }

  setPaused(p: boolean): void {
    if (!this.ctx) return;
    if (p) void this.ctx.suspend(); else void this.ctx.resume();
  }

  private tone(freq: number, dur: number, type: OscillatorType, vol: number, slideTo?: number, delay = 0, dest?: AudioNode): void {
    const ctx = this.ctx!;
    const t = ctx.currentTime + delay;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(dest ?? this.master!);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  private noise(dur: number, vol: number, filterFreq: number, delay = 0, q = 1): void {
    const ctx = this.ctx!;
    const t = ctx.currentTime + delay;
    const s = ctx.createBufferSource();
    s.buffer = this.noiseBuf;
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = filterFreq;
    f.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f).connect(g).connect(this.master!);
    s.start(t);
    s.stop(t + dur + 0.05);
  }

  /** Play an effect. `vol` scales loudness (footsteps fade with distance). */
  play(name: Sfx, vol = 1): void {
    if (!this.sfxOn || vol <= 0.02) return;
    const ctx = this.ensure();
    if (!ctx || ctx.state !== 'running') return;
    // Throttle identical sounds so many monsters can't stack into noise.
    const now = ctx.currentTime;
    const minGap = name === 'step' || name === 'stepHeavy' ? 0.07 : name === 'coin' ? 0.06 : 0.03;
    if (now - (this.lastPlay.get(name) ?? -1) < minGap) return;
    this.lastPlay.set(name, now);
    const v = Math.min(1, vol);
    switch (name) {
      case 'steal': this.tone(520, 0.12, 'square', 0.12 * v); this.tone(780, 0.16, 'square', 0.12 * v, undefined, 0.09); this.tone(1040, 0.2, 'triangle', 0.1 * v, undefined, 0.18); break;
      case 'roar': this.tone(180, 0.7, 'sawtooth', 0.16 * v, 70); this.noise(0.6, 0.18 * v, 700); break;
      case 'roarBig': this.tone(110, 1.1, 'sawtooth', 0.2 * v, 45); this.tone(165, 0.9, 'square', 0.08 * v, 60); this.noise(1, 0.25 * v, 500); break;
      case 'alert': this.tone(880, 0.08, 'square', 0.12 * v); this.tone(880, 0.1, 'square', 0.12 * v, undefined, 0.12); break;
      case 'crack': this.noise(0.08, 0.25 * v, 3000, 0, 4); break;
      case 'hatch': this.noise(0.15, 0.25 * v, 2500); [523, 659, 784, 1047].forEach((f, i) => this.tone(f, 0.25, 'triangle', 0.13 * v, undefined, 0.1 + i * 0.09)); break;
      case 'coin': this.tone(988, 0.06, 'square', 0.07 * v); this.tone(1319, 0.12, 'square', 0.07 * v, undefined, 0.05); break;
      case 'buy': this.tone(660, 0.08, 'triangle', 0.14 * v); this.tone(990, 0.16, 'triangle', 0.14 * v, undefined, 0.07); break;
      case 'sell': [1319, 1175, 1568].forEach((f, i) => this.tone(f, 0.1, 'square', 0.07 * v, undefined, i * 0.06)); break;
      case 'hit': this.tone(220, 0.18, 'square', 0.16 * v, 90); this.noise(0.12, 0.2 * v, 1200); break;
      case 'step': this.noise(0.05, 0.08 * v, 900); break;
      case 'stepHeavy': this.tone(70, 0.18, 'sine', 0.3 * v, 40); this.noise(0.12, 0.12 * v, 300); break;
      case 'deposit': [523, 659, 784].forEach((f, i) => this.tone(f, 0.18, 'triangle', 0.14 * v, undefined, i * 0.08)); break;
      case 'deny': this.tone(200, 0.15, 'square', 0.1 * v, 150); break;
      case 'click': this.tone(1200, 0.03, 'square', 0.05 * v); break;
      case 'escape': [784, 988, 1175, 1568].forEach((f, i) => this.tone(f, 0.14, 'triangle', 0.12 * v, undefined, i * 0.07)); break;
      case 'levelUp': [523, 659, 784, 1047, 1319].forEach((f, i) => this.tone(f, 0.16, 'square', 0.09 * v, undefined, i * 0.06)); break;
      case 'powerup': this.tone(440, 0.3, 'triangle', 0.13 * v, 1320); break;
      case 'shield': this.tone(1200, 0.25, 'sine', 0.16 * v, 400); this.noise(0.2, 0.12 * v, 4000); break;
      case 'evolve': [392, 523, 659, 784, 1047, 1568].forEach((f, i) => this.tone(f, 0.3, 'triangle', 0.11 * v, undefined, i * 0.1)); break;
      case 'warn': this.tone(320, 0.12, 'sawtooth', 0.09 * v, 260); break;
      case 'xp': this.tone(1568, 0.05, 'triangle', 0.04 * v); break;
      case 'unlock': this.tone(523, 0.1, 'square', 0.1 * v); this.tone(784, 0.1, 'square', 0.1 * v, undefined, 0.08); this.tone(1047, 0.2, 'triangle', 0.12 * v, undefined, 0.16); break;
      case 'defeat': [392, 330, 262, 196].forEach((f, i) => this.tone(f, 0.22, 'triangle', 0.13 * v, undefined, i * 0.14)); break;
    }
  }

  setChase(on: boolean): void { this.chase = on; }

  /** Drive the chase music (a simple driving bass + hat pattern). */
  update(dt: number): void {
    const ctx = this.ctx;
    if (!ctx || !this.musicGain || ctx.state !== 'running') return;
    const target = this.musicOn && this.chase ? 0.55 : 0;
    const g = this.musicGain.gain;
    g.value += (target - g.value) * Math.min(1, dt * 3);
    if (g.value < 0.01) { this.musicTimer = 0; return; }
    this.musicTimer -= dt;
    if (this.musicTimer > 0) return;
    this.musicTimer = 0.15;
    const bass = [110, 110, 131, 110, 147, 110, 131, 98];
    const f = bass[this.beat % 8];
    this.tone(f, 0.13, 'sawtooth', 0.12, undefined, 0, this.musicGain);
    if (this.beat % 2 === 1) this.tone(f * 4, 0.05, 'square', 0.03, undefined, 0, this.musicGain);
    this.beat++;
  }
}
