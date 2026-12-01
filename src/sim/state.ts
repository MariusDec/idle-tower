import type { RngState } from '../core/rng';
import type { Oval } from '../content/arena';
import type {
  StratumId,
  AnomalyId, AuraId, FrameId, BehaviourId, BossId, SecretId, CardItemId, EnemyId, EvolutionId, FallbackId, FusionId, PactId, PassiveId, RelicId, RiftEffect, RiftId,
  StatMod, WeaponId,
} from '../content/types';

/**
 * Everything a run is (§12.3). Plain data, so it can be hashed for the
 * determinism test and written as the run snapshot (§12.4).
 *
 * `render/` reads this and never writes it; `sim/` is the only writer. The one
 * exception is `events`, which the app drains after each frame.
 */

/**
 * The frozen input to a run (§12.3). `meta/runConfig.ts` builds it from the
 * profile, resolving every Forge, relic and frame effect once, so the sim
 * never sees the profile.
 */
export interface RunConfig {
  readonly frameId: string;
  readonly regionId: number;
  /** The weapon mounted at the start: the frame's, or a Trial's first (N5). Absent: the frame's. */
  readonly startingWeapon?: WeaponId;
  /** The Trial this run is (N5), or null. Absent: none. */
  readonly trial?: string | null;
  /** The contract this run was taken for (plans/late-game/10), or null. Absent: none. */
  readonly contract?: string | null;
  /** Every stat contribution from outside the run: frame quirk, Forge, relics. */
  readonly mods: readonly StatMod[];
  readonly weaponSlots: number;
  readonly passiveSlots: number;
  /** Weapons and passives the draft may offer (§4.5: the pool grows with unlocks). */
  readonly pool: readonly CardItemId[];
  /**
   * A weapon fresh from the Forge (plans/forge-weapon-pacing.md): every draft
   * with a free weapon slot offers it until it is taken. Absent or null: none.
   */
  readonly debut?: WeaponId | null;
  /**
   * The light's shape (plans/camera-and-fog.md): the stage's, taken when the
   * run starts. Absent: a phone's (`PHONE_OVAL`), as the headless tools play.
   */
  readonly arena?: Oval;
  /**
   * The very first draft of the game is authored (§7.1), not rolled. Null
   * on every other run.
   */
  readonly firstDraft: readonly Card[] | null;
  /** Forge behaviours owned, by how many levels (§11.4), and relics by rank. Absent means 0. */
  readonly behaviours: Readonly<Partial<Record<BehaviourId, number>>>;
  /** True while this region's boss has never fallen: its kill pays ×5 (§8.1). */
  readonly firstKill: boolean;
  /** True once a relic slot is open: until then, elites drop no relics (§5.3). */
  readonly relicDrops: boolean;
  /**
   * Recipes found (§5.3). The suggestion steers only toward these: an
   * unknown recipe is found by chance, never hunted.
   */
  readonly recipes: readonly EvolutionId[];
  /** Fusions a Constellation star has lit (N9): the draft may offer them. Absent: none. */
  readonly fusions?: readonly FusionId[];
  /**
   * The Tactician's list (§6.2), best first: the suggestion takes the
   * highest-ranked item on offer. Null: the scorer decides alone.
   */
  readonly priority: readonly CardItemId[] | null;
  /**
   * The Tactician's Never list (U7): these are never suggested while
   * anything else is offered. Null: nothing is ruled out.
   */
  readonly never: readonly CardItemId[] | null;
  /**
   * The Abyss floor the run starts on (plans/late-game/08 §4.4): a waypoint,
   * with the tower already grown. Absent: floor 1.
   */
  readonly startFloor?: number;
  /** The pacts this run is under (§9), by rank; absent is 0. Always empty in the Abyss. */
  readonly pacts: Readonly<Partial<Record<PactId, number>>>;
  /** What the Abyss's elites may drop (§9): the relics of the lit sets. */
  readonly abyssRelics: readonly RelicId[];
  /**
   * Rifts (plans/late-game/02): null in Trials, Boss Rush and before the
   * Gatekeeper's first fall. `first`: the First Tear is still owed.
   * `known`: rifts in the journal (no unseen weight on them). `act2`: Act 2's
   * rates. `rate`: a multiplier on the chance (a Daily Omen's boon). Absent: none.
   */
  readonly rifts?: RiftConfig | null;
  /**
   * Reliquaries (plans/late-game/03): what the Abyss's elites and guardians
   * may leave, filtered to the run's pool. Null outside the Abyss. Absent: none.
   */
  readonly reliquaries?: ReliquaryConfig | null;
  /**
   * Anomalies (plans/late-game/04): the chance this run holds one. Null
   * before the gate (the first recipe), in Trials and in Boss Rush. Absent: none.
   */
  readonly anomaly?: AnomalyConfig | null;
  /**
   * Secrets (plans/late-game/05): those surfaced and still to find (`live`),
   * the riddles already heard, and each lifetime tally so far. Null in Trials
   * and Boss Rush, and while none has surfaced. Absent: none.
   */
  readonly secrets?: SecretConfig | null;
  /**
   * The Daily Omen (plans/late-game/11): the day this run is, and whether
   * it is practice. Null on every other run. Absent: none.
   */
  readonly omen?: OmenConfig | null;
}

/** What an Omen run carries from its config (plans/late-game/11 §4.5). */
export interface OmenConfig {
  /** Days since 1970-01-01 of the local date it was started for. */
  readonly day: number;
  readonly practice: boolean;
}

/**
 * An Omen run's own record (plans/late-game/11 §4.7): its day, whether it is
 * practice, every input as flat `[tick, op]` pairs (`sim/run.ts#OMEN_OP`),
 * and how many times the app resumed it from a snapshot.
 */
export interface OmenRun {
  day: number;
  practice: boolean;
  log: number[];
  resumes: number;
}

/** What a run's secrets read (plans/late-game/05 §3). */
export interface SecretConfig {
  /** Surfaced and not yet found: their triggers are checked. A form stays here once found, for its repeat falls. */
  readonly live: readonly SecretId[];
  /** Riddles the margin already holds: they never stir again. */
  readonly heard: readonly SecretId[];
  /** Found already (a form's repeat fall drops another rank of its relic, but finds nothing new). */
  readonly found: readonly SecretId[];
  /** Lifetime tallies banked so far, by id. */
  readonly tally: Readonly<Partial<Record<SecretId, number>>>;
}

/** A run's secrets (plans/late-game/05 §3): rolled from the config, tallied as it plays. */
export interface SecretRun {
  live: SecretId[];
  heard: SecretId[];
  found: SecretId[];
  /** This run's count for each tally (a lifetime one starts from its banked count). */
  counts: Partial<Record<SecretId, number>>;
  /** Found this run, in order. */
  fresh: SecretId[];
  /** The one riddle stirred this run, if any. */
  stirred: SecretId | null;
  /** Forms that arrived this run, and those felled. */
  sighted: SecretId[];
  felled: SecretId[];
  /** Draft picks that took the suggestion, and those that didn't (Wayward). */
  on: number;
  off: number;
}

/** What a run's anomaly roll reads (plans/late-game/04 §3). */
export interface AnomalyConfig {
  /** 0–1: the profile's rate (`meta/runConfig.ts#anomalyChance`). */
  readonly chance: number;
}

/** The run's anomaly (plans/late-game/04 §3): rolled at `createRun`, offered once, maybe taken. */
export interface AnomalyPlan {
  /** True when this run holds one. */
  held: boolean;
  /** Eligible drafts it still waits. */
  delay: number;
  /** The one offered, once it has been. */
  offered: AnomalyId | null;
  /** The one taken; at most one a run. */
  taken: AnomalyId | null;
}

/** An anomaly's moving centre (plans/late-game/04 §4): Whiteout's storm, Gyre's ring. */
export interface AnomalyCell {
  x: number;
  y: number;
  px: number;
  py: number;
  /** Where it heads. */
  tx: number;
  ty: number;
  /** The body it holds (Gyre), 0 for none. */
  target: number;
  /** Whiteout: run time it next looks for the thickest crowd. Lighthouse: radians swept since the beam last hit anything. */
  idle: number;
  /** Lighthouse: the beam's angle at its last fire, where the next fire's sweep starts. */
  arc: number;
}

/** What a run's reliquaries hold (plans/late-game/03 §3.1). */
export interface ReliquaryConfig {
  /** The cursed relics an elite may leave (rolled at `BALANCE.cursed.eliteDrop`). */
  readonly elite: readonly RelicId[];
  /** Each guardian's relic. */
  readonly boss: Readonly<Partial<Record<BossId, RelicId>>>;
  /** Guardians whose relic is not yet owned: their fall always leaves it. */
  readonly sure: readonly BossId[];
  /** The profile's first reliquary is still owed: its window is the lesson's (`firstClaimSeconds`). */
  readonly first: boolean;
}

/** A reliquary on the field (plans/late-game/03 §3.4): where a body fell, until a tap claims it or it fades. */
export interface ReliquaryState {
  /** The run's own count, from 1: what `RunInput.claim` names. */
  id: number;
  relic: RelicId;
  x: number;
  y: number;
  /** Run time it dropped, and the time it fades. */
  at: number;
  until: number;
}

/** What a run's rifts are rolled from (plans/late-game/02 §5). */
export interface RiftConfig {
  readonly first: boolean;
  readonly known: readonly RiftId[];
  /** A region's held rift owed this run (R2 §2–3): placed, as the First Tear is. */
  readonly beat?: RiftId;
  readonly act2: boolean;
  readonly rate?: number;
}

/** A rift on the field (plans/late-game/02 §3): rolled at a wave's start, shown, then perhaps tapped. */
export interface RiftState {
  id: RiftId;
  /** Where it opens, in world units from the tower. */
  x: number;
  y: number;
  /** Run time it appears, and the time it shuts if untouched. */
  at: number;
  closesAt: number;
  /** The wave it was rolled in. */
  wave: number;
  phase: 'pending' | 'shown' | 'choosing';
}

/** A taken rift's effect still running (plans/late-game/02 §3): until a wave, the boss's fall, or the run's end. */
export interface RiftHold {
  effect: RiftEffect;
  /** The last wave it covers; 'boss' until a boss falls (`felled` counts them at the take); 'run' to the end. */
  until: number | 'boss' | 'run';
  felled: number;
  /** A `shards` effect waiting for its wave: the pay, fixed at the take. */
  pay?: number;
}

/**
 * The tower's resolved stats (§12.3). Re-resolved whenever a passive
 * changes; `sim/stats.ts` is the only writer.
 */
export interface TowerStats {
  maxHp: number;
  regen: number;
  armor: number;
  radius: number;
  range: number;
  /**
   * The light's short half-axis `L` (plans/camera-and-fog.md): always past
   * `range`, never less than `ARENA.lightBase`; `RunState.arena` stretches
   * it into an oval. Nothing outside it can be hit, and enemies spawn just
   * past its rim, in the dark.
   */
  light: number;
  critChance: number;
  critMult: number;
  damageMult: number;
  fireRateMult: number;
  xpMult: number;
  shardMult: number;
  ultChargeMult: number;
  /** Radius multiplier on blasts, pulses, blades and burning ground. */
  areaMult: number;
  /** Multiplier on slows, stuns, freezes and burns, and on a beam's ramp. */
  durationMult: number;
  projectileSpeedMult: number;
  /** Extra bodies every shot passes through. */
  pierce: number;
}

export interface TowerState {
  hp: number;
  /** Tick of the last contact hit taken, for the hurt flash. */
  hurtTick: number;
  /** Run time of the last hit taken (0 before any): the Metronome's clock (plans/late-game/12 §8.9). */
  hurtAt: number;
  /** Run time until which the tower takes no damage (Aegis). */
  invulnUntil: number;
}

export interface Enemy {
  id: number;
  /** The enemy type; for a boss, the type its kills and summons are read as. */
  type: EnemyId;
  /** Set on the one body that is a region's boss (§4.3). */
  boss: BossId | null;
  /** An elite (§4.3): ×8 HP, and from Region 2 on, an aura. */
  elite: boolean;
  aura: AuraId | null;
  /** An overtime Champion (N4): an elite in its region's boss colours, sure to drop a relic. */
  champion: boolean;
  /** 0 for a spawned body; 1 for a Splitter's fragment, which never splits again. */
  gen: number;
  /** The wave that spawned it, for the overlap rule. */
  wave: number;
  alive: boolean;
  x: number;
  y: number;
  /** Position at the previous step, for render interpolation. */
  px: number;
  py: number;
  hp: number;
  maxHp: number;
  armor: number;
  speed: number;
  radius: number;
  damage: number;
  attackInterval: number;
  /** XP (and ultimate charge) the kill drops. */
  xp: number;
  /** Shards the kill drops, before the tower's shard gain (§8.3). */
  shards: number;
  mass: number;
  /** Run time until which it neither walks nor hits. */
  stunnedUntil: number;
  /** Fraction of speed lost to frost, until `slowUntil`. */
  slow: number;
  slowUntil: number;
  /** Run time until which it can't be targeted or hit (a boss under the water). */
  hiddenUntil: number;
  /** Seconds until its verb acts again: a Spitter's shot, a Mender's pulse. */
  actTimer: number;
  /** True if it moved this step; Stillwater Charm reads it. */
  moving: boolean;
  /** Elite auras on it this step: speed multiplier and damage taken (§4.3). */
  buffSpeed: number;
  buffShield: number;
  /** Enraged by a Vengeful elite's death: a lasting speed and damage multiplier. */
  fury: number;
  /** Seconds until the next contact hit; counts only while in contact. */
  attackTimer: number;
  inContact: boolean;
  /** Tick it was last hit, for the hit flash. */
  hitTick: number;
  /** Burning (Dragonbreath, Meteorfall's ground): damage per second until `burnUntil`. */
  burn: number;
  burnUntil: number;
  /** Seconds until the burn next bites. */
  burnTimer: number;
  /** Frozen by Absolute Zero until then (0: never frozen; it freezes once): slain while frozen, it shatters. */
  frozenUntil: number;
  /** A Burrower still under the ground: nothing can target or hit it. */
  under: boolean;
  /** A Chorus: the id its bodies share their HP under; 0 for anything else. */
  group: number;
  /** Risen once already (Echoes): it never rises again. */
  shade: boolean;
  /** One of the Hollow King's shades: the king's body id. Its hits land on him. */
  court: number;
  /** One of Forgeheart's plates (S2): the boss's body id; 0 for anything else. */
  plate: number;
  /** A plate's place on its boss: its angle off the boss's line to the tower. */
  slot: number;
  /** A Husk's shell: hits it still swallows whole (§9). */
  shell: number;
  /** Run time a Ram's charge ends; 0 when not charging. */
  dashUntil: number;
  /** Gilded by Midas Lance until then: it takes more, and pays double if slain so. */
  gildedUntil: number;
  /** Times a Maw has fed. */
  feeds: number;
  /** Seconds until a Wraith elite next phases out (N3). */
  auraTimer: number;
  /**
   * 1 walking in, −1 walking out (plans/late-game/08): a fleeing Lurker, an
   * inverted body, or one a Tidecaller turned. Out in the dark, a Lurker
   * heals and turns back; anything else escapes.
   */
  heading: number;
  /** A Lurker that has fled once: it never flees again. */
  fled: boolean;
  /** A stratum's Keeper (plans/late-game/08 §4.3): its floor's tenth wave holds for it. */
  keeper: boolean;
  /** Glide (plans/late-game/12 §4.3): slide velocity, world units/s; 0 when not sliding. */
  slideX: number;
  slideY: number;
  /** Run time of its last impact while sliding, for the cooldown. */
  impactAt: number;
  /** A Sledge's load: the id it pushes (on the Sledge), and the Sledge's id (on the load). 0: none. */
  towing: number;
  towedBy: number;
  /** A Tick: 0 looking for a host, > 0 the host's id while riding, −1 once it has ridden. */
  riding: number;
  /** A Moon: radians swept in its lane so far; ≥ its `sweep` once done. */
  lane: number;
  /** Per step, from auras (reset in `applyAuras`): Tidal's tangent multiplier, Anchored, Charged. */
  buffOrbit: number;
  braced: boolean;
  grounded: boolean;
  /** Tick Bite (a relic): marked by a crit, it takes more. */
  marked: boolean;
  /** Skate Blade (a relic): run time until which a pushed body takes more. */
  pushedUntil: number;
  /**
   * A Floe the Leviathan cracked (`crackFloes`, D-28): run time it melts, with
   * no kill and no pay; while set, nothing can target it. Unset on every other
   * body, a wave's Floe included.
   */
  meltAt?: number;
}

export interface Projectile {
  alive: boolean;
  weapon: WeaponId;
  x: number;
  y: number;
  px: number;
  py: number;
  vx: number;
  vy: number;
  speed: number;
  damage: number;
  crit: boolean;
  /** Homing bolts steer; straight shots fly on and hit whatever they cross. */
  homing: boolean;
  /** Enemy id it homes on; retargets when that one dies. 0 = none. */
  target: number;
  /** Bodies it may still pass through. */
  pierce: number;
  /** The body it last hit, so a piercing shot doesn't hit it twice in a row. */
  ignore: number;
  knockback: number;
  life: number;
  /**
   * A lobbed shell (Mortar) or a meteor: it flies over everything to
   * (tx, ty) and bursts there, `blast` wide. 0 for a shot that hits bodies.
   */
  blast: number;
  tx: number;
  ty: number;
  /** Where a shell left from, for the painter's arc. */
  sx: number;
  sy: number;
  /** Bomblets a shell scatters as it bursts. */
  bomblets: number;
  /** A meteor: its burst leaves burning ground. */
  meteor: boolean;
  /** A Seeker Swarm seeker: never splits again. */
  seeker: boolean;
  /**
   * A Moonblade crescent (§9): it flies out `life` seconds, then comes home
   * to the tower, cutting every body it crosses once each way.
   */
  boomerang: boolean;
  /** True once a crescent has turned for home. */
  returning: boolean;
  /** Bodies this pass of a crescent has cut. */
  struck: number[];
}

/** A rune on the ground (Rune Traps, §9): armed after a beat, it bursts under the first body to step on it. */
export interface Rune {
  x: number;
  y: number;
  armAt: number;
  until: number;
  damage: number;
  crit: boolean;
  radius: number;
  stun: number;
  /** A fainter rune left by a burst (Rune Chalk): it leaves none of its own. */
  echo: boolean;
}

/** Burning ground (Meteorfall): bodies standing in it catch fire. */
export interface FirePatch {
  x: number;
  y: number;
  radius: number;
  /** Burn per second it sets on a body inside. */
  dps: number;
  until: number;
}

/** A molten pool at the wall (Forgeheart): it burns the tower while it lasts. */
export interface MoltenPool {
  x: number;
  y: number;
  radius: number;
  /** Damage to the tower per second. */
  dps: number;
  until: number;
  /** Seconds until it next bites. */
  timer: number;
  /** Who left it (playtest-fun G3): the boss, or a Molten elite's type. Optional, so older snapshots still load. */
  from?: HurtFrom;
}

/** A Sentinel Drone in flight. */
export interface Drone {
  x: number;
  y: number;
  px: number;
  py: number;
  cooldown: number;
  /** Run time a Hive drone fades; null for a drone the weapon owns. */
  until: number | null;
}

/** A hostile shot (a Spitter's): flies straight at the tower and lands for `damage`. */
export interface HostileShot {
  x: number;
  y: number;
  px: number;
  py: number;
  vx: number;
  vy: number;
  damage: number;
  life: number;
  /** Who loosed it, for the loss's lesson (playtest-fun G3). Optional, so older snapshots still load. */
  from?: HurtFrom;
}

/** A boss's shockwave: a ring rolling out from where it slammed. */
export interface SlamRing {
  x: number;
  y: number;
  radius: number;
  speed: number;
  damage: number;
  /** True once it has reached the tower. */
  hit: boolean;
}

/** The region's boss, from its arrival at wave 20 (§4.3). */
export interface BossState {
  id: BossId;
  /** Its body's enemy id. */
  enemy: number;
  phase: number;
  /** Run time it arrived. */
  arrivedAt: number;
  /** Seconds until each of the phase's patterns fires next, by index. */
  timers: number[];
  /** Seconds left of a slam's wind-up; 0 when not winding up. */
  windup: number;
  /** True while it is under the water (Submerge); it rises somewhere else. */
  submerged: boolean;
  /** True once it has outlasted its `enrageAfter` (`BALANCE.boss.enrageAfter` by default) and walks to the wall. */
  enraged: boolean;
  /** The pattern index of the slam being wound up. */
  windupPattern: number;
  /** Run time until which it is staggered (a Nova broke its wind-up). */
  staggeredUntil: number;
  /** The mirrored facets' turn, radians (the Prism). */
  facet: number;
  /** The body wearing the crown (the Hollow King's court); 0 before he splits. */
  crown: number;
  /** Plates still standing on it (Forgeheart, S2): while any do, it takes its guard's share. */
  plates: number;
  /** The tower's lowest HP fraction since it arrived (the Steady Hand feat). */
  minHp: number;
  /** Seconds from arrival to its fall; null while it stands. */
  killedIn: number | null;
  /** The wave it holds: 20 in a region, a floor's tenth in the Abyss. */
  wave: number;
  /** The other form it arrived in (plans/late-game/05), or null. Absent on runs saved before it. */
  form?: SecretId | null;
}

export interface WeaponState {
  id: WeaponId;
  level: number;
  /** Seconds until it may fire again. */
  cooldown: number;
  /** Angle of its last shot, for its mount on the tower. */
  aim: number;
  /** True once evolved (§4.4): a new pattern on top of its last level. */
  evolved: boolean;
  /** The fusion it is half of (N9), or null. */
  fusion: FusionId | null;
  /** True for a fusion's second half: it fires from its partner's mount and takes no slot of its own. */
  joined: boolean;
  /** Specialist (§11.4): the starting weapon, which hits harder and evolves sooner. Absent on runs saved before it. */
  signature?: boolean;
  /** Orbit (Glaives) and storm (Storm Crown) angle, radians. */
  spin: number;
  /** Sunlance: the body the beam holds (0 = none), and how hot it has run on it. */
  beamTarget: number;
  heat: number;
  /** Meteorfall: seconds until the next meteor. */
  meteor: number;
  /** Sentinel Drones in the air; empty for every other weapon. */
  drones: Drone[];
  /** Run time until which it cannot fire: a Harbinger's gaze. */
  silencedUntil: number;
  /** Run time until which it fires at half rate: a Harbinger's gaze on a lone weapon. */
  dampedUntil: number;
  /** Soul Tether: the bodies its threads hold, by id. Empty for every other weapon. */
  tethers: number[];
  /** The anomaly taken for it (plans/late-game/04): it never evolves. Absent on runs saved before it. */
  anomaly?: AnomalyId | null;
  /** The anomaly's moving centre, once it has one. */
  cell?: AnomalyCell;
  /** Overlevels taken (Arsenal Mastery, plans/mastery-capstones.md): +damage each. Absent until one is. */
  overlevel?: number;
  /** Of those, the ones taken at rank 2 or more: +1 count each (or area, for a weapon without one). */
  overcount?: number;
}

/**
 * The mastery capstones' run state (plans/mastery-capstones.md). All zero
 * on a run that owns no rank; each is read only by its own capstone.
 */
export interface CapstoneState {
  /** Might: overkill held for the next weapon hit, and that last hit's size (the bank's cap). */
  bank: number;
  lastHit: number;
  /** Bulwark: the overflow shield, in HP, struck before the wall. */
  shield: number;
  /** Bulwark rank 3: the last ten waves (Abyss: three floors) Second Wind recharged on. */
  windMark: number;
  /** Engineering: run time the ultimate's echo goes off; -1 when none waits. */
  echoAt: number;
  /** Engineering rank 3: charge gained while full, added after the next cast (≤ `chargeBank`). */
  chargeBank: number;
  /** Engineering rank 2: refunds earned while the charge stood full mid-cast, added after it. */
  refund: number;
  /** True while a cast or its echo is going off: its kills refund (rank 2). */
  casting: boolean;
}

export interface PassiveState {
  id: PassiveId;
  level: number;
  /** Waves reached while it was held, for a passive that grows with them (Greed, S5). */
  waves?: number;
}

/**
 * A draft card (§4.5). `level` is the level the pick leads to: 1 for a new
 * weapon or passive.
 */
export type Card =
  | { readonly kind: 'weapon'; readonly id: WeaponId; readonly level: number }
  | { readonly kind: 'passive'; readonly id: PassiveId; readonly level: number }
  /** A weapon's evolution (§4.4): offered once its recipe is complete. */
  | { readonly kind: 'evolution'; readonly id: EvolutionId }
  /** Two evolved weapons made one (N9): offered once both are evolved and its star is lit. */
  | { readonly kind: 'fusion'; readonly id: FusionId }
  /** A weapon's rule broken (plans/late-game/04): rare, never suggested, never taken for you. */
  | { readonly kind: 'anomaly'; readonly id: AnomalyId }
  | { readonly kind: 'fallback'; readonly id: FallbackId }
  /** Arsenal Mastery (plans/mastery-capstones.md): Windfall's place, +damage to a weapon past its last level. */
  | { readonly kind: 'overlevel'; readonly id: WeaponId };

export interface DraftOffer {
  cards: Card[];
  /** The scorer's pick (§4.5): highlighted, and taken when the timer runs out. */
  suggested: number;
  /** The level this draft was earned at. */
  level: number;
}

export interface UltimateState {
  /** 0–1. */
  charge: number;
  /** Kill XP the current charge needs. */
  need: number;
  casts: number;
  /** Run time a lasting ultimate (Tempest, Overclock) ends; 0 when none is going. */
  until: number;
  /** Seconds until a Tempest's next strike. */
  timer: number;
}

/** One entry in a wave's pre-rolled spawn list. */
export interface SpawnEntry {
  /** Seconds after the wave starts. */
  at: number;
  enemy: EnemyId;
  angle: number;
  /** An elite (§4.3), with its aura, or null for a plain elite; a Champion (N4) is one too, and a Keeper one of those. Absent for a plain body. */
  elite?: { aura: AuraId | null; champion?: boolean; keeper?: boolean };
}

export interface WaveState {
  n: number;
  /** Run time the wave started. */
  startedAt: number;
  spawns: SpawnEntry[];
  /** Index of the next entry in `spawns` to place. */
  next: number;
  /** Run time the last spawn was placed; null while still spawning. */
  doneAt: number | null;
  /** Bodies this wave has placed that are still alive. */
  alive: number;
  /**
   * Run time the full field began holding this overtime wave's spawns back
   * with none placed since; absent while it has room or a spawn gets in. Held long enough, the horde enrages
   * (`BALANCE.overtime.stallAfter`).
   */
  heldSince?: number;
  /** True once the held wave's horde has enraged (its event sent). */
  stalled?: boolean;
}

/**
 * Who a hit is credited to (T1): the weapon whose pattern dealt it, the
 * ultimate, the wall's own answer (Thorns, Aegis), a burn, or a rule's
 * extra (Overkill's carry, Stormcaller's leap, a shatter or a relic's burst).
 */
export type DamageBy = WeaponId | 'ult' | 'thorns' | 'burn' | 'rule'
  /** Bulwark Mastery's shield bursting (plans/mastery-capstones.md). */
  | 'burst';

/**
 * What hurt the tower (U5): a body at the wall, a hostile shot, a boss's
 * shockwave, a molten pool, or a blast (a Bomber).
 */
export type HurtBy = 'contact' | 'shots' | 'slams' | 'pools' | 'blasts'
  /** Stormcrown's lightning, through a Conductor, or the Thunderhead's bolt (plans/late-game/12 §4.5). */
  | 'storm';

/**
 * Who hurt the tower (playtest-fun G3): the body's type, or the boss (its
 * body, shades and plates carry the region's base type, so it gets its own
 * key: `tower.ts#hurtFrom`). Stormcrown's lightning is the Conductor's, the
 * rod it strikes through. Attribution only: it never changes a hit.
 */
export type HurtFrom = EnemyId | 'boss';

/**
 * What happened this step, for presentation. Not part of the run's identity:
 * excluded from the determinism hash and never read back by the sim.
 */
export type SimEvent =
  | { kind: 'fire'; weapon: WeaponId; angle: number }
  | { kind: 'hit'; x: number; y: number; amount: number; crit: boolean; by: DamageBy }
  /** A chain strike's path: tower, then each body, as flat x, y pairs. */
  | { kind: 'chain'; points: number[] }
  /** Judgment's forks: flat x1, y1, x2, y2 quads. */
  | { kind: 'lance'; points: number[] }
  | { kind: 'levelUp'; level: number }
  | { kind: 'draftOpen' }
  | { kind: 'picked'; card: Card }
  | { kind: 'ultReady' }
  | { kind: 'nova'; radius: number }
  | { kind: 'kill'; x: number; y: number; enemy: EnemyId; radius: number }
  | { kind: 'towerHit'; amount: number; x: number; y: number }
  | { kind: 'waveStart'; wave: number }
  | { kind: 'firstSight'; enemy: EnemyId }
  /** Second Wind: the tower rose again instead of falling. */
  | { kind: 'revive' }
  /** A Frost Ring pulse: round the tower, or (Whiteout) round its storm at x, y. */
  | { kind: 'pulse'; radius: number; x?: number; y?: number }
  /** A Mender's heal. */
  | { kind: 'mend'; x: number; y: number; radius: number }
  /** A Splitter, or a Split elite, came apart. */
  | { kind: 'split'; x: number; y: number; n: number }
  /** An elite walked in; a Keeper (plans/late-game/08) names the floor it keeps. */
  | { kind: 'eliteSpawn'; x: number; y: number; aura: AuraId | null; champion: boolean; keeper?: number }
  | { kind: 'eliteKill'; x: number; y: number }
  /** A Vengeful elite's death enraged its neighbours. */
  | { kind: 'fury'; x: number; y: number; radius: number }
  | { kind: 'relicDrop'; relic: RelicId; x: number; y: number }
  | { kind: 'shot'; x: number; y: number }
  | { kind: 'bossArrive'; boss: BossId }
  | { kind: 'bossPhase'; boss: BossId; phase: number }
  /** A plate falls from the boss (S2): struck off, or cracked away by a phase. */
  | { kind: 'plateBreak'; x: number; y: number; radius: number }
  | { kind: 'windup'; x: number; y: number; seconds: number }
  | { kind: 'slam'; x: number; y: number }
  | { kind: 'stagger'; x: number; y: number }
  | { kind: 'submerge'; x: number; y: number }
  | { kind: 'emerge'; x: number; y: number }
  | { kind: 'enrage' }
  | { kind: 'hordeEnrage' }
  | { kind: 'bossKill'; boss: BossId; first: boolean; x: number; y: number }
  | { kind: 'aegis'; seconds: number }
  /** Aegis turned a hit away. */
  | { kind: 'blocked'; x: number; y: number }
  | { kind: 'fell' }
  /** Boss Rush's last boss is down (N8): the run is won. */
  | { kind: 'cleared' }
  /** A shell, bomblet or meteor burst; or a frozen body shattered. */
  | { kind: 'blast'; x: number; y: number; radius: number; weapon: WeaponId; style: 'shell' | 'bomblet' | 'meteor' | 'shatter' }
  /** A weapon evolved (§10.3: the tower's spotlight). */
  | { kind: 'evolve'; weapon: WeaponId; evolution: EvolutionId }
  /** An anomaly was dealt into the hand, or taken (plans/late-game/04). */
  | { kind: 'anomalyOffer'; anomaly: AnomalyId }
  | { kind: 'anomaly'; weapon: WeaponId; anomaly: AnomalyId }
  /** Two weapons fused (N9): the tower's spotlight, on the mount they share. */
  | { kind: 'fuse'; weapon: WeaponId; fusion: FusionId }
  /** A body caught fire. */
  | { kind: 'ignite'; x: number; y: number }
  /** A shield, or a boss's mirror, turned a shot away. */
  | { kind: 'deflect'; x: number; y: number }
  /** A Burrower broke the surface. */
  | { kind: 'surface'; x: number; y: number }
  /** A Blinker jumped. */
  | { kind: 'blink'; x: number; y: number; tx: number; ty: number }
  /** A Harbinger's gaze silenced a weapon. */
  | { kind: 'silence'; x: number; y: number; weapon: WeaponId }
  /** A Bomber blew, or a Shardling burst. */
  | { kind: 'explode'; x: number; y: number; radius: number }
  /** A molten pool opened at the wall. */
  | { kind: 'pool'; x: number; y: number; radius: number }
  /** The Hollow King's crown moved to another body. */
  | { kind: 'crown'; x: number; y: number }
  /** A slain body rose as a shade (Echoes), or a Summoner called. */
  | { kind: 'rise'; x: number; y: number }
  /** A Leech drained the ultimate. */
  | { kind: 'drain'; x: number; y: number }
  /** A lasting ultimate began (Tempest, Overclock, Daybreak). */
  | { kind: 'ultStart'; seconds: number }
  /** An Eclipse fell over the field. */
  | { kind: 'eclipse'; radius: number }
  /** A slug's line, tower to the edge of range (Gilded Rail). */
  | { kind: 'rail'; x1: number; y1: number; x2: number; y2: number; gilded: boolean }
  /** A rune was laid, or burst. */
  | { kind: 'rune'; x: number; y: number; burst: boolean; radius: number }
  /** A Husk's shell swallowed a hit. */
  | { kind: 'shell'; x: number; y: number }
  /** A Ram began its charge. */
  | { kind: 'charge'; x: number; y: number }
  /** A Maw fed on the fallen. */
  | { kind: 'feed'; x: number; y: number }
  /** A floor of the Abyss was cleared (§9). */
  | { kind: 'floor'; floor: number }
  /** A run entered a stratum of the Abyss (plans/late-game/08): its banner. */
  | { kind: 'stratumEnter'; stratum: StratumId; floor: number }
  /** A body walked out into the dark and got away (the Inversion): no kill, no pay, the ultimate drained. */
  | { kind: 'escape'; x: number; y: number }
  /** A Tidecaller turned the bodies round it. */
  | { kind: 'tide'; x: number; y: number; radius: number }
  /** A rift opened, shut untouched, or was taken (choice null: left). */
  | { kind: 'riftAppear'; id: RiftId; x: number; y: number }
  | { kind: 'riftShut'; id: RiftId; x: number; y: number }
  | { kind: 'riftTaken'; id: RiftId; choice: number | null; x: number; y: number }
  /** A reliquary dropped, was claimed by a tap, or faded untouched (plans/late-game/03). */
  | { kind: 'reliquary'; id: number; relic: RelicId; x: number; y: number; first: boolean }
  | { kind: 'reliquaryClaim'; id: number; relic: RelicId; x: number; y: number }
  | { kind: 'reliquaryFade'; id: number; relic: RelicId; x: number; y: number }
  /** A secret stirred (its riddle written), was found, or a boss arrived in its other form (plans/late-game/05). */
  | { kind: 'secret'; id: SecretId; stage: 'stir' | 'found' | 'sighted' }
  /** The run reached its frame's Final Form (plans/late-game/07): once, and for good. */
  | { kind: 'finalForm'; frame: FrameId }
  // The Wake (plans/late-game/12 §3.4).
  /** The bell tolled (no x/y: from the rim); the Clapper relic's own (relic: true). */
  | { kind: 'toll'; x?: number; y?: number; relic?: boolean }
  /** Lightning landed, on a body or on the tower. */
  | { kind: 'strike'; x: number; y: number; tower: boolean }
  /** Two bodies collided on the ice. */
  | { kind: 'impact'; x: number; y: number; shatter: boolean }
  /** A Titan or the Colossus swallowed a body. */
  | { kind: 'trample'; x: number; y: number }
  /** A Tick leapt off its host. */
  | { kind: 'hop'; x: number; y: number }
  /** The Astrolabe reversed the field's spin. */
  | { kind: 'orbitTurn'; spin: number }
  /** The Leviathan cracked a floe loose. */
  | { kind: 'floe'; x: number; y: number };

export interface RunState {
  seed: number;
  regionId: number;
  /** The light's shape for the whole run (`content/arena.ts`); its size is `stats.light`. */
  readonly arena: Oval;
  /** The Trial this run is (N5), or null (from the config). */
  trial: string | null;
  /** The contract this run was taken for (plans/late-game/10), or null (from the config): `bankRun` settles it. */
  contract: string | null;
  /** Sim steps taken. `time` is derived from it so it never drifts. */
  tick: number;
  time: number;
  /** The highest wave started. */
  wave: number;
  frameId: string;
  /** Stat contributions from outside the run and its region: frame, Forge, stars, relics, pacts. */
  outerMods: StatMod[];
  /** `outerMods` and the region rule's share (§11.1); passives are added on top. */
  mods: StatMod[];
  stats: TowerStats;
  tower: TowerState;
  weaponSlots: number;
  passiveSlots: number;
  pool: CardItemId[];
  weapons: WeaponState[];
  passives: PassiveState[];
  level: number;
  /** XP toward the next level. */
  xp: number;
  xpNext: number;
  /** Levels earned whose drafts are still to come. */
  pendingDrafts: number;
  draft: DraftOffer | null;
  draftsOpened: number;
  firstDraft: Card[] | null;
  /** Twin Mount's weapon (§11.4): sure to be in the next draft's hand, until a card is taken from one. */
  twinOffer: WeaponId | null;
  /**
   * A weapon fresh from the Forge (plans/forge-weapon-pacing.md): in every
   * hand while a weapon slot is free, until it is taken. Absent in a run
   * saved before it existed: read it as null.
   */
  debutOffer?: WeaponId | null;
  ult: UltimateState;
  /** Shards earned this run (§8.3), unrounded; banked at the run's end. */
  shards: number;
  /** Where `shards` came from, for the results breakdown (§4.6). */
  shardsFrom: { kills: number; waves: number; cards: number; elites: number; boss: number; rifts: number };
  /** True while this region's boss has never fallen (from the config). */
  firstKill: boolean;
  /** True when elites may drop relics (from the config). */
  relicDrops: boolean;
  /** The boss, from its arrival; it stays after its fall for the results. In the Abyss, the latest floor's. */
  boss: BossState | null;
  /** Bosses felled this run, in order: one in a region, a floor's each in the Abyss. */
  felled: BossId[];
  /**
   * The deepest Abyss floor cleared (§9): a run started at a waypoint
   * (plans/late-game/08 §4.4) begins at the floor above it. 0 in a region.
   */
  floors: number;
  /** The run's first wave: 1, or a waypoint floor's first. */
  startWave: number;
  /** The pacts this run is under (from the config). */
  pacts: Partial<Record<PactId, number>>;
  /** What the Abyss's elites may drop (from the config). */
  abyssRelics: RelicId[];
  /** Runes on the ground (Rune Traps). */
  runes: Rune[];
  /** Run time a Bulwark Rune last went off at the wall. */
  wallRuneAt: number;
  /** Relics dropped this run, in order (banked at the run's end). */
  relics: RelicId[];
  elitesKilled: number;
  /** The wave the tower first took damage in; null if it never has (the Unbroken feat). */
  firstHurtWave: number | null;
  /** The highest wave reached while holding a single weapon (the Lone Tower feat). */
  loneWave: number;
  shots: HostileShot[];
  rings: SlamRing[];
  /** Burning ground (Meteorfall, Cinders). */
  fires: FirePatch[];
  /** Molten pools at the wall (Forgeheart). */
  pools: MoltenPool[];
  /** Weapons evolved this run, in order, for the Recipe Book (§5.3). */
  evolved: EvolutionId[];
  /** Fusions lit going in (from the config), and those made this run, in order (N9). */
  fusions: FusionId[];
  fused: FusionId[];
  /** Recipes known going in (from the config): what the suggestion steers toward. */
  recipes: EvolutionId[];
  /** The Tactician's list (from the config), or null. */
  priority: CardItemId[] | null;
  /** The Tactician's Never list (from the config), or null. */
  never: CardItemId[] | null;
  /** Forge behaviours owned, by level count. */
  behaviours: Partial<Record<BehaviourId, number>>;
  /** Draft rerolls left this run (Fortune's Reroll). */
  rerolls: number;
  /** Banish charges left this run (N1). */
  banishes: number;
  /** Items banished this run (N1): never offered again. */
  banished: CardItemId[];
  /** Second Winds left this run. */
  revives: number;
  /** The mastery capstones' state (plans/mastery-capstones.md). */
  capstones: CapstoneState;
  enemies: Enemy[];
  projectiles: Projectile[];
  /** The wave currently spawning or most recently spawned; null before wave 1. */
  current: WaveState | null;
  nextEnemyId: number;
  /** Enemy types seen this run, for first-sight bestiary cards. */
  seen: EnemyId[];
  kills: number;
  /** Kills by type this run, for the Bestiary's counts (§5.3). Bosses aren't counted here. */
  killsBy: Partial<Record<EnemyId, number>>;
  /** Damage landed this run, after armour and short of overkill, by what dealt it (T1). */
  damageBy: Partial<Record<DamageBy, number>>;
  /** Damage the tower took this run, after armour, by what dealt it (U5). */
  takenBy: Partial<Record<HurtBy, number>>;
  /** Damage the tower took, after armour, by the body that dealt it (playtest-fun G3): its type, the boss, or the region's rule. */
  takenFrom: Partial<Record<HurtFrom, number>>;
  rng: RngState;
  /** Named child-stream states, so each system's draws stay independent. */
  streams: Record<string, RngState>;
  /** What this run's rifts roll from (from the config); null: none open. */
  riftCfg: RiftConfig | null;
  /** The rift on the field, or rolled to come this wave. */
  rift: RiftState | null;
  /**
   * The rift roll: the last wave rolled for, eligible waves missed since the
   * last rift (the ramp), rifts this run, the wave of the last, the floor of
   * the last (the Abyss), and bosses seen arrive (for `boss` effects).
   */
  riftRoll: { wave: number; miss: number; count: number; last: number; floor: number };
  /** Taken rifts' effects still running. */
  riftHolds: RiftHold[];
  /** Every rift this run met, in order: glimpsed (not tapped), left (tapped, no choice) or taken. */
  riftLog: { id: RiftId; wave: number; choice: number | null; tapped: boolean }[];
  /** A forged hand is owed (Blood Price): the next draft offers evolutions, ready or not. */
  forgedHand: boolean;
  /** What this run's reliquaries hold (from the config); null: none drop. */
  reliquaryCfg: ReliquaryConfig | null;
  /** Reliquaries on the field, oldest first (plans/late-game/03). */
  reliquaries: ReliquaryState[];
  /** Reliquaries dropped this run: the next one's id. */
  reliquaryCount: number;
  /** Reliquaries claimed by a tap, and those that faded (the results' count). */
  reliquariesClaimed: number;
  reliquariesFaded: number;
  /** The run's anomaly (plans/late-game/04); null when none can come (the gate shut, a Trial, Boss Rush). */
  anomaly: AnomalyPlan | null;
  /** The run's secrets (plans/late-game/05); null when none is live (a fresh profile, a Trial, Boss Rush). */
  secrets: SecretRun | null;
  /**
   * Final Form (plans/late-game/07): the evolved weapons it needs (0: out of
   * reach this run), and the wave it was reached, or null.
   */
  form: { need: number; wave: number | null };
  /** The Daily Omen (plans/late-game/11): null on every other run. Absent on snapshots from before it. */
  omen?: OmenRun | null;
  /** The Wake's rule state (plans/late-game/12 §3.2); null outside a Wake region. */
  wake: WakeState | null;
  /** How the run ended: the tower fell, withdrew, or (Boss Rush, N8) cleared every stage. */
  outcome: null | { kind: 'fell' | 'retreat' | 'cleared'; wave: number; time: number };
  events: SimEvent[];
}

/** The Wake's rule clocks (plans/late-game/12 §3.2): only the one matching the region's rule is non-null. */
export interface WakeState {
  /** Toll: the next toll's time, the last toll's, the boss's quickening (×, starts 1), and the last interval used. */
  toll: { next: number; last: number; pace: number; interval: number } | null;
  /** Orbit: the spin (+1 counter-clockwise, −1 clockwise) and the wave it was rolled for. */
  orbit: { spin: 1 | -1; wave: number } | null;
  /** Storm: the next strike's time. */
  storm: { next: number } | null;
}

/** What the player can do to a run between steps. */
export interface RunInput {
  retreat?: boolean;
  /** Take card `pick` of the open draft. */
  pick?: number;
  /** Spend a reroll on the open draft. */
  reroll?: boolean;
  /** Spend a Banish charge on card `banish` of the open draft (N1). */
  banish?: number;
  /** Take the suggestion on the open draft and every banked one after it (U2). */
  takeAll?: boolean;
  /** Fire the ultimate, if charged. */
  ult?: boolean;
  /** Open the rift on the field (plans/late-game/02), if one is shown and no draft is open. */
  tapRift?: boolean;
  /** Take choice `chooseRift` of the open rift; −1 leaves it. */
  chooseRift?: number;
  /** Claim reliquary `claim` (its id) by a tap (plans/late-game/03 §3.4). Never set by the idle bot (I9). */
  claim?: number;
}
