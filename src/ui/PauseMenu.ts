import { CHARACTER_VARIANTS } from '../player/CharacterVariants';
import { EGG_TYPES, RARITY_COLORS } from '../entities/EggTypes';

import type { Settings } from '../economy/SaveManager';
import { MONSTERS } from '../monsters/MonsterRegistry';
export type { Settings };

type Tab = 'chars' | 'eggs' | 'monsters' | 'settings' | 'controls';

/** Pause overlay with character select, egg gallery, settings and controls. */
export class PauseMenu {
  readonly el: HTMLElement;
  private body: HTMLElement;
  private tab: Tab = 'chars';
  private tabs: Record<Tab, HTMLButtonElement>;
  isOpen = false;
  onResume?: () => void;
  onSelectCharacter?: (id: number) => void;
  onSettings?: (s: Settings) => void;
  onReset?: () => void;

  constructor(
    parent: HTMLElement,
    private settings: Settings,
    private charThumb: (id: number) => Promise<string>,
    private eggThumb: (id: number) => string,
    private discovered: () => Set<number>,
    private currentChar: () => number,
  ) {
    this.el = document.createElement('div');
    this.el.className = 'overlay';
    const panel = document.createElement('div');
    panel.className = 'panel pix';
    panel.innerHTML = `<h2>Paused</h2>`;
    const actions = document.createElement('div');
    actions.className = 'row';
    const resume = this.btn('▶ Resume', 'btn yellow', () => this.onResume?.());
    const reset = this.btn('↺ Reset character', 'btn', () => { this.onReset?.(); this.onResume?.(); });
    actions.append(resume, reset);
    const tabs = document.createElement('div');
    tabs.className = 'tabs';
    this.tabs = {
      chars: this.btn('Explorers', 'btn ghost', () => this.show('chars')),
      eggs: this.btn('Eggs', 'btn ghost', () => this.show('eggs')),
      monsters: this.btn('Monsters', 'btn ghost', () => this.show('monsters')),
      settings: this.btn('Settings', 'btn ghost', () => this.show('settings')),
      controls: this.btn('Controls', 'btn ghost', () => this.show('controls')),
    };
    tabs.append(...Object.values(this.tabs));
    this.body = document.createElement('div');
    panel.append(actions, tabs, this.body);
    this.el.appendChild(panel);
    this.el.addEventListener('pointerdown', (e) => { if (e.target === this.el) this.onResume?.(); });
    parent.appendChild(this.el);
  }

  private btn(label: string, cls: string, fn: () => void): HTMLButtonElement {
    const b = document.createElement('button');
    b.className = cls;
    b.textContent = label;
    b.onclick = fn;
    return b;
  }

  open(tab?: Tab): void {
    this.isOpen = true;
    this.el.classList.add('show');
    this.show(tab ?? this.tab);
  }
  close(): void {
    this.isOpen = false;
    this.el.classList.remove('show');
  }

  show(tab: Tab): void {
    this.tab = tab;
    for (const [k, b] of Object.entries(this.tabs)) b.classList.toggle('active', k === tab);
    this.body.innerHTML = '';
    if (tab === 'chars') this.renderChars();
    if (tab === 'eggs') this.renderEggs();
    if (tab === 'monsters') this.renderMonsters();
    if (tab === 'settings') this.renderSettings();
    if (tab === 'controls') this.renderControls();
  }

  private renderChars(): void {
    const grid = document.createElement('div');
    grid.className = 'grid';
    const cur = this.currentChar();
    for (const v of CHARACTER_VARIANTS) {
      const card = document.createElement('div');
      card.className = 'card' + (v.id === cur ? ' sel' : '');
      const img = document.createElement('img');
      img.alt = v.name;
      card.append(img, document.createTextNode(v.name));
      card.onclick = () => {
        this.onSelectCharacter?.(v.id);
        grid.querySelectorAll('.card').forEach((c) => c.classList.remove('sel'));
        card.classList.add('sel');
      };
      grid.appendChild(card);
      this.charThumb(v.id).then((src) => { img.src = src; });
    }
    this.body.appendChild(grid);
  }

  private renderEggs(): void {
    const found = this.discovered();
    const info = document.createElement('p');
    info.style.cssText = 'margin:0 0 10px;font-weight:700';
    info.textContent = `Discovered ${found.size} / ${EGG_TYPES.length}. Stash eggs to discover new species — the nest refills with random eggs.`;
    const grid = document.createElement('div');
    grid.className = 'grid';
    for (const e of EGG_TYPES) {
      const has = found.has(e.id);
      const card = document.createElement('div');
      card.className = 'card' + (has ? '' : ' locked');
      card.innerHTML = `<img alt=""><div>${has ? e.name : '???'}</div><div class="r" style="color:${RARITY_COLORS[e.rarity]}">#${String(e.id).padStart(2, '0')} ${e.rarity}</div>`;
      (card.querySelector('img') as HTMLImageElement).src = this.eggThumb(e.id);
      grid.appendChild(card);
    }
    this.body.append(info, grid);
  }

  monsterThumb?: (id: number) => string;
  discoveredMonsters?: () => Set<number>;
  onResetProgress?: () => void;

  private renderMonsters(): void {
    const found = this.discoveredMonsters?.() ?? new Set<number>();
    const info = document.createElement('p');
    info.style.cssText = 'margin:0 0 10px;font-weight:700';
    info.textContent = `Hatched ${found.size} / ${MONSTERS.length} dinosaur species (including the three bosses).`;
    const grid = document.createElement('div');
    grid.className = 'grid';
    for (const m of MONSTERS) {
      const has = found.has(m.id);
      const card = document.createElement('div');
      card.className = 'card' + (has ? '' : ' locked');
      card.innerHTML = `<img alt=""><div>${has ? m.name : '???'}</div><div class="r" style="color:${RARITY_COLORS[m.rarity]}">#${String(m.id).padStart(2, '0')} ${m.rarity}</div>`;
      const img = card.querySelector('img') as HTMLImageElement;
      if (has && this.monsterThumb) {
        const id = m.id;
        setTimeout(() => { img.src = this.monsterThumb!(id); }, 10);
      } else img.src = this.eggThumb(m.eggId);
      grid.appendChild(card);
    }
    this.body.append(info, grid);
  }

  private renderSettings(): void {
    const s = this.settings;
    const wrap = document.createElement('div');
    const emit = () => this.onSettings?.({ ...s });
    const range = (label: string, min: number, max: number, step: number, get: () => number, set: (v: number) => void) => {
      const row = document.createElement('label');
      row.className = 'setting';
      const out = document.createElement('span');
      const inp = document.createElement('input');
      inp.type = 'range'; inp.min = String(min); inp.max = String(max); inp.step = String(step); inp.value = String(get());
      out.textContent = `${label}: ${get().toFixed(2)}`;
      inp.oninput = () => { set(Number(inp.value)); out.textContent = `${label}: ${Number(inp.value).toFixed(2)}`; emit(); };
      row.append(out, inp);
      wrap.appendChild(row);
    };
    const toggle = (label: string, get: () => boolean, set: (v: boolean) => void) => {
      const row = document.createElement('label');
      row.className = 'setting';
      const inp = document.createElement('input');
      inp.type = 'checkbox'; inp.checked = get();
      inp.onchange = () => { set(inp.checked); emit(); };
      row.append(document.createTextNode(label), inp);
      wrap.appendChild(row);
    };
    range('Camera sensitivity', 0.3, 2.5, 0.05, () => s.sensitivity, (v) => (s.sensitivity = v));
    range('Render resolution', 0.5, 1, 0.05, () => s.renderScale, (v) => (s.renderScale = v));
    toggle('Invert camera Y', () => s.invertY, (v) => (s.invertY = v));
    toggle('Shadows', () => s.shadows, (v) => (s.shadows = v));
    toggle('Camera shake (hard landings)', () => s.cameraShake, (v) => (s.cameraShake = v));
    toggle('Walk instead of run (keyboard)', () => s.walkToggle, (v) => (s.walkToggle = v));
    toggle('Sound effects', () => s.sfx, (v) => (s.sfx = v));
    toggle('Chase music', () => s.music, (v) => (s.music = v));
    toggle('Reduce effects (particles, fireflies)', () => s.reduceFx, (v) => (s.reduceFx = v));
    range('Touch button size', 0.75, 1.3, 0.05, () => s.buttonScale, (v) => (s.buttonScale = v));
    const reset = this.btn('Reset all progress', 'btn red', () => {
      if (reset.dataset.confirm) { this.onResetProgress?.(); reset.textContent = 'Progress reset'; return; }
      reset.dataset.confirm = '1';
      reset.textContent = 'Tap again to erase cash, speed & dinosaurs';
    });
    reset.style.marginTop = '12px';
    wrap.appendChild(reset);
    this.body.appendChild(wrap);
  }

  private renderControls(): void {
    const d = document.createElement('div');
    d.innerHTML = `
      <h3 style="margin:4px 0">Desktop</h3>
      <div class="controls-list">
        <div><span class="key">W A S D</span> / arrows — move</div>
        <div><span class="key">Mouse</span> — rotate camera (click to lock)</div>
        <div><span class="key">Wheel</span> — zoom</div>
        <div><span class="key">Space</span> — jump (hold for higher)</div>
        <div><span class="key">Shift</span> — sprint (uses stamina)</div>
        <div><span class="key">Ctrl</span> / <span class="key">C</span> — crouch &amp; sneak (quieter, harder to spot)</div>
        <div><span class="key">E</span> — steal egg / use station / train / stop training</div>
        <div><span class="key">I</span> — dinosaurs · <span class="key">U</span> — shop · <span class="key">Tab</span> — menu · <span class="key">M</span> — sound</div>
        <div><span class="key">Q</span> — drop egg · <span class="key">F</span> — dismount (celebrate when on foot)</div>
        <div><span class="key">G</span> wave</div>
        <div><span class="key">X</span> — toggle walk / run</div>
        <div><span class="key">R</span> — respawn at base</div>
        <div><span class="key">Esc</span> — pause & release mouse</div>
        <div><span class="key">H</span> — help · <span class="key">\`</span> debug</div>
      </div>
      <h3 style="margin:12px 0 4px">Mobile</h3>
      <div class="controls-list">
        <div>Left side — drag to move (joystick)</div>
        <div>Right side — swipe to look around</div>
        <div>Jump · Sprint (hold) · Crouch (toggle) buttons</div>
        <div>Action button — its icon shows what it does (steal, deposit, train, hatch…)</div>
        <div>Drop button — let go of the egg · Blue button — dismount / stop training</div>
        <div>Menu (top right) — dinosaurs, shop, quests, wheel, records, skins, radar</div>
      </div>`;
    this.body.appendChild(d);
  }
}
