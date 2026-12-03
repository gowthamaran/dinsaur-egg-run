import { icon } from './Icons';
import { Economy, fmt, type TxResult } from '../economy/Economy';
import { TREADMILL_LEVELS, TREADMILL_SLOT_COST, UPGRADES, INCUBATOR_SLOTS, type UpgradeId } from '../economy/EconomyConfig';
import { RARITY, RARITIES } from '../config/RarityConfig';
import { getMonster, type MonsterDef } from '../monsters/MonsterRegistry';
import type { OwnedMonster } from '../economy/SaveManager';
import type { Sfx } from '../core/AudioManager';

type View =
  | { kind: 'inventory'; assignTo: number | null }
  | { kind: 'treadmill'; index: number }
  | { kind: 'hatchery' }
  | { kind: 'market' }
  | { kind: 'shop' }
  | { kind: 'reveal'; monster: OwnedMonster; isNew: boolean };

const FAMILY_LABEL: Record<string, string> = {
  raptor: 'Small predator', rex: 'Large predator', horned: 'Horned', armored: 'Armored', longneck: 'Long neck',
  winged: 'Winged', sail: 'Sail-back', aquatic: 'Aquatic', elemental: 'Elemental',
};

/**
 * All modal base panels: Monster collection, Treadmill, Hatchery, Market,
 * Upgrade shop and the hatch reveal. Every button calls a validated Economy
 * transaction; the panel re-renders from the saved state afterwards.
 */
export class Panels {
  readonly el: HTMLElement;
  private card: HTMLElement;
  private view: View | null = null;
  private filter = 'All';
  private sort = 'income';
  private confirmSell: string | null = null;
  onOpen?: () => void;
  onClose?: () => void;
  onSfx?: (s: Sfx) => void;
  onToast?: (html: string) => void;
  private refreshTimer = 0;

  constructor(parent: HTMLElement, private eco: Economy, private monsterThumb: (id: number) => string, private eggThumb: (id: number) => string) {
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
    this.confirmSell = null;
    this.render();
    this.el.classList.add('show');
    if (!wasOpen) this.onOpen?.();
  }

  close(): void {
    if (!this.view) return;
    this.view = null;
    this.el.classList.remove('show');
    this.onClose?.();
  }

  /** Live refresh for progress bars / income while open. */
  update(dt: number): void {
    if (!this.view) return;
    this.refreshTimer -= dt;
    if (this.refreshTimer > 0) return;
    this.refreshTimer = 0.5;
    if (this.view.kind === 'hatchery') this.render();
    else {
      const c = this.card.querySelector('.coins-now');
      if (c) c.textContent = fmt(this.eco.coins);
    }
  }

  // ------------------------------------------------------------ rendering
  private header(title: string, ic: string): string {
    return `<div class="ph"><h2>${icon(ic)} ${title}</h2><div class="pcoins">${icon('coin', 'coin-i')}<b class="coins-now">${fmt(this.eco.coins)}</b></div><button class="btn sq ghost" data-a="close" aria-label="Close">${icon('close')}</button></div>`;
  }

  render(): void {
    const v = this.view;
    if (!v) return;
    let html = '';
    if (v.kind === 'inventory') html = this.renderInventory(v.assignTo);
    else if (v.kind === 'treadmill') html = this.renderTreadmill(v.index);
    else if (v.kind === 'hatchery') html = this.renderHatchery();
    else if (v.kind === 'market') html = this.renderMarket();
    else if (v.kind === 'shop') html = this.renderShop();
    else if (v.kind === 'reveal') html = this.renderReveal(v.monster, v.isNew);
    const scroll = this.card.querySelector('.scroll')?.scrollTop ?? 0;
    this.card.className = `panel pix wide ${v.kind}`;
    this.card.innerHTML = html;
    const sc = this.card.querySelector('.scroll');
    if (sc) sc.scrollTop = scroll;
  }

  private badge(def: MonsterDef): string {
    return `<span class="rar" style="--rc:${RARITY[def.rarity].color}">${def.rarity}</span>`;
  }

  private monsterCard(m: OwnedMonster, actions: string): string {
    const def = getMonster(m.monsterId);
    const t = this.eco.assignedTreadmill(m.uid);
    const status = t >= 0 ? `<span class="st on">${icon('treadmill')} Treadmill ${t + 1}</span>` : '<span class="st">Resting</span>';
    return `<div class="mcard" style="--rc:${RARITY[def.rarity].color}">
      <img src="${this.monsterThumb(def.id)}" alt="">
      <div class="mi"><b>${def.name}</b>${this.badge(def)}
      <div class="ms">${icon('coin', 'coin-i')} ${fmt(def.incomePerSecond)}/s · Sells ${fmt(def.sellValue)}</div>
      <div class="ms">${status} · Lv ${m.level} · ${FAMILY_LABEL[def.family] ?? def.family}</div></div>
      <div class="ma">${actions}</div></div>`;
  }

  private renderInventory(assignTo: number | null): string {
    const list = this.eco.sortedMonsters(this.filter, this.sort);
    const filters = ['All', ...RARITIES, 'Assigned', 'Unassigned'].map((f) => `<option ${f === this.filter ? 'selected' : ''}>${f}</option>`).join('');
    const sorts = [['income', 'Income'], ['sell', 'Sell value'], ['new', 'Newest']].map(([k, n]) => `<option value="${k}" ${k === this.sort ? 'selected' : ''}>${n}</option>`).join('');
    const title = assignTo !== null ? `Choose a monster for Treadmill ${assignTo + 1}` : 'My Monsters';
    let body = '';
    if (!this.eco.data.monsters.length) {
      body = `<div class="empty-state">${icon('egg')}<p>No monsters yet!<br>Steal an egg from a nest, bring it home and hatch it in the <b>Hatchery</b>.</p></div>`;
    } else if (!list.length) body = '<div class="empty-state"><p>No monsters match this filter.</p></div>';
    else body = list.map((m) => {
      const t = this.eco.assignedTreadmill(m.uid);
      let a = '';
      if (assignTo !== null) a = t === assignTo ? '<button class="btn" disabled>Running</button>' : `<button class="btn yellow" data-a="assign" data-uid="${m.uid}" data-t="${assignTo}">${t >= 0 ? 'Move here' : 'Assign'}</button>`;
      else {
        a = t >= 0 ? `<button class="btn" data-a="unassign" data-t="${t}">Remove</button>` : `<button class="btn yellow" data-a="assignAuto" data-uid="${m.uid}">Assign</button>`;
        a += this.sellButton(m);
      }
      return this.monsterCard(m, a);
    }).join('');
    return `${this.header(title, 'dino')}
      <div class="toolbar"><span>${this.eco.data.monsters.length}/${this.eco.capacity} monsters</span>
      <label>Show <select data-f="filter">${filters}</select></label>
      <label>Sort <select data-f="sort">${sorts}</select></label></div>
      <div class="scroll grid">${body}</div>`;
  }

  private sellButton(m: OwnedMonster): string {
    const def = getMonster(m.monsterId);
    if (this.confirmSell === m.uid) return `<button class="btn red" data-a="sellYes" data-uid="${m.uid}">Sell for ${fmt(def.sellValue)}?</button><button class="btn ghost" data-a="sellNo">No</button>`;
    return `<button class="btn ghost" data-a="sell" data-uid="${m.uid}">${icon('coin', 'coin-i')} Sell</button>`;
  }

  private renderTreadmill(i: number): string {
    const t = this.eco.data.treadmills[i];
    if (!t.unlocked) {
      const cost = TREADMILL_SLOT_COST[i];
      const prevLocked = i > 0 && !this.eco.data.treadmills[i - 1].unlocked;
      return `${this.header(`Treadmill ${i + 1}`, 'treadmill')}
        <div class="center-box">${icon('lock', 'big-ico')}<p>This treadmill slot is locked.</p>
        ${prevLocked ? `<p class="muted">Unlock Treadmill ${i} first.</p>` : `<button class="btn yellow big" data-a="unlockT" data-t="${i}" ${this.eco.coins < cost ? 'disabled' : ''}>${icon('coin', 'coin-i')} Unlock for ${fmt(cost)}</button>`}</div>`;
    }
    const lvl = TREADMILL_LEVELS[t.level - 1];
    const next = TREADMILL_LEVELS[t.level];
    const m = t.monsterUid ? this.eco.monster(t.monsterUid) : undefined;
    const inc = this.eco.treadmillIncome(i);
    const up = next
      ? `<button class="btn yellow" data-a="upgradeT" data-t="${i}" ${this.eco.coins < next.cost ? 'disabled' : ''}>${icon('bolt')} Level ${next.level} · ×${next.mult} — ${fmt(next.cost)}</button>`
      : '<button class="btn" disabled>Max level!</button>';
    const levels = TREADMILL_LEVELS.map((l) => `<i class="${l.level <= t.level ? 'on' : ''}" title="Lv${l.level} ×${l.mult}"></i>`).join('');
    const mon = m
      ? `${this.monsterCard(m, `<button class="btn" data-a="replace" data-t="${i}">Replace</button><button class="btn ghost" data-a="unassign" data-t="${i}">Remove</button>`)}`
      : `<div class="center-box"><p>No monster running here.</p><button class="btn yellow big" data-a="replace" data-t="${i}" ${this.eco.data.monsters.length ? '' : 'disabled'}>${icon('dino')} Assign a monster</button>${this.eco.data.monsters.length ? '' : '<p class="muted">Hatch an egg first!</p>'}</div>`;
    return `${this.header(`Treadmill ${i + 1}`, 'treadmill')}
      <div class="tm-stats"><div><small>Income</small><b>${icon('coin', 'coin-i')} ${fmt(inc)}/s</b></div><div><small>Level ${t.level}</small><b>×${lvl.mult}</b></div><div class="lvbar">${levels}</div></div>
      ${mon}<div class="row">${up}</div>`;
  }

  private renderHatchery(): string {
    const eggs = this.eco.data.hatchery;
    const now = Date.now();
    const slots = [];
    for (let s = 0; s < INCUBATOR_SLOTS; s++) {
      const e = eggs.find((h) => h.slot === s);
      if (!e) { slots.push('<div class="inc empty"><p>Empty incubator</p></div>'); continue; }
      const def = getMonster(e.monsterId);
      const p = this.eco.progress(e, now);
      const remain = Math.max(0, Math.ceil((e.durationMs * (1 - p)) / 1000));
      slots.push(`<div class="inc" style="--rc:${RARITY[def.rarity].color}"><img src="${this.eggThumb(e.eggId)}" alt="" class="${p > 0.3 ? 'shake' : ''}">
        ${this.badge(def)}<div class="pbar"><i style="width:${p * 100}%"></i></div>
        ${p >= 1 ? `<button class="btn yellow" data-a="hatch" data-uid="${e.uid}">${icon('star')} Hatch!</button>` : `<small>${remain}s left</small>`}</div>`);
    }
    const waiting = eggs.filter((h) => h.slot === null);
    const wait = waiting.length
      ? `<h3>Waiting eggs (${waiting.length})</h3><div class="eggrow">${waiting.map((e) => `<div class="weg"><img src="${this.eggThumb(e.eggId)}" alt=""><small>${getMonster(e.monsterId).rarity}</small></div>`).join('')}</div>`
      : '';
    return `${this.header('Hatchery', 'egg')}<p class="muted">Deposited eggs incubate here automatically. Rarer eggs take longer.</p>
      <div class="incs">${slots.join('')}</div>${wait}
      <p class="muted">${this.eco.data.monsters.length}/${this.eco.capacity} monsters in your collection</p>`;
  }

  private renderMarket(): string {
    const list = this.eco.sortedMonsters(this.filter, 'sell');
    const body = list.length
      ? list.map((m) => this.monsterCard(m, this.sellButton(m))).join('')
      : `<div class="empty-state">${icon('coin', 'big-ico')}<p>Nothing to sell yet.</p></div>`;
    const filters = ['All', ...RARITIES, 'Assigned', 'Unassigned'].map((f) => `<option ${f === this.filter ? 'selected' : ''}>${f}</option>`).join('');
    return `${this.header('Monster Market', 'coin')}
      <p class="muted">Sell monsters for coins. Selling a monster that is on a treadmill removes it (income stops).</p>
      <div class="toolbar"><label>Show <select data-f="filter">${filters}</select></label></div>
      <div class="scroll grid">${body}</div>`;
  }

  private renderShop(): string {
    const rows = (Object.keys(UPGRADES) as UpgradeId[]).map((id) => {
      const u = UPGRADES[id];
      const lvl = this.eco.data.upgrades[id];
      const max = lvl >= u.costs.length;
      const cost = max ? 0 : u.costs[lvl];
      const pips = u.costs.map((_, i) => `<i class="${i < lvl ? 'on' : ''}"></i>`).join('');
      return `<div class="urow"><div class="ui">${icon(id === 'income' ? 'coin' : id === 'speed' ? 'run' : id === 'stamina' ? 'stamina' : 'bag')}</div>
        <div class="ud"><b>${u.name}</b><small>${u.desc} ${u.per} per level</small><div class="lvbar">${pips}</div></div>
        ${max ? '<button class="btn" disabled>MAX</button>' : `<button class="btn yellow" data-a="upgrade" data-u="${id}" ${this.eco.coins < cost ? 'disabled' : ''}>${icon('coin', 'coin-i')} ${fmt(cost)}</button>`}</div>`;
    }).join('');
    const tms = this.eco.data.treadmills.map((t, i) => (t.unlocked ? '' : `<div class="urow"><div class="ui">${icon('treadmill')}</div><div class="ud"><b>Treadmill slot ${i + 1}</b><small>Run one more monster for income</small></div>
      <button class="btn yellow" data-a="unlockT" data-t="${i}" ${this.eco.coins < TREADMILL_SLOT_COST[i] || (i > 0 && !this.eco.data.treadmills[i - 1].unlocked) ? 'disabled' : ''}>${icon('coin', 'coin-i')} ${fmt(TREADMILL_SLOT_COST[i])}</button></div>`)).filter(Boolean).slice(0, 2).join('');
    return `${this.header('Upgrade Shop', 'bolt')}<div class="scroll">${rows}${tms}</div>
      <p class="muted">Total earned: ${fmt(this.eco.data.totalEarned)} coins · Income ${fmt(this.eco.incomePerSecond)}/s</p>`;
  }

  private renderReveal(m: OwnedMonster, isNew: boolean): string {
    const def = getMonster(m.monsterId);
    const free = this.eco.data.treadmills.findIndex((t) => t.unlocked && !t.monsterUid);
    return `<div class="reveal" style="--rc:${RARITY[def.rarity].color}">
      <div class="rays"></div>
      <small>${isNew ? 'NEW MONSTER DISCOVERED!' : 'IT HATCHED!'}</small>
      <img src="${this.monsterThumb(def.id)}" alt="">
      <h2>${def.name}</h2>${this.badge(def)}
      <p>${icon('coin', 'coin-i')} Earns <b>${fmt(def.incomePerSecond)}/s</b> on a treadmill · Sells for ${fmt(def.sellValue)}</p>
      <div class="row">${free >= 0 ? `<button class="btn yellow big" data-a="assign" data-uid="${m.uid}" data-t="${free}">${icon('treadmill')} Put on Treadmill ${free + 1}</button>` : ''}
      <button class="btn big" data-a="close">Awesome!</button></div></div>`;
  }

  // ------------------------------------------------------------ actions
  private result(r: TxResult, okSfx: Sfx): boolean {
    if (r.ok) { this.onSfx?.(okSfx); return true; }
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
      case 'assign':
        if (this.result(this.eco.assign(ti, uid), 'buy')) { this.onToast?.(`${getMonster(this.eco.monster(uid)!.monsterId).name} is running on Treadmill ${ti + 1}!`); this.close(); }
        return;
      case 'assignAuto': {
        const free = this.eco.data.treadmills.findIndex((t) => t.unlocked && !t.monsterUid);
        if (free < 0) { this.onSfx?.('deny'); this.onToast?.('All treadmills are busy — unlock or free one first'); return; }
        this.result(this.eco.assign(free, uid), 'buy');
        break;
      }
      case 'unassign': this.result(this.eco.unassign(ti), 'click'); break;
      case 'replace': this.open({ kind: 'inventory', assignTo: ti }); return;
      case 'unlockT': this.result(this.eco.unlockTreadmill(ti), 'buy'); break;
      case 'upgradeT': this.result(this.eco.upgradeTreadmill(ti), 'buy'); break;
      case 'upgrade': this.result(this.eco.buyUpgrade(b.dataset.u as UpgradeId), 'buy'); break;
      case 'sell': this.confirmSell = uid; break;
      case 'sellNo': this.confirmSell = null; break;
      case 'sellYes': {
        const m = this.eco.monster(uid);
        const name = m ? getMonster(m.monsterId).name : '';
        const val = m ? getMonster(m.monsterId).sellValue : 0;
        if (this.result(this.eco.sell(uid), 'sell')) this.onToast?.(`Sold ${name} for ${fmt(val)} coins`);
        this.confirmSell = null;
        break;
      }
      case 'hatch': this.onHatch?.(uid); return;
    }
    this.render();
  }

  onHatch?: (eggUid: string) => void;
}
