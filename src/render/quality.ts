/**
 * The quality knob. Presentation only: nothing here may reach a value the
 * sim reads. Ported from the legacy `data/quality.ts` plus the auto-detect
 * that used to live in `Game.ts`.
 */
export type QualityTier = 'high' | 'medium' | 'low';

export interface QualityProfile {
  /** Multiplier on every emitter's particle count. */
  particleScale: number;
  /** Ceiling on the live particle pool. */
  maxParticles: number;
  /** Whether the additive glow pass runs as `lighter`. */
  additive: boolean;
  /** Cap handed to the camera's `min(devicePixelRatio, cap)`. */
  dprCap: number;
  /** Cached drop shadows under entities. */
  shadows: boolean;
  /**
   * How much enemy motion runs (plans/enemy-animation.md §2): `full`, or
   * `lite` (offsets and a half hit squish, no squash, easing or timed pops).
   * A lower tier only drops animations, never swaps in different ones.
   */
  motion: 'full' | 'lite';
}

export const BASE_QUALITY: Record<QualityTier, QualityProfile> = {
  high:   { particleScale: 1.00, maxParticles: 600, additive: true,  dprCap: 2.0, shadows: true,  motion: 'full' },
  medium: { particleScale: 0.50, maxParticles: 360, additive: true,  dprCap: 1.5, shadows: true,  motion: 'full' },
  low:    { particleScale: 0.25, maxParticles: 200, additive: false, dprCap: 1.0, shadows: false, motion: 'lite' },
};

/**
 * Android's tiers draw less (plans/android-gpu-crash.md). The WebView runs
 * its GPU thread inside the app, so a driver fault (Adreno, Mali) kills the
 * game outright; what it is fed matters more than on a desktop.
 *
 * - **A smaller surface.** Its pixels grow with the square of the density
 *   cap, and running a driver out of memory is a common way to crash it:
 *   1.5× on `high` is 56% of the pixels of 2×, and a phone's screen is
 *   dense enough that it barely shows.
 * - **Additive glow on `high` only.** `lighter` blending costs fill rate
 *   and is a blend state some mobile drivers get wrong; a phone the scaler
 *   has moved down to `medium` is one already short of headroom.
 */
const ANDROID: Record<QualityTier, Partial<QualityProfile>> = {
  high:   { dprCap: 1.5 },
  medium: { dprCap: 1.25, additive: false },
  low:    {},
};

export function isAndroid(): boolean {
  return typeof navigator !== 'undefined' && /Android/i.test(navigator.userAgent);
}

export function qualityFor(android: boolean): Record<QualityTier, QualityProfile> {
  if (!android) return BASE_QUALITY;
  return {
    high: { ...BASE_QUALITY.high, ...ANDROID.high },
    medium: { ...BASE_QUALITY.medium, ...ANDROID.medium },
    low: { ...BASE_QUALITY.low, ...ANDROID.low },
  };
}

/** The tiers on this device. */
export const QUALITY: Record<QualityTier, QualityProfile> = qualityFor(isAndroid());

export const DEFAULT_QUALITY: QualityTier = 'high';

/** The player's explicit choice. Fixed from the first store upload, like every storage key (R6). */
export const QUALITY_PREF_KEY = 'blue-hour-quality';

export function isQualityTier(value: unknown): value is QualityTier {
  return value === 'high' || value === 'medium' || value === 'low';
}

/**
 * The tier a device starts on when the preference is `'auto'`. Only a very
 * weak device (under 4 cores) starts at `low`; everything else starts at
 * `high` and the scaler, which watches real frames, settles it from there.
 */
export function initialQualityTier(): QualityTier {
  const cores = (typeof navigator !== 'undefined' && navigator.hardwareConcurrency) || 4;
  return cores >= 4 ? 'high' : 'low';
}

/** The stored preference. Anything unrecognised reads as `'auto'`. */
export function readStoredQuality(): 'auto' | QualityTier {
  try {
    if (typeof localStorage === 'undefined') return 'auto';
    const raw = localStorage.getItem(QUALITY_PREF_KEY);
    return raw === 'auto' || isQualityTier(raw) ? raw : 'auto';
  } catch {
    return 'auto';
  }
}

export function resolveQuality(): QualityTier {
  const pref = readStoredQuality();
  return pref === 'auto' ? initialQualityTier() : pref;
}

/** Store the player's choice; `'auto'` hands the tier back to the device guess and the scaler. */
export function storeQuality(pref: 'auto' | QualityTier): void {
  try {
    localStorage.setItem(QUALITY_PREF_KEY, pref);
  } catch {
    // Private mode or a full disk: the choice holds for this session only.
  }
}

const TIERS: readonly QualityTier[] = ['low', 'medium', 'high'];

/** The mean frame in ms over a window that demotes a tier: 60 fps with a little slack. */
export const FRAME_BUDGET_MS = 17;

/** The scaler's budget under a frame cap of `intervalMs` (0: none): the cap's frame, with the same slack. */
export function frameBudget(intervalMs: number): number {
  return Math.max(FRAME_BUDGET_MS, intervalMs * 1.02);
}
/**
 * The mean ms inside `Renderer.render` under which a tier may climb. The next
 * tier up costs roughly twice the fill (1.5× → 2× DPR is 1.8× the pixels,
 * twice the particles), so this leaves that doubled cost inside the budget.
 */
const PROMOTE_DRAW_MS = 6;
/** Frames discarded after a (re)start or a tier change: JIT warm-up, the rebakes. */
const WARMUP_FRAMES = 30;
/** Seconds of frames per verdict. */
const WINDOW_SECONDS = 2;
/** Consecutive windows with headroom before a climb. */
const PROMOTE_WINDOWS = 3;
/** Measured seconds before a tier that failed may be tried again; doubles per failure. */
const RETRY_SECONDS = 30;
/** A drop that leaves frames at least this share of what they were did not pay (B1). */
const DROP_PAID = 0.9;
/** Under this share of the frame spent drawing, a slow window is the display's pace, not the game's load. */
const IDLE_DRAW_SHARE = 0.25;
/** Frames this much quicker than the learned floor: the cap has lifted. */
const FLOOR_LIFT = 0.75;

/**
 * The dynamic quality scaler (see docs/performance.md). While the preference
 * is `'auto'`, it averages two-second windows of real frames: a window over
 * the frame budget drops one tier; three windows in a row that hold it with
 * draw-time headroom climb one. A tier that was dropped from may not be
 * retried for 30 measured seconds, then 60, 120…, so a device on the edge of
 * a tier settles below it instead of oscillating (each change rebakes sprites).
 *
 * A drop has to pay for itself (plans/bugs-and-perf-2026-12.md B1): when the
 * first window after one is no faster and drawing was a small share of the
 * frame, the slowness was the display's pace (a browser or OS capping rAF),
 * not the tier's. The scaler goes back without counting a failure, and from
 * then on judges windows against that pace, until frames run well under it.
 */
export class QualityScaler {
  private warmup = WARMUP_FRAMES;
  private frames = 0;
  private time = 0;
  private draw = 0;
  private steady = 0;
  /** Measured seconds so far: the clock the retry backoff runs on. */
  private clock = 0;
  private readonly failures: Record<QualityTier, number> = { low: 0, medium: 0, high: 0 };
  private readonly retryAt: Record<QualityTier, number> = { low: 0, medium: 0, high: 0 };
  /**
   * The display's own pace, learned from a drop that did not pay (B1): a
   * browser or OS capping rAF at 30 Hz reads as 33 ms frames on every
   * tier. 0 until learned.
   */
  private floorMs = 0;
  /** The last drop, until the window after it says whether it paid. */
  private dropped: { from: QualityTier; to: QualityTier; frameMean: number } | null = null;

  /**
   * Feed one frame: its wall seconds and the ms spent drawing it. Returns
   * the tier to move to when a window settles on a change; null otherwise.
   * `budgetMs` is the mean frame a window may reach before a drop: a player's
   * 30 fps cap (R5 §2) passes its own, or every window would read as slow.
   */
  tick(realDt: number, drawMs: number, tier: QualityTier, budgetMs = FRAME_BUDGET_MS): QualityTier | null {
    if (this.warmup > 0) {
      this.warmup--;
      return null;
    }
    this.frames++;
    this.time += realDt;
    this.draw += drawMs;
    this.clock += realDt;
    if (this.time < WINDOW_SECONDS) return null;
    const frameMean = (this.time * 1000) / this.frames;
    const drawMean = this.draw / this.frames;
    this.frames = 0;
    this.time = 0;
    this.draw = 0;
    if (this.floorMs > 0 && frameMean < this.floorMs * FLOOR_LIFT) this.floorMs = 0;
    const drop = this.dropped;
    this.dropped = null;
    if (drop && drop.to === tier && frameMean >= drop.frameMean * DROP_PAID && drawMean < frameMean * IDLE_DRAW_SHARE) {
      // The drop did not pay: the frames are the display's pace. Go back, and judge against that pace from now on.
      // The pace is the slower of the two windows: a capped display that hitches now and then would
      // otherwise read its next hitchy window as over the floor, drop again and come back, every time (B1).
      this.floorMs = Math.max(this.floorMs, frameMean, drop.frameMean);
      this.failures[drop.from]--;
      this.retryAt[drop.from] = 0;
      this.reset();
      return drop.from;
    }
    const budget = Math.max(budgetMs, this.floorMs * 1.02);
    const i = TIERS.indexOf(tier);
    if (frameMean > budget) {
      this.steady = 0;
      if (i === 0) return null;
      this.failures[tier]++;
      this.retryAt[tier] = this.clock + RETRY_SECONDS * 2 ** (this.failures[tier] - 1);
      this.dropped = { from: tier, to: TIERS[i - 1], frameMean };
      this.reset();
      return TIERS[i - 1];
    }
    if (drawMean > PROMOTE_DRAW_MS || i === TIERS.length - 1) {
      this.steady = 0;
      return null;
    }
    const up = TIERS[i + 1];
    if (++this.steady < PROMOTE_WINDOWS || this.clock < this.retryAt[up]) return null;
    this.reset();
    return up;
  }

  /**
   * Drop the window under way and warm up again: after a tier change, or
   * when the frames stop being real (hidden, paused, another tier chosen).
   * The retry backoff is kept: what failed on this device stays failed.
   */
  reset(): void {
    this.warmup = WARMUP_FRAMES;
    this.frames = 0;
    this.time = 0;
    this.draw = 0;
    this.steady = 0;
  }
}
