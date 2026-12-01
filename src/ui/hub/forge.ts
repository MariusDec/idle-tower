import { BOSS_BY_ID } from '../../content/bosses';
import { BRANCH_NAME, FORGE } from '../../content/forge';
import type { IconId } from '../../content/icons';
import { CONSTELLATION_NAME, STARS } from '../../content/stars';
import type { EnemyId, ForgeNodeDef, StarNodeDef, StatKey, StatMod, WebNodeDef } from '../../content/types';
import { resolveStat } from '../../sim/stats';
import { STAT_LABEL } from '../build';
import { formatNumber } from '../../core/format';
import { FORGE_WEB, TEMPER_BOSS, canAfford, forgingWait, weaponOf } from '../../meta/forge';
import { ENEMY_BY_ID } from '../../content/enemies';
import { WEAPON_BY_ID } from '../../content/weapons';
import { WISHLIST_MAX } from '../../meta/automation';
import type { Profile } from '../../meta/profile';
import { STAR_WEB } from '../../meta/stars';
import { affordableLevels, type NodeState, type Web } from '../../meta/web';
import { bindLongPress } from '../longPress';
import { settled, switchRow } from '../controls';
import { motionReduced, setText } from '../dom';
import { icon, iconMarkup, iconUse } from '../icon';

const SVG_NS = 'http://www.w3.org/2000/svg';

/** Radius of ring n: wide enough that neighbours 12° apart on ring 2 never touch. */
const ringRadius = (ring: number): number => 40 + 160 * ring;
/** Node radii by type, world units. */
const RADIUS = { minor: 26, notable: 32, keystone: 36, mastery: 38 } as const;
/** Each node's tap area, world units: ≥ 42 px across at the default zoom. */
const HIT_RADIUS = 30;
/** The root's radius: the tower glyph the web grows from. */
const ROOT_RADIUS = 30;
const ZOOM = { min: 0.5, max: 2.2 };
/** A press that moves less than this is a tap, not a pan. */
const TAP_SLOP = 8;
/** Delay per link step as a purchase ripples out over the web, ms. */
const RIPPLE_STEP_MS = 70;
/** The fit never zooms out past this, so a node stays easy to tap (42 px at `HIT_RADIUS`); nor in past `FIT_MAX`. */
const FIT_MIN = 0.7;
const FIT_MAX = 1.2;
/** Room kept around the fitted nodes, px: a node's level label sits just outside it. */
const FIT_PAD = 32;
/** Gap between a node's edge and its level label, world units. */
const LABEL_GAP = 12;

/** Most levels a long press on Upgrade buys at once (playtest-fun G9e). */
export const BULK_BUY = 10;

export interface ForgeActions {
  buy(id: string): boolean;
  refund(id: string): boolean;
  /** Pin a node to the Foreman's wishlist, or unpin it (N7). Absent for a web without one. */
  pin?(id: string): boolean;
  /** The wishlist, in order, once the Foreman is owned; null before. */
  pinned?(profile: Profile): readonly string[] | null;
  /** True when the node is an owned keystone, which can be switched off and on (§11.4). Absent for a web without any. */
  switchable?(profile: Profile, id: string): boolean;
  /** True when an owned keystone is switched off. */
  off?(profile: Profile, id: string): boolean;
  /** Switch an owned keystone off, or back on. */
  toggle?(id: string): boolean;
}

/** What a web view draws, and what it calls the things it draws (§5.1, §9). */
export interface WebViewSource<N extends WebNodeDef> {
  readonly web: Web<N>;
  /** The root's class: `forge` for the Forge, `forge stars` for the Constellations. */
  readonly className: string;
  readonly title: string;
  readonly currencyIcon: IconId;
  readonly currencyName: string;
  wallet(profile: Profile): number;
  /** The first-visit line (§7.1). */
  readonly hint: string;
  readonly rootIcon: IconId;
  branchName(branch: N['branch']): string;
  /** Why a sealed node waits, in words. */
  sealLine(node: N, profile: Profile): string;
  /** True when a sealed node only waits its turn, not on a boss or a star: the line is calmer (plans/forge-weapon-pacing.md). */
  sealWait?(node: N, profile: Profile): boolean;
  /** Lines under a node's text: the Forge's weapons say what they do and what they meet (plans/forge-weapon-pacing.md). */
  extra?(node: N, profile: Profile): HTMLElement[];
  /** Levels past a node's last (the Forge's tempering, a star's ascension, N10), in words. */
  readonly beyond: {
    /** The buy button's verb past the last level. */
    readonly verb: string;
    /** The detail's word for a node past its last level. */
    readonly past: string;
    /** A maxed node that may go on later says when. */
    readonly waiting: string;
  };
}

/** A node's level, out of its last: a mastery (§9) has no last, and an ascended star (N10) counts on past it. */
function levelText(level: number, max: number): string {
  if (max === Infinity) return `${level}`;
  return level > max ? `${max}+${level - max}` : `${level}/${max}`;
}

/** A capstone's line: the next rank's rule, or, with every rank owned, the last one's. */
function rankLine(ranks: readonly string[], level: number): string {
  if (level >= ranks.length) return `Rank ${ranks.length}: ${ranks[ranks.length - 1]}`;
  return `${level === 0 ? 'Rank 1' : `Next, rank ${level + 1}`}: ${ranks[level]}`;
}

function position(n: WebNodeDef): { x: number; y: number } {
  const a = (n.angle * Math.PI) / 180;
  const r = ringRadius(n.ring);
  return { x: Math.sin(a) * r, y: -Math.cos(a) * r };
}

/** Stats a web raises in points, not by a factor: their total is what it adds to the base. */
const ADDITIVE: ReadonlySet<StatKey> = new Set(['critChance', 'critDamage', 'regen', 'armor', 'pierce']);

const signed = (v: number, s: string): string => `${v < 0 ? '−' : '+'}${s}`;

/**
 * What a stat's total from one web looks like (U8): points for what adds
 * (a keystone's ×0.5 halves them, base and all), a percentage for what
 * multiplies, or a factor once a true multiplier is in play (`asFactor`),
 * so "halved" reads ×3 → ×1.5 rather than +200% → +50%.
 */
function statTotal(key: StatKey, mods: readonly StatMod[], asFactor: boolean): string {
  const b = resolveStat(key, mods);
  if (ADDITIVE.has(key)) {
    const d = b.value - b.base;
    if (key === 'critChance' || key === 'regen') return signed(d, `${Math.abs(d * 100).toFixed(2).replace(/\.?0+$/, '')}%`);
    if (key === 'critDamage') return signed(d, `${Math.abs(d).toFixed(2).replace(/\.?0+$/, '')}×`);
    return signed(d, formatNumber(Math.round(Math.abs(d))));
  }
  const f = (1 + b.pct) * b.mult;
  if (asFactor) return `×${f >= 100 ? formatNumber(Math.round(f)) : f.toFixed(2).replace(/\.?0+$/, '')}`;
  return signed(f - 1, `${formatNumber(Math.round(Math.abs(f - 1) * 100))}%`);
}

function el<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number> = {}): SVGElementTagNameMap[K] {
  const e = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  return e;
}

/**
 * A web (§5.1): radial, around a glyph, with fog, node types and costs.
 * Drag to pan, pinch or wheel to zoom, tap a node for its card. A purchase
 * ripples out along the owned web. The Forge and the Constellations (§9)
 * are both one.
 */
export class WebView<N extends WebNodeDef> {
  readonly root: HTMLElement;
  private readonly svg: SVGSVGElement;
  private readonly world: SVGGElement;
  private readonly shards: HTMLElement;
  private readonly hint: HTMLElement;
  private readonly detail: HTMLElement;
  private readonly empty: HTMLElement;
  private readonly queue: HTMLElement;
  private readonly queueList: HTMLOListElement;
  private profile: Profile | null = null;
  private selected: string | null = null;
  private hinted: string | null = null;
  private view = { x: 0, y: 0, scale: 1 };
  private fitted = false;
  private readonly pointers = new Map<number, { x: number; y: number }>();
  private press: { x: number; y: number; moved: boolean } | null = null;
  private pinch: { d: number; scale: number } | null = null;

  constructor(host: HTMLElement, private readonly actions: ForgeActions, private readonly src: WebViewSource<N>) {
    this.root = document.createElement('div');
    this.root.className = src.className;
    this.root.innerHTML = `
      <header class="forge-head">
        <h2 class="forge-title">${src.title}</h2>
        <span class="forge-shards" aria-label="${src.currencyName}">${iconMarkup(src.currencyIcon)}<span class="forge-shards-n">0</span></span>
      </header>
      <p class="forge-hint" hidden>${src.hint}</p>
      <button type="button" class="forge-recentre" aria-label="Recentre the web">${iconMarkup('io-locate')}</button>
      <div class="forge-detail" hidden></div>
      <p class="forge-empty">Tap a node to see what it does.</p>
      <section class="forge-queue" hidden>
        <h3 class="forge-queue-title">The Foreman's queue</h3>
        <ol class="forge-queue-list"></ol>
        <p class="forge-queue-none">Pin a node and the Foreman buys it as ${src.currencyName.toLowerCase()} arrive.</p>
      </section>`;
    this.shards = this.root.querySelector('.forge-shards-n')!;
    this.hint = this.root.querySelector('.forge-hint')!;
    this.detail = this.root.querySelector('.forge-detail')!;
    // On a landscape screen the web takes the arena and the hub's panel keeps the
    // rest (plans/large-screens.md §7.2): a line in place of no card, and the queue.
    // CSS shows them only there; a phone's Forge is unchanged.
    this.empty = this.root.querySelector('.forge-empty')!;
    this.queue = this.root.querySelector('.forge-queue')!;
    this.queueList = this.root.querySelector('.forge-queue-list')!;
    this.root.querySelector('.forge-recentre')!.addEventListener('click', () => this.fit());
    // A group of buttons (A1): `application` would have a screen reader pass keys through, which the nodes no longer need.
    this.svg = el('svg', { class: 'forge-web', role: 'group', 'aria-label': `${src.title} web` });
    this.world = el('g', { class: 'forge-world' });
    this.svg.appendChild(this.world);
    this.root.insertBefore(this.svg, this.hint);
    this.bindGestures();
    host.appendChild(this.root);
  }

  /**
   * Draw the web for `profile`. `intro` highlights a first node to buy (§7.1).
   * `focusId` opens that node's card and centres it (a Next goal's tap, playtest U2).
   */
  show(profile: Profile, intro: boolean, focusId?: string): void {
    this.profile = profile;
    this.hinted = intro ? this.src.web.nextGoal(profile)?.node.id ?? null : null;
    this.hint.hidden = !intro;
    this.selected = null;
    this.fitted = false;
    this.redraw();
    this.renderDetail();
    // Fit once the view has a size (it may only just have been unhidden), then
    // focus: a fit afterwards would undo it.
    requestAnimationFrame(() => {
      this.fit();
      if (focusId) this.focus(focusId);
    });
  }

  /** Select `id` and pan so it sits at the view's centre (playtest U2). Keeps the zoom. */
  focus(id: string): void {
    if (!this.panTo(id)) return;
    this.select(id);
  }

  /** Pan so `id` sits at the view's centre, keeping the zoom. False for no such node shown. */
  private panTo(id: string): boolean {
    const n = this.src.web.node(id);
    const p = this.profile;
    if (!n || !p || this.src.web.states(p).get(id) === 'hidden') return false;
    const at = position(n);
    this.view = { ...this.view, x: -at.x * this.view.scale, y: -at.y * this.view.scale };
    this.applyView();
    return true;
  }

  /**
   * Fit what matters into view (U8): every node on show if they fit at a
   * tappable zoom; else everything but the fog; else what can be bought
   * now. Centred on what is fitted, never zoomed out past `FIT_MIN`: pan
   * and pinch show the rest.
   */
  private fit(): void {
    const w = this.svg.clientWidth;
    const h = this.svg.clientHeight;
    if (w === 0 || h === 0 || !this.profile) return;
    const states = this.src.web.states(this.profile);
    const shown = this.src.web.nodes.filter((n) => states.get(n.id) !== 'hidden');
    const sets = [
      shown,
      shown.filter((n) => states.get(n.id) !== 'fog'),
      shown.filter((n) => states.get(n.id) === 'open'),
    ];
    let box = { x0: -ROOT_RADIUS, y0: -ROOT_RADIUS, x1: ROOT_RADIUS, y1: ROOT_RADIUS };
    let scale = FIT_MAX;
    for (const set of sets) {
      const b = { x0: -ROOT_RADIUS, y0: -ROOT_RADIUS, x1: ROOT_RADIUS, y1: ROOT_RADIUS };
      for (const n of set) {
        const at = position(n);
        const r = RADIUS[n.type];
        b.x0 = Math.min(b.x0, at.x - r);
        b.x1 = Math.max(b.x1, at.x + r);
        b.y0 = Math.min(b.y0, at.y - r);
        b.y1 = Math.max(b.y1, at.y + r);
      }
      box = b;
      scale = Math.min((w - FIT_PAD * 2) / (b.x1 - b.x0), (h - FIT_PAD * 2) / (b.y1 - b.y0));
      if (scale >= FIT_MIN) break;
    }
    const s = Math.min(FIT_MAX, Math.max(FIT_MIN, scale));
    this.view = { x: -((box.x0 + box.x1) / 2) * s, y: -((box.y0 + box.y1) / 2) * s, scale: s };
    this.fitted = true;
    this.applyView();
  }

  private applyView(): void {
    const w = this.svg.clientWidth;
    const h = this.svg.clientHeight;
    const v = this.view;
    this.world.setAttribute('transform', `translate(${w / 2 + v.x} ${h / 2 + v.y}) scale(${v.scale})`);
    // The level labels keep the 12 px floor however far the web is zoomed out (A2).
    this.world.style.setProperty('--label-k', String(Math.max(1, 1 / v.scale)));
  }

  private redraw(): void {
    const p = this.profile;
    if (!p) return;
    setText(this.shards, formatNumber(this.src.wallet(p)));
    const web = this.src.web;
    const states = web.states(p);
    const links = el('g', { class: 'forge-links' });
    const nodes = el('g', { class: 'forge-nodes' });

    const linkClass = (a: NodeState, b: NodeState): string => {
      if (a === 'owned' && b === 'owned') return 'is-owned';
      if (a === 'fog' || b === 'fog' || a === 'sealed' || b === 'sealed') return 'is-fog';
      return 'is-open';
    };
    for (const n of web.nodes) {
      const s = states.get(n.id)!;
      if (s === 'hidden') continue;
      const at = position(n);
      if (n.links.length === 0) {
        links.appendChild(el('line', { class: `forge-link ${linkClass('owned', s)}`, x1: 0, y1: 0, x2: at.x, y2: at.y, 'data-a': 'root', 'data-b': n.id }));
      }
      for (const l of n.links) {
        const other = web.node(l)!;
        const so = states.get(l)!;
        if (so === 'hidden') continue;
        const to = position(other);
        links.appendChild(el('line', { class: `forge-link ${linkClass(s, so)}`, x1: at.x, y1: at.y, x2: to.x, y2: to.y, 'data-a': l, 'data-b': n.id }));
      }
      nodes.appendChild(this.node(n, s, p));
    }

    const root = el('g', { class: 'forge-root' });
    root.appendChild(el('circle', { r: ROOT_RADIUS }));
    root.appendChild(iconUse(this.src.rootIcon, ROOT_RADIUS * 1.2));
    nodes.appendChild(root);
    // A redraw replaces every node: a keyboard player's focus stays on theirs (A1).
    const active = document.activeElement;
    const focused = active instanceof SVGGElement && this.world.contains(active) ? active.dataset.id : undefined;
    this.world.replaceChildren(links, nodes);
    if (focused) this.nodeEl(focused)?.focus({ preventScroll: true });
    if (this.fitted) this.applyView();
    this.renderQueue();
  }

  private node(n: N, state: NodeState, p: Profile): SVGGElement {
    const at = position(n);
    const r = RADIUS[n.type];
    const level = this.src.web.levelOf(p, n.id);
    const classes = ['forge-node', `is-${state}`, `type-${n.type}`, `branch-${n.branch}`];
    if (state !== 'fog' && state !== 'sealed' && this.src.web.canAfford(p, n.id)) classes.push('is-affordable');
    if (level >= this.src.web.maxOf(p, n)) classes.push('is-maxed');
    if (level > n.maxLevel) classes.push('is-ascended');
    if (n.id === this.selected) classes.push('is-selected');
    if (n.id === this.hinted) classes.push('is-hinted');
    const pin = this.actions.pinned?.(p)?.indexOf(n.id) ?? -1;
    if (pin >= 0) classes.push('is-pinned');
    const off = this.actions.off?.(p, n.id) ?? false;
    if (off) classes.push('is-off');
    // A button to the keyboard and to a screen reader (A1): Tab reaches it, Enter or Space opens its card.
    const g = el('g', {
      class: classes.join(' '), transform: `translate(${at.x} ${at.y})`, 'data-id': n.id,
      tabindex: '0', role: 'button', 'aria-label': this.nodeLabel(n, state, level, p),
    });
    g.appendChild(el('circle', { class: 'forge-hit', r: Math.max(r, HIT_RADIUS) }));
    let shape: SVGElement;
    if (n.type === 'keystone') {
      const pts = Array.from({ length: 6 }, (_, i) => {
        const a = (Math.PI / 3) * i;
        return `${(Math.cos(a) * r).toFixed(1)},${(Math.sin(a) * r).toFixed(1)}`;
      }).join(' ');
      shape = el('polygon', { class: 'forge-shape', points: pts });
    } else if (n.type === 'mastery') {
      // A mastery (§9): an eight-pointed star.
      const pts = Array.from({ length: 16 }, (_, i) => {
        const a = (Math.PI / 8) * i - Math.PI / 2;
        const rr = i % 2 === 0 ? r : r * 0.72;
        return `${(Math.cos(a) * rr).toFixed(1)},${(Math.sin(a) * rr).toFixed(1)}`;
      }).join(' ');
      shape = el('polygon', { class: 'forge-shape', points: pts });
    } else {
      shape = el('circle', { class: 'forge-shape', r });
    }
    // An opaque base of the backdrop under the shape: an owned node's fill is
    // see-through, and the links behind it must not show.
    const base = shape.cloneNode() as SVGElement;
    base.setAttribute('class', 'forge-base');
    g.append(base, shape);
    if (n.type === 'notable') g.appendChild(el('circle', { class: 'forge-ring', r: r - 5 }));
    if (state === 'fog') {
      const t = el('text', { class: 'forge-unknown', 'text-anchor': 'middle', 'dominant-baseline': 'central' });
      t.textContent = '?';
      g.appendChild(t);
    } else if (state === 'sealed') {
      g.appendChild(iconUse('io-lock-closed', r * 1.1));
    } else {
      g.appendChild(iconUse(n.icon, r * 1.1));
      if (n.maxLevel > 1) {
        // On the side away from the root: the ring's neighbours sit to either
        // side, and the next ring is a full step out.
        const a = (n.angle * Math.PI) / 180;
        const d = r + LABEL_GAP * (1 + 0.4 * Math.abs(Math.sin(a)));
        const t = el('text', {
          class: 'forge-level', x: (Math.sin(a) * d).toFixed(1), y: (-Math.cos(a) * d).toFixed(1),
          'text-anchor': 'middle', 'dominant-baseline': 'central',
        });
        t.textContent = levelText(level, n.maxLevel);
        g.appendChild(t);
      }
    }
    // The Foreman's wishlist (N7): its place in the queue, on a tag over the node.
    if (pin >= 0) {
      // A flat accent badge (plans/visual-identity.md §5.3), its width from the digits.
      const label = `#${pin + 1}`;
      const w = 10 + label.length * 7;
      g.appendChild(el('rect', { class: 'forge-pin-badge', x: -w / 2, y: -r - 20, width: w, height: 16, rx: 8 }));
      const t = el('text', { class: 'forge-pin', y: -r - 12, 'text-anchor': 'middle', 'dominant-baseline': 'central' });
      t.textContent = label;
      g.appendChild(t);
    }
    // A keystone switched off (§11.4): struck through, and tagged under the node.
    if (off) {
      g.appendChild(el('line', { class: 'forge-off-slash', x1: -r * 0.7, y1: r * 0.7, x2: r * 0.7, y2: -r * 0.7 }));
      const t = el('text', { class: 'forge-off', y: r + 14, 'text-anchor': 'middle', 'dominant-baseline': 'central' });
      t.textContent = 'OFF';
      g.appendChild(t);
    } else if (this.actions.switchable?.(p, n.id)) {
      // Switched on, it says so in the same place: a scan finds every switch.
      const t = el('text', { class: 'forge-on', y: r + 14, 'text-anchor': 'middle', 'dominant-baseline': 'central' });
      t.textContent = 'ON';
      g.appendChild(t);
    }
    return g;
  }

  /**
   * A node as a screen reader reads it (A1): "Sharpened, Might minor, level 1
   * of 5, 14 shards"; "Unknown node" in the fog; a sealed one by what it waits for.
   */
  private nodeLabel(n: N, state: NodeState, level: number, p: Profile): string {
    if (state === 'fog') return `Unknown ${n.type}, ${this.src.branchName(n.branch)}`;
    if (state === 'sealed') return `${n.name}. ${this.src.sealLine(n, p)}`;
    const web = this.src.web;
    const max = web.maxOf(p, n);
    const parts = [n.name, `${this.src.branchName(n.branch)} ${n.type}`];
    if (n.maxLevel > 1) parts.push(max === Infinity ? `level ${level}` : `level ${level} of ${max}`);
    if (level < max) {
      parts.push(`${formatNumber(web.cost(n, level, p))} ${this.src.currencyName.toLowerCase()}`);
    } else {
      parts.push(n.maxLevel > 1 ? 'maxed' : 'owned');
    }
    if (this.actions.off?.(p, n.id)) parts.push('switched off');
    return parts.join(', ');
  }

  /**
   * The Foreman's wishlist (N7), in the order it buys: each row selects its
   * node. Hidden before the Foreman, and for a web without one.
   */
  private renderQueue(): void {
    const p = this.profile;
    const pinned = p ? this.actions.pinned?.(p) ?? null : null;
    this.queue.hidden = pinned === null;
    if (!p || pinned === null) return;
    const web = this.src.web;
    const rows = pinned.flatMap((id, i) => {
      const n = web.node(id);
      if (!n) return [];
      const li = document.createElement('li');
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `forge-queue-item branch-${n.branch}${id === this.selected ? ' is-selected' : ''}`;
      b.dataset.id = id;
      const place = document.createElement('span');
      place.className = 'forge-queue-place';
      place.textContent = `#${i + 1}`;
      const name = document.createElement('span');
      name.className = 'forge-queue-name';
      name.textContent = n.name;
      const level = document.createElement('span');
      level.className = 'forge-queue-level';
      level.textContent = levelText(web.levelOf(p, id), web.maxOf(p, n));
      b.append(place, icon(n.icon), name, level);
      b.addEventListener('click', () => this.select(id));
      li.append(b);
      return [li];
    });
    this.queueList.replaceChildren(...rows);
    this.queueList.hidden = rows.length === 0;
    this.queue.querySelector<HTMLElement>('.forge-queue-none')!.hidden = rows.length > 0;
  }

  /** The card for the selected node: what it does, what it costs, Buy or Refund. */
  private renderDetail(): void {
    // The old card's hold-to-buy goes with it: its window listeners must not pile up.
    this.unbindBulk?.();
    this.unbindBulk = null;
    const p = this.profile;
    const id = this.selected;
    this.empty.hidden = !!(p && id);
    if (!p || !id) {
      this.detail.hidden = true;
      return;
    }
    const web = this.src.web;
    const n = web.node(id)!;
    const state = web.states(p).get(id)!;
    this.detail.replaceChildren();
    this.detail.className = `forge-detail branch-${n.branch}`;
    const head = document.createElement('div');
    head.className = 'forge-detail-head';
    const name = document.createElement('h3');
    const kind = document.createElement('p');
    kind.className = 'forge-detail-kind';
    const typeName = n.type[0].toUpperCase() + n.type.slice(1);
    if (state === 'fog') {
      head.append(icon('io-lock-closed'));
      name.textContent = `Unknown ${n.type}`;
      kind.textContent = this.src.branchName(n.branch);
      head.append(name);
      const text = document.createElement('p');
      text.className = 'forge-detail-text';
      text.textContent = 'Buy a node next to it to reveal it.';
      this.detail.append(head, kind, text);
      this.detail.hidden = false;
      return;
    }
    if (state === 'sealed') {
      // Sealed (§5.1): what it is shows; it waits for its boss, or its star (§9).
      head.append(icon('io-lock-closed'));
      name.textContent = n.name;
      head.append(name);
      kind.textContent = `${this.src.branchName(n.branch)} · ${typeName}`;
      const text = document.createElement('p');
      text.className = 'forge-detail-text';
      text.textContent = n.text;
      const seal = document.createElement('p');
      seal.className = 'forge-detail-seal';
      seal.textContent = this.src.sealLine(n, p);
      if (this.src.sealWait?.(n, p)) seal.classList.add('is-wait');
      this.detail.append(head, kind, text, ...(this.src.extra?.(n, p) ?? []), seal);
      this.detail.hidden = false;
      return;
    }
    const level = web.levelOf(p, id);
    const switchable = this.actions.switchable?.(p, id) ?? false;
    const off = switchable && (this.actions.off?.(p, id) ?? false);
    if (off) this.detail.classList.add('is-off');
    head.append(icon(n.icon));
    name.textContent = n.name;
    head.append(name);
    const step = n.ranks ? ` · Rank ${level} of ${n.maxLevel}` : n.maxLevel > 1 ? ` · Level ${levelText(level, n.maxLevel)}` : '';
    kind.textContent = `${this.src.branchName(n.branch)} · ${typeName}${step}${switchable ? (off ? ' · Off' : ' · On') : ''}`;
    const text = document.createElement('p');
    text.className = 'forge-detail-text';
    // A capstone (plans/mastery-capstones.md) shows the rule its next rank brings, or its last once all are owned.
    text.textContent = n.ranks ? rankLine(n.ranks, level) : n.text;
    const total = this.totals(p, n, level);
    const actions = document.createElement('div');
    actions.className = 'forge-detail-actions';
    const max = web.maxOf(p, n);
    if (level < max) {
      const cost = web.cost(n, level, p);
      const buy = document.createElement('button');
      buy.type = 'button';
      // A secondary: Begin run is the screen's one primary (plans/visual-identity.md §4.1).
      const affordable = web.canAfford(p, id);
      buy.className = `btn forge-buy${affordable ? ' is-affordable' : ''}`;
      buy.disabled = !affordable;
      // A verb on every button (AGENTS.md, playtest U8): "Buy ◆ 8", "Upgrade ◆ 1.50K".
      const verb = level >= n.maxLevel ? this.src.beyond.verb : level > 0 ? 'Upgrade' : 'Buy';
      buy.innerHTML = `<span class="forge-buy-verb">${verb}</span>${iconMarkup(this.src.currencyIcon)}<span>${formatNumber(cost)}</span>`;
      buy.setAttribute('aria-label', `${verb} for ${formatNumber(cost)} ${this.src.currencyName.toLowerCase()}`);
      buy.addEventListener('click', () => {
        // The click a long press leaves behind is swallowed by the helper; this is a plain tap.
        if (!buy.classList.contains('is-long-press')) this.buy(id);
      });
      if (!web.isBuyable(p, id)) buy.disabled = true;
      actions.append(buy);
      // Hold to buy many (playtest-fun G9e): up to BULK_BUY levels, as many as the wallet holds.
      const many = buy.disabled ? 0 : affordableLevels(web, p, id, BULK_BUY);
      if (many > 1) {
        buy.title = `Hold to buy ${many} levels`;
        this.unbindBulk = bindLongPress(buy, { onLongPress: () => this.buyMany(id) });
      }
      // Short of the cost: say how far, never a red "can't" (plans/visual-identity.md §8.3).
      const short = cost - this.src.wallet(p);
      if (web.isBuyable(p, id) && short > 0) {
        const togo = document.createElement('span');
        togo.className = 'forge-detail-togo';
        togo.textContent = `Not enough ${this.src.currencyName.toLowerCase()} yet · ${formatNumber(short)} to go`;
        actions.append(togo);
      }
    } else {
      const done = document.createElement('span');
      done.className = 'forge-detail-done';
      // A minor that goes on later (tempering, or ascension once the sky is whole) says so.
      done.textContent = web.canAscend(n) ? `Maxed · ${this.src.beyond.waiting}` : n.maxLevel > 1 ? 'Maxed' : 'Owned';
      // A keystone's switch (§11.4) says it all; the "Owned" would only crowd it.
      if (!switchable) actions.append(done);
    }
    if (switchable) {
      // The switch slides first; the detail (its "· Off", the preview) redraws once the thumb lands.
      const sw = switchRow('Use in runs', !off, () => {
        if (!this.actions.toggle?.(id)) {
          // Refused: the thumb goes back.
          sw.setAttribute('aria-checked', String(sw.getAttribute('aria-checked') !== 'true'));
          return;
        }
        this.redraw();
        const focused = document.activeElement === sw;
        settled(sw, () => {
          this.renderDetail();
          if (focused) this.detail.querySelector<HTMLElement>('.switch-row')?.focus({ preventScroll: true });
        });
      });
      sw.setAttribute('aria-label', `${n.name}: use in runs`);
      actions.append(sw);
    }
    // The Foreman (N7): pin it, and the Forge buys it as shards arrive.
    const pinned = this.actions.pinned?.(p) ?? null;
    if (pinned && this.actions.pin && level < max) {
      const at = pinned.indexOf(id);
      const pin = document.createElement('button');
      pin.type = 'button';
      pin.className = 'btn forge-pin-btn';
      pin.setAttribute('aria-pressed', String(at >= 0));
      pin.textContent = at >= 0 ? `Unpin #${at + 1}` : 'Pin';
      pin.disabled = at < 0 && pinned.length >= WISHLIST_MAX;
      pin.addEventListener('click', () => {
        if (this.actions.pin?.(id)) {
          this.redraw();
          this.renderDetail();
        }
      });
      actions.append(pin);
    }
    if (web.canRefund(p, id)) {
      const refund = document.createElement('button');
      refund.type = 'button';
      refund.className = 'btn forge-refund';
      refund.textContent = 'Refund';
      refund.addEventListener('click', () => {
        if (this.actions.refund(id)) {
          this.redraw();
          this.renderDetail();
        }
      });
      actions.append(refund);
    }
    // Tempering or ascension (N10): what each level past the last does, once it may go on.
    if (level >= n.maxLevel && web.maxOf(p, n) === Infinity && web.canAscend(n)) {
      const steps = web.statMods(n, n.maxLevel + 1).filter((m) => m.mult !== undefined);
      text.textContent = `${n.text} ${this.src.beyond.past}: each level past ${n.maxLevel}, ${steps.map((m) => `${STAT_LABEL[m.key]} ×${m.mult!.toFixed(2)}`).join(', ')}.`;
    }
    const note: HTMLElement[] = [];
    if (off) {
      const p2 = document.createElement('p');
      p2.className = 'forge-detail-off';
      p2.textContent = 'Switched off: still yours, but no run feels it until you switch it back on.';
      note.push(p2);
    }
    this.detail.append(head, kind, text, ...(this.src.extra?.(n, p) ?? []), ...(total ? [total] : []), ...note, actions);
    this.detail.hidden = false;
  }

  /**
   * The web's total on each stat this node raises (U8), now and after its
   * next level: "Forge total · Damage +60% → +75%". For an owned keystone,
   * now and with it switched the other way (§11.4). A keystone switched off
   * counts for nothing. Null for a node with no stat.
   */
  private totals(p: Profile, n: N, level: number): HTMLElement | null {
    const keys = [...new Set(n.effects.flatMap((e) => (e.kind === 'stat' ? [e.mod.key] : [])))];
    if (keys.length === 0) return null;
    const web = this.src.web;
    const switchable = this.actions.switchable?.(p, n.id) ?? false;
    const off = (id: string): boolean => this.actions.off?.(p, id) ?? false;
    const mods = (extra: number, flip: boolean): StatMod[] => {
      const out: StatMod[] = [];
      for (const { node, level: l } of web.ownedNodes(p)) {
        if (off(node.id) !== (flip && node.id === n.id)) continue;
        out.push(...web.statMods(node, l + (node.id === n.id ? extra : 0)));
      }
      if (level === 0 && extra > 0) out.push(...web.statMods(n, extra));
      return out;
    };
    const now = mods(0, false);
    const next = switchable ? mods(0, true) : level < web.maxOf(p, n) ? mods(1, false) : null;
    const line = document.createElement('p');
    line.className = 'forge-detail-total';
    line.textContent = `${this.src.title} total · ` + keys.map((k) => {
      const asFactor = [now, next].some((m) => m !== null && resolveStat(k, m).mult !== 1);
      const a = statTotal(k, now, asFactor);
      return `${STAT_LABEL[k]} ${next ? `${a} → ${statTotal(k, next, asFactor)}` : a}`;
    }).join(' · ') + (switchable ? (off(n.id) ? ' (if on)' : ' (if off)') : '');
    return line;
  }

  /**
   * A long press on Upgrade (playtest-fun G9e): buys level after level, up to
   * BULK_BUY, while the wallet holds; then redraws once, and says how many.
   */
  /** The open card's hold-to-buy binding (G9e), released when the card redraws. */
  private unbindBulk: (() => void) | null = null;

  private buyMany(id: string): void {
    let n = 0;
    while (n < BULK_BUY && this.actions.buy(id)) n++;
    if (n === 0) return;
    this.redraw();
    this.renderDetail();
    this.focusCard(id);
    this.ripple(id);
    const said = document.createElement('p');
    said.className = 'forge-detail-bulk';
    said.setAttribute('role', 'status');
    said.textContent = `Bought ${n} level${n === 1 ? '' : 's'}`;
    this.detail.querySelector('.forge-detail-actions')?.append(said);
  }

  private buy(id: string): void {
    if (!this.actions.buy(id)) return;
    if (this.hinted) {
      this.hinted = null;
      this.hint.hidden = true;
    }
    // The card redraws its buttons: a keyboard player keeps their place (A1).
    const inCard = this.detail.contains(document.activeElement);
    this.redraw();
    this.renderDetail();
    if (inCard) this.focusCard(id);
    this.ripple(id);
  }

  /** Focus the open card's buy button, or else its first control, or else the node itself (A1). */
  private focusCard(id: string): void {
    const target = this.detail.querySelector<HTMLElement>('.forge-buy:not(:disabled)')
      ?? this.detail.querySelector<HTMLElement>('button:not(:disabled), [role="switch"]')
      ?? this.nodeEl(id);
    target?.focus({ preventScroll: true });
  }

  private nodeEl(id: string): SVGGElement | null {
    return [...this.world.querySelectorAll<SVGGElement>('.forge-node')].find((g) => g.dataset.id === id) ?? null;
  }

  /** The purchase ripple (§10.3): a ring from the node, then the owned web lights outward. */
  private ripple(id: string): void {
    if (motionReduced()) return;
    const at = position(this.src.web.node(id)!);
    const ring = el('circle', { class: 'forge-ripple', cx: at.x, cy: at.y, r: RADIUS.notable });
    this.world.appendChild(ring);
    ring.addEventListener('animationend', () => ring.remove());
    // Breadth-first over owned nodes, so the flash travels along the web.
    const p = this.profile!;
    const dist = new Map<string, number>([[id, 0]]);
    const queue = [id];
    while (queue.length > 0) {
      const cur = queue.shift()!;
      for (const nb of this.src.web.neighbours(cur)) {
        if (dist.has(nb) || this.src.web.levelOf(p, nb) === 0) continue;
        dist.set(nb, dist.get(cur)! + 1);
        queue.push(nb);
      }
    }
    for (const line of this.world.querySelectorAll<SVGLineElement>('.forge-link.is-owned')) {
      const a = dist.get(line.dataset.a ?? '');
      const b = dist.get(line.dataset.b ?? '');
      if (a === undefined && b === undefined) continue;
      line.style.animationDelay = `${Math.min(a ?? Infinity, b ?? Infinity) * RIPPLE_STEP_MS}ms`;
      line.classList.add('is-flash');
    }
  }

  /**
   * The back button (and Escape): close the open node's card. False when none
   * is open. Focus inside the card goes back to its node (A1).
   */
  back(): boolean {
    if (this.selected === null) return false;
    const id = this.selected;
    const inCard = this.detail.contains(document.activeElement);
    this.select(null);
    if (inCard) this.nodeEl(id)?.focus({ preventScroll: true });
    return true;
  }

  private select(id: string | null): void {
    this.selected = id;
    for (const g of this.world.querySelectorAll<SVGGElement>('.forge-node')) {
      g.classList.toggle('is-selected', g.dataset.id === id);
    }
    for (const b of this.queueList.querySelectorAll<HTMLElement>('.forge-queue-item')) {
      b.classList.toggle('is-selected', b.dataset.id === id);
    }
    this.renderDetail();
  }

  // ── Gestures: one pointer pans (or taps), two pinch ─────────────────────

  private bindGestures(): void {
    const svg = this.svg;
    // The keyboard (A1): Enter or Space on a node opens its card and moves to
    // its buy button; Escape is the app's back, which closes the card (`back`).
    svg.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      const g = (e.target as Element | null)?.closest?.<SVGGElement>('.forge-node');
      const id = g?.dataset.id;
      if (!id) return;
      e.preventDefault();
      this.select(id);
      this.focusCard(id);
    });
    // A node reached by Tab is panned into view; one focused by a tap is not (the web would jump under the finger).
    svg.addEventListener('focusin', (e) => {
      const g = (e.target as Element | null)?.closest?.<SVGGElement>('.forge-node');
      if (!g?.dataset.id || !g.matches(':focus-visible')) return;
      const box = g.getBoundingClientRect();
      const view = svg.getBoundingClientRect();
      const inside = box.left >= view.left && box.right <= view.right && box.top >= view.top && box.bottom <= view.bottom;
      if (!inside) this.panTo(g.dataset.id);
    });
    svg.addEventListener('pointerdown', (e) => {
      svg.setPointerCapture(e.pointerId);
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (this.pointers.size === 1) this.press = { x: e.clientX, y: e.clientY, moved: false };
      if (this.pointers.size === 2) {
        const [a, b] = [...this.pointers.values()];
        this.pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), scale: this.view.scale };
        if (this.press) this.press.moved = true;
      }
    });
    svg.addEventListener('pointermove', (e) => {
      const prev = this.pointers.get(e.pointerId);
      if (!prev) return;
      const next = { x: e.clientX, y: e.clientY };
      this.pointers.set(e.pointerId, next);
      if (this.pinch && this.pointers.size === 2) {
        const [a, b] = [...this.pointers.values()];
        this.zoomTo(this.pinch.scale * (Math.hypot(a.x - b.x, a.y - b.y) / Math.max(1, this.pinch.d)));
        return;
      }
      if (this.press && !this.press.moved && Math.hypot(next.x - this.press.x, next.y - this.press.y) > TAP_SLOP) {
        this.press.moved = true;
      }
      if (this.press?.moved) {
        this.view.x += next.x - prev.x;
        this.view.y += next.y - prev.y;
        this.applyView();
      }
    });
    const end = (e: PointerEvent): void => {
      if (!this.pointers.delete(e.pointerId)) return;
      if (this.pointers.size < 2) this.pinch = null;
      if (this.pointers.size > 0) return;
      const press = this.press;
      this.press = null;
      if (!press || press.moved || e.type === 'pointercancel') return;
      const hit = document.elementFromPoint(e.clientX, e.clientY)?.closest<SVGGElement>('.forge-node');
      this.select(hit?.dataset.id ?? null);
    };
    svg.addEventListener('pointerup', end);
    svg.addEventListener('pointercancel', end);
    svg.addEventListener('wheel', (e) => {
      e.preventDefault();
      this.zoomTo(this.view.scale * Math.exp(-e.deltaY * 0.0015));
    }, { passive: false });
    window.addEventListener('resize', () => { if (this.fitted) this.applyView(); });
  }

  private zoomTo(scale: number): void {
    const s = Math.min(ZOOM.max, Math.max(ZOOM.min, scale));
    // Zoom about the view centre: the pan offset scales with it.
    const k = s / this.view.scale;
    this.view = { x: this.view.x * k, y: this.view.y * k, scale: s };
    this.applyView();
  }
}

/** The Forge (§5.1): paid in shards, sealed by bosses and, for a mastery, by its star. */
export class ForgeView extends WebView<ForgeNodeDef> {
  constructor(host: HTMLElement, actions: ForgeActions) {
    super(host, actions, {
      web: FORGE_WEB,
      className: 'forge',
      title: 'Forge',
      currencyIcon: 'io-diamond',
      currencyName: 'Shards',
      wallet: (p) => p.shards,
      hint: 'Spend shards on the web. Every node applies from your next run.',
      rootIcon: 'heart-tower',
      branchName: (b) => BRANCH_NAME[b],
      sealLine: (n, p) => {
        if (n.type === 'mastery') return `Sealed — light ${n.name} in the Crown.`;
        // One weapon at a time (plans/forge-weapon-pacing.md): the newest weapon is still being tried.
        const wait = forgingWait(p, n);
        if (wait) return `Forging — carry ${WEAPON_BY_ID[wait.weapon].name} in ${wait.runs} more run${wait.runs === 1 ? '' : 's'} first.`;
        return `Sealed — defeat ${n.sealed ? BOSS_BY_ID[n.sealed].name : 'its boss'}.`;
      },
      sealWait: (n, p) => forgingWait(p, n) !== null,
      extra: (n, p) => weaponLines(n, p),
      beyond: { verb: 'Temper', past: 'Tempered', waiting: `tempers once ${BOSS_BY_ID[TEMPER_BOSS].name} falls` },
    });
  }
}

/**
 * A weapon node's card (plans/forge-weapon-pacing.md): what the weapon does,
 * and the enemies already met that it answers, or that blunt it. Enemies not
 * yet met stay unnamed, so the card spoils nothing.
 */
function weaponLines(n: ForgeNodeDef, p: Profile): HTMLElement[] {
  const id = weaponOf(n);
  if (!id) return [];
  const w = WEAPON_BY_ID[id];
  const out: HTMLElement[] = [];
  const line = (cls: string, words: string): void => {
    const el = document.createElement('p');
    el.className = cls;
    el.textContent = words;
    out.push(el);
  };
  line('forge-detail-weapon', w.text);
  const met = (ids: readonly string[] | undefined): string[] => (ids ?? []).filter((e) => p.seenEnemies.includes(e)).map((e) => ENEMY_BY_ID[e as EnemyId].name);
  const strong = met(w.counters);
  const weak = met(w.weakAgainst);
  if (strong.length > 0) line('forge-detail-match is-strong', `Strong against: ${strong.join(', ')}.`);
  if (weak.length > 0) line('forge-detail-match is-weak', `Blunted by: ${weak.join(', ')}.`);
  return out;
}

/** The Constellations (§9): Act 2's web, paid in Starlight. */
export class StarsView extends WebView<StarNodeDef> {
  constructor(host: HTMLElement, actions: ForgeActions) {
    super(host, actions, {
      web: STAR_WEB,
      className: 'forge stars',
      title: 'Constellations',
      currencyIcon: 'round-star',
      currencyName: 'Starlight',
      wallet: (p) => p.starlight,
      hint: 'Clear regions at new heat, and descend the Abyss, for Starlight. Spend it here.',
      rootIcon: 'star-swirl',
      branchName: (b) => CONSTELLATION_NAME[b],
      sealLine: () => 'Sealed.',
      beyond: { verb: 'Ascend', past: 'Ascended', waiting: 'ascends once every star is lit' },
    });
  }
}

/** True when some node can be bought now: the Forge tab shows a dot. */
export function forgeBadge(profile: Profile): boolean {
  return FORGE.some((n) => canAfford(profile, n.id));
}

/** True when some star can be lit now: the Stars tab shows a dot. */
export function starsBadge(profile: Profile): boolean {
  return STARS.some((n) => STAR_WEB.canAfford(profile, n.id));
}
