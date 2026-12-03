/** Developer overlay — hidden by default, toggled with the backquote key. */
export class DebugPanel {
  readonly el: HTMLElement;
  visible = false;
  private acc = 0;

  constructor(parent: HTMLElement) {
    this.el = document.createElement('div');
    this.el.className = 'debug';
    parent.appendChild(this.el);
  }

  toggle(v = !this.visible): void {
    this.visible = v;
    this.el.classList.toggle('show', v);
  }

  update(dt: number, info: Record<string, string | number | boolean>): void {
    if (!this.visible) return;
    this.acc += dt;
    if (this.acc < 0.15) return;
    this.acc = 0;
    this.el.textContent = Object.entries(info)
      .map(([k, v]) => `${k.padEnd(12)} ${typeof v === 'number' ? (Number.isInteger(v) ? v : v.toFixed(2)) : v}`)
      .join('\n');
  }
}
