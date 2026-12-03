import { RARITY_COLORS, type EggTypeDef } from '../entities/EggTypes';
import { icon } from './Icons';

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', html = ''): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html) e.innerHTML = html;
  return e;
}

export interface PowerChip { id: string; icon: string; color: string; remain: number; total: number; label: string }

export interface HudState {
  cash: string; income: string;
  level: number; speed: number; xpProgress: number; xpText: string;
  stamina: number; maxStamina: number;
  powerups: PowerChip[];
  carrying: EggTypeDef | null;
  mounted: string | null;
  prompt: { text: string; key: string; icon: string } | null;
  /** Hold-action progress 0..1, or -1 when not holding. */
  hold?: number;
  chase: { name: string; rarity: string; speed: number; t: number } | null;
  /** Angle (radians, screen space, 0 = up) toward the target; null hides the arrow. */
  baseArrow: number | null;
  baseDist: number;
  arrowLabel: string;
  objective: string;
  sneaking: boolean;
  inBase: boolean;
  day: { night: boolean; label: string };
  training: { name: string; rate: number; speed: number } | null;
  wheelReady: boolean;
  questsReady: number;
  zone: string;
}

export type MenuAction = 'dinos' | 'shop' | 'quests' | 'records' | 'wheel' | 'skins' | 'hatchery' | 'map' | 'help' | 'sound';

/**
 * Phase 3 HUD: cash & income, speed level/XP, stamina, power-ups, objective,
 * day/night, carry chip, chase banner, direction arrow, training panel and an
 * expandable menu. Every element is laid out with CSS so it adapts to the
 * viewport (see style.css "Phase 3").
 */
export class HUD {
  readonly root: HTMLElement;
  private cash: HTMLElement;
  private income: HTMLElement;
  private lvl: HTMLElement;
  private spd: HTMLElement;
  private xpBar: HTMLElement;
  private xpText: HTMLElement;
  private sta: HTMLElement;
  private staBar: HTMLElement;
  private powers: HTMLElement;
  private carry: HTMLElement;
  private prompt: HTMLElement;
  private holdBar: HTMLElement;
  private holdFill: HTMLElement;
  private toastEl: HTMLElement;
  private toastQueue: Array<{ html: string; s: number; cls: string }> = [];
  private guide: HTMLElement;
  private chase: HTMLElement;
  private arrow: HTMLElement;
  private arrowDist: HTMLElement;
  private objective: HTMLElement;
  private sneakTag: HTMLElement;
  private dayChip: HTMLElement;
  private zoneChip: HTMLElement;
  private trainPanel: HTMLElement;
  private menu: HTMLElement;
  private menuBtn: HTMLButtonElement;
  private soundBtn: HTMLButtonElement;
  readonly radarSlot: HTMLElement;
  private toastTimer = 0;
  onPause?: () => void;
  onMenu?: (a: MenuAction) => void;
  onSound?: () => boolean;
  onStopTraining?: () => void;
  private last: Record<string, string> = {};

  constructor(parent: HTMLElement, private thumb: (eggId: number) => string) {
    this.root = el('div', 'hud');
    parent.appendChild(this.root);

    // ---- left column: cash, speed, stamina, power-ups, objective
    const left = el('div', 'hud-left');
    const money = el('div', 'hud-cash pix', icon('cash', 'cash-i'));
    const mc = el('div');
    this.cash = el('b', '', '$0');
    this.income = el('small', '', '+$0/s');
    mc.append(this.cash, this.income);
    money.appendChild(mc);
    const speed = el('div', 'hud-speed pix');
    const sr = el('div', 'sr');
    this.lvl = el('b', 'lv', 'Lv 1');
    this.spd = el('span', 'sp', '6.0 m/s');
    sr.append(el('span', 'speed-i', icon('speedo')), this.lvl, this.spd);
    const xb = el('div', 'bar2 xp');
    this.xpBar = el('i');
    xb.appendChild(this.xpBar);
    this.xpText = el('small', 'xpt', '0 / 25 XP');
    speed.append(sr, xb, this.xpText);
    const stRow = el('div', 'stat', `<span class="icon st-i">${icon('stamina')}</span>`);
    this.staBar = el('div', 'bar2 sta');
    this.sta = el('i');
    this.staBar.appendChild(this.sta);
    stRow.appendChild(this.staBar);
    this.sneakTag = el('div', 'sneak-tag', `${icon('sneak')} Crouching · harder to spot`);
    this.powers = el('div', 'powers');
    this.objective = el('div', 'objective pix');
    left.append(money, speed, stRow, this.powers, this.sneakTag, this.objective);

    // ---- right column: buttons, day/night, radar
    const right = el('div', 'hud-right');
    const btns = el('div', 'hud-btns');
    const mk = (ic: string, title: string, fn: () => void, cls = 'btn sq ghost') => {
      const b = el('button', cls, icon(ic)) as HTMLButtonElement;
      b.title = title;
      b.setAttribute('aria-label', title);
      b.onclick = (e) => { e.stopPropagation(); fn(); b.blur(); };
      return b;
    };
    this.menuBtn = mk('menu', 'Menu', () => this.toggleMenu());
    this.menuBtn.classList.add('menu-btn');
    this.soundBtn = mk('sound', 'Sound (M)', () => { const on = this.onSound?.() ?? true; this.soundBtn.innerHTML = icon(on ? 'sound' : 'mute'); });
    const pause = mk('pause', 'Pause (Esc)', () => this.onPause?.(), 'btn sq');
    btns.append(this.menuBtn, this.soundBtn, pause);
    const chips = el('div', 'hud-chips');
    this.dayChip = el('div', 'day-chip');
    this.zoneChip = el('div', 'zone-chip');
    chips.append(this.dayChip, this.zoneChip);
    this.radarSlot = el('div', 'radar-slot');
    right.append(btns, chips, this.radarSlot);

    // ---- expandable menu
    this.menu = el('div', 'hud-menu pix');
    const items: Array<[MenuAction, string, string]> = [
      ['dinos', 'dino', 'Dinosaurs (I)'], ['shop', 'cart', 'Shop (U)'], ['hatchery', 'hatch', 'Hatchery'], ['quests', 'quest', 'Quests'],
      ['wheel', 'wheel', 'Lucky Wheel'], ['records', 'trophy', 'Records'], ['skins', 'shirt', 'Skins'], ['map', 'radar', 'Radar'], ['help', 'help', 'Controls (H)'],
    ];
    for (const [a, ic, label] of items) {
      const b = el('button', `mi-btn mi-${a}`, `${icon(ic)}<span>${label}</span><i class="dot"></i>`) as HTMLButtonElement;
      b.onclick = (e) => { e.stopPropagation(); this.toggleMenu(false); if (a === 'help') this.toggleGuide(); else this.onMenu?.(a); };
      this.menu.appendChild(b);
    }

    // ---- centre
    const centre = el('div', 'hud-centre');
    this.carry = el('div', 'chip pix empty', `${icon('egg')} Hands empty`);
    this.chase = el('div', 'chase-banner');
    this.arrow = el('div', 'base-arrow', `<div class="ar">${icon('arrow')}</div>`);
    this.arrowDist = el('span', 'ad');
    this.arrow.appendChild(this.arrowDist);
    centre.append(this.carry, this.chase, this.arrow);

    this.trainPanel = el('div', 'train-panel pix');
    this.prompt = el('div', 'prompt pix');
    this.holdBar = el('div', 'hold-bar');
    this.holdFill = el('i', '');
    this.holdBar.appendChild(this.holdFill);
    this.toastEl = el('div', 'toast');
    this.guide = el('div', 'guide pix hidden', `
      <div class="desk"><b>WASD</b> move · <b>Mouse</b> look · <b>Wheel</b> zoom<br>
      <b>Space</b> jump · <b>Shift</b> sprint · <b>Ctrl/C</b> crouch<br>
      <b>E</b> steal / use / train · <b>Q</b> drop egg · <b>F</b> dismount<br>
      <b>I</b> dinosaurs · <b>U</b> shop · <b>M</b> sound · <b>Tab</b> menu<br>
      <b>Esc</b> pause · <b>R</b> respawn at base · <b>H</b> help</div>
      <div class="mob">Left stick move · drag right side to look<br>
      ${icon('jump')} jump · ${icon('run')} sprint (hold) · ${icon('sneak')} crouch<br>
      ${icon('hand')} contextual action · ${icon('drop')} drop egg</div>
      <div style="margin-top:4px;opacity:.9">One hit from a dinosaur sends you home — you only lose the egg you carry.</div>`);
    this.root.append(left, right, this.menu, centre, this.trainPanel, this.prompt, this.holdBar, this.toastEl, this.guide);
    document.addEventListener('pointerdown', (e) => {
      if (this.menu.classList.contains('show') && !this.menu.contains(e.target as Node) && !this.menuBtn.contains(e.target as Node)) this.toggleMenu(false);
    });
  }

  setSound(on: boolean): void { this.soundBtn.innerHTML = icon(on ? 'sound' : 'mute'); }
  toggleGuide(force?: boolean): void { this.guide.classList.toggle('hidden', force === undefined ? undefined : !force); }
  toggleMenu(force?: boolean): void { this.menu.classList.toggle('show', force); }
  get menuOpen(): boolean { return this.menu.classList.contains('show'); }

  private set(key: string, v: string, fn: () => void): void {
    if (this.last[key] === v) return;
    this.last[key] = v;
    fn();
  }

  update(dt: number, s: HudState): void {
    this.set('cash', s.cash, () => { this.cash.textContent = s.cash; this.cash.classList.remove('pop'); void this.cash.offsetWidth; this.cash.classList.add('pop'); });
    this.set('income', s.income, () => (this.income.textContent = `+${s.income}/s`));
    this.set('lvl', String(s.level), () => { this.lvl.textContent = `Lv ${s.level}`; this.lvl.classList.remove('pop'); void this.lvl.offsetWidth; this.lvl.classList.add('pop'); });
    this.set('spd', s.speed.toFixed(1), () => (this.spd.textContent = `${s.speed.toFixed(1)} m/s`));
    this.xpBar.style.width = `${Math.max(0, Math.min(1, s.xpProgress)) * 100}%`;
    this.set('xpt', s.xpText, () => (this.xpText.textContent = s.xpText));
    this.sta.style.width = `${(s.stamina / s.maxStamina) * 100}%`;
    this.staBar.classList.toggle('low', s.stamina < 25);
    this.set('sneak', String(s.sneaking), () => this.sneakTag.classList.toggle('show', s.sneaking));
    const pk = s.powerups.map((p) => `${p.id}:${Math.ceil(p.remain)}`).join(',');
    this.set('pw', pk, () => {
      this.powers.innerHTML = s.powerups.map((p) => `<div class="pw" style="--pc:${p.color}" title="${p.label}">${icon(p.icon)}<b>${p.id === 'shield' ? '1' : Math.ceil(p.remain) + 's'}</b><i style="width:${(p.remain / p.total) * 100}%"></i></div>`).join('');
    });
    this.set('day', s.day.label, () => (this.dayChip.innerHTML = `${icon(s.day.night ? 'moon' : 'sun')} ${s.day.label}`));
    this.dayChip.classList.toggle('night', s.day.night);
    this.set('zone', s.zone, () => (this.zoneChip.textContent = s.zone));
    this.set('dots', `${s.wheelReady}|${s.questsReady}`, () => {
      this.menuBtn.classList.toggle('dot', s.wheelReady || s.questsReady > 0);
      this.menu.querySelector('.mi-wheel')?.classList.toggle('dot', s.wheelReady);
      this.menu.querySelector('.mi-quests')?.classList.toggle('dot', s.questsReady > 0);
    });
    const cid = s.mounted ? `m${s.mounted}` : String(s.carrying?.id ?? 0);
    this.set('carry', cid, () => {
      if (s.carrying) {
        this.carry.className = 'chip pix carry';
        this.carry.innerHTML = `<img src="${this.thumb(s.carrying.id)}" alt=""> ${s.carrying.name} <span style="color:${RARITY_COLORS[s.carrying.rarity]}">${s.carrying.rarity}</span>`;
      } else if (s.mounted) {
        this.carry.className = 'chip pix carry ride';
        this.carry.innerHTML = `${icon('ride')} Riding ${s.mounted}`;
      } else {
        this.carry.className = 'chip pix empty';
        this.carry.innerHTML = `${icon('egg')} Hands empty`;
      }
    });
    const ch = s.chase ? `${s.chase.name}|${s.chase.rarity}|${s.chase.speed.toFixed(1)}` : '';
    this.set('chase', ch, () => {
      this.chase.classList.toggle('show', !!s.chase);
      if (s.chase) this.chase.innerHTML = `<b class="bang">!</b> <span>${s.chase.name} <em style="color:${RARITY_COLORS[s.chase.rarity as keyof typeof RARITY_COLORS] ?? '#fff'}">${s.chase.rarity}</em> · ${s.chase.speed.toFixed(1)} m/s</span><small>One hit sends you home — run to your base!</small>`;
    });
    this.arrow.classList.toggle('show', s.baseArrow !== null);
    if (s.baseArrow !== null) {
      (this.arrow.firstElementChild as HTMLElement).style.transform = `rotate(${s.baseArrow}rad)`;
      this.set('adist', `${Math.round(s.baseDist)}${s.arrowLabel}`, () => (this.arrowDist.textContent = `${Math.round(s.baseDist)}m ${s.arrowLabel}`));
    }
    this.set('obj', s.objective, () => {
      this.objective.classList.toggle('show', !!s.objective);
      this.objective.innerHTML = s.objective ? `${icon('star')} ${s.objective}` : '';
    });
    const tk = s.training ? `${s.training.name}|${s.training.rate}|${s.training.speed.toFixed(1)}` : '';
    this.set('train', tk, () => {
      this.trainPanel.classList.toggle('show', !!s.training);
      if (s.training) {
        this.trainPanel.innerHTML = `${icon('train')}<div><b>${s.training.name} treadmill</b><small>+${s.training.rate} Speed XP/s · running ${s.training.speed.toFixed(1)} m/s</small></div><button class="btn red stop">Stop</button>`;
        (this.trainPanel.querySelector('.stop') as HTMLButtonElement).onclick = (e) => { e.stopPropagation(); this.onStopTraining?.(); };
      }
    });
    const h = s.hold ?? -1;
    this.holdBar.classList.toggle('show', h >= 0);
    if (h >= 0) this.holdFill.style.width = `${Math.round(h * 100)}%`;
    const pt = s.prompt ? `${s.prompt.key}|${s.prompt.text}` : '';
    this.set('prompt', pt, () => {
      if (s.prompt) this.prompt.innerHTML = `<span class="key desk-only">${s.prompt.key}</span><span class="key mob-only">${icon(s.prompt.icon)}</span> ${s.prompt.text}`;
      this.prompt.classList.toggle('show', !!s.prompt);
    });
    this.root.classList.toggle('in-base', s.inBase);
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

  /** Floating text anchored to a screen point (cash, XP). */
  floatText(x: number, y: number, text: string, color = '#8aff9a'): void {
    if (this.root.querySelectorAll('.float-text').length > 14) return;
    const f = el('div', 'float-text', text);
    f.style.left = `${x}px`;
    f.style.top = `${y}px`;
    f.style.color = color;
    this.root.appendChild(f);
    setTimeout(() => f.remove(), 1100);
  }

  flash(kind: 'dmg' | 'shield'): void {
    this.root.classList.remove('dmg', 'shield');
    void this.root.offsetWidth;
    this.root.classList.add(kind);
  }
}
