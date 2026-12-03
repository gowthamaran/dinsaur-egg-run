import { RARITY_COLORS, type EggTypeDef } from '../entities/EggTypes';
import type { InteractionKind } from '../player/PlayerInteraction';

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', html = ''): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html) e.innerHTML = html;
  return e;
}

/** Minimal temporary gameplay HUD. */
export class HUD {
  readonly root: HTMLElement;
  private hp: HTMLElement;
  private sta: HTMLElement;
  private staBar: HTMLElement;
  private carry: HTMLElement;
  private stash: HTMLElement;
  private prompt: HTMLElement;
  private toastEl: HTMLElement;
  private guide: HTMLElement;
  private toastTimer = 0;
  onPause?: () => void;
  onReset?: () => void;
  private lastCarryId = -1;
  private lastPrompt = '';

  constructor(parent: HTMLElement, private thumb: (eggId: number) => string) {
    this.root = el('div', 'hud');
    parent.appendChild(this.root);

    const top = el('div', 'hud-top');
    const hpRow = el('div', 'stat', '<span class="icon">❤</span>');
    const hpBar = el('div', 'bar2 hp'); this.hp = el('i'); hpBar.appendChild(this.hp); hpRow.appendChild(hpBar);
    const stRow = el('div', 'stat', '<span class="icon">⚡</span>');
    this.staBar = el('div', 'bar2 sta'); this.sta = el('i'); this.staBar.appendChild(this.sta); stRow.appendChild(this.staBar);
    top.append(hpRow, stRow);

    const egg = el('div', 'hud-egg');
    this.carry = el('div', 'chip pix empty', '🥚 Hands empty');
    this.stash = el('div', 'chip pix', '🧺 0');
    egg.append(this.carry, this.stash);

    const btns = el('div', 'hud-btns');
    const help = el('button', 'btn sq ghost', '?'); help.title = 'Controls (H)';
    const reset = el('button', 'btn sq ghost', '↺'); reset.title = 'Reset character (R)';
    const pause = el('button', 'btn sq', '❚❚'); pause.title = 'Pause (Esc)';
    help.onclick = () => this.toggleGuide();
    reset.onclick = () => this.onReset?.();
    pause.onclick = () => this.onPause?.();
    btns.append(help, reset, pause);

    this.prompt = el('div', 'prompt pix');
    this.toastEl = el('div', 'toast');
    this.guide = el('div', 'guide pix', `
      <div class="desk"><b>WASD</b> move · <b>Mouse</b> look · <b>Wheel</b> zoom<br>
      <b>Space</b> jump · <b>Shift</b> sprint · <b>Ctrl/C</b> sneak<br>
      <b>E</b> steal / place / stash egg · <b>Q</b> drop egg<br>
      <b>G</b> wave · <b>F</b> celebrate · <b>X</b> walk toggle<br>
      <b>Esc</b> pause · <b>R</b> reset · <b>H</b> hide help · <b>\`</b> debug</div>
      <div class="mob"><b>Left stick</b> move · <b>Swipe right side</b> look<br>
      <b>JUMP</b> · <b>RUN</b> (hold) sprint · <b>SNEAK</b> toggle<br>
      Green button steals / stashes eggs · <b>DROP</b> lets go</div>
      <div style="margin-top:4px;opacity:.85">Steal eggs from the nest and bring them to the <b>Egg Stash</b>!</div>`);
    this.root.append(top, egg, btns, this.prompt, this.toastEl, this.guide);
    setTimeout(() => this.guide.classList.add('hidden'), 14000);
  }

  toggleGuide(): void { this.guide.classList.toggle('hidden'); }

  update(dt: number, s: { health: number; maxHealth: number; stamina: number; maxStamina: number; carrying: EggTypeDef | null; stash: number; discovered: number; prompt: { kind: InteractionKind; name?: string } }): void {
    this.hp.style.width = `${(s.health / s.maxHealth) * 100}%`;
    this.sta.style.width = `${(s.stamina / s.maxStamina) * 100}%`;
    this.staBar.classList.toggle('low', s.stamina < 25);
    const cid = s.carrying?.id ?? 0;
    if (cid !== this.lastCarryId) {
      this.lastCarryId = cid;
      if (s.carrying) {
        this.carry.className = 'chip pix carry';
        this.carry.innerHTML = `<img src="${this.thumb(s.carrying.id)}" alt=""> ${s.carrying.name} <span style="color:${RARITY_COLORS[s.carrying.rarity]}">${s.carrying.rarity}</span>`;
      } else {
        this.carry.className = 'chip pix empty';
        this.carry.textContent = '🥚 Hands empty';
      }
    }
    this.stash.textContent = `🧺 ${s.stash} stashed · ${s.discovered}/60 found`;

    const p = s.prompt;
    const text = p.kind === 'steal' ? `<span class="key">E</span> Steal ${p.name}` : p.kind === 'place' ? `<span class="key">E</span> Place egg &nbsp;<span class="key">Q</span> Drop` : p.kind === 'deposit' ? `<span class="key">E</span> Stash ${p.name}!` : '';
    if (text !== this.lastPrompt) {
      this.lastPrompt = text;
      if (text) this.prompt.innerHTML = text;
      this.prompt.classList.toggle('show', !!text);
    }
    if (this.toastTimer > 0) {
      this.toastTimer -= dt;
      if (this.toastTimer <= 0) this.toastEl.classList.remove('show');
    }
  }

  toast(html: string, seconds = 2.2): void {
    this.toastEl.innerHTML = html;
    this.toastEl.classList.add('show');
    this.toastTimer = seconds;
  }
}
