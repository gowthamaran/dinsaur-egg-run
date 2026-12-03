import { RARITY_COLORS, type EggTypeDef } from '../entities/EggTypes';
import { icon } from './Icons';

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', html = ''): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html) e.innerHTML = html;
  return e;
}

export interface HudState {
  health: number; maxHealth: number;
  stamina: number; maxStamina: number;
  carrying: EggTypeDef | null;
  coins: string; income: string;
  prompt: { text: string; key: string } | null;
  chase: { name: string; rarity: string; t: number } | null;
  /** Angle (radians, screen space, 0 = up) toward base; null hides the arrow. */
  baseArrow: number | null;
  baseDist: number;
  objective: string;
  sneaking: boolean;
  inBase: boolean;
}

/** Gameplay HUD: vitals, coins, carry chip, chase banner, base arrow, prompts. */
export class HUD {
  readonly root: HTMLElement;
  private hp: HTMLElement;
  private sta: HTMLElement;
  private staBar: HTMLElement;
  private carry: HTMLElement;
  private coins: HTMLElement;
  private income: HTMLElement;
  private prompt: HTMLElement;
  private toastEl: HTMLElement;
  private toastQueue: Array<{ html: string; s: number; cls: string }> = [];
  private guide: HTMLElement;
  private chase: HTMLElement;
  private arrow: HTMLElement;
  private arrowDist: HTMLElement;
  private objective: HTMLElement;
  private sneakTag: HTMLElement;
  private soundBtn: HTMLButtonElement;
  private toastTimer = 0;
  onPause?: () => void;
  onInventory?: () => void;
  onShop?: () => void;
  onSound?: () => boolean;
  private last: Record<string, string> = {};

  constructor(parent: HTMLElement, private thumb: (eggId: number) => string) {
    this.root = el('div', 'hud');
    parent.appendChild(this.root);

    const top = el('div', 'hud-top');
    const hpRow = el('div', 'stat', `<span class="icon hp-i">${icon('heart')}</span>`);
    const hpBar = el('div', 'bar2 hp'); this.hp = el('i'); hpBar.appendChild(this.hp); hpRow.appendChild(hpBar);
    const stRow = el('div', 'stat', `<span class="icon st-i">${icon('stamina')}</span>`);
    this.staBar = el('div', 'bar2 sta'); this.sta = el('i'); this.staBar.appendChild(this.sta); stRow.appendChild(this.staBar);
    this.sneakTag = el('div', 'sneak-tag', `${icon('sneak')} Sneaking`);
    top.append(hpRow, stRow, this.sneakTag);

    const money = el('div', 'hud-coins');
    this.coins = el('b', '', '0');
    this.income = el('small', '', '+0/s');
    money.innerHTML = icon('coin', 'coin-i');
    const col = el('div');
    col.append(this.coins, this.income);
    money.appendChild(col);
    this.carry = el('div', 'chip pix empty', `${icon('egg')} Hands empty`);
    const mid = el('div', 'hud-egg');
    mid.append(money, this.carry);

    const btns = el('div', 'hud-btns');
    const mk = (ic: string, title: string, fn: () => void, cls = 'btn sq ghost') => {
      const b = el('button', cls, icon(ic)); b.title = title; b.setAttribute('aria-label', title);
      b.onclick = (e) => { e.stopPropagation(); fn(); (b as HTMLButtonElement).blur(); };
      return b;
    };
    const inv = mk('bag', 'My Monsters (I)', () => this.onInventory?.());
    const shop = mk('bolt', 'Upgrades (U)', () => this.onShop?.());
    this.soundBtn = mk('sound', 'Sound (M)', () => { const on = this.onSound?.() ?? true; this.soundBtn.innerHTML = icon(on ? 'sound' : 'mute'); });
    const help = mk('help', 'Controls (H)', () => this.toggleGuide());
    const pause = mk('pause', 'Pause (Esc)', () => this.onPause?.(), 'btn sq');
    btns.append(inv, shop, this.soundBtn, help, pause);

    this.chase = el('div', 'chase-banner');
    this.arrow = el('div', 'base-arrow', `<div class="ar">${icon('arrow')}</div>`);
    this.arrowDist = el('span', 'ad');
    this.arrow.appendChild(this.arrowDist);
    this.objective = el('div', 'objective pix');
    this.prompt = el('div', 'prompt pix');
    this.toastEl = el('div', 'toast');
    this.guide = el('div', 'guide pix', `
      <div class="desk"><b>WASD</b> move · <b>Mouse</b> look · <b>Wheel</b> zoom<br>
      <b>Space</b> jump · <b>Shift</b> sprint · <b>Ctrl/C</b> crouch (sneak)<br>
      <b>E</b> steal egg / use station · <b>Q</b> drop egg<br>
      <b>I</b> monsters · <b>U</b> upgrades · <b>M</b> sound<br>
      <b>Esc</b> pause · <b>R</b> respawn at base · <b>H</b> help</div>
      <div class="mob">Left stick move · swipe right side to look<br>
      ${icon('jump')} jump · ${icon('run')} sprint (hold) · ${icon('sneak')} crouch<br>
      ${icon('hand')} steal / use · ${icon('drop')} drop egg</div>
      <div style="margin-top:4px;opacity:.9">Sneak up on nests, steal eggs, outrun the guardian and bring eggs home to hatch!</div>`);
    this.root.append(top, mid, btns, this.chase, this.arrow, this.objective, this.prompt, this.toastEl, this.guide);
    setTimeout(() => this.guide.classList.add('hidden'), 12000);
  }

  setSound(on: boolean): void { this.soundBtn.innerHTML = icon(on ? 'sound' : 'mute'); }

  toggleGuide(): void { this.guide.classList.toggle('hidden'); }

  private set(key: string, v: string, fn: () => void): void {
    if (this.last[key] === v) return;
    this.last[key] = v;
    fn();
  }

  update(dt: number, s: HudState): void {
    this.hp.style.width = `${(s.health / s.maxHealth) * 100}%`;
    this.sta.style.width = `${(s.stamina / s.maxStamina) * 100}%`;
    this.staBar.classList.toggle('low', s.stamina < 25);
    this.set('sneak', String(s.sneaking), () => this.sneakTag.classList.toggle('show', s.sneaking));
    this.set('coins', s.coins, () => { this.coins.textContent = s.coins; this.coins.classList.remove('pop'); void this.coins.offsetWidth; this.coins.classList.add('pop'); });
    this.set('income', s.income, () => (this.income.textContent = `+${s.income}/s`));
    const cid = String(s.carrying?.id ?? 0);
    this.set('carry', cid, () => {
      if (s.carrying) {
        this.carry.className = 'chip pix carry';
        this.carry.innerHTML = `<img src="${this.thumb(s.carrying.id)}" alt=""> ${s.carrying.name} <span style="color:${RARITY_COLORS[s.carrying.rarity]}">${s.carrying.rarity}</span>`;
      } else {
        this.carry.className = 'chip pix empty';
        this.carry.innerHTML = `${icon('egg')} Hands empty`;
      }
    });
    const ch = s.chase ? `${s.chase.name}|${s.chase.rarity}` : '';
    this.set('chase', ch, () => {
      this.chase.classList.toggle('show', !!s.chase);
      if (s.chase) this.chase.innerHTML = `<b class="bang">!</b> <span>${s.chase.name} <em style="color:${RARITY_COLORS[s.chase.rarity as keyof typeof RARITY_COLORS] ?? '#fff'}">${s.chase.rarity}</em> is chasing you!</span><small>Run back to your base!</small>`;
    });
    this.arrow.classList.toggle('show', s.baseArrow !== null);
    if (s.baseArrow !== null) {
      (this.arrow.firstElementChild as HTMLElement).style.transform = `rotate(${s.baseArrow}rad)`;
      this.set('adist', String(Math.round(s.baseDist)), () => (this.arrowDist.textContent = `${Math.round(s.baseDist)}m to base`));
    }
    this.set('obj', s.objective, () => {
      this.objective.classList.toggle('show', !!s.objective);
      this.objective.innerHTML = s.objective ? `${icon('star')} ${s.objective}` : '';
    });
    const pt = s.prompt ? `${s.prompt.key}|${s.prompt.text}` : '';
    this.set('prompt', pt, () => {
      if (s.prompt) this.prompt.innerHTML = `<span class="key desk-only">${s.prompt.key}</span><span class="key mob-only">${icon('hand')}</span> ${s.prompt.text}`;
      this.prompt.classList.toggle('show', !!s.prompt);
    });
    if (this.toastTimer > 0) {
      this.toastTimer -= dt;
      if (this.toastTimer <= 0) {
        this.toastEl.classList.remove('show');
        const next = this.toastQueue.shift();
        if (next) setTimeout(() => this.showToast(next.html, next.s, next.cls), 180);
      }
    }
  }

  /** Queue a toast; `cls` can be a rarity style. */
  toast(html: string, seconds = 2.2, cls = ''): void {
    if (this.toastTimer > 0) {
      if (this.toastQueue.length < 3) this.toastQueue.push({ html, s: seconds, cls });
      return;
    }
    this.showToast(html, seconds, cls);
  }

  private showToast(html: string, seconds: number, cls: string): void {
    this.toastEl.className = `toast ${cls}`;
    this.toastEl.innerHTML = html;
    void this.toastEl.offsetWidth;
    this.toastEl.classList.add('show');
    this.toastTimer = seconds;
  }

  /** Floating "+N" coin text anchored to a screen point. */
  floatText(x: number, y: number, text: string, color = '#ffd84a'): void {
    const f = el('div', 'float-text', text);
    f.style.left = `${x}px`;
    f.style.top = `${y}px`;
    f.style.color = color;
    this.root.appendChild(f);
    setTimeout(() => f.remove(), 1100);
  }

  flashDamage(): void {
    this.root.classList.remove('dmg');
    void this.root.offsetWidth;
    this.root.classList.add('dmg');
  }
}
