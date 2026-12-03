import { icon } from './Icons';
import { Economy, fmtCash, fmtNum, type TxResult } from '../economy/Economy';
import { RARITY, RARITIES, type Rarity } from '../config/RarityConfig';
import {
  TREADMILLS, ENCLOSURE_COSTS, INCUBATOR_COSTS, HATCH_SPEED, RADAR, TERRITORIES, WHEEL, MUTATIONS, EVOLUTION,
  SPEED_MILESTONES, MOUNT_SPEED, CHASE, mutationDef, xpForLevel, runSpeedForLevel, WHEEL_COOLDOWN, WHEEL_ENABLED, type PowerUpId,
} from '../config/Phase3Config';
import { getMonster, type MonsterDef } from '../monsters/MonsterRegistry';
import type { OwnedMonster, HatchEgg } from '../economy/SaveManager';
import type { Sfx } from '../core/AudioManager';
import type { Progression } from '../progression/Progression';
import { ACHIEVEMENTS } from '../progression/Progression';
import { SKINS } from '../player/Skins';

export type ShopTab = 'train' | 'park' | 'hatch' | 'radar' | 'map';
export type View =
  | { kind: 'dinos'; assignTo: number | null }
  | { kind: 'pen'; index: number }
  | { kind: 'hatchery' }
  | { kind: 'market' }
  | { kind: 'shop'; tab: ShopTab }
  | { kind: 'evolution' }
  | { kind: 'wheel' }
  | { kind: 'records' }
  | { kind: 'quests' }
  | { kind: 'skins' }
  | { kind: 'territory'; id: number }
  | { kind: 'reveal'; monster: OwnedMonster; isNew: boolean; title?: string };

const FAMILY_LABEL: Record<string, string> = {
  raptor: 'Raptor', rex: 'Big predator', horned: 'Horned', armored: 'Armored', longneck: 'Long neck',
  winged: 'Flyer', sail: 'Sail-back', aquatic: 'Swimmer', elemental: 'Elemental',
};

/**
 * Every base menu. Buttons call validated Economy transactions and the panel
 * re-renders from the saved state afterwards (no optimistic UI).
 */
export class Panels {
  readonly el: HTMLElement;
  private card: HTMLElement;
  private view: View | null = null;
  private filter = 'All';
  private sort = 'income';
  private confirm: string | null = null;
  private evoPick: string[] = [];
  private spin: { id: string; index: number; t0: number; done: boolean } | null = null;
  onOpen?: () => void;
  onClose?: () => void;
  onSfx?: (s: Sfx) => void;
  onToast?: (html: string) => void;
  onHatch?: (eggUid: string) => void;
  onRide?: (uid: string) => void;
  onPower?: (id: PowerUpId) => void;
  onSkin?: (id: number) => void;
  onEvent?: () => void;
  onEvolved?: (m: OwnedMonster) => void;
  private refreshTimer = 0;

  constructor(parent: HTMLElement, private eco: Economy, private prog: Progression, private monsterThumb: (m: { monsterId: number; mutation: string; stage: number }) => string, private eggThumb: (id: number) => string, private skinThumb: (id: number) => Promise<string>) {
    this.el = document.createElement('div');
    this.el.className = 'overlay base-panel';
    this.card = document.createElement('div');
    this.card.className = 'panel pix wide';
    this.el.appendChild(this.card);
    this.el.addEventListener('pointerdown', (e) => { if (e.target === this.el) this.close(); });
    this.card.addEventListener('click', (e) => this.onClick(e));
    this.card.addEventListener('change', (e) => this.onChange(e));
    parent.appendChild(this.el);
  }

  get isOpen(): boolean { return this.view !== null; }
  get current(): View | null { return this.view; }

  open(v: View): void {
    const wasOpen = this.isOpen;
    this.view = v;
    this.confirm = null;
    if (v.kind !== 'evolution') this.evoPick = [];
    this.render();
    this.el.classList.add('show');
    if (!wasOpen) this.onOpen?.();
  }

  close(): void {
    if (!this.view) return;
    if (this.spin && !this.spin.done) this.finishSpin(); // never lose a spin result
    this.view = null;
    this.el.classList.remove('show');
    this.onClose?.();
  }

  /** Live refresh for timers / cash while open. */
  update(dt: number): void {
    if (!this.view) return;
    if (this.view.kind === 'wheel' && this.spin && !this.spin.done) { this.animateWheel(); return; }
    this.refreshTimer -= dt;
    if (this.refreshTimer > 0) return;
    this.refreshTimer = 0.5;
    if (this.view.kind === 'hatchery' || this.view.kind === 'wheel') this.render();
    else {
      const c = this.card.querySelector('.cash-now');
      if (c) c.textContent = fmtCash(this.eco.cash);
    }
  }

  // ------------------------------------------------------------ helpers
  private header(title: string, ic: string): string {
    return `<div class="ph"><h2>${icon(ic)} ${title}</h2><div class="pcoins">${icon('cash', 'cash-i')}<b class="cash-now">${fmtCash(this.eco.cash)}</b></div><button class="btn sq ghost" data-a="close" aria-label="Close">${icon('close')}</button></div>`;
  }
  private badge(r: Rarity): string { return `<span class="rar" style="--rc:${RARITY[r].color}">${r}</span>`; }
  private mutBadge(m: OwnedMonster): string {
    const md = mutationDef(m.mutation);
    const mut = m.mutation !== 'normal' ? `<span class="rar mut" style="--rc:${md.color}">${md.name} ×${md.mult}</span>` : '';
    const evo = m.stage ? `<span class="rar evo" style="--rc:${m.stage === 2 ? '#f2c230' : '#e8e8f0'}">${EVOLUTION[m.stage].name} ×${EVOLUTION[m.stage].mult}</span>` : '';
    return mut + evo;
  }
  private buy(label: string, cost: number, a: string, extra = '', disabled = false): string {
    return `<button class="btn yellow" data-a="${a}" ${extra} ${disabled || this.eco.cash < cost ? 'disabled' : ''}>${label} · ${fmtCash(cost)}</button>`;
  }

  render(): void {
    const v = this.view;
    if (!v) return;
    let html = '';
    switch (v.kind) {
      case 'dinos': html = this.renderDinos(v.assignTo); break;
      case 'pen': html = this.renderPen(v.index); break;
      case 'hatchery': html = this.renderHatchery(); break;
      case 'market': html = this.renderMarket(); break;
      case 'shop': html = this.renderShop(v.tab); break;
      case 'evolution': html = this.renderEvolution(); break;
      case 'wheel': html = this.renderWheel(); break;
      case 'records': html = this.renderRecords(); break;
      case 'quests': html = this.renderQuests(); break;
      case 'skins': html = this.renderSkins(); break;
      case 'territory': html = this.renderTerritory(v.id); break;
      case 'reveal': html = this.renderReveal(v.monster, v.isNew, v.title); break;
    }
    const scroll = this.card.querySelector('.scroll')?.scrollTop ?? 0;
    this.card.className = `panel pix wide ${v.kind}`;
    this.card.innerHTML = html;
    const sc = this.card.querySelector('.scroll');
    if (sc) sc.scrollTop = scroll;
    if (v.kind === 'wheel') this.drawWheel();
    if (v.kind === 'skins') this.card.querySelectorAll<HTMLImageElement>('img[data-skin]').forEach((img) => { void this.skinThumb(Number(img.dataset.skin)).then((u) => (img.src = u)); });
  }

  private monsterCard(m: OwnedMonster, actions: string): string {
    const def = getMonster(m.monsterId);
    const e = this.eco.enclosureOf(m.uid);
    const ridden = this.eco.riddenUid === m.uid;
    const status = ridden ? `<span class="st on">${icon('ride')} Riding</span>` : e >= 0 ? `<span class="st on">${icon('park')} Enclosure ${e + 1}</span>` : '<span class="st">In storage</span>';
    const ride = this.eco.isRideable(m) ? ` · ${icon('ride')} ${MOUNT_SPEED[def.rarity]} m/s` : '';
    return `<div class="mcard" style="--rc:${RARITY[def.rarity].color}">
      <img src="${this.monsterThumb(m)}" alt="">
      <div class="mi"><b>${def.name}</b>${this.badge(def.rarity)}${this.mutBadge(m)}
      <div class="ms">${icon('cash', 'cash-i')} ${fmtCash(this.eco.incomeOf(m))}/s · Sells ${fmtCash(this.eco.sellValue(m))}</div>
      <div class="ms">${status} · ${FAMILY_LABEL[def.family] ?? def.family}${ride}</div></div>
      <div class="ma">${actions}</div></div>`;
  }

  private filterBar(): string {
    const filters = ['All', ...RARITIES, 'In park', 'Storage', 'Mutated'].map((f) => `<option ${f === this.filter ? 'selected' : ''}>${f}</option>`).join('');
    const sorts = [['income', 'Income'], ['sell', 'Sell value'], ['new', 'Newest']].map(([k, n]) => `<option value="${k}" ${k === this.sort ? 'selected' : ''}>${n}</option>`).join('');
    return `<label>Show <select data-f="filter">${filters}</select></label><label>Sort <select data-f="sort">${sorts}</select></label>`;
  }

  private sellButton(m: OwnedMonster): string {
    if (this.confirm === m.uid) return `<button class="btn red" data-a="sellYes" data-uid="${m.uid}">Sell for ${fmtCash(this.eco.sellValue(m))}?</button><button class="btn ghost" data-a="sellNo">Keep</button>`;
    return `<button class="btn ghost" data-a="sell" data-uid="${m.uid}">${icon('sell')} Sell</button>`;
  }

  // ------------------------------------------------------------ collection
  private renderDinos(assignTo: number | null): string {
    const list = this.eco.sortedMonsters(this.filter, this.sort);
    const title = assignTo !== null ? `Choose a dinosaur for Enclosure ${assignTo + 1}` : 'My Dinosaurs';
    let body: string;
    if (!this.eco.data.monsters.length) body = `<div class="empty-state">${icon('egg')}<p>No dinosaurs yet!<br>Steal an egg, deposit it at your base and hatch it in the <b>Hatchery</b>.</p></div>`;
    else if (!list.length) body = '<div class="empty-state"><p>No dinosaurs match this filter.</p></div>';
    else body = list.map((m) => {
      const e = this.eco.enclosureOf(m.uid);
      const ridden = this.eco.riddenUid === m.uid;
      let a = '';
      if (assignTo !== null) a = e === assignTo ? '<button class="btn" disabled>Here</button>' : `<button class="btn yellow" data-a="assign" data-uid="${m.uid}" data-t="${assignTo}" ${ridden ? 'disabled' : ''}>${e >= 0 ? 'Move here' : 'Place'}</button>`;
      else {
        a = e >= 0 ? `<button class="btn" data-a="unassign" data-t="${e}" ${ridden ? 'disabled' : ''}>To storage</button>` : `<button class="btn yellow" data-a="assignAuto" data-uid="${m.uid}">${icon('park')} To park</button>`;
        if (this.eco.isRideable(m)) a += ridden ? '<button class="btn" data-a="dismount">Dismount</button>' : `<button class="btn" data-a="ride" data-uid="${m.uid}">${icon('ride')} Ride</button>`;
      }
      return this.monsterCard(m, a);
    }).join('');
    return `${this.header(title, 'dino')}
      <div class="toolbar"><span>${this.eco.data.monsters.length}/${this.eco.capacity} dinosaurs · ${fmtCash(this.eco.incomePerSecond)}/s</span>${this.filterBar()}</div>
      <div class="scroll grid">${body}</div>`;
  }

  private renderPen(i: number): string {
    const e = this.eco.data.enclosures[i];
    if (!e.unlocked) {
      const prevLocked = i > 0 && !this.eco.data.enclosures[i - 1].unlocked;
      return `${this.header(`Enclosure ${i + 1}`, 'park')}<div class="center-box">${icon('lock', 'big-ico')}<p>This enclosure is locked.</p>
        ${prevLocked ? `<p class="muted">Unlock Enclosure ${i} first.</p>` : this.buy(`${icon('lock')} Unlock`, ENCLOSURE_COSTS[i], 'unlockE', `data-t="${i}"`)}</div>`;
    }
    const m = e.uid ? this.eco.monster(e.uid) : undefined;
    const ridden = !!m && this.eco.riddenUid === m.uid;
    const mon = m
      ? this.monsterCard(m, `<button class="btn" data-a="replace" data-t="${i}" ${ridden ? 'disabled' : ''}>Replace</button><button class="btn ghost" data-a="unassign" data-t="${i}" ${ridden ? 'disabled' : ''}>To storage</button>${this.eco.isRideable(m) ? (ridden ? '<button class="btn" data-a="dismount">Dismount</button>' : `<button class="btn" data-a="ride" data-uid="${m.uid}">${icon('ride')} Ride</button>`) : ''}`)
      : `<div class="center-box"><p>This enclosure is empty.</p><button class="btn yellow big" data-a="replace" data-t="${i}" ${this.eco.data.monsters.length ? '' : 'disabled'}>${icon('dino')} Place a dinosaur</button>${this.eco.data.monsters.length ? '' : '<p class="muted">Hatch an egg first!</p>'}</div>`;
    return `${this.header(`Enclosure ${i + 1}`, 'park')}
      <div class="tm-stats"><div><small>Income</small><b>${icon('cash', 'cash-i')} ${fmtCash(this.eco.enclosureIncome(i))}/s</b></div>${ridden ? '<div class="muted">Income paused while you ride this dinosaur.</div>' : ''}</div>
      ${mon}`;
  }

  // ------------------------------------------------------------ hatchery
  private eggState(e: HatchEgg): string {
    const st = this.eco.eggState(e);
    return st === 'READY_TO_HATCH' ? 'Ready!' : st === 'QUEUED' ? 'Queued' : st === 'INCUBATING' ? 'Incubating' : st;
  }
  private renderHatchery(): string {
    const eggs = this.eco.data.hatchery;
    const now = Date.now();
    const slots: string[] = [];
    for (let s = 0; s < INCUBATOR_COSTS.length; s++) {
      if (s >= this.eco.data.incubators) {
        slots.push(`<div class="inc locked">${icon('lock', 'big-ico')}<small>Incubator ${s + 1}</small>${s === this.eco.data.incubators ? this.buy('Unlock', INCUBATOR_COSTS[s], 'unlockInc') : ''}</div>`);
        continue;
      }
      const e = eggs.find((h) => h.slot === s);
      if (!e) { slots.push(`<div class="inc empty"><p>Empty incubator ${s + 1}</p></div>`); continue; }
      const def = getMonster(e.monsterId);
      const p = this.eco.progress(e, now);
      const remain = Math.ceil(this.eco.remainingMs(e, now) / 1000);
      const t = remain >= 60 ? `${Math.floor(remain / 60)}m ${remain % 60}s` : `${remain}s`;
      slots.push(`<div class="inc" style="--rc:${RARITY[def.rarity].color}"><img src="${this.eggThumb(e.eggId)}" alt="" class="${p > 0.3 ? 'shake' : ''}">
        ${this.badge(def.rarity)}<div class="pbar"><i style="width:${p * 100}%"></i></div>
        ${p >= 1 ? `<button class="btn yellow" data-a="hatch" data-uid="${e.uid}">${icon('hatch')} Hatch!</button>` : `<small>${this.eggState(e)} · ${t}</small>`}</div>`);
    }
    const waiting = eggs.filter((h) => h.slot === null);
    const wait = waiting.length
      ? `<h3>Egg queue (${waiting.length})</h3><div class="eggrow">${waiting.map((e) => `<div class="weg"><img src="${this.eggThumb(e.eggId)}" alt=""><small>${getMonster(e.monsterId).rarity}</small></div>`).join('')}</div>`
      : '';
    const hs = this.eco.data.hatchSpeed;
    const hsBtn = hs < HATCH_SPEED.costs.length ? this.buy(`${icon('bolt')} Faster incubation −${Math.round(HATCH_SPEED.perLevel * 100)}%`, HATCH_SPEED.costs[hs], 'hatchSpeed') : '<button class="btn" disabled>Incubation speed MAX</button>';
    return `${this.header('Hatchery', 'hatch')}<p class="muted">Eggs incubate in real time — even while you explore. Common 10s · Rare 1m · Legendary 5m · Secret 15m.</p>
      <div class="scroll"><div class="incs">${slots.join('')}</div>${wait}</div>
      <div class="row">${hsBtn}</div>
      <p class="muted">${this.eco.data.monsters.length}/${this.eco.capacity} dinosaurs in your collection</p>`;
  }

  // ------------------------------------------------------------ market
  private renderMarket(): string {
    const list = this.eco.sortedMonsters(this.filter, this.sort === 'new' ? 'new' : 'sell');
    const body = list.length ? list.map((m) => this.monsterCard(m, this.sellButton(m))).join('') : `<div class="empty-state">${icon('sell', 'big-ico')}<p>Nothing to sell yet.</p></div>`;
    return `${this.header('Dinosaur Market', 'sell')}
      <p class="muted">Sell price = rarity value × mutation × evolution. Rare, mutated or evolved dinosaurs ask for confirmation.</p>
      <div class="toolbar">${this.filterBar()}</div>
      <div class="scroll grid">${body}</div>`;
  }

  // ------------------------------------------------------------ shop
  private renderShop(tab: ShopTab): string {
    const tabs: Array<[ShopTab, string, string]> = [['train', 'treadmill', 'Treadmills'], ['park', 'park', 'Enclosures'], ['hatch', 'hatch', 'Hatchery'], ['radar', 'radar', 'Radar'], ['map', 'map', 'Territories']];
    const tb = tabs.map(([k, ic, n]) => `<button class="btn ${k === tab ? 'active' : 'ghost'}" data-a="tab" data-tab="${k}">${icon(ic)} ${n}</button>`).join('');
    let rows = '';
    const d = this.eco.data;
    const row = (ic: string, title: string, sub: string, btn: string, color = '#ffd84a') => `<div class="urow"><div class="ui" style="color:${color}">${icon(ic)}</div><div class="ud"><b>${title}</b><small>${sub}</small></div>${btn}</div>`;
    if (tab === 'train') {
      rows = TREADMILLS.map((t, i) => row('treadmill', `${t.name} treadmill`, `+${t.rate} Speed XP per second while you run on it`,
        d.treadmills[i] ? '<button class="btn" disabled>Owned</button>' : this.buy('Unlock', t.cost, 'unlockT', `data-t="${i}"`, i > 0 && !d.treadmills[i - 1]), '#' + t.accent.toString(16).padStart(6, '0'))).join('');
    } else if (tab === 'park') {
      const next = d.enclosures.findIndex((e) => !e.unlocked);
      rows = `<p class="muted">${d.enclosures.filter((e) => e.unlocked).length}/20 enclosures unlocked · each holds one dinosaur that earns cash.</p>` +
        (next >= 0 ? row('park', `Enclosure ${next + 1}`, 'One more dinosaur earning money in your park', this.buy('Unlock', ENCLOSURE_COSTS[next], 'unlockE', `data-t="${next}"`)) : row('park', 'All enclosures unlocked', 'Your park is complete!', '<button class="btn" disabled>MAX</button>'));
    } else if (tab === 'hatch') {
      const n = d.incubators;
      rows = (n < INCUBATOR_COSTS.length ? row('hatch', `Incubator ${n + 1}`, 'Incubate one more egg at the same time', this.buy('Unlock', INCUBATOR_COSTS[n], 'unlockInc')) : row('hatch', 'All 6 incubators', 'Maximum', '<button class="btn" disabled>MAX</button>')) +
        (d.hatchSpeed < HATCH_SPEED.costs.length ? row('bolt', `Incubation speed ${d.hatchSpeed + 1}`, `Eggs incubate ${Math.round(HATCH_SPEED.perLevel * 100)}% faster`, this.buy('Buy', HATCH_SPEED.costs[d.hatchSpeed], 'hatchSpeed')) : row('bolt', 'Incubation speed', 'Maximum', '<button class="btn" disabled>MAX</button>'));
    } else if (tab === 'radar') {
      rows = RADAR.map((r, i) => {
        const desc = `${r.range} m range${r.dinos ? ' · shows dinosaurs' : ''}${r.bounds ? ' · territory borders' : ''}${r.boss ? ' · boss arenas' : ''} · nests up to ${TERRITORIES[r.maxRank].rarity}`;
        return row('radar', `Radar level ${r.level}`, desc, d.radar > i ? '<button class="btn" disabled>Owned</button>' : d.radar === i ? this.buy('Upgrade', r.cost, 'radar') : '<button class="btn" disabled>Locked</button>', '#8affb0');
      }).join('');
    } else {
      rows = TERRITORIES.map((t, i) => row('map', t.name, `${t.rarity} eggs · recommended speed ${t.speed} m/s · dinosaurs up to ${CHASE[t.rarity].speed} m/s`,
        d.territories[i] ? '<button class="btn" disabled>Open</button>' : this.buy('Unlock', t.cost, 'unlockTer', `data-t="${i}"`, i > 0 && !d.territories[i - 1]), t.color)).join('');
    }
    return `${this.header('Shop', 'cart')}<div class="tabs">${tb}</div><div class="scroll">${rows}</div>
      <p class="muted">Total earned ${fmtCash(d.totalEarned)} · Park income ${fmtCash(this.eco.incomePerSecond)}/s</p>`;
  }

  private renderTerritory(i: number): string {
    const t = TERRITORIES[i];
    const d = this.eco.data;
    const prevLocked = i > 0 && !d.territories[i - 1];
    const speed = this.eco.runSpeed;
    return `${this.header(t.name, 'map')}<div class="center-box" style="--rc:${t.color}">
      <p>${this.badge(t.rarity)} eggs · guardians chase at up to <b>${CHASE[t.rarity].speed} m/s</b></p>
      <p>Recommended speed: <b>${t.speed} m/s</b> · your run speed: <b style="color:${speed >= t.speed ? '#8aff9a' : '#ffb04a'}">${speed.toFixed(1)} m/s</b></p>
      ${d.territories[i] ? '<p>Unlocked!</p>' : prevLocked ? `<p class="muted">Unlock ${TERRITORIES[i - 1].name} first.</p>` : this.buy(`${icon('lock')} Unlock territory`, t.cost, 'unlockTer', `data-t="${i}"`)}
      ${speed < t.speed && !d.territories[i] ? '<p class="muted">Train on treadmills before entering — these dinosaurs are fast!</p>' : ''}</div>`;
  }

  // ------------------------------------------------------------ evolution
  private renderEvolution(): string {
    const groups = this.eco.evolutionGroups();
    const pick = new Set(this.evoPick);
    let body = '';
    if (!groups.length) body = `<div class="empty-state">${icon('evolve', 'big-ico')}<p>Collect <b>three identical dinosaurs</b> (same species, mutation and stage) to evolve them.<br>Normal → Evolved (×4) → Supreme (×16).</p></div>`;
    else body = groups.map((g) => {
      const next = EVOLUTION[g.stage + 1];
      const sample = g.members[0];
      const cards = g.members.map((m) => `<button class="evo-pick ${pick.has(m.uid) ? 'sel' : ''}" data-a="evoPick" data-uid="${m.uid}"><img src="${this.monsterThumb(m)}" alt=""><small>${this.eco.enclosureOf(m.uid) >= 0 ? 'In park' : 'Storage'}</small></button>`).join('');
      const selHere = g.members.filter((m) => pick.has(m.uid)).length;
      return `<div class="evo-group" style="--rc:${RARITY[g.def.rarity].color}"><b>${mutationDef(sample.mutation).name !== 'Normal' ? mutationDef(sample.mutation).name + ' ' : ''}${g.stage ? EVOLUTION[g.stage].name + ' ' : ''}${g.def.name}</b> ${this.badge(g.def.rarity)}
        <div class="ms">Income ${fmtCash(this.eco.incomeOf(sample))}/s → <b>${fmtCash(this.eco.incomeOf({ ...sample, stage: (g.stage + 1) as 1 | 2 }))}/s</b> as ${next.name}</div>
        <div class="evo-row">${cards}</div>
        ${selHere === 3 ? (this.confirm === 'evo' ? `<div class="row"><button class="btn red" data-a="evoYes">Combine 3 → 1 ${next.name}? This can’t be undone</button><button class="btn ghost" data-a="evoNo">Cancel</button></div>` : `<div class="row"><button class="btn yellow big" data-a="evo">${icon('evolve')} Evolve to ${next.name}</button></div>`) : `<small class="muted">Select 3 (${selHere}/3)</small>`}</div>`;
    }).join('');
    return `${this.header('Evolution Lab', 'evolve')}<p class="muted">Evolving combines three identical dinosaurs into one stronger dinosaur with a bigger look and more income. Mutations are kept.</p><div class="scroll">${body}</div>`;
  }

  // ------------------------------------------------------------ lucky wheel
  private renderWheel(): string {
    const w = this.eco.data.wheel;
    const pending = w.pending && !w.pending.granted;
    const mins = Math.ceil((WHEEL_COOLDOWN - w.active) / 60);
    const odds = WHEEL.map((s) => `<span class="odd"><i style="background:${s.color}"></i>${s.label} <b>${+(s.p * 100).toFixed(1)}%</b></span>`).join('');
    let btn: string;
    if (!WHEEL_ENABLED) btn = '<p class="muted">The Lucky Wheel is not available on this platform.</p>';
    else if (this.spin && !this.spin.done) btn = '<button class="btn big" data-a="skipSpin">Skip animation</button>';
    else if (pending) btn = '<button class="btn yellow big" data-a="claimSpin">Claim reward</button>';
    else if (w.available >= 1) btn = `<button class="btn yellow big" data-a="spin">${icon('wheel')} Free spin!</button>`;
    else btn = `<button class="btn" disabled>Next free spin in ${mins} min of play</button>`;
    const res = this.spin?.done ? `<p class="wheel-res">You won <b>${WHEEL[this.spin.index].label}</b>!</p>` : '';
    return `${this.header('Lucky Wheel', 'wheel')}<div class="wheel-wrap"><div class="wheel-box"><canvas class="wheel-c" width="260" height="260"></canvas><i class="wheel-ptr"></i></div>
      <div class="wheel-side"><p class="muted">One free spin every 30 minutes of active play. Rewards are in-game only — no purchases, ever.</p>${res}<div class="row">${btn}</div><div class="odds">${odds}</div></div></div>`;
  }

  private wheelAngle = 0;
  private drawWheel(): void {
    const c = this.card.querySelector<HTMLCanvasElement>('.wheel-c');
    if (!c) return;
    const ctx = c.getContext('2d')!;
    const R = 126, n = WHEEL.length;
    ctx.clearRect(0, 0, 260, 260);
    ctx.save();
    ctx.translate(130, 130);
    ctx.rotate(this.wheelAngle);
    for (let i = 0; i < n; i++) {
      const a0 = (i / n) * Math.PI * 2 - Math.PI / 2, a1 = ((i + 1) / n) * Math.PI * 2 - Math.PI / 2;
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.arc(0, 0, R, a0, a1); ctx.closePath();
      ctx.fillStyle = WHEEL[i].color; ctx.fill();
      ctx.strokeStyle = '#1d1630'; ctx.lineWidth = 3; ctx.stroke();
      ctx.save();
      ctx.rotate((a0 + a1) / 2);
      ctx.fillStyle = '#fff'; ctx.font = 'bold 13px sans-serif'; ctx.textAlign = 'right';
      ctx.shadowColor = '#1d1630'; ctx.shadowBlur = 3;
      ctx.fillText(WHEEL[i].label, R - 10, 5);
      ctx.restore();
    }
    ctx.beginPath(); ctx.arc(0, 0, 18, 0, Math.PI * 2); ctx.fillStyle = '#f2c230'; ctx.fill(); ctx.stroke();
    ctx.restore();
  }
  private targetAngle(index: number): number {
    const n = WHEEL.length;
    const centre = ((index + 0.5) / n) * Math.PI * 2; // segment centre measured from the top
    return Math.PI * 2 * 5 - centre;
  }
  private animateWheel(): void {
    const s = this.spin!;
    const t = Math.min(1, (performance.now() - s.t0) / 3200);
    const ease = 1 - Math.pow(1 - t, 3);
    this.wheelAngle = this.targetAngle(s.index) * ease;
    this.drawWheel();
    if (t >= 1) this.finishSpin();
  }
  private finishSpin(): void {
    const s = this.spin;
    if (!s || s.done) return;
    s.done = true;
    this.wheelAngle = this.targetAngle(s.index);
    const reward = this.eco.grantSpin(s.id);
    if (reward) {
      if (reward.kind === 'power') this.onPower?.(reward.id);
      this.onSfx?.('hatch');
      this.onToast?.(`Lucky Wheel: ${WHEEL[s.index].label}!${reward.kind === 'egg' ? '<small>The egg was added to your Hatchery</small>' : ''}`);
      this.onEvent?.();
    }
    if (this.view?.kind === 'wheel') this.render();
  }

  // ------------------------------------------------------------ records / quests / skins
  private renderRecords(): string {
    const r = this.eco.data.records;
    const lv = this.eco.speedLevel;
    const ms = SPEED_MILESTONES.map((m) => {
      const done = r.milestones.includes(m.level);
      const can = lv >= m.level && !done;
      return `<div class="urow"><div class="ui">${icon(done ? 'check' : 'trophy')}</div><div class="ud"><b>Speed Level ${m.level}</b><small>Run speed ${runSpeedForLevel(m.level).toFixed(1)} m/s · reward ${fmtCash(m.cash)}</small></div>
        ${done ? '<button class="btn" disabled>Claimed</button>' : `<button class="btn yellow" data-a="milestone" data-t="${m.level}" ${can ? '' : 'disabled'}>Claim</button>`}</div>`;
    }).join('');
    const hist = r.history.slice(-8).reverse().map((h) => `<li>Level ${h.level} · ${new Date(h.t).toLocaleDateString()}</li>`).join('');
    return `${this.header('Personal Speed Records', 'trophy')}
      <div class="tm-stats"><div><small>Current level</small><b>${lv}</b></div><div><small>Best level</small><b>${r.bestLevel}</b></div><div><small>Top trained speed</small><b>${r.bestRun.toFixed(1)} m/s</b></div><div><small>Speed XP</small><b>${fmtNum(this.eco.data.speedXP)}</b></div><div><small>Next level at</small><b>${fmtNum(xpForLevel(lv + 1))} XP</b></div></div>
      <p class="muted">Your own records only — there are no fake leaderboards.</p>
      <div class="scroll">${ms}${hist ? `<h3>Level-ups</h3><ul class="hist">${hist}</ul>` : ''}</div>`;
  }

  private renderQuests(): string {
    const c = this.prog.ctx();
    const qs = this.prog.activeQuests();
    const quests = !this.prog.tutorialDone
      ? '<p class="muted">Finish the tutorial to unlock quests.</p>'
      : qs.length ? qs.map((q) => {
        const p = this.prog.questProgress(q, c);
        const rw = [q.reward.cash ? fmtCash(q.reward.cash) : '', q.reward.xp ? `${q.reward.xp} XP` : '', q.reward.power ? q.reward.power : ''].filter(Boolean).join(' + ');
        return `<div class="urow"><div class="ui">${icon('quest')}</div><div class="ud"><b>${q.text}</b><small>Reward: ${rw}</small><div class="pbar"><i style="width:${p * 100}%"></i></div></div>
          <button class="btn yellow" data-a="claimQ" data-q="${q.id}" ${p >= 1 ? '' : 'disabled'}>${p >= 1 ? 'Claim' : Math.floor(p * 100) + '%'}</button></div>`;
      }).join('') : '<p class="muted">All quests complete!</p>';
    const groups = new Map<string, string[]>();
    for (const a of ACHIEVEMENTS) {
      const done = this.eco.data.achievements.includes(a.id);
      const v = Math.min(a.target, c[a.key]);
      (groups.get(a.group) ?? groups.set(a.group, []).get(a.group)!).push(`<div class="ach ${done ? 'done' : ''}">${icon(done ? 'check' : 'trophy')}<div><b>${a.name}</b><small>${a.desc}${done ? '' : ` · ${fmtNum(v)}/${fmtNum(a.target)}`}</small></div></div>`);
    }
    const ach = [...groups.entries()].map(([g, l]) => `<h3>${g}</h3><div class="achs">${l.join('')}</div>`).join('');
    return `${this.header('Quests & Achievements', 'quest')}<div class="scroll"><h3>Active quests (max 3)</h3>${quests}${ach}</div>`;
  }

  private renderSkins(): string {
    const d = this.eco.data;
    const cards = SKINS.map((s) => {
      const owned = d.skins.includes(s.id);
      const eq = d.skin === s.id && d.classicVariant < 0;
      let b: string;
      if (eq) b = '<button class="btn" disabled>Equipped</button>';
      else if (owned) b = `<button class="btn yellow" data-a="equip" data-t="${s.id}">Equip</button>`;
      else if (s.speedLevel) b = `<button class="btn" data-a="buySkin" data-t="${s.id}" ${this.eco.speedLevel >= s.speedLevel ? '' : 'disabled'}>Reach Lv ${s.speedLevel}</button>`;
      else b = `<button class="btn yellow" data-a="buySkin" data-t="${s.id}" ${d.cash >= s.cost ? '' : 'disabled'}>${fmtCash(s.cost)}</button>`;
      return `<div class="skin ${eq ? 'sel' : ''} ${owned ? '' : 'locked'}"><img data-skin="${s.id}" alt=""><b>${s.name}</b>${b}</div>`;
    }).join('');
    return `${this.header('Wardrobe', 'shirt')}<p class="muted">Skins are cosmetic only. Classic explorer looks remain available in Pause → Characters.</p><div class="scroll skins">${cards}</div>`;
  }

  private renderReveal(m: OwnedMonster, isNew: boolean, title?: string): string {
    const def = getMonster(m.monsterId);
    const md = mutationDef(m.mutation);
    const free = this.eco.firstFreeEnclosure();
    const inPark = this.eco.enclosureOf(m.uid) >= 0;
    const col = m.mutation !== 'normal' ? md.color : RARITY[def.rarity].color;
    return `<div class="reveal" style="--rc:${col}">
      <div class="rays"></div>
      <small>${title ?? (isNew ? 'NEW DINOSAUR DISCOVERED!' : 'IT HATCHED!')}</small>
      <img src="${this.monsterThumb(m)}" alt="">
      <h2>${m.mutation !== 'normal' ? md.name + ' ' : ''}${m.stage ? EVOLUTION[m.stage].name + ' ' : ''}${def.name}</h2>${this.badge(def.rarity)}${this.mutBadge(m)}
      <p>${icon('cash', 'cash-i')} Earns <b>${fmtCash(this.eco.incomeOf(m))}/s</b> in an enclosure · Sells for ${fmtCash(this.eco.sellValue(m))}${this.eco.isRideable(m) ? ` · Rideable (${MOUNT_SPEED[def.rarity]} m/s)` : ''}</p>
      <div class="row">${!inPark && free >= 0 ? `<button class="btn yellow big" data-a="assign" data-uid="${m.uid}" data-t="${free}">${icon('park')} Place in Enclosure ${free + 1}</button>` : ''}
      <button class="btn big" data-a="close">Awesome!</button></div>${!inPark && free < 0 ? '<p class="muted">All enclosures are full — unlock more in the Shop.</p>' : ''}</div>`;
  }

  // ------------------------------------------------------------ actions
  private result(r: TxResult, okSfx: Sfx): boolean {
    if (r.ok) { this.onSfx?.(okSfx); this.onEvent?.(); return true; }
    this.onSfx?.('deny');
    this.onToast?.(r.reason);
    return false;
  }

  private onChange(e: Event): void {
    const t = e.target as HTMLSelectElement;
    if (t.dataset.f === 'filter') this.filter = t.value;
    if (t.dataset.f === 'sort') this.sort = t.value;
    this.render();
  }

  private onClick(e: Event): void {
    const b = (e.target as HTMLElement).closest('[data-a]') as HTMLElement | null;
    if (!b || (b as HTMLButtonElement).disabled) return;
    const a = b.dataset.a!;
    const uid = b.dataset.uid ?? '';
    const ti = Number(b.dataset.t ?? -1);
    this.onSfx?.('click');
    switch (a) {
      case 'close': this.close(); return;
      case 'tab': this.view = { kind: 'shop', tab: b.dataset.tab as ShopTab }; break;
      case 'assign':
        if (this.result(this.eco.assign(ti, uid), 'buy')) { this.onToast?.(`${getMonster(this.eco.monster(uid)!.monsterId).name} moved into Enclosure ${ti + 1}!`); this.close(); }
        return;
      case 'assignAuto': {
        const free = this.eco.firstFreeEnclosure();
        if (free < 0) { this.onSfx?.('deny'); this.onToast?.('All enclosures are full — unlock more in the Shop'); return; }
        this.result(this.eco.assign(free, uid), 'buy');
        break;
      }
      case 'unassign': this.result(this.eco.unassign(ti), 'click'); break;
      case 'replace': this.open({ kind: 'dinos', assignTo: ti }); return;
      case 'ride': this.onRide?.(uid); return;
      case 'dismount': this.onRide?.(''); this.render(); return;
      case 'unlockE': this.result(this.eco.unlockEnclosure(ti), 'buy'); break;
      case 'unlockT': this.result(this.eco.unlockTreadmill(ti), 'buy'); break;
      case 'unlockInc': this.result(this.eco.unlockIncubator(), 'buy'); break;
      case 'hatchSpeed': this.result(this.eco.buyHatchSpeed(), 'buy'); break;
      case 'radar': this.result(this.eco.upgradeRadar(), 'buy'); break;
      case 'unlockTer': if (this.result(this.eco.unlockTerritory(ti), 'buy')) this.onToast?.(`${TERRITORIES[ti].name} unlocked!`); break;
      case 'milestone': this.result(this.eco.claimMilestone(ti), 'sell'); break;
      case 'claimQ': {
        const r = this.prog.claimQuest(b.dataset.q ?? '');
        if (r) { this.onSfx?.('sell'); if (r.power) this.onPower?.(r.power); this.onEvent?.(); }
        break;
      }
      case 'equip': if (this.result(this.eco.equipSkin(ti), 'click')) this.onSkin?.(ti); break;
      case 'buySkin': if (this.result(this.eco.buySkin(ti), 'buy')) { this.eco.equipSkin(ti); this.onSkin?.(ti); } break;
      case 'sell': {
        const m = this.eco.monster(uid);
        if (m && !this.eco.needsConfirm(m)) { this.doSell(uid); break; }
        this.confirm = uid;
        break;
      }
      case 'sellNo': this.confirm = null; break;
      case 'sellYes': this.doSell(uid); this.confirm = null; break;
      case 'hatch': this.onHatch?.(uid); return;
      case 'evoPick': {
        const i = this.evoPick.indexOf(uid);
        if (i >= 0) this.evoPick.splice(i, 1);
        else {
          const m = this.eco.monster(uid);
          const k = m ? `${m.monsterId}|${m.stage}|${m.mutation}` : '';
          this.evoPick = this.evoPick.filter((u) => { const o = this.eco.monster(u); return o && `${o.monsterId}|${o.stage}|${o.mutation}` === k; });
          if (this.evoPick.length < 3) this.evoPick.push(uid);
        }
        this.confirm = null;
        break;
      }
      case 'evo': this.confirm = 'evo'; break;
      case 'evoNo': this.confirm = null; break;
      case 'evoYes': {
        const r = this.eco.evolve(this.evoPick);
        this.confirm = null;
        if ('uid' in r) { this.evoPick = []; this.onSfx?.('hatch'); this.onEvent?.(); this.onEvolved?.(r); return; }
        this.result(r, 'hatch');
        break;
      }
      case 'spin': {
        const r = this.eco.spinWheel();
        if ('index' in r) { this.spin = { id: r.id, index: r.index, t0: performance.now(), done: false }; this.onSfx?.('buy'); }
        else this.result(r, 'buy');
        break;
      }
      case 'skipSpin': this.finishSpin(); return;
      case 'claimSpin': {
        const p = this.eco.data.wheel.pending;
        if (p && !p.granted) { this.spin = { id: p.id, index: p.index, t0: 0, done: false }; this.finishSpin(); }
        return;
      }
    }
    this.render();
  }

  private doSell(uid: string): void {
    const m = this.eco.monster(uid);
    if (!m) return;
    const name = getMonster(m.monsterId).name, val = this.eco.sellValue(m);
    if (this.result(this.eco.sell(uid), 'sell')) this.onToast?.(`Sold ${name} for ${fmtCash(val)}`);
  }
}

export type { MonsterDef };
void MUTATIONS;
