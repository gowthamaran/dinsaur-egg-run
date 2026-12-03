import * as THREE from 'three';

/**
 * Batches many coloured boxes into a single vertex-coloured mesh (one draw call
 * per batch). Used for all static base props.
 */
export class BoxBatch {
  private pos: number[] = [];
  private nor: number[] = [];
  private col: number[] = [];

  box(w: number, h: number, d: number, x: number, y: number, z: number, color: number, rot?: [number, number, number]): this {
    const g = new THREE.BoxGeometry(w, h, d).toNonIndexed();
    if (rot) g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rot[0], rot[1], rot[2])));
    g.translate(x, y, z);
    const P = g.attributes.position, N = g.attributes.normal;
    const c = new THREE.Color(color);
    for (let i = 0; i < P.count; i++) {
      this.pos.push(P.getX(i), P.getY(i), P.getZ(i));
      this.nor.push(N.getX(i), N.getY(i), N.getZ(i));
      const ny = N.getY(i);
      const k = ny > 0.5 ? 1.06 : ny < -0.5 ? 0.7 : 0.92;
      this.col.push(c.r * k, c.g * k, c.b * k);
    }
    g.dispose();
    return this;
  }

  build(material: THREE.Material): THREE.Mesh {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.computeBoundingSphere();
    const m = new THREE.Mesh(g, material);
    m.castShadow = true;
    m.receiveShadow = true;
    return m;
  }
}

export const propMaterial = new THREE.MeshLambertMaterial({ vertexColors: true });
export const glowPropMaterial = new THREE.MeshBasicMaterial({ vertexColors: true });

/** Canvas text label rendered as a camera-facing sprite. */
export function makeLabel(text: string, opts: { color?: string; bg?: string; width?: number; size?: number; icon?: string } = {}): THREE.Sprite {
  const w = opts.width ?? 256;
  const c = document.createElement('canvas');
  c.width = w; c.height = 64;
  const ctx = c.getContext('2d')!;
  drawLabel(ctx, text, opts);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  const m = new THREE.SpriteMaterial({ map: t, depthWrite: false });
  const s = new THREE.Sprite(m);
  const size = opts.size ?? 0.55;
  s.scale.set(size * (w / 64), size, 1);
  s.userData.canvas = c;
  s.userData.opts = opts;
  return s;
}

function drawLabel(ctx: CanvasRenderingContext2D, text: string, opts: { color?: string; bg?: string; icon?: string }): void {
  const w = ctx.canvas.width, h = ctx.canvas.height;
  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = opts.bg ?? 'rgba(28,22,48,0.88)';
  const r = 14;
  ctx.beginPath();
  ctx.moveTo(r, 4); ctx.lineTo(w - r, 4); ctx.quadraticCurveTo(w - 4, 4, w - 4, r);
  ctx.lineTo(w - 4, h - r); ctx.quadraticCurveTo(w - 4, h - 4, w - r, h - 4);
  ctx.lineTo(r, h - 4); ctx.quadraticCurveTo(4, h - 4, 4, h - r);
  ctx.lineTo(4, r); ctx.quadraticCurveTo(4, 4, r, 4);
  ctx.fill();
  ctx.lineWidth = 4; ctx.strokeStyle = '#1d1630'; ctx.stroke();
  ctx.fillStyle = opts.color ?? '#ffffff';
  ctx.font = 'bold 30px Trebuchet MS, system-ui, sans-serif';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText((opts.icon ? opts.icon + ' ' : '') + text, w / 2, h / 2 + 1);
}

/** Redraw a label's text (only call when the text actually changed). */
export function setLabel(s: THREE.Sprite, text: string, color?: string): void {
  const c = s.userData.canvas as HTMLCanvasElement;
  const opts = { ...(s.userData.opts as object), ...(color ? { color } : {}) };
  drawLabel(c.getContext('2d')!, text, opts);
  ((s.material as THREE.SpriteMaterial).map as THREE.Texture).needsUpdate = true;
}
