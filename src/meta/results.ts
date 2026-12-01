import { ABYSS_INDEX, floorOf } from '../content/abyss';
import { isRush } from '../content/rush';
import { BALANCE } from '../content/balance';
import { BOSSES, BOSS_BY_ID } from '../content/bosses';
import { FORGE } from '../content/forge';
import { FRAMES } from '../content/frames';
import { REGIONS } from '../content/regions';
import { RELIC_BY_ID, RELIC_SETS, bossRelic, setOf } from '../content/relics';
import { isCursed } from '../content/cursed';
import type { AnomalyId, BossId, EnemyId, EvolutionId, FeatDef, FusionId, PassiveId, RelicId, RiftId, WeaponId } from '../content/types';
import type { DamageBy, HurtBy, HurtFrom, RunState } from '../sim/state';
import { recordSecrets, type SecretsBanked } from './secrets';
import {
  abyssOpen, act2Open, bossDown, frameUnlocked, gainRelic, wornCursed, hubUnlocks, regionUnlocked, relicSlots, rushOpen, setOwned, setRank, trophiesAt,
} from './collection';
import { checkFeats } from './feats';
import { foremanBuy } from './automation';
import { trialsOpen, winTrial, type TrialPaid } from './trials';
import { boardOpen, ensureBoard, ownedWeapons, pendingTier, settleContract, type ContractSettled } from './contracts';
import { nextGoal, nodeStates, weaponOf, type ForgeGoal } from './forge';
import { recordFarm } from './offline';
import { burnBonus, type BurnTally } from './storedLight';
import { recipesOpen, recordFusions, recordRecipes } from './recipes';
import { recordFloor, recordHeat, recordRush, recordStratum, type RushRecord, type StarRecord, type StratumRecord } from './pacts';
import type { Profile } from './profile';
import { payStarlight } from './stars';
import type { Plan } from './plan';
import { bankOmen, omenOpen, type OmenBanked } from './omen';
import { pactLoad } from '../sim/pacts';
import { BOSS_WAVE, regionAt, waveBonus } from '../sim/systems/waves';
import { WEAPONS } from '../content/weapons';

/** A record broken this run: the old value is shown struck through (§7.3). */
export interface RecordBroken {
  old: number;
  now: number;
}

/** What a boss fight came to, for the results screen. */
export interface BossResult {
  id: BossId;
  /** Seconds from its arrival to its fall; null if it stood. */
  killedIn: number | null;
  /** True the first time this boss ever falls: the region's biggest moment (§7.3). */
  first: boolean;
  /** Its HP share when the run ended: 0 if it fell (playtest-fun G4). */
  hpLeft: number;
  /** True when it stood, closer to falling than any earlier loss to it. */
  closest: boolean;
}

/** What did most of a lost run's harm (playtest-fun G3), and the owned weapons that answer it. */
export interface LossCause {
  from: HurtFrom;
  /** Its share of the damage the tower took, 0–1. */
  share: number;
  /** Owned weapons whose `counters` name it (an enemy only), in WEAPONS order. */
  answers: WeaponId[];
}

/** The tower as the run left it (U3, U5): its weapons and passives, with their levels. */
export interface BuildSummary {
  weapons: { id: WeaponId; level: number; evolved: boolean; fusion: FusionId | null; anomaly?: AnomalyId | null }[];
  passives: { id: PassiveId; level: number }[];
}

/** The build a run holds now, for the HUD strip, the pause menu and the results. */
export function buildOf(run: RunState): BuildSummary {
  return {
    weapons: run.weapons.map((w) => ({ id: w.id, level: w.level, evolved: w.evolved, fusion: w.fusion, anomaly: w.anomaly ?? null })),
    passives: run.passives.map((p) => ({ id: p.id, level: p.level })),
  };
}

/**
 * A reward only a present player can earn (I9, plans/late-game/01 §9.1).
 * Each late-game plan adds its own kind; the hands-off bot must never see one.
 */
export type ActiveOnlyKind = 'stored-played' | 'rift' | 'reliquary' | 'anomaly' | 'wayward' | 'contract' | 'omen';

/** What Stored Light paid this run (plans/late-game/01 §2). */
export interface StoredSummary {
  /** Shards the pool paid, on top of the run's own. */
  bonus: number;
  /** The part of `bonus` played waves earned. */
  engagedBonus: number;
  /** The pool after the burn. */
  left: number;
  /** The multiple a played wave ran at. */
  rate: number;
}

/** A rift a run met (plans/late-game/02 §2): taken (with its choice), left, or glimpsed. */
export interface RiftSummary {
  id: RiftId;
  /** The choice taken; null when left or never opened. */
  choice: number | null;
  tapped: boolean;
  /** True the first time this rift is in the journal at all. */
  fresh: boolean;
}

/** Everything the results screen shows (§4.6), resolved once at the run's end. */
export interface RunSummary {
  outcome: 'fell' | 'retreat' | 'cleared';
  regionId: number;
  /** The frame it ran with, for its ultimate's name in the damage tally. */
  frameId: string;
  /** The tower at the end (U5). */
  build: BuildSummary;
  /** Damage landed, by what dealt it (T1, U5). */
  damageBy: Partial<Record<DamageBy, number>>;
  /** Damage taken, by what dealt it (U5): what wore the tower down. */
  takenBy: Partial<Record<HurtBy, number>>;
  /** Damage taken, by the body that dealt it (playtest-fun G3). */
  takenFrom: Partial<Record<HurtFrom, number>>;
  /** A fallen region run's lesson (playtest-fun G3); null for any other run. */
  cause: LossCause | null;
  wave: number;
  time: number;
  kills: number;
  level: number;
  /** Whole shards the run itself earned: records, the farm rate and feats read these. */
  shards: number;
  /** Stored Light's burn on top of `shards` (plans/late-game/01); null when the pool paid nothing. */
  stored: StoredSummary | null;
  /** Rewards only a present player earns (I9): empty for a run left alone. */
  activeOnly: { kind: ActiveOnlyKind; amount: number }[];
  /** The breakdown behind `shards`, unrounded. */
  shardsFrom: { kills: number; waves: number; cards: number; elites: number; boss: number; rifts: number };
  /** The run's rifts (plans/late-game/02): each met, in order. Empty when none opened. */
  rifts: RiftSummary[];
  /**
   * The wave record is this region's own (§7.3); past its boss it is told as
   * overtime, waves beyond the boss. None in the Abyss, whose record is the floor.
   */
  records: { wave: RecordBroken | null; overtime: RecordBroken | null; shards: RecordBroken | null };
  /** Enemy types this profile had never seen before this run. */
  newEnemies: EnemyId[];
  /** Draft cards (`cardKey`) first seen this run. */
  newCards: string[];
  /** Evolutions found for the first time this run (§5.3). */
  newRecipes: EvolutionId[];
  /** Fusions made for the first time this run (N9). */
  newFusions: FusionId[];
  boss: BossResult | null;
  /**
   * Relics found this run, with the rank each now has (0: it was already
   * maxed, and paid `shards`, or added to its set's progress, `set`, instead).
   */
  relics: { id: RelicId; rank: number; shards?: number; set?: string; bound?: number }[];
  /**
   * Reliquaries (plans/late-game/03): claimed by a tap, and faded untouched
   * (the results' "1 reliquary faded", a count). Zero outside the Abyss.
   */
  reliquaries: { claimed: number; faded: number };
  /**
   * The run's anomaly (plans/late-game/04): the one offered, whether it was
   * taken, and whether it is new to the Book. Null when none was dealt.
   */
  anomaly: { id: AnomalyId; taken: boolean; fresh: boolean } | null;
  /**
   * Secrets (plans/late-game/05): the riddle written this run and the finds,
   * with their one-off pay. Null when the run had none live.
   */
  secrets: SecretsBanked | null;
  /**
   * Final Form (plans/late-game/07): the wave it came at, whether it was the
   * frame's first, and whether it set the earliest-wave record (a region run's
   * alone). Null when the run never formed.
   */
  finalForm: { wave: number; first: boolean; record: boolean } | null;
  /** Feats earned this run, waiting in the Feats tab. */
  feats: FeatDef[];
  /** True once the Feats tab is open: before it, feats are earned quietly, for the tab's first burst (§5.4). */
  featsOpen: boolean;
  /** What this run opened up, in words: "Map", "Drowned Mire", "Relic slot 1"… (§7.3). */
  unlocks: string[];
  /** The "Next:" line, after the shards are banked. */
  next: ForgeGoal | null;
  /** The heat the run was under (§9); 0 before Act 2 and in the Abyss. */
  heat: number;
  /** A region cleared at a new heat record, and the Starlight it paid (§9). */
  heatRecord: StarRecord | null;
  /** In the Abyss (§9): the floor the run ended on, the deepest cleared, and the floor it started on (a waypoint). Null in a region. */
  abyss: { floor: number; cleared: number; start: number } | null;
  /** A new deepest floor, and the Starlight it paid. */
  floorRecord: StarRecord | null;
  /** The strata's guardians felled for the first time (plans/late-game/08): their waypoints open, and their lumps. */
  stratumRecord: StratumRecord | null;
  /** In Boss Rush (N8): stages cleared, and the full clear's time. Null elsewhere. */
  rush: { stages: number; time: number | null } | null;
  /** A Boss Rush record, and the Starlight it paid. */
  rushRecord: RushRecord | null;
  /** A Wake boss's first fall (plans/late-game/12 D-5): which, and the Starlight lump it paid. Null otherwise. */
  wakeRecord: { boss: BossId; starlight: number } | null;
  /** The Trial this run was (N5): whether it was won, and what it paid the first time. Null for an ordinary run. */
  trial: { id: string; won: boolean; paid: TrialPaid | null } | null;
  /** The contract this run was taken for (plans/late-game/10): met and paid, or why not. Null for an ordinary run. */
  contract: ContractSettled | null;
  /** What the Foreman bought as the run banked (N7): Forge node ids, one per level. */
  foreman: string[];
  /** Overtime trophies earned this run (N4): the overtime wave each marks, and its one-time shards. */
  trophies: { overtime: number; shards: number }[];
  /** The Daily Omen (plans/late-game/11 §2): its day, score and pay. Null for every other run. */
  omen: OmenBanked | null;
  /**
   * A run that ended short of its region's best (R2 §4), with what did move:
   * the region's best, the median of its last `runs` ordinary runs there
   * (before this one), and the Forge's next node before and after this run's
   * shards, when it is the same node. Null for any other run.
   */
  plateau: {
    best: number;
    runs: number;
    median: number;
    forge: { id: string; name: string; from: number; to: number } | null;
  } | null;
}

/** R2 §4: a plateau is read against the last `runs` ordinary runs in a region, once there are `least`. */
export const PLATEAU = { runs: 5, least: 3 };

/** The middle of a few waves; the lower middle of an even count. */
function medianWave(waves: readonly number[]): number {
  const s = [...waves].sort((a, b) => a - b);
  return s[(s.length - 1) >> 1];
}

/**
 * Everything that may open between runs, keyed, with its words, so a run's
 * unlocks are a diff of two of these.
 */
function unlockList(profile: Profile): Map<string, string> {
  const out = new Map<string, string>();
  const add = (label: string, key = label): void => {
    out.set(key, label);
  };
  const hub = hubUnlocks(profile);
  if (hub.map) add('The Map');
  if (hub.feats) add('Feats');
  if (act2Open(profile)) {
    add('Pacts');
    add('The Constellations');
  }
  if (abyssOpen(profile)) add('The Abyss');
  if (omenOpen(profile)) add('The Daily Omen');
  if (rushOpen(profile)) add('Boss Rush');
  if (boardOpen(profile)) add('Contracts');
  if (recipesOpen(profile)) add('The Recipe Book');
  for (const r of REGIONS) if (r.index > 1 && regionUnlocked(profile, r.index)) add(r.name);
  for (const r of REGIONS) if (trialsOpen(profile, r.index)) add(`Trials: ${r.name}`);
  // A relic set owned whole (N6): it can be worn for its bonus; each rank it reaches, too.
  for (const set of RELIC_SETS) {
    if (!setOwned(profile, set)) continue;
    add(`Relic set: ${set.name}`);
    const rank = setRank(profile, set.region);
    if (rank > 1) add(`${set.name} rank ${'I'.repeat(rank)}`);
  }
  for (const f of FRAMES) if (f.unlock.kind !== 'start' && frameUnlocked(profile, f)) add(`${f.name} frame`);
  const slots = relicSlots(profile);
  for (let i = 1; i <= slots; i++) add(`Relic slot ${i}`);
  // One line per boss, for the nodes its fall unseals.
  for (const b of BOSSES) {
    if (!bossDown(profile, b.id)) continue;
    const n = FORGE.filter((x) => x.sealed === b.id).length;
    if (n > 0) add(`${n} Forge node${n === 1 ? '' : 's'} unsealed`, `seal:${b.id}`);
  }
  // One weapon at a time (plans/forge-weapon-pacing.md): a weapon node that
  // can be bought now. A run that lifts the wait (the last weapon carried
  // enough, or a boss down) says so; buying it, or the next weapon's own
  // wait, takes the line away until it opens again.
  const states = nodeStates(profile);
  for (const n of FORGE) {
    if (weaponOf(n) && states.get(n.id) === 'open') add(`Ready to forge: ${n.name}`, `forge-weapon:${n.id}`);
  }
  return out;
}

/**
 * Bank a run's Final Form (plans/late-game/07 §5.1): its count, and in a
 * region (`past` false) the earliest wave. The Abyss and Boss Rush start
 * high or run across floors, so they only count.
 */
export function recordForm(profile: Profile, run: RunState, past: boolean): RunSummary['finalForm'] {
  const wave = run.form.wave;
  if (wave === null) return null;
  const prev = profile.forms[run.frameId];
  const first = !prev || prev.count === 0;
  const best = prev?.wave ?? null;
  const record = !past && best !== null && wave < best;
  profile.forms[run.frameId] = {
    wave: past ? best : best === null ? wave : Math.min(best, wave),
    count: (prev?.count ?? 0) + 1,
  };
  return { wave, first, record };
}

/** An overtime trophy's one-time pay (N4): `BALANCE.trophies.pay` times its wave's pay. */
function trophyPay(run: RunState, k: number): number {
  const n = BOSS_WAVE + k;
  return Math.floor(BALANCE.trophies.pay * waveBonus(regionAt(run.regionId, n), n) * run.stats.shardMult);
}

/**
 * The overtime trophy wave `wave` earns as it starts (R2 §1: the run says so
 * then, the results pay it), with its pay; null when it marks none, the
 * region already holds it, or the run is no region's (the Abyss, Boss Rush,
 * an Omen). What `bankRun` pays for the same wave.
 */
export function trophyAt(profile: Profile, run: RunState, wave: number): { overtime: number; shards: number } | null {
  if (run.omen || run.regionId === ABYSS_INDEX || isRush(run.regionId)) return null;
  const k = wave - BOSS_WAVE;
  if (!(BALANCE.trophies.overtime as readonly number[]).includes(k)) return null;
  if ((profile.regions[run.regionId]?.bestWave ?? 0) >= wave) return null;
  return { overtime: k, shards: trophyPay(run, k) };
}

/**
 * Bank a finished run into the profile and describe it (§4.6). The one place
 * a run's rewards reach the profile, for the app and the pacing bot alike.
 * `newCards` are the cards the app stamped NEW during the run; `speed` is
 * the game speed it ran at, for the offline farm rate (§6.3). `tally` splits
 * the run's base shards into played and left-alone waves, for Stored Light's
 * burn (plans/late-game/01); without it the pool is left as it is.
 */
export function bankRun(
  profile: Profile, run: RunState, newCards: readonly string[] = [], speed = 1, tally?: BurnTally,
  /** The plan the player is on: a fresh contract is drawn inside it (plans/monetization.md D-6). */
  plan: Plan = 'full',
): RunSummary {
  // The Daily Omen (plans/late-game/11 §4.8): a sealed room, banked on its own.
  if (run.omen) return omenSummary(profile, run, newCards);
  const wave = run.outcome?.wave ?? run.wave;
  const time = run.outcome?.time ?? run.time;
  const shards = Math.floor(run.shards);
  const before = unlockList(profile);
  // The Forge's next node before this run's shards land (R2 §4: a plateau shows how far they moved it).
  const goalBefore = nextGoal(profile);
  // A contract pays at its tier before this run's own records move (plans/late-game/10 §3).
  const contractTier = pendingTier(profile, run);
  const r = profile.records;
  // The Abyss counts its waves across floors (§9), and Boss Rush its bosses (N8): they are no region's record.
  const abyss = run.regionId === ABYSS_INDEX;
  const rush = isRush(run.regionId);
  const past = abyss || rush;
  // The curses this run wore (plans/late-game/03): wearing changes only between runs.
  const cursedWorn = wornCursed(profile).map((x) => x.relic.id);
  const regionBest = past ? undefined : profile.regions[run.regionId]?.bestWave;
  const waveRecord = regionBest !== undefined && wave > regionBest;
  const records = {
    wave: waveRecord && wave <= BOSS_WAVE ? { old: regionBest, now: wave } : null,
    overtime: waveRecord && wave > BOSS_WAVE ? { old: Math.max(0, regionBest - BOSS_WAVE), now: wave - BOSS_WAVE } : null,
    shards: shards > r.bestShards && r.runs > 0 ? { old: r.bestShards, now: shards } : null,
  };
  r.runs++;
  r.kills += run.kills;
  r.elites += run.elitesKilled;
  if (!past) r.bestWave = Math.max(r.bestWave, wave);
  r.bestShards = Math.max(r.bestShards, shards);
  profile.shards += shards;
  const trophies: { overtime: number; shards: number }[] = [];
  let plateau: RunSummary['plateau'] = null;
  if (!past) {
    const region = (profile.regions[run.regionId] ??= { bestWave: 0, runs: 0 });
    region.runs = (region.runs ?? 0) + 1;
    const had = trophiesAt(region.bestWave);
    // A plateau (R2 §4): an ordinary run short of the region's best, set against its last few.
    // A Trial's or a contract's rules make their waves no measure of the tower, so they keep no place in the line.
    if (!run.trial && !run.contract) {
      const recent = region.recent ?? [];
      if (wave < region.bestWave && recent.length >= PLATEAU.least) {
        plateau = { best: region.bestWave, runs: recent.length, median: medianWave(recent), forge: null };
      }
      region.recent = [...recent, wave].slice(-PLATEAU.runs);
    }
    region.bestWave = Math.max(region.bestWave, wave);
    // Overtime trophies (N4): each threshold first passed pays once, by that wave's pay.
    for (const k of trophiesAt(region.bestWave)) {
      if (had.includes(k)) continue;
      const pay = trophyPay(run, k);
      profile.shards += pay;
      trophies.push({ overtime: k, shards: pay });
    }
  }
  for (const [type, n] of Object.entries(run.killsBy)) profile.killsBy[type] = (profile.killsBy[type] ?? 0) + (n ?? 0);
  // A contract run often plays behind the frontier: it never cuts the next night's pay (plans/late-game/10 §4.4).
  if (!run.contract) recordFarm(profile, shards, time / Math.max(1, speed));

  const known = new Set(profile.seenEnemies);
  const newEnemies = run.seen.filter((id) => !known.has(id));
  profile.seenEnemies.push(...newEnemies);

  // The boss: met, maybe felled; a first fall pays its relic and owes the map its ceremony.
  // In the Abyss only its own bosses keep records (§9): the floors' guardians are their regions'.
  // Boss Rush's (N8) keep none: they are their regions' and the Abyss's, met again.
  let boss: BossResult | null = null;
  let wakeRecord: RunSummary['wakeRecord'] = null;
  const relics: RunSummary['relics'] = [];
  if (abyss) {
    for (const id of run.felled) {
      if (!BOSS_BY_ID[id].abyss) continue;
      const rec = (profile.bosses[id] ??= { kills: 0, fastest: null });
      rec.kills++;
    }
    const standing = run.boss && run.boss.killedIn === null ? run.boss.id : null;
    if (standing && BOSS_BY_ID[standing].abyss) profile.bosses[standing] ??= { kills: 0, fastest: null };
  } else if (run.boss && !rush) {
    const b = run.boss;
    const rec = (profile.bosses[b.id] ??= { kills: 0, fastest: null });
    const first = b.killedIn !== null && rec.kills === 0;
    if (b.killedIn !== null) {
      rec.kills++;
      rec.fastest = rec.fastest === null ? b.killedIn : Math.min(rec.fastest, b.killedIn);
    }
    // How near it came (playtest-fun G4). A standing boss with no body (the
    // Hollow King's crown down, his court alive) reads as untouched: 1 is the safe reading.
    const body = b.killedIn === null ? run.enemies.find((e) => e.id === b.enemy) : undefined;
    const hpLeft = b.killedIn !== null ? 0 : body ? Math.max(0, Math.min(1, body.hp / body.maxHp)) : 1;
    const closest = b.killedIn === null && rec.closest !== undefined && hpLeft < rec.closest;
    if (b.killedIn === null) rec.closest = Math.min(rec.closest ?? 1, hpLeft);
    boss = { id: b.id, killedIn: b.killedIn, first, hpLeft, closest };
    if (first) {
      profile.ceremony = b.id;
      const relic = bossRelic(b.id);
      if (relic) relics.push({ id: relic, rank: gainRelic(profile, relic) });
      if (regionAt(run.regionId, run.wave).act === 2) {
        wakeRecord = { boss: b.id, starlight: payStarlight(profile, BALANCE.wake.lump) };
      }
    }
  }
  for (const id of run.relics) relics.push({ id, rank: gainRelic(profile, id) });
  // A relic already at its peak goes to its set's progress (N6), while the set
  // can still rank up; else it is melted down: a few waves' pay where it fell (§5.3).
  for (const x of relics) {
    if (x.rank !== 0) continue;
    // A cursed relic past III binds (plans/late-game/03 §3.3): at `bindAt` it may sit in an ordinary slot.
    if (isCursed(RELIC_BY_ID[x.id]) && (profile.bound[x.id] ?? 0) < BALANCE.cursed.bindAt) {
      x.bound = profile.bound[x.id] = (profile.bound[x.id] ?? 0) + 1;
      continue;
    }
    const set = setOf(x.id);
    if (set && setRank(profile, set.region) < BALANCE.sets.maxRank) {
      profile.sets[set.region] = (profile.sets[set.region] ?? 0) + 1;
      x.set = set.name;
      continue;
    }
    const n = Math.max(1, wave);
    x.shards = Math.floor(BALANCE.relics.peakWaves * waveBonus(regionAt(run.regionId, n), n) * run.stats.shardMult);
    profile.shards += x.shards;
  }

  // Starlight (§9): a region's boss felled at a new heat record, or a new deepest floor.
  const heat = pactLoad(run.pacts).heat;
  // A Trial's omens (N5) are no pacts: they pay no heat record.
  const heatRecord = !past && !run.trial && run.boss?.killedIn != null ? recordHeat(profile, run.regionId, heat) : null;
  // A Trial (N5) is won by its region's boss falling; either way, the next run is an ordinary one.
  let trial: RunSummary['trial'] = null;
  if (run.trial) {
    const won = run.boss?.killedIn != null;
    trial = { id: run.trial, won, paid: won ? winTrial(profile, run.trial) : null };
    profile.trial = null;
  }
  // A contract (plans/late-game/10 §4.5): settled on the run it was taken for; either way the next run is ordinary.
  const contract = settleContract(profile, run, contractTier, plan);
  const floorRecord = abyss ? recordFloor(profile, run.floors) : null;
  // A guardian's first fall in the strata (plans/late-game/08 §4.5): its lump, its waypoint, and the shaft's ceremony.
  const stratumRecord = abyss ? recordStratum(profile, run.felled) : null;
  if (stratumRecord) profile.ceremony = stratumRecord.felled[stratumRecord.felled.length - 1];
  const stages = run.felled.length;
  const rushTime = run.outcome?.kind === 'cleared' ? run.outcome.time : null;
  const rushRecord = rush ? recordRush(profile, stages, rushTime ?? time) : null;

  const rifts = recordRifts(profile, run);
  const newRecipes = recordRecipes(profile, run);
  const newFusions = recordFusions(profile, run);
  const anomaly = recordAnomaly(profile, run);
  const secrets = recordSecrets(profile, run);
  const finalForm = recordForm(profile, run, past);
  const feats = checkFeats(profile, run);
  // Stored Light (plans/late-game/01): after everything that reads the run's
  // own shards, before the Foreman, so a played run feeds the wishlist.
  const burn = tally ? burnBonus(profile, tally) : null;
  const activeOnly: RunSummary['activeOnly'] = [];
  if (burn) {
    profile.shards += burn.bonus;
    profile.storedLight = burn.left;
    r.storedBurned += burn.bonus;
    if (burn.engagedBonus > 0) activeOnly.push({ kind: 'stored-played', amount: burn.engagedBonus });
  }
  // Rifts (I9): what they paid, and one entry per taken rift.
  if (run.shardsFrom.rifts > 0) activeOnly.push({ kind: 'rift', amount: run.shardsFrom.rifts });
  for (const x of rifts) if (x.choice !== null) activeOnly.push({ kind: 'rift', amount: 0 });
  // Reliquaries (plans/late-game/03, I9): one entry per tap; the lesson's window is spent once one is claimed.
  for (let i = 0; i < run.reliquariesClaimed; i++) activeOnly.push({ kind: 'reliquary', amount: 1 });
  if (run.reliquariesClaimed > 0) profile.tutorial.firstReliquary = true;
  // Anomalies (plans/late-game/04, I9): only a present player takes one.
  if (anomaly?.taken) activeOnly.push({ kind: 'anomaly', amount: 1 });
  // The Wayward Banner (plans/late-game/05, I9): found only by picks of one's own.
  if (secrets?.found.includes('wayward')) activeOnly.push({ kind: 'wayward', amount: 1 });
  // Contracts (plans/late-game/10 §4.7, I9): only a tap on Take or Retry starts one.
  if (contract?.pay) activeOnly.push({ kind: 'contract', amount: contract.pay.shards + contract.pay.starlight });
  // The board fills once it opens, and refills a slot just done.
  ensureBoard(profile, plan);
  // The deepest floor each worn curse went to, for the compare sheet.
  if (abyss) {
    const floor = floorOf(Math.max(1, wave));
    for (const id of cursedWorn) profile.cursedBest[id] = Math.max(profile.cursedBest[id] ?? 0, floor);
  }
  // The Foreman (N7) spends the run's shards on the wishlist before the Next line is read.
  const foreman = foremanBuy(profile);
  const after = unlockList(profile);
  const unlocks = [...after].filter(([key]) => !before.has(key)).map(([, label]) => label);
  const next = nextGoal(profile);
  // The same node, nearer (R2 §4): how far this run's shards moved it. One the Foreman bought is gone from the line.
  if (plateau && goalBefore && next && next.node.id === goalBefore.node.id && next.progress > goalBefore.progress) {
    plateau.forge = { id: next.node.id, name: next.node.name, from: goalBefore.progress, to: next.progress };
  }

  return {
    outcome: run.outcome?.kind ?? 'retreat',
    regionId: run.regionId,
    frameId: run.frameId,
    build: buildOf(run),
    damageBy: { ...run.damageBy },
    takenBy: { ...run.takenBy },
    takenFrom: { ...run.takenFrom },
    // The lesson is a region's: the Abyss, Boss Rush and an Omen have their own measures.
    cause: run.outcome?.kind === 'fell' && !past ? lossCause(run.takenFrom, ownedWeapons(profile)) : null,
    wave,
    time,
    kills: run.kills,
    level: run.level,
    shards,
    stored: burn,
    activeOnly,
    shardsFrom: { ...run.shardsFrom },
    rifts,
    records,
    newEnemies,
    newCards: [...newCards],
    newRecipes,
    newFusions,
    boss,
    relics,
    reliquaries: { claimed: run.reliquariesClaimed, faded: run.reliquariesFaded + run.reliquaries.length },
    anomaly,
    secrets,
    finalForm,
    feats,
    featsOpen: hubUnlocks(profile).feats,
    unlocks,
    next,
    heat,
    heatRecord,
    abyss: abyss ? { floor: floorOf(Math.max(1, wave)), cleared: run.floors, start: floorOf(run.startWave) } : null,
    floorRecord,
    stratumRecord,
    rush: rush ? { stages, time: rushTime } : null,
    rushRecord,
    wakeRecord,
    trophies,
    foreman,
    trial,
    contract,
    omen: null,
    plateau,
  };
}

/**
 * The loss's lesson (playtest-fun G3): the body that did most of the harm,
 * if one did at least `least` of it. Ties go to the first key met.
 */
export function mainCause(takenFrom: Partial<Record<HurtFrom, number>>, least = 0.4): { from: HurtFrom; share: number } | null {
  let total = 0;
  let top: HurtFrom | null = null;
  for (const [k, v] of Object.entries(takenFrom) as [HurtFrom, number][]) {
    if (!(v > 0)) continue;
    total += v;
    if (top === null || v > (takenFrom[top] ?? 0)) top = k;
  }
  if (top === null || total <= 0) return null;
  const share = (takenFrom[top] ?? 0) / total;
  return share >= least ? { from: top, share } : null;
}

/** The weapons in `owned` that answer an enemy (their `counters`), in WEAPONS order. */
export function answersTo(enemy: EnemyId, owned: readonly WeaponId[]): WeaponId[] {
  return WEAPONS.filter((w) => owned.includes(w.id) && w.counters.includes(enemy)).map((w) => w.id);
}

/** `mainCause` with the owned weapons that answer it: none for the boss or a rule. */
export function lossCause(takenFrom: Partial<Record<HurtFrom, number>>, owned: readonly WeaponId[]): LossCause | null {
  const top = mainCause(takenFrom);
  if (!top) return null;
  const answers = top.from === 'boss' || top.from === 'rule' ? [] : answersTo(top.from, owned);
  return { ...top, answers };
}

/**
 * An Omen's summary (plans/late-game/11 §4.8): `bankOmen` keeps only what
 * is harmless, so everything else reads as nothing happened. The boss line
 * and the build still show.
 */
function omenSummary(profile: Profile, run: RunState, newCards: readonly string[]): RunSummary {
  const known = new Set(profile.seenEnemies);
  const newEnemies = run.seen.filter((id) => !known.has(id));
  const omen = bankOmen(profile, run);
  const b = run.boss;
  return {
    outcome: run.outcome?.kind ?? 'retreat',
    regionId: run.regionId,
    frameId: run.frameId,
    build: buildOf(run),
    damageBy: { ...run.damageBy },
    takenBy: { ...run.takenBy },
    takenFrom: { ...(run.takenFrom ?? {}) },
    cause: null,
    wave: omen.wave,
    time: run.outcome?.time ?? run.time,
    kills: run.kills,
    level: run.level,
    shards: 0,
    stored: null,
    // I9: only a tap starts an Omen, so its Starlight is a present player's.
    activeOnly: omen.starlight > 0 ? [{ kind: 'omen', amount: omen.starlight }] : [],
    shardsFrom: { kills: 0, waves: 0, cards: 0, elites: 0, boss: 0, rifts: 0 },
    rifts: [],
    records: { wave: null, overtime: null, shards: null },
    newEnemies,
    newCards: [...newCards],
    newRecipes: [],
    newFusions: [],
    boss: b ? { id: b.id, killedIn: b.killedIn, first: false, hpLeft: 0, closest: false } : null,
    relics: [],
    reliquaries: { claimed: 0, faded: 0 },
    anomaly: null,
    secrets: null,
    finalForm: null,
    feats: [],
    featsOpen: hubUnlocks(profile).feats,
    unlocks: [],
    next: nextGoal(profile),
    heat: 0,
    heatRecord: null,
    abyss: null,
    floorRecord: null,
    stratumRecord: null,
    rush: null,
    rushRecord: null,
    wakeRecord: null,
    trial: null,
    contract: null,
    foreman: [],
    trophies: [],
    omen,
    plateau: null,
  };
}

/**
 * Bank a run's anomaly (plans/late-game/04 §3, §6): taken, it is found (and
 * no longer glimpsed); let go, it is glimpsed. Any offer resets the dry
 * ramp; a run that could have dealt one and didn't adds a step. Checked
 * before the feats, which count what was taken.
 */
export function recordAnomaly(profile: Profile, run: RunState): RunSummary['anomaly'] {
  const plan = run.anomaly;
  const A = profile.anomalies;
  if (!plan) return null;
  const id = plan.taken ?? plan.offered;
  if (!id) {
    A.dry++;
    return null;
  }
  A.dry = 0;
  const taken = plan.taken !== null;
  const fresh = taken ? !A.found.includes(id) : !A.found.includes(id) && !A.glimpsed.includes(id);
  if (taken) {
    A.taken++;
    if (!A.found.includes(id)) A.found.push(id);
    A.glimpsed = A.glimpsed.filter((x) => x !== id);
  } else if (!A.found.includes(id) && !A.glimpsed.includes(id)) {
    A.glimpsed.push(id);
  }
  return { id, taken, fresh };
}

/**
 * The rift journal (plans/late-game/02 §5): each rift the run met, glimpsed,
 * seen or taken; the First Tear's lesson once one is opened. Checked before
 * the feats, which read the journal.
 */
export function recordRifts(profile: Profile, run: RunState): RiftSummary[] {
  const out: RiftSummary[] = [];
  for (const e of run.riftLog) {
    const fresh = !(e.id in profile.rifts);
    const rec = (profile.rifts[e.id] ??= { glimpsed: 0, seen: 0, taken: [] });
    if (e.tapped) rec.seen++;
    else rec.glimpsed++;
    if (e.choice !== null) {
      while (rec.taken.length <= e.choice) rec.taken.push(0);
      rec.taken[e.choice]++;
    }
    if (e.tapped) profile.tutorial.firstRift = true;
    out.push({ id: e.id, choice: e.choice, tapped: e.tapped, fresh });
  }
  return out;
}
