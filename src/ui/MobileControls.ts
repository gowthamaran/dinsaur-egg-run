import type { InputManager } from '../core/InputManager';
import { icon } from './Icons';

/**
 * Multitouch controls: floating left joystick, right-side swipe-to-look,
 * and action buttons. Every touch is tracked by pointerId so moving, looking
 * and jumping all work at the same time.
 */
export class MobileControls {
  readonly root: HTMLElement;
  private joy: HTMLElement;
  private knob: HTMLElement;
  private joyId: number | null = null;
  private joyOrigin = { x: 0, y: 0 };
  private lookId: number | null = null;
  private lookLast = { x: 0, y: 0 };
  private act: HTMLElement;
  private aux: HTMLElement;
  private drop: HTMLElement;
  private sneakBtn: HTMLElement;
  private sneakOn = false;
  private readonly radius = 52;

  constructor(parent: HTMLElement, private input: InputManager) {
    this.root = document.createElement('div');
    this.root.className = 'mobile';
    this.root.innerHTML = `
      <div class="look-zone"></div>
      <div class="joy-zone"><div class="joy"><i></i></div></div>
      <div class="mbtns">
        <div class="mb jump" aria-label="Jump">${icon('jump')}</div>
        <div class="mb sprint" aria-label="Sprint">${icon('run')}</div>
        <div class="mb sneak" aria-label="Crouch">${icon('sneak')}</div>
        <div class="mb act" aria-label="Interact"><b class="ai">${icon('hand')}</b><span></span></div>
        <div class="mb drop" aria-label="Drop egg">${icon('drop')}</div>
        <div class="mb aux" aria-label="Dismount">${icon('dismount')}</div>
      </div>`;
    parent.appendChild(this.root);
    const q = (s: string) => this.root.querySelector(s) as HTMLElement;
    const joyZone = q('.joy-zone'), lookZone = q('.look-zone');
    this.joy = q('.joy'); this.knob = q('.joy i');
    this.act = q('.mb.act'); this.drop = q('.mb.drop'); this.aux = q('.mb.aux'); this.sneakBtn = q('.mb.sneak');
    this.resetJoy();

    joyZone.addEventListener('pointerdown', (e) => {
      if (this.joyId !== null) return;
      this.joyId = e.pointerId;
      joyZone.setPointerCapture(e.pointerId);
      const r = joyZone.getBoundingClientRect();
      this.joyOrigin = { x: e.clientX, y: e.clientY };
      this.joy.style.left = `${e.clientX - r.left}px`;
      this.joy.style.top = `${e.clientY - r.top}px`;
      this.joy.classList.add('active');
      e.preventDefault();
    });
    joyZone.addEventListener('pointermove', (e) => {
      if (e.pointerId !== this.joyId) return;
      let dx = e.clientX - this.joyOrigin.x, dy = e.clientY - this.joyOrigin.y;
      const d = Math.hypot(dx, dy);
      if (d > this.radius) { dx = (dx / d) * this.radius; dy = (dy / d) * this.radius; }
      this.knob.style.transform = `translate(${dx}px, ${dy}px)`;
      const dead = 0.12;
      let mx = dx / this.radius, my = -dy / this.radius;
      const m = Math.hypot(mx, my);
      if (m < dead) { mx = 0; my = 0; } else { const s = (m - dead) / (1 - dead) / m; mx *= s; my *= s; }
      this.input.virtual.moveX = mx;
      this.input.virtual.moveY = my;
      e.preventDefault();
    });
    const endJoy = (e: PointerEvent) => {
      if (e.pointerId !== this.joyId) return;
      this.joyId = null;
      this.input.virtual.moveX = this.input.virtual.moveY = 0;
      this.resetJoy();
    };
    joyZone.addEventListener('pointerup', endJoy);
    joyZone.addEventListener('pointercancel', endJoy);

    lookZone.addEventListener('pointerdown', (e) => {
      if (this.lookId !== null) return;
      this.lookId = e.pointerId;
      lookZone.setPointerCapture(e.pointerId);
      this.lookLast = { x: e.clientX, y: e.clientY };
      e.preventDefault();
    });
    lookZone.addEventListener('pointermove', (e) => {
      if (e.pointerId !== this.lookId) return;
      this.input.virtual.lookDX += e.clientX - this.lookLast.x;
      this.input.virtual.lookDY += e.clientY - this.lookLast.y;
      this.lookLast = { x: e.clientX, y: e.clientY };
      e.preventDefault();
    });
    const endLook = (e: PointerEvent) => { if (e.pointerId === this.lookId) this.lookId = null; };
    lookZone.addEventListener('pointerup', endLook);
    lookZone.addEventListener('pointercancel', endLook);

    this.button(q('.mb.jump'), () => { this.input.virtual.jumpPressed = true; this.input.virtual.jumpHeld = true; }, () => { this.input.virtual.jumpHeld = false; });
    const sprint = q('.mb.sprint');
    this.button(sprint, () => { this.input.virtual.sprint = true; sprint.classList.add('on'); }, () => { this.input.virtual.sprint = false; sprint.classList.remove('on'); });
    this.button(this.sneakBtn, () => {
      this.sneakOn = !this.sneakOn;
      this.input.virtual.sneak = this.sneakOn;
      this.sneakBtn.classList.toggle('on', this.sneakOn);
    });
    this.button(this.act, () => { this.input.virtual.interactPressed = true; this.input.virtual.interactHeld = true; }, () => { this.input.virtual.interactHeld = false; });
    this.button(this.drop, () => { this.input.virtual.dropPressed = true; this.input.virtual.dropHeld = true; }, () => { this.input.virtual.dropHeld = false; });
    this.button(this.aux, () => { this.onAux?.(); });

    // Block pinch-zoom / double-tap zoom gestures during gameplay.
    const block = (e: Event) => e.preventDefault();
    document.addEventListener('gesturestart', block);
    document.addEventListener('dblclick', block);
    document.addEventListener('touchmove', (e) => { if ((e as TouchEvent).touches.length > 1) e.preventDefault(); }, { passive: false });
  }

  private button(b: HTMLElement, down: () => void, up?: () => void): void {
    let id: number | null = null;
    b.addEventListener('pointerdown', (e) => {
      id = e.pointerId;
      b.setPointerCapture(e.pointerId);
      b.classList.add('pressed');
      down();
      e.preventDefault();
      e.stopPropagation();
    });
    const end = (e: PointerEvent) => {
      if (e.pointerId !== id) return;
      id = null;
      b.classList.remove('pressed');
      up?.();
    };
    b.addEventListener('pointerup', end);
    b.addEventListener('pointercancel', end);
  }

  private resetJoy(): void {
    this.joy.style.left = '28%';
    this.joy.style.top = '68%';
    this.knob.style.transform = '';
    this.joy.classList.remove('active');
  }

  private sprintEl!: HTMLElement;
  private sprintHide = 0;
  /** Contextual sprint: visible while moving on foot; stays 0.25 s after to avoid flicker. */
  updateSprint(dt: number, canShow: boolean): void {
    if (!this.sprintEl) this.sprintEl = this.root.querySelector('.mb.sprint') as HTMLElement;
    if (canShow) this.sprintHide = 0.25; else this.sprintHide = Math.max(0, this.sprintHide - dt);
    const show = this.sprintHide > 0;
    if (!show && this.input.virtual.sprint) { this.input.virtual.sprint = false; this.sprintEl.classList.remove('on'); }
    this.sprintEl.classList.toggle('show', show);
  }

  onAux?: () => void;
  private lastLabel = '';
  private lastIcon = '';
  private lastAux = '';
  /** Contextual action button: icon + short verb ('' hides it). Aux = dismount / stop. */
  update(label: string, actIcon: string, carrying: boolean, aux: string): void {
    this.act.classList.toggle('show', !!label);
    if (label !== this.lastLabel) { this.lastLabel = label; (this.act.querySelector('span') as HTMLElement).textContent = label; }
    if (actIcon && actIcon !== this.lastIcon) { this.lastIcon = actIcon; (this.act.querySelector('.ai') as HTMLElement).innerHTML = icon(actIcon); }
    this.drop.classList.toggle('show', carrying);
    if (aux !== this.lastAux) {
      this.lastAux = aux;
      this.aux.classList.toggle('show', !!aux);
      if (aux) this.aux.innerHTML = icon(aux === 'stop' ? 'close' : 'dismount');
    }
  }

  /** Scale all touch buttons (settings). */
  setScale(k: number): void { this.root.style.setProperty('--bscale', String(k)); }

  /** Sync crouch toggle with forced state (e.g. after respawn). */
  setSneak(on: boolean): void {
    this.sneakOn = on;
    this.input.virtual.sneak = on;
    this.sneakBtn.classList.toggle('on', on);
  }

  releaseAll(): void {
    this.joyId = this.lookId = null;
    this.resetJoy();
  }
}
