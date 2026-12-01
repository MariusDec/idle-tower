import type { Profile } from '../../meta/profile';
import { formatDuration, formatNumber } from '../../core/format';
import { bossDown, hubUnlocks, inAbyss, inRush, selectedFrame, selectedRegion, type HubUnlocks } from '../../meta/collection';
import { act2Playable, hubUnlocksFor, type Plan } from '../../meta/plan';
import { RUSH_STAGES } from '../../content/rush';
import { BOSS_WAVE } from '../../sim/systems/waves';
import { hubGoal } from '../../meta/goals';
import { heat } from '../../meta/pacts';
import type { PactId, RelicId, TrimId } from '../../content/types';
import { setStyle, setText, toggleClass } from '../dom';
import { icon, iconMarkup } from '../icon';
import type { IconId } from '../../content/icons';
import { CollectionView } from './collection';
import { FeatsView, featsBadge } from './feats';
import { ForgeView, StarsView, forgeBadge, starsBadge } from './forge';
import { MapView, type MapSpread } from './map';
import { PactsView } from './pacts';
import { ContractsView } from './contracts';
import { boardOpen } from '../../meta/contracts';
import { TacticsView } from './tactics';
import { OmenView } from './omen';
import { omenDot, omenOpen } from '../../meta/omen';
import { automations, tacticsKey } from '../../meta/automation';
import { explainersFor } from '../../meta/explainers';
import { canSwitch, isSwitchedOff } from '../../meta/forge';
import { firstPaint, navigate, type NavDirection } from '../pageNav';
import { currentForm, onFormChange } from '../../app/formFactor';

/**
 * The hub's views. A tab exists only once its view is unlocked (R3);
 * Tactics, Pacts, Contracts and the Omen have no tab: they open from the
 * home view once the Tactician is owned, once Act 2 opens (§9, and the
 * Daily Omen with it, plans/late-game/11), and once the board opens
 * (plans/late-game/10 §2).
 */
export type HubView = 'home' | 'forge' | 'map' | 'collection' | 'feats' | 'stars' | 'tactics' | 'pacts' | 'contracts' | 'omen';

/** Everything the hub can ask the app to do. */
export interface HubActions {
  start(): void;
  buy(id: string): boolean;
  refund(id: string): boolean;
  /** Pin a Forge node to the Foreman's wishlist, or unpin it (N7). */
  pin(id: string): boolean;
  /** Switch an owned keystone off, or back on (§11.4). */
  toggleKeystone(id: string): boolean;
  /** The first time the Forge opens (§7.1): the app records the lesson. */
  forgeOpened(): boolean;
  selectRegion(index: number): void;
  /** Start the next descent at an Abyss waypoint (plans/late-game/08 §4.4). */
  chooseWaypoint(floor: number): void;
  /** Begin a Trial (N5): the next run, at once. */
  trial(id: string): void;
  toggleRelic(id: RelicId): boolean;
  toggleCursed(id: RelicId): boolean;
  compareCursed(out: RelicId, id: RelicId, done: () => void): void;
  selectFrame(id: string): void;
  toggleTrim(trim: TrimId): void;
  claim(id: string): number;
  claimAll(): number;
  /** The Tactician's lists under a key (§6.2, U7); null drops the key's own. */
  setTactics(key: string, lists: { order: readonly string[]; never: readonly string[] } | null): void;
  /** Light a Constellation node (§9). */
  buyStar(id: string): boolean;
  /** Set a pact's rank for the next run (§9). */
  setPact(id: PactId, rank: number): boolean;
  /** Take a contract (plans/late-game/10): its run starts at once. */
  takeContract(id: string): void;
  /** Reroll a contract, free. */
  rerollContract(id: string): boolean;
  /** Pin a contract to the Next line, or unpin it. */
  pinContract(id: string): boolean;
  /** Start day `n`'s Daily Omen (plans/late-game/11): its scored try if free, else practice. */
  omen(n: number): void;
  /** Put a line on the clipboard (a result to send a friend). */
  copy(text: string): Promise<boolean>;
  /** Open the settings (§10.1: behind the gear). */
  settings(): void;
  /** The plan the player is on (plans/monetization.md): what the tabs and the Map show. */
  plan(): Plan;
  /** The store's price, for the Map's locked card; null while unknown. */
  price(): string | null;
  /** Open the paywall (the Map's locked card). */
  paywall(): void;
  /**
   * A view opened, or its "?" was pressed (§7.1): the app tells its
   * explainers, unread ones only unless `asked`, after `wait` ms.
   */
  explain(view: HubView, asked: boolean, wait: number): void;
  /**
   * CSS px of the stage the hub covers on its right: the docked panel's
   * width on an `expanded` stage (plans/large-screens.md §7.2), else 0. The
   * app hands it to the camera, so the backdrop tower centres in the rest.
   */
  cover?(px: number): void;
}

/**
 * How long an explainer waits on the Map's light spreading (§7.3, 1.6 s);
 * past the Act 1 ending's card (`App#ending`, 2.4 s), which then goes first.
 */
const SPREAD_MS = 2600;

/** Tabs in the order they unlock and sit (§10.1). */
const TABS: readonly { view: Exclude<HubView, 'home' | 'tactics' | 'pacts' | 'contracts' | 'omen'>; label: string; icon: IconId }[] = [
  { view: 'forge', label: 'Forge', icon: 'io-hammer' },
  { view: 'map', label: 'Map', icon: 'io-map' },
  { view: 'collection', label: 'Collection', icon: 'io-library' },
  { view: 'feats', label: 'Feats', icon: 'io-trophy' },
  { view: 'stars', label: 'Stars', icon: 'io-sparkles' },
];

/** The tab bar's order, the Tower first: a page change to a tab on the right slides forward. */
const TAB_ORDER: readonly HubView[] = ['home', ...TABS.map((t) => t.view)];

/** The pages with no tab: they open over the page they came from. */
const isPushed = (v: HubView): boolean => !TAB_ORDER.includes(v);

/**
 * Which way a page change slides. Tabs go by tab order. Tactics, Pacts,
 * Contracts and the Omen open over the page they came from (a push), and
 * leaving one for the Tower lifts it off (a back).
 */
function direction(from: HubView, to: HubView): NavDirection {
  const tab = (v: HubView): boolean => TAB_ORDER.includes(v);
  if (!tab(to)) return 'forward';
  if (!tab(from)) return to === 'home' ? 'backward' : 'forward';
  return TAB_ORDER.indexOf(to) > TAB_ORDER.indexOf(from) ? 'forward' : 'backward';
}

/** A tab: its glyph over its label (plans/visual-identity.md §5.2). */
function tabButton(view: HubView, label: string, glyph: IconId): HTMLButtonElement {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'hub-tab';
  b.setAttribute('role', 'tab');
  b.dataset.view = view;
  b.innerHTML = `<span class="hub-tab-icon">${iconMarkup(glyph)}</span><span class="hub-tab-label">${label}</span>`;
  return b;
}

/**
 * The hub (§10.1): the home view (title, shards, best wave, the next run's
 * frame and region, and one Next goal line) and, as they unlock, the
 * Forge, Map, Collection and Feats behind bottom tabs. The Run button is
 * always on screen.
 */
/** The hub's line under the title (playtest-fun G9d): Act 1's, until the Blight falls. */
export function hubTagline(profile: Profile): string {
  return bossDown(profile, 'blight') ? 'The Blight has fallen. Past it, the Wake.' : 'The Blight is closing in. Hold the light.';
}

export class HubScreen {
  private readonly root: HTMLElement;
  private readonly home: HTMLElement;
  private readonly shards: HTMLElement;
  private readonly best: HTMLElement;
  private readonly bestLabel: HTMLElement;
  private readonly loadout: HTMLButtonElement;
  private readonly loadoutValue: HTMLElement;
  private readonly eyebrow: HTMLElement;
  /** The line under the title (playtest-fun G9d): Act 1's, or the Wake's once the Blight has fallen. */
  private readonly tagline: HTMLElement;
  private readonly goal: HTMLElement;
  private readonly goalIcon: HTMLElement;
  private readonly goalText: HTMLElement;
  private readonly goalFill: HTMLElement;
  private readonly tabs: HTMLElement;
  private readonly start: HTMLButtonElement;
  private readonly forge: ForgeView;
  private readonly map: MapView;
  private readonly collection: CollectionView;
  private readonly feats: FeatsView;
  private readonly tactics: TacticsView;
  private readonly tacticsBtn: HTMLButtonElement;
  private readonly stars: StarsView;
  private readonly pacts: PactsView;
  private readonly pactsBtn: HTMLButtonElement;
  private readonly contracts: ContractsView;
  private readonly contractsBtn: HTMLButtonElement;
  private readonly omen: OmenView;
  private readonly omenBtn: HTMLButtonElement;
  private readonly starlightStat: HTMLElement;
  private readonly starlightN: HTMLElement;
  private readonly storedStat: HTMLElement;
  private readonly storedN: HTMLElement;
  private profile: Profile | null = null;
  private view: HubView = 'home';
  /** The page under a page opened from one page to another (Contracts → Pacts): back returns to it. */
  private opener: HubView | null = null;
  /** A node to open and centre on the next Forge or Stars showing (playtest U2). */
  private focus: string | null = null;
  /** The hub has been on screen once: only the first show fades in. */
  private painted = false;
  /** The width last reported through `HubActions.cover`. */
  private covered = 0;

  constructor(host: HTMLElement, private readonly actions: HubActions) {
    this.root = document.createElement('section');
    this.root.className = 'screen hub';
    // Two groups, above and below the centre, so the backdrop tower the
    // renderer draws there stays in the clear between them.
    this.root.innerHTML = `
      <button type="button" class="hub-gear" aria-label="Settings">${iconMarkup('io-settings')}</button>
      <button type="button" class="help-btn hub-help" data-view="home" aria-label="How this works" hidden>${iconMarkup('io-help-circle')}</button>
      <div class="hub-home">
        <div class="hub-group">
          <p class="eyebrow hub-eyebrow"></p>
          <h1 class="hub-title">Blue Hour</h1>
          <p class="hub-sub"></p>
        </div>
        <div class="hub-group">
          <dl class="hub-stats glass">
            <div><dt>Shards</dt><dd class="hub-shards">0</dd></div>
            <div><dt class="hub-best-label">Best wave</dt><dd class="hub-best">—</dd></div>
            <div class="hub-starlight" hidden><dt>Starlight</dt><dd class="hub-starlight-n">0</dd></div>
            <div class="hub-stored" hidden><dt>Stored Light</dt><dd class="hub-stored-n">0</dd></div>
          </dl>
          <div class="hub-goal callout" hidden>
            <span class="callout-title hub-goal-label">Next goal</span>
            <span class="hub-goal-icon"></span>
            <span class="hub-goal-text"></span>
            <div class="progress hub-goal-bar"><div class="progress-fill hub-goal-fill"></div></div>
          </div>
          <button type="button" class="hub-loadout">
            <span class="hub-loadout-label">Next run</span>
            <span class="hub-loadout-value"></span>
          </button>
          <div class="hub-actions">
            <button type="button" class="btn btn-sm hub-tactics" hidden>Tactics</button>
            <button type="button" class="btn btn-sm hub-pacts" hidden>Pacts</button>
            <button type="button" class="btn btn-sm hub-contracts" hidden>Contracts</button>
            <button type="button" class="btn btn-sm hub-omen" hidden>Omen</button>
          </div>
        </div>
      </div>
      <nav class="hub-dock">
        <div class="hub-action-bar">
          <button type="button" class="btn btn-primary btn-big hub-start">Begin run</button>
        </div>
        <div class="hub-tabs" role="tablist" hidden></div>
      </nav>`;
    const q = <T extends HTMLElement>(sel: string): T => this.root.querySelector<T>(sel)!;
    this.home = q('.hub-home');
    this.shards = q('.hub-shards');
    this.best = q('.hub-best');
    this.bestLabel = q('.hub-best-label');
    this.loadout = q('.hub-loadout');
    this.loadoutValue = q('.hub-loadout-value');
    this.eyebrow = q('.hub-eyebrow');
    this.tagline = q('.hub-sub');
    // The next run's frame and region: the Map, where both are chosen, once it is open.
    this.loadout.addEventListener('click', () => {
      if (this.profile && hubUnlocks(this.profile).map) this.setView('map');
    });
    this.goal = q('.hub-goal');
    this.goalIcon = q('.hub-goal-icon');
    this.goalText = q('.hub-goal-text');
    this.goalFill = q('.hub-goal-fill');
    this.tabs = q('.hub-tabs');
    this.start = q('.hub-start');
    this.tacticsBtn = q('.hub-tactics');
    this.tacticsBtn.addEventListener('click', () => this.setView('tactics'));
    this.pactsBtn = q('.hub-pacts');
    this.pactsBtn.addEventListener('click', () => this.setView('pacts'));
    this.contractsBtn = q('.hub-contracts');
    this.contractsBtn.addEventListener('click', () => this.setView('contracts'));
    this.omenBtn = q('.hub-omen');
    this.omenBtn.addEventListener('click', () => this.setView('omen'));
    // The Next line opens what it names, when it names a view (plans/late-game/10 §4.6).
    // A Forge or Stars goal opens its web on the node it names (playtest U2).
    const openGoal = (): void => {
      const open = this.goal.dataset.open as HubView | undefined;
      if (!open) return;
      this.focus = this.goal.dataset.node ?? null;
      this.setView(open);
    };
    this.goal.addEventListener('click', openGoal);
    this.goal.addEventListener('keydown', (e) => {
      if ((e.key === 'Enter' || e.key === ' ') && this.goal.dataset.open) {
        e.preventDefault();
        openGoal();
      }
    });
    this.starlightStat = q('.hub-starlight');
    this.starlightN = q('.hub-starlight-n');
    this.storedStat = q('.hub-stored');
    this.storedN = q('.hub-stored-n');
    const dock = q('.hub-dock');
    // The views pad by the dock's height; tabs wrapping to two rows grows it.
    // Only the part above the hub's own bottom padding, which the views already sit inside.
    const fitDock = new ResizeObserver(() => {
      const contentBottom = this.root.getBoundingClientRect().bottom - parseFloat(getComputedStyle(this.root).paddingBottom);
      const h = Math.max(0, contentBottom - dock.getBoundingClientRect().top);
      this.root.style.setProperty('--dock-h', `${Math.ceil(h)}px`);
    });
    fitDock.observe(dock);
    fitDock.observe(this.root);
    // More of the home below the dock (playtest U7: 360×640 at 130%): a fade says so.
    this.home.addEventListener('scroll', () => this.fadeHome(), { passive: true });
    const homeSize = new ResizeObserver(() => this.fadeHome());
    homeSize.observe(this.home);
    for (const group of this.home.children) homeSize.observe(group);
    // The docked panel (expanded only): report its width whenever it shows, hides or resizes.
    const cover = new ResizeObserver(() => this.reportCover());
    cover.observe(this.root);
    // The stage too: the arena region (`--arena-w`) changes with it while a capped panel doesn't.
    cover.observe(host);
    onFormChange(() => this.reportCover());
    const refreshing = <T>(fn: () => T): T => {
      const out = fn();
      this.refresh();
      return out;
    };
    this.forge = new ForgeView(this.root, {
      buy: (id) => refreshing(() => actions.buy(id)),
      refund: (id) => refreshing(() => actions.refund(id)),
      pin: (id) => actions.pin(id),
      pinned: (p) => (automations(p).has('foreman') ? p.wishlist : null),
      switchable: (p, id) => canSwitch(p, id),
      off: (p, id) => isSwitchedOff(p, id),
      toggle: (id) => refreshing(() => actions.toggleKeystone(id)),
    });
    this.map = new MapView(this.root, (index) => {
      actions.selectRegion(index);
      if (this.profile) this.map.show(this.profile);
      this.refresh();
    }, (id) => actions.trial(id), (floor) => {
      actions.chooseWaypoint(floor);
      if (this.profile) this.map.show(this.profile);
      this.refresh();
    }, { plan: () => actions.plan(), price: () => actions.price(), sealed: () => actions.paywall() });
    this.collection = new CollectionView(this.root, {
      toggleRelic: (id) => refreshing(() => actions.toggleRelic(id)),
      toggleCursed: (id) => refreshing(() => actions.toggleCursed(id)),
      compareCursed: (out, id, done) => actions.compareCursed(out, id, () => refreshing(done)),
      selectFrame: (id) => refreshing(() => actions.selectFrame(id)),
      toggleTrim: (trim) => refreshing(() => actions.toggleTrim(trim)),
    });
    this.feats = new FeatsView(this.root, {
      claim: (id) => refreshing(() => actions.claim(id)),
      claimAll: () => refreshing(() => actions.claimAll()),
    });
    this.tactics = new TacticsView(this.root, {
      setTactics: (key, lists) => actions.setTactics(key, lists),
      done: () => { this.back(); },
    });
    this.stars = new StarsView(this.root, {
      buy: (id) => refreshing(() => actions.buyStar(id)),
      refund: () => false,
    });
    this.pacts = new PactsView(this.root, {
      setPact: (id, rank) => refreshing(() => actions.setPact(id, rank)),
      done: () => { this.back(); },
    });
    this.contracts = new ContractsView(this.root, {
      take: (id) => actions.takeContract(id),
      reroll: (id) => refreshing(() => actions.rerollContract(id)),
      pin: (id) => refreshing(() => actions.pinContract(id)),
      pacts: () => this.setView('pacts'),
      done: () => { this.back(); },
    });
    this.omen = new OmenView(this.root, {
      begin: (n) => actions.omen(n),
      copy: (text) => actions.copy(text),
      done: () => { this.back(); },
    });
    const views: [HubView, HTMLElement][] = [
      ['forge', this.forge.root], ['map', this.map.root], ['collection', this.collection.root], ['feats', this.feats.root],
      ['stars', this.stars.root], ['tactics', this.tactics.root], ['pacts', this.pacts.root], ['contracts', this.contracts.root],
      ['omen', this.omen.root],
    ];
    for (const [view, v] of views) {
      v.dataset.hubView = view;
      this.root.insertBefore(v, dock);
      // Each view's "?" (§7.1) sits in its title.
      const help = document.createElement('button');
      help.type = 'button';
      help.className = 'help-btn';
      help.dataset.view = view;
      help.setAttribute('aria-label', 'How this works');
      help.innerHTML = iconMarkup('io-help-circle');
      help.hidden = true;
      v.querySelector('h2')?.append(help);
    }
    this.root.addEventListener('click', (e) => {
      const help = (e.target as HTMLElement).closest<HTMLElement>('.help-btn');
      if (help) actions.explain(help.dataset.view as HubView, true, 0);
    });
    this.tabs.addEventListener('click', (e) => {
      const tab = (e.target as HTMLElement).closest<HTMLElement>('.hub-tab');
      if (tab) this.setView(tab.dataset.view as HubView);
    });
    this.start.addEventListener('click', () => actions.start());
    q('.hub-gear').addEventListener('click', () => actions.settings());
    host.appendChild(this.root);
    this.hide();
  }

  /** Open the hub on `view`. `spread` plays the map's light spreading (§7.3). */
  show(profile: Profile, view: HubView = 'home', spread: MapSpread = false, focus?: string): void {
    this.profile = profile;
    this.focus = focus ?? null;
    // Already up (a card's "Forge" button over the hub): slide to the view. Coming in from a run: no slide.
    const slide = !this.root.hidden;
    this.root.hidden = false;
    this.reportCover();
    if (!this.painted) {
      this.painted = true;
      firstPaint(this.root);
    }
    // Act 2's tabs and pages wait behind the purchase (plans/monetization.md D-5).
    const plan = this.actions.plan();
    const unlocks = hubUnlocksFor(profile, plan);
    this.renderTabs(unlocks);
    const open = view === 'home'
      || (view === 'tactics' ? tacticsKey(profile) !== null
        : view === 'pacts' ? act2Playable(profile, plan)
          : view === 'contracts' ? boardOpen(profile)
            : view === 'omen' ? omenOpen(profile) && plan === 'full' : unlocks[view]);
    this.setView(open ? view : 'home', spread, true, slide);
  }

  hide(): void {
    this.root.hidden = true;
    this.reportCover();
  }

  /**
   * Tell the app how much of the stage the hub covers on the right
   * (`HubActions.cover`), and tell the panel's CSS how wide the arena region
   * left of it is (`--arena-w`): the Forge's web goes there (plans/large-screens.md §7.2).
   */
  private reportCover(): void {
    const px = !this.root.hidden && currentForm() === 'expanded' ? this.root.getBoundingClientRect().width : 0;
    const host = this.root.parentElement;
    if (px > 0 && host) this.root.style.setProperty('--arena-w', `${Math.max(0, host.clientWidth - px)}px`);
    if (px === this.covered) return;
    this.covered = px;
    this.actions.cover?.(px);
  }

  /**
   * Mark the home `can-scroll` while rows sit past what shows above the dock
   * (playtest U7): the CSS fades its foot, so the hidden rows announce themselves.
   */
  private fadeHome(): void {
    const h = this.home;
    toggleClass(h, 'can-scroll', h.scrollTop + h.clientHeight < h.scrollHeight - 1);
  }

  /** Redraw the open view after the profile changed underneath it (offline shards, say). */
  update(): void {
    if (this.profile && !this.root.hidden) this.setView(this.view, false, false);
  }

  /** The view on screen, or null while the hub is hidden. */
  get current(): HubView | null {
    return this.root.hidden ? null : this.view;
  }

  /**
   * The back button, one step at a time: a web's open node first (Forge, Stars), then
   * a page opened over another goes back to that page, and any page goes
   * to the Tower. False at the Tower, where there is nothing to leave.
   */
  back(): boolean {
    if (this.root.hidden) return false;
    if (this.view === 'forge' && this.forge.back()) return true;
    if (this.view === 'stars' && this.stars.back()) return true;
    if (this.view === 'home') return false;
    this.setView(this.opener ?? 'home', false, false);
    return true;
  }

  private renderTabs(unlocks: HubUnlocks): void {
    const shown = TABS.filter((t) => unlocks[t.view]);
    this.tabs.hidden = shown.length === 0;
    toggleClass(this.tabs, 'is-crowded', shown.length >= TABS.length);
    this.tabs.replaceChildren(tabButton('home', 'Tower', 'io-home'), ...shown.map((t) => tabButton(t.view, t.label, t.icon)));
  }

  /**
   * `tell`: tell the view's unread explainers (§7.1), after the light spreads when it does.
   * `slide`: a change to another view plays the page change (pageNav.ts).
   */
  private setView(view: HubView, spread: MapSpread = false, tell = true, slide = true): void {
    const p = this.profile;
    if (!p) return;
    const from = this.view;
    // A page opened from another page remembers it; going anywhere else forgets.
    if (from !== view) this.opener = isPushed(from) && isPushed(view) ? from : null;
    // The view counts as open at once (the explainers ask); only the DOM waits for the old page's snapshot.
    this.view = view;
    if (slide && from !== view && !this.root.hidden) navigate(direction(from, view), () => this.apply(p, view, spread));
    else this.apply(p, view, spread);
    if (tell) this.actions.explain(view, false, spread ? SPREAD_MS : 0);
  }

  /** Put `view` on screen. */
  private apply(p: Profile, view: HubView, spread: MapSpread): void {
    // A node to open (U2) is for this showing only.
    const focus = this.focus ?? undefined;
    this.focus = null;
    this.root.dataset.view = view;
    this.home.hidden = view !== 'home';
    this.forge.root.hidden = view !== 'forge';
    this.map.root.hidden = view !== 'map';
    this.collection.root.hidden = view !== 'collection';
    this.feats.root.hidden = view !== 'feats';
    this.stars.root.hidden = view !== 'stars';
    this.tactics.root.hidden = view !== 'tactics';
    this.pacts.root.hidden = view !== 'pacts';
    this.contracts.root.hidden = view !== 'contracts';
    this.omen.root.hidden = view !== 'omen';
    for (const t of this.tabs.querySelectorAll<HTMLElement>('.hub-tab')) {
      const on = t.dataset.view === view;
      toggleClass(t, 'is-active', on);
      t.setAttribute('aria-selected', String(on));
    }
    if (view === 'forge') this.forge.show(p, this.actions.forgeOpened(), focus);
    if (view === 'map') this.map.show(p, spread);
    if (view === 'collection') this.collection.show(p);
    if (view === 'feats') this.feats.show(p);
    if (view === 'tactics') this.tactics.show(p);
    if (view === 'stars') this.stars.show(p, false, focus);
    if (view === 'pacts') this.pacts.show(p);
    if (view === 'contracts') this.contracts.show(p);
    if (view === 'omen') this.omen.show(p);
    this.refresh();
  }

  /** Numbers that move when shards are spent, and the tabs' dots. */
  private refresh(): void {
    const p = this.profile;
    if (!p) return;
    const plan = this.actions.plan();
    setText(this.shards, formatNumber(p.shards));
    // The selected region's own best (§7.3), the deepest floor in the Abyss, or Boss Rush's record (N8).
    const abyss = inAbyss(p);
    const rush = inRush(p);
    const best = abyss ? p.abyss.best : rush ? p.rush.best : (p.regions[selectedRegion(p).index]?.bestWave ?? 0);
    setText(this.bestLabel, abyss ? 'Deepest floor' : rush ? 'Record' : 'Best wave');
    const record = rush && p.rush.time !== null ? formatDuration(p.rush.time) : rush && best > 0 ? `${best}/${RUSH_STAGES}` : null;
    // Past the boss, a region's record is told as the boss wave and its overtime: "20 · +4".
    const regionBest = !abyss && !rush && best > BOSS_WAVE ? `${BOSS_WAVE} · +${best - BOSS_WAVE}` : null;
    setText(this.best, record ?? regionBest ?? (best > 0 ? String(best) : '—'));
    const region = selectedRegion(p);
    const where = abyss ? 'The Abyss' : rush ? 'Boss Rush' : region.name;
    setText(this.eyebrow, abyss || rush ? where : `Region ${region.index} · ${where}`);
    setText(this.tagline, hubTagline(p));
    setText(this.loadoutValue, `${selectedFrame(p).name} · ${where}`);
    const mapOpen = hubUnlocks(p).map;
    this.loadout.disabled = !mapOpen;
    toggleClass(this.loadout, 'is-link', mapOpen);
    for (const help of this.root.querySelectorAll<HTMLElement>('.help-btn')) {
      help.hidden = explainersFor(p, help.dataset.view as HubView, plan).length === 0;
    }
    this.tacticsBtn.hidden = tacticsKey(p) === null;
    const act2 = act2Playable(p, plan);
    this.pactsBtn.hidden = !act2;
    this.starlightStat.hidden = !act2;
    setText(this.starlightN, formatNumber(p.starlight));
    this.storedStat.hidden = p.storedLight <= 0;
    setText(this.storedN, formatNumber(Math.floor(p.storedLight)));
    setText(this.pactsBtn, `Pacts · Heat ${heat(p)}`);
    this.contractsBtn.hidden = !boardOpen(p);
    // The Omen's one nudge (plans/late-game/11 §2): a dot while today's scored try is free. No toast, count or timer.
    this.omenBtn.hidden = !(omenOpen(p) && plan === 'full');
    toggleClass(this.omenBtn, 'has-badge', omenDot(p, Date.now()));
    const goal = p.records.runs > 0 ? hubGoal(p, plan) : null;
    this.goal.hidden = goal === null;
    if (goal) {
      // A line that opens a view is a button to the reader (plans/late-game/10 §4.6).
      if (goal.node) this.goal.dataset.node = goal.node;
      else delete this.goal.dataset.node;
      if (goal.open) {
        this.goal.dataset.open = goal.open;
        this.goal.setAttribute('role', 'button');
        this.goal.tabIndex = 0;
      } else {
        delete this.goal.dataset.open;
        this.goal.removeAttribute('role');
        this.goal.removeAttribute('tabindex');
      }
      toggleClass(this.goal, 'is-link', goal.open !== undefined);
      this.goalIcon.replaceChildren(icon(goal.icon));
      setText(this.goalText, goal.text);
      this.goalFill.parentElement!.hidden = goal.progress === null;
      setStyle(this.goalFill, 'transform', `scaleX(${(goal.progress ?? 0).toFixed(3)})`);
    }
    // One primary per screen (plans/visual-identity.md §5.5): a view's own forward action
    // (Claim all, Begin the Omen) takes it while it shows, and Begin run steps back to secondary.
    const open = this.root.querySelector<HTMLElement>(`:scope > [data-hub-view="${this.view}"]`);
    const own = [...(open?.querySelectorAll<HTMLElement>('.btn-primary') ?? [])].some((b) => !b.closest('[hidden]'));
    toggleClass(this.start, 'btn-primary', !own);
    // The Omen has its own begin (playtest U6): two begin buttons there read alike.
    this.start.parentElement!.hidden = this.view === 'omen';
    for (const t of this.tabs.querySelectorAll<HTMLElement>('.hub-tab')) {
      const v = t.dataset.view;
      const dot = v !== this.view && ((v === 'forge' && forgeBadge(p)) || (v === 'feats' && featsBadge(p)) || (v === 'stars' && starsBadge(p)));
      toggleClass(t, 'has-badge', dot);
    }
  }
}
