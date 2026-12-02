import { ANOMALY_BY_ID } from '../content/anomalies';
import {
  clearRunSnapshot, loadProfile, loadResume, saveProfile, saveRunSnapshot, snapshotRun, type SnapshotBurn,
} from '../meta/save';
import { newProfile, type Profile } from '../meta/profile';
import { exportProfile, listBackups, pushBackup, readBackup } from '../meta/save/transfer';
import { copyText, pickTextFile, saveTextFile } from '../platform/files';
import { buildRunConfig } from '../meta/runConfig';
import { beginOmen, omenConfig, omenLabel, omenSeed, openOmen, rollOmen, settlePending } from '../meta/omen';
import { WAKE_FINALE, WAKE_REGIONS, regionByIndex, regionOfBoss } from '../content/regions';
import {
  autoUlt, automations, foremanBuy, playerDraftSeconds, marchOn, maxSpeed, runSpeed, tacticsScopes, togglePin,
} from '../meta/automation';
import { buyNode, canAfford, isBuyable, levelOf, nodeCost, refundNode, toggleKeystone, towerTier } from '../meta/forge';
import { bankRun, buildOf, trophyAt } from '../meta/results';
import { buildList, foremanLine, statsList } from '../ui/build';
import { chooseWaypoint, cursedSlots, frameUnlocked, selectedFrame, swapCursed, toggleCursed, toggleRelic, trophyCount } from '../meta/collection';
import { abyssPlayable, act2Playable, clampToPlan, playableFrontier, regionPlayable, sealedRegion, type Plan } from '../meta/plan';
import { entitlement } from './entitlement';
import { Paywall } from '../ui/paywall';
import type { PurchaseResult } from '../billing';
import { cursedCard } from '../ui/cursed';
import { curseLine } from '../content/cursed';
import { claimAll, claimFeat } from '../meta/feats';
import { farmRate, offlineEarnings, offlineTier, paidTier, stampSeen, storedRates } from '../meta/offline';
import { emptyTally, storedWant, tallyWave, waveEngaged, type BurnTally } from '../meta/storedLight';
import { setPactRank } from '../meta/pacts';
import { chooseTrial, toggleTrim, trialPrize, wornTrims } from '../meta/trials';
import { contractById, ensureBoard, fitBoard, pin as pinContract, reroll as rerollContract, takeContract } from '../meta/contracts';
import { contractText } from '../content/contracts';
import { explainersFor, markExplained, unreadExplainers } from '../meta/explainers';
import { STAR_WEB } from '../meta/stars';
import { FORGE, FORGE_BY_ID } from '../content/forge';
import { ENEMY_BY_ID } from '../content/enemies';
import { BOSS_BY_ID } from '../content/bosses';
import type { BossId, FrameId, RelicId } from '../content/types';
import { frameById } from '../content/frames';
import { RELIC_BY_ID } from '../content/relics';
import { TRIAL_BY_ID } from '../content/trials';
import { formatNumber } from '../core/format';
import { applyInput, createRun, noteResume, step } from '../sim/run';
import { banishable, cardKey, holdsAnomaly } from '../sim/systems/draft';
import { autoUltWanted } from '../sim/systems/ultimate';
import { cardBadges } from '../sim/suggest';
import type { DraftOffer, RunConfig, RunState } from '../sim/state';
import { BALANCE } from '../content/balance';
import { Renderer } from '../render/renderer';
import { shapeDrifted } from '../render/camera';
import { onFormChange } from './formFactor';
import { QualityScaler, frameBudget, readStoredQuality, resolveQuality, storeQuality } from '../render/quality';
import { CANVAS_MODE, readStoredCanvasMode, storeCanvasMode } from '../render/canvasMode';
import { runRegion, runWave } from '../sim/systems/waves';
import { SettingsPanel } from '../ui/settings';
import { Music } from '../audio/music';
import { bench, type BenchOptions, type BenchResult } from './bench';
import { applyGround, applyQuality, applySettings, lastLightFor, onOsMotionChange, type Settings } from './settings';
import { DraftPanel } from '../ui/draft';
import { bindBuildPeek } from '../ui/peek';
import { Hud } from '../ui/hud';
import { HubScreen, type HubView } from '../ui/hub/hub';
import type { MapSpread } from '../ui/hub/map';
import { STRATUM_BY_ID, guardianStratum } from '../content/strata';
import { Modal, type ModalButton } from '../ui/modal';
import { explainerBody } from '../ui/explainer';
import { EXPLAINER_BY_ID, type ExplainerId } from '../content/explainers';
import { ResultsScreen } from '../ui/results';
import { Toasts } from '../ui/toast';
import { awayText, welcomeBody, welcomeCard } from '../ui/welcome';
import { bindNativeLifecycle } from '../platform/native';
import { ScreenAwake } from '../platform/awake';
import { Loop, SIM_DT } from './loop';
import { Synth } from '../audio/synth';
import { Cues } from '../audio/cues';
import { assertTransition, canTransition, hurrying, lastLightDue, runCardReady, runCardStale, storyReady, type Screen } from './screens';
import { bindZoom } from '../ui/zoom';
import { bindClaim, type ClaimTarget } from '../ui/claim';
import { RiftPanel } from '../ui/rift';
import { RIFT_BY_ID } from '../content/rifts';
import { EXIT_WINDOW_MS, exitGuard } from './exitGuard';

/** Autosave cadence (§12.4), on the wall clock. */
const AUTOSAVE_SECONDS = 30;
/** A story card's wait after the hub opens, so the Map's light can spread first (playtest B3). */
const STORY_DELAY_MS = 2400;
/** The least wall-clock time between two run snapshots taken for card picks. */
const PICK_SNAPSHOT_MS = 2000;
/** One press of the zoom buttons: this much closer, or further. */
const ZOOM_STEP = 1.4;
/**
 * A gap between frames this long, with the page never hidden (a laptop lid,
 * a frozen tab), is an absence too (§6.1): it pays offline, never a catch-up.
 */
const STALL_SECONDS = 60;
/** The killing blow on a boss plays out slowly (§7.3): wall seconds, at this speed. */
const BOSS_KILL_SLOWMO = { seconds: 0.9, speed: 0.2 };
/** Final Form's ceremony (plans/late-game/07 §5.2): wall-clock seconds, multiplied with the draft's slow-down. */
const FORM_SLOWMO = { seconds: 0.9, speed: 0.25 };
/** A boss's phase change stops the arena for a beat (§10.3). */
const PHASE_HITSTOP = { seconds: 0.12, speed: 0 };
/** The light fails (playtest-fun G1b): the first dip under a quarter of Max HP slows the arena, wall seconds. */
const LAST_LIGHT_SLOWMO = { seconds: 1.2, speed: 0.35 };
/** Quiet waves play this much faster (playtest-fun G2a), while the setting is on. Wall time only. */
const HURRY = 2;

export interface AppElements {
  canvas: HTMLCanvasElement;
  stage: HTMLElement;
  hud: HTMLElement;
  screens: HTMLElement;
  overlay: HTMLElement;
}

/**
 * The app: owns the profile, the current run, the loop and the screens, and
 * is the only thing that holds both the sim and the renderer.
 */
export class App {
  private screen: Screen = 'boot';
  private profile!: Profile;
  private run: RunState | null = null;
  private paused = false;
  /** An absence mid-run's welcome-back card, shown on the pause menu until the run resumes (§6.3, B4). */
  private awayCard: HTMLElement | null = null;
  /** The open pause menu's note, so it can be redrawn with `awayCard` on it. */
  private pauseNote = '';
  /** Mid-run explainers waiting for a free arena (R1 §4), in the order met. */
  private runCards: ExplainerId[] = [];
  /** A story card waiting for a free hub (playtest B3): the Act 1 ending or the Abyss's opening. */
  private story: { title: string; body: string; buttons: ModalButton[]; at: number } | null = null;
  private sinceSave = 0;
  /** The offer the draft panel is showing, so a new one is noticed. */
  private shownDraft: DraftOffer | null = null;
  /** Cards stamped NEW this run, for the results screen's discoveries. */
  private newCards: string[] = [];
  /** Drafts banked when this run started (U2's Opening); 0 for a resumed run. */
  private opening = 0;
  /** True once the player touched the Opening: it no longer takes itself. */
  /** The wave the last run snapshot was taken at. */
  private snapshotWave = 0;
  /** Wall-clock ms of the last run snapshot, whatever took it. */
  private snapshotAt = 0;
  /** A card was taken since the last snapshot: the next one is owed. */
  private runDirty = false;
  /** What `data-arena` on the stage says now: the CSS glows pause while stopped. */
  private arena: 'stopped' | 'live' = 'live';
  /** The stage changed class (turned, folded): the next frame compares the run's light with it (§10.3). */
  private formChanged = false;
  /** "The light keeps its shape" has been told this session. */
  private shapeTold = false;
  /** Dev only: a sim speed that overrides the unlocked one. */
  private devSpeed: number | null = null;
  /** Writes go out in order, so a late snapshot never lands after its clear. */
  private writes: Promise<void> = Promise.resolve();
  /** A slow-motion or hit-stop beat on the wall clock: seconds left and the speed meanwhile. */
  private slowMo = { left: 0, speed: 1 };
  /** True once this run's light-fails beat has played (playtest-fun G1b): once a run. */
  private lastLightTold = false;
  /** Wall-clock ms of the last frame, to notice a stall (§6.1). */
  private lastFrame = Date.now();
  /** The loop has been started once: a lifecycle event before that leaves it alone. */
  private booted = false;
  /**
   * Stored Light (plans/late-game/01 §3.3): wall-clock ms of the player's last
   * touch or key on the run screen. Nothing the app does by itself (the draft
   * timer, the Opening, the Autocaster, auto-restart) stamps it.
   */
  private lastTouch = 0;
  /** The run's base shards so far, by waves played and left alone. */
  private burn: BurnTally = emptyTally();
  /** `run.shards` and the wall-clock ms when the current wave began. */
  private waveShards = 0;
  private waveWall = 0;
  /** The pool as the run began (plus anything a mid-run absence stored): the gauge's full width. */
  private poolAtStart = 0;
  /** The pool ran dry this run: its toast has been told. */
  private poolDry = false;
  /** The Stored Light chip has shown the played rate this run: a dim after it is a flip the player can see (R8 §3). */
  private storedLit = false;
  /** The run just banked was a Daily Omen: Done goes back to its view (plans/late-game/11 §2). */
  private fromOmen = false;

  private readonly renderer: Renderer;
  private readonly loop: Loop;
  private readonly hud: Hud;
  private readonly hub: HubScreen;
  private readonly results: ResultsScreen;
  private readonly modal: Modal;
  /** The one purchase's sheet (plans/monetization.md §3.3). */
  private readonly paywall: Paywall;
  private readonly draft: DraftPanel;
  private readonly riftPanel: RiftPanel;
  private readonly toasts: Toasts;
  /** Two backs at the Tower to leave (Android); the first only shows `exitHint`. */
  private readonly exit = exitGuard();
  private exitHint: HTMLElement | null = null;
  private exitHintTimer = 0;
  private readonly synth = new Synth();
  private readonly cues = new Cues(this.synth);
  private readonly music = new Music(this.synth);
  private readonly settings: SettingsPanel;
  /** On `'auto'`: moves the quality tier with the frame rate (docs/performance.md). */
  private readonly scaler = new QualityScaler();
  /** The screen held awake while a run plays (R5 §4). */
  private readonly awake = new ScreenAwake();
  /** A dev `bench()` is running: it owns the quality tier. */
  private benching = false;

  constructor(private readonly els: AppElements) {
    this.renderer = new Renderer(els.canvas, els.stage);
    // In logcat as a chromium console line: which mode a crash happened under.
    console.info(`[canvas] drawing on the ${CANVAS_MODE.toUpperCase()}`);
    this.renderer.setQuality(resolveQuality());
    this.hud = new Hud(els.hud, {
      pause: () => this.openPause(),
      ult: () => this.castUltimate(),
      speed: () => this.cycleSpeed(),
      autoUlt: () => this.toggleAutoUlt(),
      zoomIn: () => this.renderer.camera.zoomBy(ZOOM_STEP),
      zoomOut: () => this.renderer.camera.zoomBy(1 / ZOOM_STEP),
      zoomFit: () => this.renderer.camera.fitView(),
      rift: () => this.tapRift(),
      reliquary: () => this.claimReliquary(this.run?.reliquaries[0]?.id),
    });
    // Manual zoom (camera-and-fog §5): during a run only; the framing is a
    // setting, saved with the next autosave rather than on every wheel tick.
    bindZoom(els.canvas, {
      zoomBy: (factor) => this.renderer.camera.zoomBy(factor, true),
      settle: () => this.renderer.camera.settle(),
      active: () => this.screen === 'run',
    });
    // Rifts (plans/late-game/02 §2) and reliquaries (plans/late-game/03 §3.4): a
    // one-finger tap near one claims it, the nearer of two; the HUD chips are the other path.
    bindClaim<'rift' | 'reliquary'>(els.canvas, {
      active: () => this.screen === 'run' && this.simSpeed() > 0,
      targets: () => {
        const run = this.run;
        if (!run) return [];
        const out: ClaimTarget<'rift' | 'reliquary'>[] = run.reliquaries.map((r) => ({ kind: 'reliquary', id: r.id, x: r.x, y: r.y }));
        if (run.rift?.phase === 'shown') out.push({ kind: 'rift', x: run.rift.x, y: run.rift.y });
        return out;
      },
      toScreen: (x, y) => this.renderer.camera.worldToScreen(x, y),
      claim: (t) => (t.kind === 'rift' ? this.tapRift() : this.claimReliquary(t.id)),
    });
    // A tablet turned or a foldable folded mid-run (plans/large-screens.md §10.3).
    onFormChange(() => { this.formChanged = true; });
    this.renderer.camera.onFraming = (framing) => this.changeSettings((s) => { s.framing = framing; }, false);
    this.hub = new HubScreen(els.screens, {
      start: () => this.startRun(),
      // The docked panel (plans/large-screens.md §6.3): the tower slides to the arena region it leaves.
      cover: (px) => this.renderer.setArenaInset(px),
      buy: (id) => this.buy(id),
      refund: (id) => this.refund(id),
      pin: (id) => this.between(() => togglePin(this.profile, id)) ?? false,
      toggleKeystone: (id) => this.between(() => toggleKeystone(this.profile, id)) ?? false,
      forgeOpened: () => this.forgeOpened(),
      // The doors (plans/monetization.md §2.2): each asks the plan, never `regionUnlocked` alone.
      selectRegion: (index) => this.between(() => {
        if (regionPlayable(this.profile, index, this.plan())) this.profile.region = index;
      }),
      chooseWaypoint: (floor) => this.between(() => abyssPlayable(this.profile, this.plan()) && chooseWaypoint(this.profile, floor)),
      trial: (id) => {
        if (this.between(() => chooseTrial(this.profile, id, this.plan()))) this.startRun();
      },
      toggleRelic: (id) => this.between(() => toggleRelic(this.profile, id)) ?? false,
      toggleCursed: (id) => this.between(() => toggleCursed(this.profile, id)) ?? false,
      compareCursed: (out, id, done) => this.compareCursed(out, id, done),
      selectFrame: (id) => this.between(() => {
        if (frameUnlocked(this.profile, frameById(id))) this.profile.frame = id;
        this.dressTower();
      }),
      toggleTrim: (trim) => this.between(() => {
        toggleTrim(this.profile, trim);
        this.dressTower();
      }),
      claim: (id) => this.claimed(this.between(() => claimFeat(this.profile, id)) ?? 0),
      claimAll: () => this.claimed(this.between(() => claimAll(this.profile)) ?? 0),
      setTactics: (key, lists) => this.between(() => {
        if (!tacticsScopes(this.profile).includes(key)) return;
        if (lists) {
          this.profile.tactics[key] = [...lists.order];
          this.profile.tacticsNever[key] = [...lists.never];
        } else {
          delete this.profile.tactics[key];
          delete this.profile.tacticsNever[key];
        }
      }),
      buyStar: (id) => {
        const bought = this.between(() => STAR_WEB.buy(this.profile, id)) ?? false;
        if (bought) this.cues.purchase();
        return bought;
      },
      setPact: (id, rank) => this.between(() => setPactRank(this.profile, id, rank)) ?? false,
      // Contracts (plans/late-game/10): only a tap here or on Retry ever starts one (§4.7).
      takeContract: (id) => {
        if (this.between(() => takeContract(this.profile, id, this.plan()))) this.startRun();
      },
      rerollContract: (id) => this.between(() => rerollContract(this.profile, id, this.plan())) ?? false,
      pinContract: (id) => this.between(() => pinContract(this.profile, id)) ?? false,
      // The Daily Omen (plans/late-game/11): only a tap here or on a friend's code starts one (I9).
      omen: (n) => this.startOmen(n),
      copy: (text) => copyText(text),
      settings: () => this.openSettings(),
      explain: (view, asked, wait) => this.explain(view, asked, wait),
      plan: () => this.plan(),
      price: () => entitlement.priceString(),
      paywall: () => this.openPaywall(),
    });
    this.results = new ResultsScreen(
      els.screens, (focus) => this.leaveResults(focus), () => this.startRun(), (id, done) => this.wearFromResults(id, done), (id) => this.retryContract(id),
      (text) => copyText(text), () => this.openPaywall(),
    );
    this.toasts = new Toasts(els.overlay);
    this.draft = new DraftPanel(
      els.overlay, (i) => this.pick(i), () => this.reroll(), () => this.takeAll(), (i) => this.banish(i),
      () => {},
    );
    this.riftPanel = new RiftPanel(els.overlay, (i) => this.chooseRift(i));
    this.modal = new Modal(els.overlay);
    this.paywall = new Paywall(this.modal, {
      price: () => entitlement.loadPrice(),
      buy: () => entitlement.purchase(),
      restore: () => entitlement.restore(),
      opened: () => {
        if (this.screen === 'hub') this.hub.show(this.profile, 'map');
      },
    });
    // Hold a build chip for its card: the HUD strip, the pause menu, the results.
    for (const host of [els.hud, els.overlay, els.screens]) bindBuildPeek(host, els.overlay);
    this.settings = new SettingsPanel(els.overlay, {
      change: (edit, save) => this.changeSettings(edit, save),
      quality: () => ({ pref: readStoredQuality(), tier: this.renderer.quality }),
      setQuality: (pref) => {
        storeQuality(pref);
        // An explicit choice idles the scaler; Auto starts from the device's guess and measures afresh.
        this.scaler.reset();
        this.renderer.setQuality(resolveQuality());
      },
      canvas: () => ({ pref: readStoredCanvasMode(), active: CANVAS_MODE }),
      setCanvas: (mode) => storeCanvasMode(mode),
      reset: () => void this.replace(newProfile(Date.now())),
      copySave: () => copyText(exportProfile(this.profile)),
      saveFile: () => saveTextFile(`tower-save-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}.txt`, exportProfile(this.profile)),
      pickFile: () => pickTextFile(),
      backups: () => listBackups(),
      readBackup: (slot) => readBackup(slot),
      replace: (profile) => void this.replace(profile),
      closed: () => this.settingsClosed(),
      purchase: () => ({ plan: this.plan(), devSwitch: entitlement.devSwitch(), devPlan: entitlement.devPlan() }),
      paywall: () => this.openPaywall(),
      restore: () => entitlement.restore().then(restoreText),
      setDevPlan: (plan) => entitlement.setDevPlan(plan),
    });
    this.loop = new Loop({
      step: () => this.step(),
      render: (alpha, realDt) => this.frame(alpha, realDt),
      speed: () => this.simSpeed(),
    });
  }

  get currentScreen(): Screen {
    return this.screen;
  }

  /** The live run, for the dev console and stress tests. Never written through. */
  get currentRun(): RunState | null {
    return this.run;
  }

  /** Dev only: the frame-budget harness (§12.5), during a run. */
  bench(opts?: BenchOptions): Promise<BenchResult> {
    if (!this.run || this.screen !== 'run') return Promise.reject(new Error('bench needs a run'));
    // The bench picks its own tier: the scaler must not move it mid-measurement.
    this.benching = true;
    return bench(this.run, this.renderer, opts).finally(() => {
      this.benching = false;
      this.scaler.reset();
    });
  }

  /**
   * Dev only (plans/late-game/07 §8): put the live run in its Final Form at
   * once, with its ceremony, so `bench()` can measure the crown. Every
   * weapon is marked evolved, the bench's "4-weapon evolved" case.
   */
  async form(): Promise<void> {
    const run = this.run;
    if (!run || this.screen !== 'run') throw new Error('form needs a run');
    for (const w of run.weapons) if (!w.anomaly) w.evolved = true;
    if (run.form.wave === null) {
      run.form.wave = runWave(run);
      run.events.push({ kind: 'finalForm', frame: run.frameId as FrameId });
    }
    // Let the ceremony play out before a bench starts.
    await new Promise((r) => window.setTimeout(r, 1500));
  }

  /** The profile, for the dev console. */
  get currentProfile(): Profile {
    return this.profile;
  }

  async boot(): Promise<void> {
    const loaded = await loadProfile(Date.now());
    this.profile = loaded.profile;
    // The plan renders from its cache; the store is asked in the background (plans/monetization.md Principle 2).
    await entitlement.load();
    this.applySettings();
    onOsMotionChange(() => this.applySettings());
    this.music.start();
    if (loaded.backedUpLegacy) console.info('[save] legacy save backed up; starting a fresh profile');
    if (loaded.fresh === 'corrupt') {
      console.warn(loaded.restoredFrom !== null
        ? `[save] restored the backup from ${new Date(loaded.restoredFrom).toISOString()}`
        : '[save] no backup would read; starting a fresh profile');
    }
    const resume = await loadResume(this.profile);
    // A scored Omen whose snapshot was lost opens its try again (plans/late-game/11 §4.5).
    settlePending(this.profile, resume?.run ?? null);
    // A save from before the Contract board, or one that opened it unbanked: draw its cards (deterministic, plans/late-game/10 §4.1).
    ensureBoard(this.profile, this.plan());
    // The next run inside the plan, before anything can start one (resume, offline, the hub).
    this.fitPlan();
    entitlement.subscribe(() => this.planChanged());
    void entitlement.refresh().catch((e) => console.warn('[Billing] refresh failed:', e));
    entitlement.watch();
    void entitlement.loadPrice().catch(() => null);
    this.bindLifecycle();
    this.booted = true;
    this.loop.start();
    this.go('hub');
    // A run the app was killed in resumes at its last wave boundary (§12.4).
    if (resume) this.startRun(resume.run, resume.burn);
    this.welcomeBack(Date.now());
  }

  /** Run a hub action on the profile, then save. Ignored outside the hub. */
  private between<T>(fn: () => T): T | undefined {
    if (this.screen !== 'hub') return undefined;
    const out = fn();
    void this.save();
    return out;
  }

  /**
   * Offline earnings (§6.3): any absence over a minute since the profile was
   * last seen pays the farm rate, cut and capped by the Offline tier, and a
   * welcome-back card says what it bought.
   */
  private welcomeBack(now: number): void {
    const away = (now - this.profile.lastSeen) / 1000;
    // Never back: a clock set back then right would pay the gap twice (B4).
    this.profile.lastSeen = stampSeen(this.profile.lastSeen, now);
    const earned = offlineEarnings(this.profile, away);
    if (!earned) return;
    const before = new Set(FORGE.filter((n) => canAfford(this.profile, n.id)).map((n) => n.id));
    this.profile.shards += earned.shards;
    // Stored Light (plans/late-game/01): kept back for runs to burn. The Foreman buys from the instant part only.
    this.profile.storedLight += earned.stored;
    if (earned.stored > 0) {
      this.poolAtStart += earned.stored;
      this.poolDry = false;
      this.cues.storedSwell();
    }
    // The Foreman (N7) spends what landed on the wishlist, between runs only.
    const bought = this.screen === 'run' ? [] : foremanBuy(this.profile);
    if (bought.length > 0) this.dressTower();
    void this.save();
    this.hub.update();
    const fresh = FORGE.filter((n) => canAfford(this.profile, n.id) && !before.has(n.id)).map((n) => n.name);
    const gone = awayText(earned.away);
    // The cap note names the longest part that applies: from Night Watch III, the store's; before any, Night Watch 0's.
    const tier = paidTier(this.profile);
    const card = welcomeCard({
      away: earned.away,
      shards: earned.shards,
      stored: earned.stored,
      pool: this.profile.storedLight,
      farm: farmRate(this.profile),
      rates: storedRates(this.profile),
      capHours: tier.stored?.capHours ?? tier.capHours,
      nightWatch: offlineTier(this.profile) !== null,
      bought: foremanLine(bought),
      boughtCount: bought.length,
      held: this.foremanHeld(),
      fresh,
    });
    if (this.screen === 'run') {
      // Mid-run the card rides on the pause menu, since only the pause menu
      // resumes (B4). A toast alone was gone before the WebView had faded back in.
      this.paused = true;
      this.awayCard = welcomeBody(card);
      // Under the Settings: the menu they return to carries it.
      if (this.settings.open) return;
      if (this.modal.kind === 'pause') {
        // Already up (the app was hidden, or killed and resumed): redrawn with the card, its note kept.
        this.modal.close();
        this.openPause(this.pauseNote);
      } else if (!this.modal.open) {
        this.openPause();
      } else {
        // Some other dialog is up: it keeps the screen, and the pause menu after it shows the card.
        const more = earned.stored > 0 ? ` · +${formatNumber(earned.stored)} stored` : '';
        this.toasts.show('io-diamond', 'Welcome back', `Away ${gone} · +${formatNumber(earned.shards)} shards${more}`);
      }
      return;
    }
    const buttons: ModalButton[] = [{ label: 'Close', onClick: () => {} }];
    const play = this.screen === 'hub' && earned.stored > 0;
    if (this.screen === 'hub' && fresh.length > 0) {
      buttons.push({ label: 'Forge', primary: !play, onClick: () => this.hub.show(this.profile, 'forge') });
    }
    // A night stored: the way to spend it is a run at the frontier.
    if (play) buttons.push({ label: 'Play', primary: true, onClick: () => this.playFrontier() });
    this.modal.show('Welcome back', welcomeBody(card), buttons);
  }

  /**
   * The Foreman's next pin's price, when the shards fall short of it but
   * Stored Light covers the gap (plans/late-game/01 §3.4); else null.
   */
  private foremanHeld(): number | null {
    const p = this.profile;
    if (p.storedLight <= 0 || !automations(p).has('foreman')) return null;
    const id = p.wishlist.find((x) => FORGE_BY_ID[x] && isBuyable(p, x));
    if (id === undefined) return null;
    const cost = nodeCost(FORGE_BY_ID[id], levelOf(p, id), p);
    const short = cost - p.shards;
    return short > 0 && p.storedLight >= short ? cost : null;
  }

  /** The welcome-back's Play: a run at the frontier, to spend what the night stored. */
  private playFrontier(): void {
    if (this.screen !== 'hub') return;
    this.profile.region = playableFrontier(this.profile, this.plan()).index;
    this.startRun();
  }

  /**
   * The results' Retry (plans/late-game/10 §2): take the same card again and
   * run it at once. The auto-restart countdown never comes here.
   */
  private retryContract(id: string): void {
    if (this.screen !== 'results' || !takeContract(this.profile, id, this.plan())) return;
    void this.save();
    this.startRun();
  }

  /**
   * Results → hub: the Forge, or after a first boss kill, the Map and its
   * light (§7.3); after an Omen, its view. `focus`: a Forge node to open and
   * centre (the Next upgrade line, playtest U2); the Map's ceremony comes first.
   */
  private leaveResults(focus?: string): void {
    if (this.fromOmen) {
      this.fromOmen = false;
      this.go('hub', 'omen');
      return;
    }
    const boss = this.profile.ceremony;
    this.profile.ceremony = null;
    if (boss !== null) void this.save();
    // A stratum's guardian (plans/late-game/08 §3.2): its band on the shaft lights, not a region's light.
    const band = boss !== null ? guardianStratum(boss as BossId) : -1;
    // A Wake boss (plans/late-game/12 §8.3): Act 1's light is already full, so the region it opens rises instead.
    const home = boss !== null ? regionOfBoss(boss) : undefined;
    const opened = home?.act === 2 ? WAKE_REGIONS.find((r) => r.after === home.index) : undefined;
    this.go('hub', boss !== null ? 'map' : 'forge', band >= 0 ? { band } : opened ? { wake: opened.index } : boss !== null, boss === null ? focus : undefined);
    if (boss !== null && BOSS_BY_ID[boss as BossId]?.finale) this.ending();
    if (boss === WAKE_FINALE) this.abyssOpens();
  }

  /** The Abyss opens (plans/late-game/12 §8.4): the Thunderhead's first fall, once the Map has drawn. */
  private abyssOpens(): void {
    const body = 'The Thunderhead breaks, and the storm over Stormcrown dies. Below the high ground, something stirs. '
      + 'The Abyss is open: descend floor by floor, for Starlight.';
    // Queued, not timed out blind (playtest B3): it waits for a free hub.
    this.story = { title: 'The way down', body, at: performance.now() + STORY_DELAY_MS, buttons: [
      { label: 'Onward', primary: true, onClick: () => {} },
    ] };
  }

  /**
   * The Act 1 ending (§7.1): the light has reached the Blight Heart. It
   * waits on the Map while the light spreads, then says what it took.
   */
  private ending(): void {
    const r = this.profile.records;
    const days = Math.max(1, Math.round((Date.now() - this.profile.createdAt) / 86_400_000));
    const body = 'The Blight is broken. Its heart goes dark, and the light runs out to the edge of the world. '
      + `It took ${formatNumber(r.runs)} runs, ${formatNumber(r.kills)} enemies and ${days} day${days === 1 ? '' : 's'}. `
      + 'The tower stands. Act 1 is complete. '
      + 'But the stars have come out, and the land the Blight held is turning. Act 2 begins: take on Pacts for Starlight, '
      + 'light the Constellations, and walk the Wake.';
    this.story = { title: 'The light returns', body, at: performance.now() + STORY_DELAY_MS, buttons: [
      { label: 'The stars', onClick: () => this.hub.show(this.profile, 'stars') },
      { label: 'Onward', primary: true, onClick: () => {} },
    ] };
  }

  /** The plan the player is on (plans/monetization.md): the entitlement's cache, or the dev switch. */
  private plan(): Plan {
    return entitlement.plan();
  }

  /**
   * Bring the profile inside the plan (plans/monetization.md §2.2): the next
   * run's region, and any contract past the gate. Only between runs; a run
   * under way plays out where it is. True when anything moved.
   */
  private fitPlan(): boolean {
    if (this.screen === 'run') return false;
    const plan = this.plan();
    const moved = clampToPlan(this.profile, plan);
    const redrawn = fitBoard(this.profile, plan);
    return moved || redrawn;
  }

  /** The store, a refund or the dev switch changed the plan: the hub redraws for it at once. */
  private planChanged(): void {
    if (this.fitPlan()) void this.save();
    if (this.screen === 'hub') this.hub.show(this.profile, this.hub.current ?? 'home');
  }

  /** The paywall (plans/monetization.md §3.3): from the Map's locked card, the results' prompt, or Settings. */
  private openPaywall(): void {
    if (this.screen === 'run' || this.plan() === 'full') return;
    this.paywall.open();
  }

  /** `focus`: with the Forge or the Stars, a node to open and centre (playtest U2). */
  private go(to: Screen, view: HubView = 'home', spread: MapSpread = false, focus?: string): void {
    assertTransition(this.screen, to);
    // A hub view's card never rides into a run (the boot's hub card under a
    // resumed run kept the pause menu out, and the arena ran on under it).
    // Left unread, it is told on the next visit.
    if (to !== 'hub' && this.modal.kind === 'hub-explainer') this.modal.close();
    this.screen = to;
    this.dressTower();
    this.hub.hide();
    this.results.hide();
    this.hud.hide();
    this.toasts.clear();
    this.els.stage.dataset.screen = to;
    // The day the Omen first opened (plans/late-game/11 §4.2): no date before it pays.
    if (to === 'hub') openOmen(this.profile, Date.now());
    if (to === 'hub') this.hub.show(this.profile, view, spread, focus);
    if (to === 'run') {
      this.hud.setFormChip(this.profile.tutorial.explained.includes('forms'));
      this.hud.show();
    }
  }

  /**
   * What the tower wears (N2): its tier from the Forge's rings, a light per
   * trophy (N4), the Trials' trims the player wears (N5), and on the hub the selected frame's
   * weapon. Set whenever the profile may have changed under it.
   */
  private dressTower(): void {
    const p = this.profile;
    const frame = selectedFrame(p);
    // Final Form (plans/late-game/07 F4): the hub's tower wears the selected frame's crown once it has formed.
    const form = (p.forms[frame.id]?.count ?? 0) > 0 ? frame.id : null;
    this.renderer.setTower({ tier: towerTier(p), trophies: trophyCount(p), trims: wornTrims(p), form }, frame.startingWeapon);
    this.renderer.setFormsSeen(Object.keys(p.forms));
  }

  /**
   * Start day `n`'s Daily Omen (plans/late-game/11 §4.5): its scored try if
   * still free, else practice. The config and seed are the day's alone.
   */
  private startOmen(n: number): void {
    if (this.screen !== 'hub' || !act2Playable(this.profile, this.plan())) return;
    const { practice } = beginOmen(this.profile, n, Date.now());
    void this.save();
    this.startRun(undefined, null, { config: omenConfig(n, practice), seed: omenSeed(n) });
  }

  /** Start a fresh run, or carry on with `resumed` from its snapshot; `authored` is a Daily Omen's config and seed. */
  private startRun(resumed?: RunState, burn?: SnapshotBurn | null, authored?: { config: RunConfig; seed: number }): void {
    // A start from anywhere but the hub or the results (two taps in one frame) is dropped, not half-made (B2).
    if (!canTransition(this.screen, 'run')) return;
    // A fresh seed per run; the sim is deterministic *given* it.
    const seed = (Math.random() * 2 ** 32) >>> 0;
    this.run = resumed
      ?? (authored ? createRun(authored.config, authored.seed) : createRun({ ...buildRunConfig(this.profile), arena: this.renderer.stageOval() }, seed));
    // A resumed Omen counts it (§4.5): shown on the code, never punished.
    if (resumed) noteResume(this.run);
    // Run again past a first kill skips the Map's ceremony rather than
    // owing it to a later run, whose results would hold auto-restart for it.
    // Under Frontier March nothing holds auto-restart, so the ceremony waits
    // for the player's next visit to the Map instead (§6.2).
    if (!automations(this.profile).has('frontier-march')) this.profile.ceremony = null;
    this.unpause();
    this.runCards = [];
    this.shownDraft = null;
    this.newCards = [];
    this.opening = resumed ? 0 : this.run.pendingDrafts;
    this.snapshotWave = this.run.wave;
    this.runDirty = false;
    this.slowMo = { left: 0, speed: 1 };
    this.lastLightTold = false;
    // Stored Light's tally (plans/late-game/01 §3.3): carried over from the snapshot, if it kept one.
    this.burn = burn ? { engaged: burn.engaged, handsOff: burn.handsOff } : emptyTally();
    this.waveShards = burn ? burn.waveShards : this.run.shards;
    this.waveWall = Date.now();
    // An Omen banks no shards (§4.8): Stored Light has nothing to match, so its gauge stays down.
    this.poolAtStart = this.run.omen ? 0 : this.profile.storedLight;
    this.poolDry = false;
    this.storedLit = false;
    this.draft.hide();
    this.riftPanel.hide();
    this.loop.resetClock();
    this.go('run');
    this.hud.setSpeed(maxSpeed(this.profile), runSpeed(this.profile));
    this.hud.setAutoUlt(automations(this.profile).has('auto-ult'), this.profile.settings.autoUlt);
    if (resumed) this.openPause(`The run resumes at wave ${resumed.wave}.`);
    // A fresh run is covered at once, before wave 2: a Trial or a Pact cost something to enter.
    else this.snapshot(this.run);
    const trial = this.run.trial ? TRIAL_BY_ID[this.run.trial] : null;
    if (trial) this.toasts.show(trial.icon, `Trial · ${trial.name}`, trial.text);
    const contract = contractById(this.profile, this.run.contract);
    if (contract) this.toasts.show('wanted-reward', 'Contract', contractText(contract));
    const omen = this.run.omen;
    if (omen) {
      const where = regionByIndex(rollOmen(omen.day).region).name;
      this.toasts.show('crystal-ball', `${omen.practice ? 'Practice' : 'Omen'} · ${omenLabel(omen.day)}`, where);
    }
  }

  private simSpeed(): number {
    const run = this.run;
    if (this.screen !== 'run' || this.paused || !run || run.outcome) return 0;
    // A rift being chosen stops the arena, with no timer (plans/late-game/02 §2).
    if (run.rift?.phase === 'choosing') return 0;
    let speed = (this.devSpeed ?? runSpeed(this.profile)) * (this.slowMo.left > 0 ? this.slowMo.speed : 1);
    // While a rift waits, a watching player gets its window in wall seconds; a hands-off screen keeps its speed.
    if (run.rift?.phase === 'shown' && this.engaged()) speed = Math.min(speed, BALANCE.rifts.engagedCap);
    if (run.draft) {
      // The game never waits (§4.5), except for the first draft it ever shows.
      if (!this.profile.tutorial.firstDraft || this.draft.stopped) return 0;
      return BALANCE.draft.slowMotion * speed;
    }
    return speed * this.hurry(run);
  }

  /**
   * Quiet waves hurried (playtest-fun G2a): HURRY while nothing threatens the
   * tower and the setting is on, else 1. Never over a slow beat, a rift's
   * window, a draft or a dev speed, so each of those plays exactly as before;
   * and never while the arena is stopped (paused, a rift being chosen), so
   * the speed button doesn't say ×6 over a still field.
   * The bots never come through here, so pacing and offline pay don't move.
   */
  private hurry(run: RunState): number {
    const gate = { on: this.profile.settings.hurry, dev: this.devSpeed !== null, beat: this.slowMo.left > 0, paused: this.paused };
    return hurrying(run, gate) ? HURRY : 1;
  }

  /**
   * The light fails (playtest-fun G1b): the first dip under a quarter of Max
   * HP slows the arena for a beat, once a run, and says when the ultimate is
   * ready and the Autocaster won't cast it. Wall time only: the sim never
   * sees it. Never stacked on a boss's beat, a draft or a rift being chosen.
   */
  private lastLight(run: RunState): void {
    // Paused, the beat would run out on the wall clock unseen: it waits for the arena.
    if (this.lastLightTold || run.outcome || this.paused) return;
    if (!lastLightDue(run.tower.hp, run.stats.maxHp, false, BALANCE.ui.lastLight)) return;
    if (run.draft || run.rift?.phase === 'choosing' || this.slowMo.left > 0) return;
    this.lastLightTold = true;
    this.slowMo = { left: LAST_LIGHT_SLOWMO.seconds, speed: LAST_LIGHT_SLOWMO.speed };
    if (run.ult.charge >= 1 && !autoUlt(this.profile)) {
      const name = frameById(run.frameId).ultimate.name;
      this.toasts.show('io-flash', `${name} is ready`, 'The light is failing. Cast it now.');
    }
  }

  /**
   * The results' Wear (plans/late-game/03 §2): into the cursed slot, or the
   * compare sheet if it is full. Saved at once, as a hub change is.
   */
  private wearFromResults(id: RelicId, done: (worn: boolean) => void): void {
    if (this.screen !== 'results') return;
    const out = this.profile.cursedWorn[0] as RelicId | undefined;
    if (this.profile.cursedWorn.length >= cursedSlots(this.profile) && out) {
      this.compareCursed(out, id, () => done(this.profile.cursedWorn.includes(id)), () => this.screen === 'results');
      return;
    }
    const worn = toggleCursed(this.profile, id);
    if (worn) void this.save();
    done(worn);
  }

  /**
   * The compare sheet (plans/late-game/03 §2): the cursed slot is full, so
   * the worn relic sits above the new one, each with its rank and deepest
   * floor; one Swap.
   */
  private compareCursed(out: RelicId, id: RelicId, done: () => void, allowed = (): boolean => this.screen === 'hub'): void {
    const body = document.createElement('div');
    body.className = 'cursed-compare';
    const label = (text: string): HTMLElement => {
      const h = document.createElement('p');
      h.className = 'cursed-compare-label';
      h.textContent = text;
      return h;
    };
    body.append(
      label('Worn'), cursedCard(this.profile, RELIC_BY_ID[out], { worn: true }),
      label('New'), cursedCard(this.profile, RELIC_BY_ID[id], { worn: false }),
    );
    this.modal.show('Swap the curse?', body, [
      { label: 'Keep', onClick: () => {} },
      {
        label: 'Swap', primary: true, onClick: () => {
          if (!allowed() || !swapCursed(this.profile, out, id)) return;
          void this.save();
          done();
        },
      },
    ]);
  }

  /**
   * Claim reliquary `id` (plans/late-game/03 §3.4): the canvas tap or the HUD
   * chip. It is input, so it is in the replay. Both are trusted pointer
   * events, so the capture listener has already stamped `lastTouch` (engaged).
   * The Autocaster never calls this.
   */
  private claimReliquary(id: number | undefined): void {
    const run = this.run;
    if (id === undefined || !run || this.screen !== 'run' || run.outcome) return;
    applyInput(run, { claim: id });
    this.runDirty = true;
  }

  /** Keep the reliquary chip in step with the run: the soonest to fade drains it. */
  private syncReliquaries(run: RunState): void {
    const r = run.reliquaries[0];
    this.hud.setReliquary(r ? {
      left: Math.max(0, Math.min(1, (r.until - run.time) / Math.max(0.001, r.until - r.at))),
      count: run.reliquaries.length,
    } : null);
  }

  /** A touch this recent counts as a watching player (plans/late-game/01 §3.3). */
  private engaged(): boolean {
    return Date.now() - this.lastTouch <= BALANCE.offline.engagedSeconds * 1000;
  }

  /** Open the rift on the field: the canvas tap or the HUD chip. Never on a stopped arena, nor over a draft. */
  private tapRift(): void {
    const run = this.run;
    if (!run || this.screen !== 'run' || run.rift?.phase !== 'shown' || run.draft || this.simSpeed() === 0) return;
    applyInput(run, { tapRift: true });
    this.runDirty = true;
  }

  /** Take choice `index` of the open rift, or leave it (−1). */
  private chooseRift(index: number): void {
    const run = this.run;
    if (!run || this.screen !== 'run' || this.paused || run.rift?.phase !== 'choosing') return;
    applyInput(run, { chooseRift: index });
    this.runDirty = true;
    this.loop.resetClock();
  }

  /** Keep the rift's chip and panel in step with the run (plans/late-game/02 §2). */
  private syncRift(run: RunState): void {
    const r = run.rift;
    const shown = r?.phase === 'shown';
    this.hud.setRift(shown ? {
      rarity: RIFT_BY_ID[r.id].rarity,
      left: Math.max(0, Math.min(1, (r.closesAt - run.time) / Math.max(0.001, r.closesAt - r.at))),
      blocked: run.draft !== null,
    } : null);
    const choosing = r?.phase === 'choosing';
    if (choosing) this.riftPanel.show(run);
    else if (this.riftPanel.open) this.riftPanel.hide();
    this.music.duck(choosing);
  }

  /** The HUD's speed toggle (§6.2): steps through what is unlocked. */
  private cycleSpeed(): void {
    const max = maxSpeed(this.profile);
    const next = (runSpeed(this.profile) % max) + 1;
    this.profile.settings.speed = next as 1 | 2 | 3;
    this.devSpeed = null;
    this.hud.setSpeed(max, next);
  }

  /** Keep the draft panel in step with the run's open offer. */
  private syncDraft(run: RunState, realDt: number): void {
    if (run.draft !== this.shownDraft) {
      this.shownDraft = run.draft;
      if (run.draft) {
        const seen = new Set(this.profile.seenCards);
        const opening = this.opening > 1 && run.draftsOpened <= this.opening;
        // The player's draft timer (R1 §5): null is no clock at all.
        const clock = playerDraftSeconds(this.profile);
        this.draft.show({
          level: run.draft.level,
          cards: run.draft.cards,
          suggested: run.draft.suggested,
          timed: this.profile.tutorial.firstDraft,
          // A hand with an anomaly gets the full time, the Tactician's too (plans/late-game/04 §3).
          seconds: holdsAnomaly(run.draft.cards) ? Math.max(clock ?? 0, BALANCE.anomalies.seconds) : clock ?? 0,
          clock: clock !== null,
          seen: (key) => seen.has(key),
          rerolls: run.rerolls,
          banishes: run.banishes,
          banishable: run.draft.cards.map((c) => banishable(run, c)),
          banked: run.pendingDrafts,
          opening: opening ? { at: run.draftsOpened, of: this.opening } : null,
          autoTake: null,
          badges: run.draft.cards.map((c) => cardBadges(run, c)),
          anomalies: Object.fromEntries(run.weapons.filter((w) => w.anomaly).map((w) => [w.id, w.anomaly])),
          anomalyFirst: this.profile.anomalies.found.length + this.profile.anomalies.glimpsed.length === 0,
        });
        for (const c of run.draft.cards) {
          const key = cardKey(c);
          if (!seen.has(key) && c.kind !== 'fallback' && c.kind !== 'overlevel') this.newCards.push(key);
          seen.add(key);
        }
        this.profile.seenCards = [...seen];
      } else {
        this.draft.hide();
      }
    }
    if (!run.draft || this.paused) return;
    const tick = this.draft.tick(realDt);
    if (tick === 'timeout') this.pick(run.draft.suggested);
    else if (tick === 'take-all') this.takeAll();
  }

  /** Take a card now, between steps: the first draft is taken with the arena stopped. */
  private pick(index: number): void {
    const run = this.run;
    if (!run?.draft || this.paused || this.screen !== 'run') return;
    applyInput(run, { pick: index });
    this.runDirty = true;
    if (!this.profile.tutorial.firstDraft) {
      this.profile.tutorial.firstDraft = true;
      this.loop.resetClock();
      void this.save();
    }
  }

  /** Take every banked draft's suggestion at once (U2). The cards it took are seen: they are on the tower. */
  private takeAll(): void {
    const run = this.run;
    if (!run?.draft || this.paused || this.screen !== 'run') return;
    const from = run.events.length;
    applyInput(run, { takeAll: true });
    this.runDirty = true;
    const seen = new Set(this.profile.seenCards);
    for (const ev of run.events.slice(from)) {
      if (ev.kind !== 'picked' || ev.card.kind === 'fallback' || ev.card.kind === 'overlevel' || seen.has(cardKey(ev.card))) continue;
      seen.add(cardKey(ev.card));
      this.newCards.push(cardKey(ev.card));
    }
    this.profile.seenCards = [...seen];
  }

  private reroll(): void {
    const run = this.run;
    if (!run?.draft || this.paused || this.screen !== 'run') return;
    applyInput(run, { reroll: true });
    this.runDirty = true;
  }

  /** Strike card `index` from the draft for this run (N1). */
  private banish(index: number): void {
    const run = this.run;
    if (!run?.draft || this.paused || this.screen !== 'run') return;
    applyInput(run, { banish: index });
    this.runDirty = true;
  }

  private castUltimate(): void {
    const run = this.run;
    // Not while the arena is stopped (paused, or the first draft waiting for
    // a pick): a Nova there would land on a frozen field.
    if (!run || this.simSpeed() === 0) return;
    applyInput(run, { ult: true });
  }

  private step(): void {
    const run = this.run;
    if (!run || run.outcome) return;
    // Input lands between steps (`applyInput`); a fall plays out before the
    // results screen (§4.6), see `frame`. The Autocaster casts on the same
    // rule as the idle bot (§6.2).
    const ult = autoUlt(this.profile) && autoUltWanted(run);
    if (run.omen) {
      // An Omen's every input lands between steps (plans/late-game/11 §4.7), the Autocaster's too, so its log replays.
      if (ult) applyInput(run, { ult });
      step(run, SIM_DT);
    } else {
      step(run, SIM_DT, ult ? { ult } : undefined);
    }
    // A new wave: tally the one just ended, and snapshot on this step boundary (§12.4).
    if (run.wave > this.snapshotWave && !run.outcome) {
      this.snapshotWave = run.wave;
      this.tallyWave(run);
      this.snapshot(run);
    }
  }

  /**
   * Serialise the run now and queue its write. Any step boundary will do,
   * not only a wave start: the run carries its own RNG and input lands
   * between steps, so a snapshot resumes exactly.
   */
  private snapshot(run: RunState): void {
    this.snapshotAt = Date.now();
    this.runDirty = false;
    const snapshot = snapshotRun(run, this.profile, { ...this.burn, waveShards: this.waveShards });
    this.write(() => saveRunSnapshot(snapshot));
  }

  /**
   * Stored Light (plans/late-game/01 §3.3): the wave since `waveWall` goes to
   * the played bucket if a touch landed in it or in the window before now.
   */
  private tallyWave(run: RunState): void {
    const now = Date.now();
    tallyWave(this.burn, run.shards - this.waveShards, waveEngaged(this.lastTouch, this.waveWall, now));
    this.waveShards = run.shards;
    this.waveWall = now;
  }

  /** The HUD's Stored Light chip and gauge: what the pool has left once this run's bonus is reserved. */
  private showStored(run: RunState): void {
    const rates = storedRates(this.profile);
    if (!rates || this.poolAtStart <= 0) {
      this.hud.setStored(0, 0, 0, false);
      return;
    }
    const now = Date.now();
    const played = waveEngaged(this.lastTouch, this.waveWall, now);
    const tally = { ...this.burn };
    tallyWave(tally, run.shards - this.waveShards, played);
    const left = Math.max(0, this.profile.storedLight - storedWant(this.profile, tally));
    this.hud.setStored(left / this.poolAtStart, played ? rates.engaged : rates.handsOff, left, played);
    // R8 §3: the first time the chip dims, say why, once per profile.
    if (played) this.storedLit = true;
    else if (this.storedLit && left > 0 && !this.profile.tutorial.storedDim) {
      this.profile.tutorial.storedDim = true;
      void this.save();
      this.toasts.show('io-diamond', `Stored Light ×${rates.handsOff}`,
        `Left alone, it pays ×${rates.handsOff}. A touch in the last ${BALANCE.offline.engagedSeconds} s plays at ×${rates.engaged}.`);
    }
    if (left <= 0 && !this.poolDry) {
      this.poolDry = true;
      this.toasts.show('io-diamond', 'Stored Light spent', 'The rest of the run earns its own shards.');
      this.cues.storedDry();
    }
  }

  private frame(alpha: number, realDt: number): void {
    const now = Date.now();
    if (now - this.lastFrame > STALL_SECONDS * 1000) this.absent(now);
    this.lastFrame = now;
    const run = this.screen === 'run' || this.screen === 'results' ? this.run : null;
    if (run) {
      if (this.screen === 'run') this.announce(run);
      this.cues.play(run.events, this.music.rootHz());
      this.renderer.consume(run);
      run.events.length = 0;
    }
    this.slowMo.left = Math.max(0, this.slowMo.left - realDt);
    this.tune(run);
    this.dress(run);
    if (this.formChanged) this.tellShape();
    this.toasts.hold(this.screen === 'run' && this.draft.open);
    this.toasts.tick(realDt);
    // A stopped arena draws until what still moves has finished, then rests
    // the GPU until something changes (plans/android-gpu-crash.md §1).
    const stopped = this.screen === 'run' && this.simSpeed() === 0;
    this.setArena(stopped ? 'stopped' : 'live');
    // Awake only while the arena moves: a paused run, the hub and the results keep the usual timeout.
    this.awake.want(this.profile.settings.keepAwake && this.screen === 'run' && !stopped);
    if (!(stopped && this.renderer.settled)) {
      const t0 = performance.now();
      this.renderer.render(run, alpha, realDt);
      if (this.screen === 'run') this.measure(realDt, performance.now() - t0);
    }
    if (this.screen === 'run' && run) {
      // Cards taken since the last snapshot: one more, at most every couple of seconds.
      if (this.runDirty && !run.outcome && now - this.snapshotAt >= PICK_SNAPSHOT_MS) this.snapshot(run);
      this.showRunCard(run);
      this.syncDraft(run, realDt);
      this.syncRift(run);
      this.syncReliquaries(run);
      this.lastLight(run);
      this.hud.setHurry(this.hurry(run));
      this.hud.update(run);
      this.showStored(run);
      this.hud.setZoomed(this.renderer.camera.zoomedIn, this.renderer.camera.atClose);
      if (run.outcome?.kind === 'fell' && this.renderer.fallDone) this.endRun(run);
      // Boss Rush won (N8): the sim held the last kill's beat; the results follow.
      if (run.outcome?.kind === 'cleared') this.endRun(run);
    }
    // Auto-restart waits while a card (welcome back) is up, so a run never starts under it.
    if (this.screen === 'results' && !this.modal.open) this.results.tick(realDt);
    this.showStory();
    this.sinceSave += realDt;
    if (this.sinceSave >= AUTOSAVE_SECONDS) void this.save();
  }

  /** Mark the stage stopped or live, touching the DOM only on a change. */
  private setArena(arena: 'stopped' | 'live'): void {
    if (arena === this.arena) return;
    this.arena = arena;
    this.els.stage.dataset.arena = arena;
  }

  /** The music's mood (§10.4): the hub's drift, a run's walk, a boss fight's churn. */
  private tune(run: RunState | null): void {
    if (!run || this.screen !== 'run') {
      this.music.set('hub', this.profile.region);
      this.music.setFormed(false);
      return;
    }
    // Final Form's layer (plans/late-game/07): from the form until the run ends, and again on a resume.
    this.music.setFormed(run.form.wave !== null);
    const boss = run.boss !== null && run.boss.killedIn === null;
    // A stratum of the Abyss has its own voice (plans/late-game/08 §5.1).
    const region = runRegion(run);
    const stratum = region.abyss?.stratum ? STRATUM_BY_ID[region.abyss.stratum] : undefined;
    this.music.set(boss ? 'boss' : 'run', region.index, stratum?.tone ?? null);
  }

  /**
   * The root's two presentation attributes (plans/visual-identity.md §2): the
   * ground's last light follows the hub's region or the run's (the canvas's
   * sky too), and the quality
   * tier decides whether glass may blur. Both write only on a change.
   */
  /**
   * The stage turned or folded (plans/large-screens.md §10.3). A run's light
   * keeps the shape it started with, for determinism; the camera already
   * refits it whole. The first time that leaves a visibly different shape,
   * one toast says so. A Daily Omen's light never followed the stage, so it
   * says nothing. Checked a frame after the change, once the camera has
   * measured the new stage.
   */
  private tellShape(): void {
    this.formChanged = false;
    const run = this.run;
    if (this.shapeTold || this.screen !== 'run' || !run || run.omen) return;
    if (!shapeDrifted(run.arena, this.renderer.stageOval())) return;
    this.shapeTold = true;
    this.toasts.show('io-locate', 'The light holds', 'The light keeps its shape until the next run.');
  }

  private dress(run: RunState | null): void {
    const root = document.documentElement;
    const inRun = run !== null && (this.screen === 'run' || this.screen === 'results');
    const region = inRun ? runRegion(run).index : this.profile.region;
    applyGround(root, region);
    this.renderer.setHorizon(lastLightFor(region));
    applyQuality(root, this.renderer.quality);
  }

  /** Feed the quality scaler a real frame: its wall time and the ms spent drawing it. */
  private measure(realDt: number, drawMs: number): void {
    // A tier the player chose is theirs: the scaler stands by.
    if (this.benching || readStoredQuality() !== 'auto') return;
    // A paused arena draws next to nothing: its frames say nothing about a busy one.
    if (this.simSpeed() === 0) {
      this.scaler.reset();
      return;
    }
    const from = this.renderer.quality;
    const to = this.scaler.tick(realDt, drawMs, from, frameBudget(this.loop.frameInterval));
    if (to) {
      console.info(`[quality] ${from} → ${to}`);
      this.renderer.setQuality(to);
    }
  }

  /**
   * What the app makes of this frame's sim events: the Bestiary's card on an
   * enemy's first sight (§4.3), a relic found, and the beats that bend time
   * (the slow killing blow on a boss, a hit-stop on its phase change).
   */
  private announce(run: RunState): void {
    for (const ev of run.events) {
      switch (ev.kind) {
        case 'firstSight':
          if (!this.profile.seenEnemies.includes(ev.enemy)) {
            const def = ENEMY_BY_ID[ev.enemy];
            this.toasts.show(def.icon, `New · ${def.name}`, def.text, 'enemy');
          }
          break;
        case 'relicDrop': {
          const def = RELIC_BY_ID[ev.relic];
          this.toasts.show(def.icon, `Relic · ${def.name}`, def.text, 'relic');
          break;
        }
        case 'eliteSpawn':
          // A Keeper (plans/late-game/08 §3.1) holds its floor: its own toast.
          if (ev.keeper !== undefined) this.toasts.show('vertical-banner', `The Keeper of floor ${ev.keeper}`, 'The next floor waits until it falls.', 'relic');
          else if (ev.champion) {
            this.toasts.show('vertical-banner', 'A Champion comes', 'Slay it for a relic.', 'relic');
            this.tellInRun('champion');
          } else if (ev.aura !== null) this.tellInRun('aura');
          break;
        case 'reliquary':
          // Taught by the toast (plans/late-game/03 §2), as the Champion's is; the first says where to look.
          this.toasts.show('locked-chest', 'A reliquary', ev.first ? 'Tap the chest, or the chip by your ultimate, before it fades.' : 'Tap it before it fades.', 'relic');
          break;
        case 'secret':
          // A stir (plans/late-game/05 §2): a quiet toast, nothing else changes. A find is the renderer's gold banner.
          if (ev.stage === 'stir') this.toasts.show('all-seeing-eye', 'Something stirred', 'A line is written in the Recipe Book.', 'gold');
          break;
        case 'anomaly': {
          // Taken (plans/late-game/04 §2): the toast names it; the renderer flashes the mount.
          const def = ANOMALY_BY_ID[ev.anomaly];
          this.toasts.show(def.icon, `Anomaly · ${def.name}`, def.rule, 'relic');
          break;
        }
        case 'reliquaryClaim': {
          const def = RELIC_BY_ID[ev.relic];
          this.toasts.show(def.icon, `Cursed · ${def.name}`, `${def.text} ${curseLine(def)}`, 'relic');
          break;
        }
        case 'riftAppear':
          // The first rift a watching player meets gets its card (R1 §4); the First Tear's toast
          // keeps teaching it after that, until it is opened (plans/late-game/02 §2).
          if (this.tellInRun('tear')) break;
          if (ev.id === 'first-tear') this.toasts.show(RIFT_BY_ID[ev.id].icon, 'A rift!', 'Tap it before it closes.', 'relic');
          break;
        case 'bossKill': {
          this.slowMo = { left: BOSS_KILL_SLOWMO.seconds, speed: BOSS_KILL_SLOWMO.speed };
          // A Trial is won here (R2 §1): the run says what it pays, not only the results.
          const prize = run.trial ? trialPrize(this.profile, run.trial) : null;
          if (prize) this.toasts.show(TRIAL_BY_ID[prize.id].icon, `Trial won · ${TRIAL_BY_ID[prize.id].name}`, prize.line, 'gold');
          break;
        }
        case 'waveStart': {
          // An overtime trophy (N4) is told as it is earned (R2 §1); the results pay it.
          const t = trophyAt(this.profile, run, ev.wave);
          if (t) this.toasts.show('trophy', `Trophy · overtime +${t.overtime}`, `A light on the tower · +${formatNumber(t.shards)} shards`, 'gold');
          break;
        }
        case 'finalForm': {
          // Final Form (plans/late-game/07 §2): the arena slows; the first per frame gets a toast too.
          this.slowMo = { left: FORM_SLOWMO.seconds, speed: FORM_SLOWMO.speed };
          if (!this.profile.forms[ev.frame]) {
            const frame = frameById(ev.frame);
            this.toasts.show('crown', `Final Form · ${frame.form.name}`, frame.form.text, 'gold');
          }
          break;
        }
        case 'bossPhase':
          this.slowMo = { left: PHASE_HITSTOP.seconds, speed: PHASE_HITSTOP.speed };
          break;
        default:
          break;
      }
    }
  }

  private endRun(run: RunState): void {
    // The last part-wave goes to its bucket like the others (plans/late-game/01 §3.3).
    this.tallyWave(run);
    const summary = bankRun(this.profile, run, this.newCards, runSpeed(this.profile), this.burn, this.plan());
    this.burn = emptyTally();
    this.poolAtStart = 0;
    this.fromOmen = summary.omen !== null;
    if (summary.omen?.trims.length) this.dressTower();
    // An Omen never marches the frontier on (§2): it is no region's run.
    const marched = !summary.omen && marchOn(this.profile, summary, this.plan());
    // A downgrade that landed mid-run takes effect now, between runs.
    this.fitPlan();
    if (summary.finalForm) this.dressTower();
    // The banked profile lands before the snapshot is cleared: killed between
    // the two, the snapshot is stale (its run count is behind) and is dropped
    // on boot, so the run is paid exactly once.
    void this.save();
    this.runDirty = false;
    this.write(() => clearRunSnapshot());
    // A rolling backup at every run's end (U12): the last few profiles, should a write go wrong.
    const kept = this.profile;
    this.write(() => pushBackup(kept));
    this.modal.close();
    this.draft.hide();
    this.riftPanel.hide();
    this.hud.setRift(null);
    this.hud.setReliquary(null);
    this.music.duck(false);
    this.shownDraft = null;
    this.go('results');
    // A first boss kill holds the results for its ceremony: no auto-restart
    // past it, unless Frontier March is carrying the next run onward.
    const ceremony = this.profile.ceremony !== null;
    // Auto-restart never follows an Omen (plans/late-game/11 §2).
    const restart = automations(this.profile).has('auto-restart') && (!ceremony || marched) && !summary.omen;
    // A profile's first results lead to the Forge (§7.1 "First death → Forge", playtest U1).
    const lead = this.profile.records.runs === 1 && !ceremony && !summary.omen ? 'hub' : 'again';
    this.results.show(summary, restart, ceremony ? 'Map' : 'Forge', sealedRegion(this.profile, this.plan())?.name ?? null, lead);
    if (summary.unlocks.length > 0) this.cues.unlock();
  }

  /** A feat's reward paid: its chime, and the shards passed back to the view. */
  private claimed(shards: number): number {
    if (shards > 0) this.cues.claim();
    return shards;
  }

  private buy(id: string): boolean {
    if (this.screen !== 'hub' || !buyNode(this.profile, id)) return false;
    this.cues.purchase();
    this.dressTower();
    void this.save();
    return true;
  }

  private refund(id: string): boolean {
    if (this.screen !== 'hub' || !refundNode(this.profile, id)) return false;
    this.dressTower();
    void this.save();
    return true;
  }

  /**
   * A hub view's explainers (§7.1): the unread ones when it opens, all of
   * them when its "?" is pressed. They count as read once dismissed, so a
   * card that pushes one aside (welcome back, the ending) leaves it for the
   * next visit; none is told over another card, or after the view has gone.
   */
  private explain(view: HubView, asked: boolean, wait: number): void {
    if (wait > 0) {
      window.setTimeout(() => this.explain(view, asked, 0), wait);
      return;
    }
    // A story card waiting goes first (playtest B3); its close tells this view's card.
    if (this.screen !== 'hub' || this.hub.current !== view || this.modal.open || this.story !== null) return;
    const defs = asked ? explainersFor(this.profile, view, this.plan()) : unreadExplainers(this.profile, view, this.plan());
    if (defs.length === 0) return;
    this.modal.show(defs[0].title, explainerBody(defs), [{
      label: 'Got it',
      primary: true,
      onClick: () => {
        markExplained(this.profile, defs.map((d) => d.id));
        void this.save();
      },
    }], 'hub-explainer');
  }

  /**
   * Queue a mid-run explainer (R1 §4), unless it has been told. Only to a
   * player who is watching: a run left alone never stops for a card, and the
   * next meeting while they watch tells it instead. True when queued.
   */
  private tellInRun(id: ExplainerId): boolean {
    if (this.profile.tutorial.explained.includes(id) || this.runCards.includes(id) || !this.engaged()) return false;
    this.runCards.push(id);
    return true;
  }

  /**
   * Show the waiting story card once the hub is free (playtest B3). Once it
   * is closed, the view's unread explainer, held back for it, is told.
   */
  private showStory(): void {
    const story = this.story;
    if (!story || !storyReady(performance.now(), story, this.screen, this.modal.open, this.settings.open)) return;
    this.story = null;
    this.modal.show(story.title, story.body, story.buttons.map((b) => ({
      ...b,
      onClick: () => {
        b.onClick();
        const view = this.hub.current;
        if (this.screen === 'hub' && view && !this.modal.open) this.explain(view, false, 0);
      },
    })));
  }

  /**
   * Show the next mid-run explainer once the arena is free: the run holds
   * still until it is read, as the first draft does. Never over an open
   * draft or a rift being chosen (playtest B4): the card waits for them.
   */
  private showRunCard(run: RunState): void {
    if (this.runCards.length === 0 || !runCardReady(run, this.paused, this.modal.open, this.settings.open)) return;
    // A card whose moment passed while it waited (the rift shut) is dropped unread.
    this.runCards = this.runCards.filter((id) => !runCardStale(id, run));
    if (this.runCards.length === 0) return;
    const def = EXPLAINER_BY_ID[this.runCards.shift()!];
    this.paused = true;
    this.modal.show(def.title, explainerBody([def]), [{
      label: 'Got it',
      primary: true,
      onClick: () => {
        markExplained(this.profile, [def.id]);
        void this.save();
        this.paused = false;
        this.loop.resetClock();
      },
    }]);
  }

  /** The Forge opened. True the very first time, when it teaches (§7.1). */
  private forgeOpened(): boolean {
    if (this.profile.tutorial.forgeIntro) return false;
    this.profile.tutorial.forgeIntro = true;
    void this.save();
    return true;
  }

  private openPause(note = ''): void {
    if (this.screen !== 'run' || this.modal.open) return;
    this.paused = true;
    this.pauseNote = note;
    // The full build and the tower's stats (U3): what the HUD strip only hints at.
    const body = document.createElement('div');
    body.className = 'pause-body';
    if (note) {
      const p = document.createElement('p');
      p.className = 'modal-body';
      p.textContent = note;
      body.append(p);
    }
    // Back from an absence: what it paid, above the build.
    const away = this.awayCard;
    if (away) body.append(away);
    if (this.run) {
      body.append(buildList(buildOf(this.run)));
      // The contract this run was taken for (plans/late-game/10 §2), under the build.
      const contract = contractById(this.profile, this.run.contract);
      if (contract) {
        const c = document.createElement('p');
        c.className = 'modal-body pause-contract';
        c.textContent = `Contract · ${contractText(contract)}`;
        body.append(c);
      }
      body.append(statsList(this.run));
    }
    this.modal.show(away ? 'Welcome back' : 'Paused', body, [
      { label: 'Retreat', onClick: () => this.retreat() },
      { label: 'Settings', onClick: () => this.openSettings() },
      { label: 'Resume', primary: true, onClick: () => { this.unpause(); this.loop.resetClock(); } },
    ], 'pause');
  }

  /** Off the pause menu: the run plays on, and the welcome-back card is spent. */
  private unpause(): void {
    this.paused = false;
    this.awayCard = null;
  }

  /** The settings (§10.1): from the hub's gear, or from the pause menu mid-run. */
  private openSettings(): void {
    if (this.screen === 'run') this.paused = true;
    this.settings.show(this.profile, this.screen === 'hub');
  }

  /** Back from the settings: a run returns to its pause menu, still paused. */
  private settingsClosed(): void {
    void this.save();
    if (this.screen === 'run') {
      this.paused = false;
      this.openPause();
    }
  }

  private changeSettings(edit: (s: Settings) => void, save = true): void {
    edit(this.profile.settings);
    this.applySettings();
    if (save) void this.save();
  }

  private applySettings(): void {
    const s = this.profile.settings;
    applySettings(s, { synth: this.synth, renderer: this.renderer, root: document.documentElement });
    const cap = s.frameRate === 'device' ? null : s.frameRate;
    if ((cap ? 1000 / cap : 0) !== this.loop.frameInterval) {
      this.loop.setFrameCap(cap);
      // The old window's frames were timed against the old cap.
      this.scaler.reset();
    }
  }

  /**
   * Replace the profile, between runs only: P9's reset (a fresh one), or
   * U12's import and restore. It and no run snapshot are written, then the
   * page reloads onto them.
   */
  private async replace(profile: Profile): Promise<void> {
    if (this.screen !== 'hub') return;
    this.profile = profile;
    this.write(() => clearRunSnapshot());
    await this.save();
    window.location.reload();
  }

  /** A retreat banks at once, exactly like a fall (§4.2), even mid-draft. */
  private retreat(): void {
    const run = this.run;
    this.unpause();
    if (!run || run.outcome || this.screen !== 'run') return;
    applyInput(run, { retreat: true });
    this.endRun(run);
  }

  /**
   * One step back (the back button, Escape): the settings, then a dialog,
   * then the screen's own step (a run pauses, the results leave for the hub,
   * a hub page goes back toward the Tower). True when it took a step; false
   * at the Tower with nothing open.
   */
  private back(): boolean {
    if (this.settings.open) {
      this.settings.close();
      return true;
    }
    if (this.modal.open) {
      this.modal.close();
      this.unpause();
      return true;
    }
    if (this.screen === 'run') {
      this.openPause();
      return true;
    }
    if (this.screen === 'results') return this.results.back();
    if (this.screen === 'hub') return this.hub.back();
    return false;
  }

  /**
   * The native back button. Any step back forgets a pending exit; at the
   * Tower the first press only says a second one leaves (true: consumed).
   */
  private nativeBack(): boolean {
    if (this.back()) {
      this.exit.reset();
      this.hideExitHint();
      return true;
    }
    if (this.screen !== 'hub') return false;
    if (this.exit.press()) {
      this.hideExitHint();
      return false;
    }
    this.showExitHint();
    return true;
  }

  private showExitHint(): void {
    if (!this.exitHint) {
      const el = document.createElement('div');
      el.className = 'exit-hint';
      el.setAttribute('role', 'status');
      el.textContent = 'Press back again to exit';
      this.els.overlay.append(el);
      this.exitHint = el;
    }
    this.exitHint.hidden = false;
    window.clearTimeout(this.exitHintTimer);
    this.exitHintTimer = window.setTimeout(() => this.hideExitHint(), EXIT_WINDOW_MS);
  }

  private hideExitHint(): void {
    window.clearTimeout(this.exitHintTimer);
    if (this.exitHint) this.exitHint.hidden = true;
  }

  /** Queue a write behind every earlier one. */
  private write(fn: () => Promise<void>): void {
    this.writes = this.writes.then(fn).catch((err: unknown) => console.error('[save] write failed', err));
  }

  private save(): Promise<void> {
    this.sinceSave = 0;
    const profile = this.profile;
    profile.lastSeen = stampSeen(profile.lastSeen, Date.now());
    this.write(() => saveProfile(profile));
    return this.writes;
  }

  private bindLifecycle(): void {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') {
        void this.hidden();
      } else {
        this.absent(Date.now());
      }
    });
    // Browsers start audio only from a gesture: the first one anywhere wakes it.
    const wake = (): void => this.synth.start();
    document.addEventListener('pointerdown', wake);
    // Stored Light's "played" (plans/late-game/01 §3.3): any touch or key on the
    // run screen, caught before any handler, so no input needs listing.
    const touched = (e: Event): void => {
      if (this.screen === 'run' && e.isTrusted) this.lastTouch = Date.now();
    };
    document.addEventListener('pointerdown', touched, true);
    document.addEventListener('keydown', touched, true);
    document.addEventListener('keydown', (e) => {
      wake();
      if (e.key === 'Escape') this.back();
      if (e.key === ' ' && this.screen === 'run') {
        e.preventDefault();
        this.castUltimate();
      }
      // Dev only: any sim speed on 1/2/3, unlocked or not.
      if (import.meta.env.DEV && (e.key === '1' || e.key === '2' || e.key === '3')) {
        this.devSpeed = Number(e.key);
      }
    });
    bindNativeLifecycle({
      onBack: () => this.nativeBack(),
      onPause: () => this.hidden(),
      onResume: () => this.absent(Date.now()),
    });
  }

  /** Going away (§6.1): the run pauses, and the profile is stamped and saved. */
  private hidden(): Promise<void> {
    // No frames at all while away. A browser stops rAF for a hidden page, but
    // a WebView behind the launcher is not always told it is hidden, and a
    // frame drawn while its surface is being torn down or rebuilt is a known
    // way into a GPU driver crash. `absent` starts the loop again.
    if (this.booted) this.loop.stop();
    // Back in front later starts the two-back count over.
    this.exit.reset();
    this.hideExitHint();
    // No sound behind the launcher either (the music and every cue).
    this.synth.setHidden(true);
    // A hidden page's frames are not real frames: the scaler's window is dropped.
    this.scaler.reset();
    if (this.screen === 'run' && !this.settings.open) this.openPause();
    // Android may kill a backgrounded app outright: the run is kept as it stands.
    if (this.screen === 'run' && this.run && !this.run.outcome) this.snapshot(this.run);
    return this.save();
  }

  /**
   * Back from an absence (§6.1), however it was noticed: the page shown
   * again, the native resume, or a stalled frame. The loop drops the gap
   * rather than fast-forwarding the sim, and anything over a minute since
   * the profile was last stamped pays offline. Safe to call twice: the
   * first call stamps the profile.
   */
  private absent(now: number): void {
    // Only once the page can be seen: the native resume may come first.
    if (document.visibilityState !== 'hidden') {
      if (this.booted) this.loop.start();
      this.synth.setHidden(false);
    }
    this.loop.resetClock();
    this.awake.shown();
    this.lastFrame = now;
    this.welcomeBack(now);
  }

  /** The HUD's Autocaster switch (§6.2). */
  private toggleAutoUlt(): void {
    this.profile.settings.autoUlt = !this.profile.settings.autoUlt;
    this.hud.setAutoUlt(automations(this.profile).has('auto-ult'), this.profile.settings.autoUlt);
    void this.save();
  }
}

/** What Restore purchase came to, in Settings' words. */
function restoreText(r: PurchaseResult): string {
  switch (r.status) {
    case 'purchased':
    case 'already-owned':
      return 'Restored. The full game is yours.';
    case 'not-found':
      return 'No purchase was found on this Google account.';
    case 'pending':
      return 'Your payment is still pending with Google Play.';
    case 'cancelled':
      return '';
    case 'unavailable':
    case 'error':
      return r.message;
    default: {
      const exhaustive: never = r;
      return exhaustive;
    }
  }
}
