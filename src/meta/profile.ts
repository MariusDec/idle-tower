import type { ContractSpec, TrimId } from '../content/types';

/**
 * The profile: all meta state (§12.4). Owned by `meta/`; `sim/` never sees it,
 * only the frozen `RunConfig` that `buildRunConfig` derives from it.
 *
 * It starts small: fields arrive with the phase that uses them, and
 * each arrival that changes the shape is a new version on the ladder in
 * `save/migrate.ts`.
 */
export interface Profile {
  version: 29;
  /** Wall-clock ms the profile was created. */
  createdAt: number;
  /** The meta currency (§8.1), spent in the Forge. Whole shards only. */
  shards: number;
  /** Lifetime records and totals, for the results screen's NEW RECORD callouts. */
  records: {
    runs: number;
    bestWave: number;
    /** Most shards banked by one run. */
    bestShards: number;
    kills: number;
    elites: number;
    /** Shards Stored Light has paid out, in all (plans/late-game/01). */
    storedBurned: number;
  };
  /** Forge levels owned, by node id (§5.1). A missing id is level 0. */
  forge: Record<string, number>;
  /**
   * Forge weapon nodes: `records.runs` when each was bought
   * (plans/forge-weapon-pacing.md). A missing id was bought before this
   * existed, and is never fresh.
   */
  forgedAt: Record<string, number>;
  /** Owned keystones switched off (§11.4): kept, but no run applies them. */
  keystonesOff: string[];
  /** Draft cards seen at least once, by `cardKey`, for the NEW stamp (§4.5). */
  seenCards: string[];
  /** Enemy types ever seen, for discoveries and the Bestiary (§5.3). */
  seenEnemies: string[];
  /** Lifetime kills by enemy type, for the Bestiary. */
  killsBy: Record<string, number>;
  /**
   * Best wave per region, by region index (§5.2), and the runs ended there
   * (R1 §2: the Gatekeeper's later unlocks count them). `runs` is absent on
   * records made by hand in tests; v26 fills it in for old saves.
   * `recent`: the waves of its last few ordinary runs (R2 §4), oldest
   * first; absent until one ends there, so it needs no rung of its own.
   */
  regions: Record<string, { bestWave: number; runs?: number; recent?: number[] }>;
  /**
   * Bosses met, by id: kills and the fastest kill in seconds (§5.2's trophy).
   * `closest` (playtest-fun G4): the lowest HP share it has stood at when a
   * run ended; absent until a run ends with it standing, so no rung.
   */
  bosses: Record<string, { kills: number; fastest: number | null; closest?: number }>;
  /** Relics owned, by id, at their rank 1–3 (§5.3). */
  relics: Record<string, number>;
  /** Relics worn into the next run; never more than the relic slots. */
  equipped: string[];
  /** Feats earned ('done') and paid ('claimed'), by id (§5.4). */
  feats: Record<string, 'done' | 'claimed'>;
  /** Shards per minute of the most recent runs, newest last: the offline farm rate (§6.3). */
  farm: number[];
  /**
   * Stored Light (plans/late-game/01): shards a night away kept back from
   * Night Watch III on, paid out only as runs burn it. Never fades, no cap.
   */
  storedLight: number;
  /**
   * The rift journal (plans/late-game/02), by rift id: times it closed
   * untouched (glimpsed), times it was opened (seen), and how often each
   * choice was taken, by index.
   */
  rifts: Record<string, RiftRecord>;
  /**
   * Cursed relics worn in the cursed slot (plans/late-game/03 §3.3); their
   * ranks are in `relics`. A Bound one may sit in `equipped` instead.
   */
  cursedWorn: string[];
  /** Binding points by cursed relic: duplicates past rank III; Bound at `BALANCE.cursed.bindAt`. */
  bound: Record<string, number>;
  /** The deepest Abyss floor each cursed relic was worn to, for the compare sheet. */
  cursedBest: Record<string, number>;
  /**
   * Anomalies (plans/late-game/04): those taken (the Book's), those offered
   * and let go (glimpsed, until taken), runs since the last offer (the dry
   * ramp), and how many have been taken in all (the feats).
   */
  anomalies: { found: string[]; glimpsed: string[]; dry: number; taken: number };
  /**
   * Secrets (plans/late-game/05): each found, with the run number it was
   * found in (the margin's order); riddles heard, in order; lifetime tallies;
   * forms sighted. Unknown ids are ignored, as recipes are.
   */
  secrets: { found: Record<string, number>; heard: string[]; tally: Record<string, number>; sighted: string[] };
  /**
   * Final Forms reached (plans/late-game/07), by frame: the earliest region
   * wave it came at (null while only reached in the Abyss or Boss Rush), and
   * how many runs reached it.
   */
  forms: Partial<Record<string, { wave: number | null; count: number }>>;
  /** Wall-clock ms the game was last open, for offline earnings (§6.1). */
  lastSeen: number;
  /**
   * The Recipe Book (§5.3): evolutions found, and for the hints, runs that
   * carried each weapon and runs that took it to its evolving level, by id.
   */
  recipes: {
    found: string[];
    carried: Record<string, number>;
    readied: Record<string, number>;
  };
  /** A boss whose first fall still owes the map its ceremony (§7.3). */
  ceremony: string | null;
  /**
   * The Tactician's priority lists (§6.2), card item ids best first: `all`
   * for Tactician I; with Tactician II one per frame id, and one per frame
   * in a region, `frame@region` (U7).
   */
  tactics: Record<string, string[]>;
  /** The Tactician's Never lists (U7), keyed as `tactics`: never suggested while anything else is offered. */
  tacticsNever: Record<string, string[]>;
  /** Starlight (§9): Act 2's currency, spent in the Constellations. Whole only. */
  starlight: number;
  /** Constellation levels owned, by node id (§9). A missing id is level 0. */
  stars: Record<string, number>;
  /** The pacts (§9). */
  pacts: {
    /** The ranks the next run in a region is under, by pact id. */
    ranks: Record<string, number>;
    /** The highest heat each region's boss has fallen at, by region index: the records Starlight pays for. */
    best: Record<string, number>;
  };
  /**
   * The Abyss (§9): `best`, the deepest floor cleared (what Starlight was
   * paid against); `felled`, the strata's guardians felled in order
   * (plans/late-game/08 §4.4), whose feet open as waypoints; `start`, the
   * waypoint floor the next descent begins at.
   */
  abyss: { best: number; felled: number; start: number };
  /** Boss Rush (N8): the most stages cleared in one run, and the fastest full clear in sim seconds. */
  rush: { best: number; time: number | null };
  /** Fusions found (N9), by id, in the order found: the Recipe Book's second page. */
  fusions: string[];
  /** The Foreman's wishlist (N7): Forge node ids, in the order it buys them. At most `WISHLIST_MAX`. */
  wishlist: string[];
  /** Trials won (N5), by trial id: each pays once. */
  trials: Record<string, true>;
  /** The trial the next run is (N5), or null for an ordinary run. Cleared once that run banks. */
  trial: string | null;
  /**
   * The Contract board (plans/late-game/10): the meta RNG's counter, the three
   * cards (empty until the board opens), the one pinned to the Next line, the
   * one the next run is taken for, and how many have been done in all.
   */
  contracts: {
    seq: number; board: ContractSpec[]; pinned: string | null; taken: string | null; done: number;
    /** Where the player was when the taken card sent the next run elsewhere: the region, and the Abyss's waypoint. */
    back: { region: number; start: number } | null;
  };
  /**
   * The Daily Omen (plans/late-game/11): the day it first opened (0: not
   * yet; no earlier date pays), the last days played by day number (pruned
   * to `BALANCE.omen.keep`), scored Omens in all, the best band ever, and
   * the run in flight, if any.
   */
  omen: {
    since: number;
    days: Record<string, OmenDay>;
    played: number;
    best: number;
    pending: { day: number; practice: boolean } | null;
  };
  /** Trims the player has taken off the tower (N5): every won trim is worn unless listed here. */
  trimsOff: TrimId[];
  /**
   * Relic-set progress (N6), by region index: duplicates of a set's relics
   * past rank III. It ranks the set's bonus up.
   */
  sets: Record<string, number>;
  /** The region and frame the next run uses (§5.2, §4.4); the Abyss is `ABYSS_INDEX`, Boss Rush `RUSH_INDEX`. */
  region: number;
  frame: string;
  /** One-time teaching moments (§7.1), true once done. */
  tutorial: {
    /** The first draft of the game: authored, and the only one that pauses. */
    firstDraft: boolean;
    /** The first visit to the Forge, which highlights a node to buy. */
    forgeIntro: boolean;
    /** Explainers read (`content/explainers.ts`), by id: each is told unasked once. */
    explained: string[];
    /** The First Tear has been opened (plans/late-game/02 §2): rifts roll from now on. */
    firstRift: boolean;
    /** A reliquary has been claimed (plans/late-game/03 §2): the next one's window is no longer the lesson's. */
    firstReliquary: boolean;
    /** The HUD's Stored Light chip has dimmed once and said why (R8 §3). Optional: no save rung. */
    storedDim?: boolean;
  };
  settings: {
    /** Sim speed multiplier, 1–3 (§12.3). */
    speed: 1 | 2 | 3;
    /** Sound on or off (§10.4): the master switch, over the volumes. */
    sound: boolean;
    /** Autocaster on or off, once owned (§6.2); the HUD toggles it. */
    autoUlt: boolean;
    /** Master, effects and music levels, 0–1 each (§10.4). */
    volume: { master: number; sfx: number; music: number };
    /** Screen shake (§10.3). */
    shake: boolean;
    /** Reduced motion: follow the device's setting, or force it on or off. */
    motion: MotionSetting;
    /** The canvas's weapon and effect colours: standard, or colourblind-safe. */
    palette: 'standard' | 'safe';
    /** The text size, as a multiple of the base type ramp. */
    textScale: number;
    /**
     * The player's camera framing (camera-and-fog §5.4), in world units from
     * the tower to the screen's short edge at the base light (it grows with
     * the light); null follows the light, fully out.
     */
    framing: number | null;
    /**
     * The draft's clock (R1 §5): half the usual seconds ('short'), the usual
     * ('on', shown as Standard), twice them ('long'), or none ('off': the
     * arena holds still until a pick). The Tactician's shorter clock applies
     * only while this is 'on'. The bots never read it.
     */
    draftTimer: DraftTimer;
    /**
     * Frames drawn a second (R5 §2): 30, 60, or the display's own rate. The
     * sim steps at 60 a second whatever this says; only drawing is capped.
     */
    frameRate: FrameRate;
    /** Keep the screen awake while a run plays (R5 §4), so a hands-off run is not cut by the timeout. */
    keepAwake: boolean;
    /**
     * Hurry quiet waves (playtest-fun G2a): while nothing threatens the tower
     * the arena plays at twice the chosen speed. Wall time only: the sim, the
     * farm rate and the bots never see it.
     */
    hurry: boolean;
    /** Crit numbers (playtest-fun G9f): all, only big hits, or none. Drawing only. */
    damageNumbers: DamageNumbers;
  };
}

export const PROFILE_VERSION = 29;

/** One day of the Daily Omen (plans/late-game/11 §4.5): its scored try, and the practice best beside it. */
export interface OmenDay {
  score: { wave: number; kills: number; resumes: number; starlight: number } | null;
  practice: { wave: number; kills: number } | null;
}

/** One rift's journal entry (plans/late-game/02 §5). */
export interface RiftRecord {
  glimpsed: number;
  seen: number;
  taken: number[];
}

export type MotionSetting = 'system' | 'reduce' | 'full';

/** The draft timer (R1 §5): 'on' is the Standard clock (kept as 'on' so older saves read it). */
export type DraftTimer = 'off' | 'short' | 'on' | 'long';

export type FrameRate = 30 | 60 | 'device';

/** Which crit numbers the arena draws (playtest-fun G9f). */
export type DamageNumbers = 'on' | 'big' | 'off';

/** The text sizes the settings offer. */
export const TEXT_SCALES: readonly number[] = [1, 1.15, 1.3];

/** The settings a new profile starts with (and the v8 rung fills in). */
export function defaultSettings(): Profile['settings'] {
  return {
    speed: 1,
    sound: true,
    autoUlt: true,
    volume: { master: 1, sfx: 1, music: 0.6 },
    shake: true,
    motion: 'system',
    palette: 'standard',
    textScale: 1,
    framing: null,
    draftTimer: 'on',
    frameRate: 60,
    keepAwake: true,
    hurry: true,
    damageNumbers: 'on',
  };
}

export function newProfile(now: number): Profile {
  return {
    version: PROFILE_VERSION,
    createdAt: now,
    shards: 0,
    records: { runs: 0, bestWave: 0, bestShards: 0, kills: 0, elites: 0, storedBurned: 0 },
    forge: {},
    forgedAt: {},
    keystonesOff: [],
    seenCards: [],
    seenEnemies: [],
    killsBy: {},
    regions: {},
    bosses: {},
    relics: {},
    equipped: [],
    feats: {},
    farm: [],
    storedLight: 0,
    rifts: {},
    cursedWorn: [],
    bound: {},
    cursedBest: {},
    anomalies: { found: [], glimpsed: [], dry: 0, taken: 0 },
    secrets: { found: {}, heard: [], tally: {}, sighted: [] },
    forms: {},
    recipes: { found: [], carried: {}, readied: {} },
    lastSeen: now,
    ceremony: null,
    tactics: {},
    tacticsNever: {},
    starlight: 0,
    stars: {},
    pacts: { ranks: {}, best: {} },
    abyss: { best: 0, felled: 0, start: 1 },
    rush: { best: 0, time: null },
    fusions: [],
    wishlist: [],
    trials: {},
    trial: null,
    contracts: { seq: 0, board: [], pinned: null, taken: null, done: 0, back: null },
    omen: { since: 0, days: {}, played: 0, best: 0, pending: null },
    trimsOff: [],
    sets: {},
    region: 1,
    frame: 'arcanist',
    tutorial: { firstDraft: false, forgeIntro: false, explained: [], firstRift: false, firstReliquary: false },
    settings: defaultSettings(),
  };
}
