/**
 * Unified input. Keyboard/mouse and touch controls both write into the same
 * action state so gameplay code never cares where input came from.
 */
export interface InputSnapshot {
  moveX: number; // -1..1 (right +)
  moveY: number; // -1..1 (forward +)
  analog: boolean; // true when from a joystick (magnitude matters)
  jumpPressed: boolean;
  jumpHeld: boolean;
  sprint: boolean;
  sneak: boolean;
  interactPressed: boolean;
  interactHeld: boolean;
  dropHeld: boolean;
  dropPressed: boolean;
  pausePressed: boolean;
  lookDX: number;
  lookDY: number;
  zoomDelta: number;
  emotePressed: 'wave' | 'celebrate' | null;
}

const GAME_KEYS = new Set([
  'KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight',
  'Space', 'ShiftLeft', 'ShiftRight', 'ControlLeft', 'KeyC', 'KeyE', 'KeyQ', 'KeyF', 'KeyG',
  'Escape', 'KeyR', 'Backquote', 'Tab',
]);

export class InputManager {
  private keys = new Set<string>();
  private pressedThisFrame = new Set<string>();
  private lookDX = 0;
  private lookDY = 0;
  private zoom = 0;
  private enabled = true;
  pointerLocked = false;
  isTouch = false;

  // Virtual (touch) state written by MobileControls
  virtual = {
    moveX: 0,
    moveY: 0,
    jumpHeld: false,
    jumpPressed: false,
    sprint: false,
    sneak: false,
    interactPressed: false,
    interactHeld: false,
    dropHeld: false,
    dropPressed: false,
    pausePressed: false,
    lookDX: 0,
    lookDY: 0,
  };

  private disposers: Array<() => void> = [];

  constructor(private canvas: HTMLElement, private mouseSensitivityScale = 1) {
    const on = <K extends keyof WindowEventMap>(t: K, fn: (e: WindowEventMap[K]) => void, opts?: AddEventListenerOptions) => {
      window.addEventListener(t, fn as EventListener, opts);
      this.disposers.push(() => window.removeEventListener(t, fn as EventListener, opts));
    };

    on('keydown', (e) => {
      if (!this.enabled) {
        // Pause/resume keys still work while gameplay input is disabled.
        if ((e.code === 'Escape' || e.code === 'KeyP') && !e.repeat) this.pressedThisFrame.add(e.code);
        return;
      }
      if (GAME_KEYS.has(e.code)) e.preventDefault();
      if (!e.repeat) this.pressedThisFrame.add(e.code);
      this.keys.add(e.code);
    });
    on('keyup', (e) => {
      this.keys.delete(e.code);
    });
    on('blur', () => this.releaseAll());
    const vis = () => { if (document.hidden) this.releaseAll(); };
    document.addEventListener('visibilitychange', vis);
    this.disposers.push(() => document.removeEventListener('visibilitychange', vis));

    on('mousemove', (e) => {
      if (this.pointerLocked) {
        this.lookDX += e.movementX * this.mouseSensitivityScale;
        this.lookDY += e.movementY * this.mouseSensitivityScale;
      } else if (this.dragging) {
        this.lookDX += e.movementX;
        this.lookDY += e.movementY;
      }
    });
    on('mouseup', () => { this.dragging = false; });
    on('wheel', (e) => {
      if (e.target === this.canvas) {
        e.preventDefault();
        this.zoom += Math.sign(e.deltaY);
      }
    }, { passive: false });

    const onDown = (e: MouseEvent) => {
      if (this.isTouch) return;
      this.dragging = true;
      if (!this.pointerLocked && this.allowPointerLock) {
        const req = this.canvas.requestPointerLock?.bind(this.canvas);
        try {
          const p = req?.() as unknown as Promise<void> | undefined;
          p?.catch?.(() => undefined);
        } catch { /* pointer lock unsupported */ }
      }
      e.preventDefault();
    };
    this.canvas.addEventListener('mousedown', onDown);
    this.disposers.push(() => this.canvas.removeEventListener('mousedown', onDown));
    const ctx = (e: Event) => e.preventDefault();
    this.canvas.addEventListener('contextmenu', ctx);
    this.disposers.push(() => this.canvas.removeEventListener('contextmenu', ctx));

    const plc = () => {
      this.pointerLocked = document.pointerLockElement === this.canvas;
    };
    document.addEventListener('pointerlockchange', plc);
    this.disposers.push(() => document.removeEventListener('pointerlockchange', plc));

    const touchStart = () => { this.isTouch = true; document.body.classList.add('touch'); };
    window.addEventListener('touchstart', touchStart, { once: true, passive: true });
    if (matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window && navigator.maxTouchPoints > 0) {
      touchStart();
    }
  }

  private dragging = false;
  allowPointerLock = true;

  setEnabled(v: boolean): void {
    this.enabled = v;
    if (!v) this.releaseAll();
  }

  releasePointer(): void {
    if (document.pointerLockElement) document.exitPointerLock();
  }

  releaseAll(): void {
    this.keys.clear();
    this.pressedThisFrame.clear();
    this.dragging = false;
    const v = this.virtual;
    v.moveX = v.moveY = 0;
    v.jumpHeld = v.sprint = false;
    v.interactHeld = v.dropHeld = false;
    v.lookDX = v.lookDY = 0;
  }

  private k(...codes: string[]): boolean {
    return codes.some((c) => this.keys.has(c));
  }
  private p(...codes: string[]): boolean {
    return codes.some((c) => this.pressedThisFrame.has(c));
  }

  /** Read and consume this frame's input. */
  poll(): InputSnapshot {
    const v = this.virtual;
    let mx = (this.k('KeyD', 'ArrowRight') ? 1 : 0) - (this.k('KeyA', 'ArrowLeft') ? 1 : 0);
    let my = (this.k('KeyW', 'ArrowUp') ? 1 : 0) - (this.k('KeyS', 'ArrowDown') ? 1 : 0);
    let analog = false;
    if (Math.abs(v.moveX) + Math.abs(v.moveY) > 0.01) {
      mx = v.moveX;
      my = v.moveY;
      analog = true;
    }
    // Normalise so diagonals are not faster.
    const len = Math.hypot(mx, my);
    if (len > 1) { mx /= len; my /= len; }

    const snap: InputSnapshot = {
      moveX: this.enabled ? mx : 0,
      moveY: this.enabled ? my : 0,
      analog,
      jumpPressed: this.enabled && (this.p('Space') || v.jumpPressed),
      jumpHeld: this.enabled && (this.k('Space') || v.jumpHeld),
      sprint: this.enabled && (this.k('ShiftLeft', 'ShiftRight') || v.sprint),
      sneak: this.enabled && (this.k('ControlLeft', 'KeyC') || v.sneak),
      interactHeld: this.enabled && (this.k('KeyE') || v.interactHeld),
      dropHeld: this.enabled && (this.k('KeyQ') || v.dropHeld),
      interactPressed: this.enabled && (this.p('KeyE') || v.interactPressed),
      dropPressed: this.enabled && (this.p('KeyQ') || v.dropPressed),
      pausePressed: this.p('Escape', 'KeyP') || v.pausePressed,
      lookDX: this.lookDX + v.lookDX,
      lookDY: this.lookDY + v.lookDY,
      zoomDelta: this.zoom,
      emotePressed: this.p('KeyG') ? 'wave' : this.p('KeyF') ? 'celebrate' : null,
    };
    this.lookDX = this.lookDY = this.zoom = 0;
    v.lookDX = v.lookDY = 0;
    v.jumpPressed = v.interactPressed = v.dropPressed = v.pausePressed = false;
    this.pressedThisFrame.clear();
    return snap;
  }

  /** Raw key query for dev shortcuts (debug toggle etc.). */
  wasPressedRaw(code: string): boolean {
    return this.pressedThisFrame.has(code);
  }

  dispose(): void {
    this.disposers.forEach((d) => d());
  }
}
