import { RADAR, TERRITORIES } from '../config/Phase3Config';
import { RARITY, rarityRank, type Rarity } from '../config/RarityConfig';

export interface RadarBlip { x: number; z: number; kind: 'nest' | 'egg' | 'dino' | 'chaser' | 'boss' | 'pickup' | 'base'; rarity?: Rarity; rank?: number }

/**
 * 2D radar/minimap (canvas). Rotates with the camera so "up" is where the
 * player is looking. Its level controls range and which details are shown.
 */
export class Radar {
  readonly canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private size = 132;
  visible = true;
  private acc = 0;

  constructor(parent: HTMLElement) {
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'radar pix';
    parent.appendChild(this.canvas);
    this.ctx = this.canvas.getContext('2d')!;
    this.resize();
  }

  resize(): void {
    const css = Math.round(Math.max(88, Math.min(150, Math.min(window.innerWidth, window.innerHeight) * 0.24)));
    this.size = css;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    this.canvas.width = this.canvas.height = Math.round(css * dpr);
    this.canvas.style.width = this.canvas.style.height = `${css}px`;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  setVisible(v: boolean): void {
    this.visible = v;
    this.canvas.style.display = v ? 'block' : 'none';
  }

  /** Draw at ~15 Hz. `yaw` is the camera yaw (forward = (sin, cos)). */
  update(dt: number, level: number, px: number, pz: number, yaw: number, blips: RadarBlip[], territoryAt: (x: number, z: number) => number): void {
    if (!this.visible) return;
    this.acc += dt;
    if (this.acc < 1 / 15) return;
    this.acc = 0;
    const cfg = RADAR[Math.max(0, Math.min(RADAR.length - 1, level - 1))];
    const c = this.ctx, S = this.size, R = S / 2 - 3;
    const k = R / cfg.range;
    c.clearRect(0, 0, S, S);
    c.save();
    c.translate(S / 2, S / 2);
    c.beginPath(); c.arc(0, 0, R, 0, Math.PI * 2); c.closePath();
    c.fillStyle = 'rgba(14,24,36,0.82)'; c.fill();
    c.clip();
    // World → radar: rotate so camera forward points up.
    const fs = Math.sin(yaw), fc = Math.cos(yaw);
    const toR = (x: number, z: number): [number, number] => {
      const dx = x - px, dz = z - pz;
      const right = dx * -fc + dz * fs; // camera right component
      const fwd = dx * fs + dz * fc;
      return [right * k, -fwd * k];
    };
    // Territory tint (coarse grid) for Radar 3+.
    if (cfg.bounds) {
      const step = cfg.range / 7;
      for (let gx = -cfg.range; gx <= cfg.range; gx += step) for (let gz = -cfg.range; gz <= cfg.range; gz += step) {
        const wx = px + gx, wz = pz + gz;
        const t = territoryAt(wx, wz);
        if (t < 0) continue;
        const [x, y] = toR(wx, wz);
        c.fillStyle = TERRITORIES[t].color + '30';
        c.fillRect(x - step * k * 0.55, y - step * k * 0.55, step * k * 1.1, step * k * 1.1);
      }
    }
    // Range rings
    c.strokeStyle = 'rgba(140,255,170,0.18)'; c.lineWidth = 1;
    for (const f of [0.33, 0.66]) { c.beginPath(); c.arc(0, 0, R * f, 0, Math.PI * 2); c.stroke(); }
    for (const b of blips) {
      if (b.kind === 'nest' && b.rank !== undefined && b.rank > cfg.maxRank && b.kind === 'nest') continue;
      if (b.kind === 'dino' && !cfg.dinos) continue;
      if (b.kind === 'boss' && !cfg.boss) continue;
      let [x, y] = toR(b.x, b.z);
      const d = Math.hypot(x, y);
      const edge = b.kind === 'base' || b.kind === 'chaser';
      if (d > R - 4) { if (!edge) continue; x *= (R - 5) / d; y *= (R - 5) / d; }
      const col = b.rarity ? RARITY[b.rarity].color : '#fff';
      c.beginPath();
      if (b.kind === 'base') { c.fillStyle = '#8af0ff'; c.rect(x - 4, y - 4, 8, 8); c.fill(); continue; }
      if (b.kind === 'chaser') { c.fillStyle = '#ff3a3a'; c.arc(x, y, 4.5, 0, Math.PI * 2); c.fill(); c.strokeStyle = '#fff'; c.stroke(); continue; }
      if (b.kind === 'boss') { c.fillStyle = '#ff9a2a'; c.moveTo(x, y - 6); c.lineTo(x + 5, y + 4); c.lineTo(x - 5, y + 4); c.closePath(); c.fill(); continue; }
      if (b.kind === 'pickup') { c.fillStyle = '#ffe85a'; c.rect(x - 2, y - 2, 4, 4); c.fill(); continue; }
      if (b.kind === 'dino') { c.fillStyle = 'rgba(255,120,90,0.85)'; c.arc(x, y, 2.4, 0, Math.PI * 2); c.fill(); continue; }
      // nest / egg
      c.fillStyle = col;
      c.arc(x, y, b.kind === 'egg' ? 3.6 : 2.4, 0, Math.PI * 2);
      c.fill();
      if (b.kind === 'egg' && b.rarity && rarityRank(b.rarity) >= 4) { c.strokeStyle = '#fff'; c.stroke(); }
    }
    c.restore();
    // Player arrow (always points up) + frame
    c.save();
    c.translate(S / 2, S / 2);
    c.fillStyle = '#ffe04a'; c.strokeStyle = '#1d1630'; c.lineWidth = 1.5;
    c.beginPath(); c.moveTo(0, -7); c.lineTo(5, 5); c.lineTo(0, 2.5); c.lineTo(-5, 5); c.closePath(); c.fill(); c.stroke();
    c.restore();
    c.fillStyle = '#c8ffd8'; c.font = 'bold 10px sans-serif'; c.textAlign = 'center';
    c.fillText(`RADAR ${level}`, S / 2, S - 6);
  }
}
