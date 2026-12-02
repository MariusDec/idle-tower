import { Rng } from '../../core/rng';
import { SpatialGrid } from '../../core/spatialGrid';
import { ABYSS_INDEX } from '../../content/abyss';
import { BALANCE } from '../../content/balance';
import { inLight } from '../../content/arena';
import { AURA_BY_ID, ENEMIES, ENEMY_BY_ID } from '../../content/enemies';
import { eliteRelics } from '../../content/relics';
import { frameById } from '../../content/frames';
import { WEAPONS, WEAPON_BY_ID } from '../../content/weapons';
import type { AnomalyId, EnemyId, EnemyVerb, FusionId, Targeting, WeaponId, WeaponParams, WeaponPattern } from '../../content/types';
import { BOSS_BY_ID } from '../../content/bosses';
import type { AnomalyCell, DamageBy, Enemy, FirePatch, Projectile, RunState, WeaponState } from '../state';
import { pactLoad, ruleSurge } from '../pacts';
import { armed, mountOf, muzzle } from './arms';
import { bossBody, dropPlate, onBossKilled, phasesOf, plateGuard, reflectShot, weakPointMult } from './boss';
import { mitigate } from './damage';
import { gainXp, refreshStats } from './draft';
import { riftShardMult } from './rifts';
import { healTower, hurtFrom, hurtTower } from './tower';
import { regionRule, runRegion, spawnEnemy } from './waves';
import { addUltCharge, ultGoing } from './ultimate';
import { eliteReliquary } from './reliquaries';
import { tallyKill } from './secrets';
import { towPartner, untow, wakeRule } from './wake';

/** How close a projectile must pass, beyond the body radius, to hit. */
const HIT_PAD = 6;
/** `densest`'s scratch: the bodies it may aim at, and them by position. Carry nothing between calls. */
const aimable: Enemy[] = [];
const AIM_CELL = 64;
const aimGrid = new SpatialGrid<Enemy>(AIM_CELL);
const aimCells: (readonly Enemy[])[] = [];
/** This step's burning ground, hottest first (`tickBurns`); carries nothing between steps. */
const hottest: FirePatch[] = [];
/**
 * `firstAlong`'s bodies by position: a late field holds hundreds of bodies
 * and the shots crossing it. A flat grid over the living bodies' bounds, each
 * cell their indices in the list (a counting sort: two passes, no maps), so
 * rebuilding is cheap enough to do whenever anything since may have moved or
 * added a body (a strike, a blast, a crescent): it never answers stale.
 * Carries nothing between steps.
 */
const shotGrid = {
  stale: true,
  x0: 0,
  y0: 0,
  cols: 0,
  rows: 0,
  /** How far from a shot's path an indexed body can be hit: the largest radius, plus the pad. */
  reach: 0,
  /** Cell `c`'s bodies are `order[start[c]] … order[start[c + 1] - 1]`, by their index in the list. */
  start: new Int32Array(0),
  order: new Int32Array(0),
  /** Each living body's cell this rebuild, -1 for the dead. */
  cellOf: new Int32Array(0),
  /** The fill's next free slot in each cell. */
  cursor: new Int32Array(0),
};
const SHOT_CELL = 64;
/** Below this many bodies a shot tests them all: the grid would cost more than it saves. */
const SHOT_GRID_MIN = 48;

function rebuildShotGrid(enemies: readonly Enemy[]): void {
  const g = shotGrid;
  const n = enemies.length;
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  let reach = 0;
  for (const e of enemies) {
    if (!e.alive) continue;
    if (e.x < x0) x0 = e.x;
    if (e.x > x1) x1 = e.x;
    if (e.y < y0) y0 = e.y;
    if (e.y > y1) y1 = e.y;
    if (e.radius > reach) reach = e.radius;
  }
  g.stale = false;
  g.reach = reach + HIT_PAD;
  if (x0 === Infinity) {
    g.cols = 0;
    g.rows = 0;
    return;
  }
  g.x0 = x0;
  g.y0 = y0;
  g.cols = Math.floor((x1 - x0) / SHOT_CELL) + 1;
  g.rows = Math.floor((y1 - y0) / SHOT_CELL) + 1;
  const cells = g.cols * g.rows;
  if (g.start.length < cells + 1) g.start = new Int32Array(cells * 2 + 1);
  if (g.order.length < n) {
    g.order = new Int32Array(n * 2);
    g.cellOf = new Int32Array(n * 2);
  }
  const { start, order, cellOf } = g;
  start.fill(0, 0, cells + 1);
  for (let i = 0; i < n; i++) {
    const e = enemies[i];
    if (!e.alive) {
      cellOf[i] = -1;
      continue;
    }
    const c = Math.floor((e.y - y0) / SHOT_CELL) * g.cols + Math.floor((e.x - x0) / SHOT_CELL);
    cellOf[i] = c;
    start[c + 1]++;
  }
  for (let c = 0; c < cells; c++) start[c + 1] += start[c];
  // Filled front to back, so a cell lists its bodies in list order.
  const cursor = g.cursor.length < cells ? (g.cursor = new Int32Array(cells * 2)) : g.cursor;
  cursor.set(start.subarray(0, cells));
  for (let i = 0; i < n; i++) {
    const c = cellOf[i];
    if (c >= 0) order[cursor[c]++] = i;
  }
}
/** How far a bolt whose target died looks for a new one. */
const RETARGET_RADIUS = 220;
/** Angle between the bolts of one volley as they leave the tower, radians. */
const VOLLEY_FAN = 0.3;
/** How far a storm (Storm Crown) reaches for its first strike, as a multiple of the chain's leap. */
const STORM_REACH = 1.5;
/** Where an idle drone waits, as a multiple of the tower's wall radius. */
const DRONE_REST = 1.8;

/**
 * What dealt a hit: a weapon's pattern, the ultimate, the wall itself, or
 * what a weapon left behind (a burn, a frozen body's shatter). Bog Lantern
 * reads it; an Overkill carry never carries again; Hive counts the drones'.
 */
export type DamageSource =
  | WeaponPattern | 'nova' | 'tempest' | 'eclipse' | 'thorns' | 'reflect' | 'overkill' | 'burn' | 'shatter'
  /** Stormcaller's quirk: a crit's leap to the next body. It never leaps again. */
  | 'leap'
  /** Bulwark Mastery's full shield, bursting on everything in range (plans/mastery-capstones.md). */
  | 'burst'
  /** Glide: two bodies colliding on the ice (plans/late-game/12 §4.3). Credited to the rule. */
  | 'impact'
  /** Storm: lightning's strike (plans/late-game/12 §4.5). Credited to the rule. */
  | 'storm';

/** Each weapon has its own pattern, so a pattern names the weapon a hit is credited to (T1). */
const PATTERN_WEAPON = new Map<DamageSource, WeaponId>(WEAPONS.map((w) => [w.pattern, w.id]));

/** Who a hit from `source` is credited to (T1). */
export function damageBy(source: DamageSource): DamageBy {
  const weapon = PATTERN_WEAPON.get(source);
  if (weapon) return weapon;
  switch (source) {
    case 'nova':
    case 'tempest':
    case 'eclipse':
      return 'ult';
    case 'thorns':
    case 'reflect':
      return 'thorns';
    case 'burn':
      return 'burn';
    case 'burst':
      return 'burst';
    default:
      return 'rule';
  }
}

/** Sources that count as lightning, frost or Nova for Bog Lantern (§11.5). */
const STORM: ReadonlySet<DamageSource> = new Set<DamageSource>(['chain', 'pulse', 'nova', 'tempest', 'leap']);

/** Sources that count as area for Brittle (§11.1): blasts, pulses, rune bursts, burns, shatters and the ultimate. */
const AREA: ReadonlySet<DamageSource> = new Set<DamageSource>(['lob', 'pulse', 'mine', 'burn', 'shatter', 'nova', 'tempest', 'eclipse']);

/**
 * A body that can be targeted and hit: alive, not under the water, phased
 * out or underground, and touching the light. What the tower can hit is
 * what's lit (plans/camera-and-fog.md §2): a chain, a blast or a stray shot
 * never reaches into the fog.
 */
export function targetable(run: RunState, e: Enemy): boolean {
  // A Tick on its host (plans/late-game/12 §4.4) is out of reach until it leaps.
  // A Floe the Leviathan cracked is terrain (D-28): nothing aims at it, and it melts.
  if (!e.alive || e.hiddenUntil > run.time || e.under || e.riding > 0 || e.meltAt !== undefined) return false;
  return inLight(e.x, e.y, e.radius, run.stats.light, run.arena);
}

/** The nearest targetable enemy to (x, y) within `radius`, or null. `exclude` is skipped. */
export function nearestEnemy(run: RunState, x: number, y: number, radius: number, exclude = 0): Enemy | null {
  let best: Enemy | null = null;
  let bestD = radius * radius;
  for (const e of run.enemies) {
    const dx = e.x - x;
    const dy = e.y - y;
    const d = dx * dx + dy * dy;
    // Distance first: `targetable`'s light test is the costlier, and pure.
    if (d > bestD || e.id === exclude || !targetable(run, e)) continue;
    bestD = d;
    best = e;
  }
  return best;
}

/** Types that hold off and act from range (U14): what Drones hunt first. */
const STANDOFF: ReadonlySet<EnemyId> = new Set(ENEMIES.filter((d) => 'standoff' in d.verb).map((d) => d.id));

/**
 * The body a weapon aims at from the tower (U14), by its doctrine.
 * `radius` is how far it reaches; `width` is the blast or line half-width
 * a crowd is counted in; `from` is the mount a line is drawn from.
 */
function aim(run: RunState, doctrine: Targeting, radius: number, width: number, from: { x: number; y: number }): Enemy | null {
  switch (doctrine) {
    case 'nearest':
      return nearestEnemy(run, 0, 0, radius);
    case 'densest':
      return densest(run, width, []);
    case 'toughest':
      return toughest(run, radius);
    case 'line':
      return bestLine(run, from.x, from.y, width, []);
    case 'standoff':
      return standoffFirst(run, 0, 0, radius);
    default: {
      const exhaustive: never = doctrine;
      return exhaustive;
    }
  }
}

/** Types that conduct the storm (plans/late-game/12 §4.5): a weapon that hunts the toughest breaks their rods first. */
const CONDUCTORS: ReadonlySet<EnemyId> = new Set(ENEMIES.filter((d) => d.verb.kind === 'conduct').map((d) => d.id));

/**
 * How much a body matters to a weapon that hunts the toughest: a plate (it
 * guards its boss), a boss, a Conductor (D-18: above an elite), an elite, the rest.
 */
function toughness(e: Enemy): number {
  return e.plate ? 3 : e.boss ? 2 : !e.court && CONDUCTORS.has(e.type) ? 1.5 : e.elite ? 1 : 0;
}

/** The toughest targetable body within `radius` of the tower: the highest `toughness`, then the most HP. */
function toughest(run: RunState, radius: number): Enemy | null {
  const r2 = radius * radius;
  let best: Enemy | null = null;
  for (const e of run.enemies) {
    if (!targetable(run, e) || e.x * e.x + e.y * e.y > r2) continue;
    if (!best || toughness(e) > toughness(best) || (toughness(e) === toughness(best) && e.hp > best.hp)) best = e;
  }
  return best;
}

/** True when a line from (ox, oy) toward angle (ux, uy), `width` wide, crosses `e` within range. */
function onLine(run: RunState, e: Enemy, ox: number, oy: number, ux: number, uy: number, width: number): boolean {
  const dx = e.x - ox;
  const dy = e.y - oy;
  const along = dx * ux + dy * uy;
  if (along < 0 || along > run.stats.range + e.radius) return false;
  return Math.abs(dx * uy - dy * ux) <= width + e.radius;
}

/**
 * The body in range whose line from (ox, oy) crosses the most bodies not
 * yet `struck`: where a slug does the most. Ties go to the nearer body.
 */
function bestLine(run: RunState, ox: number, oy: number, width: number, struck: readonly number[]): Enemy | null {
  const range2 = run.stats.range * run.stats.range;
  let best: Enemy | null = null;
  let bestN = 0;
  let bestD = Infinity;
  for (const e of run.enemies) {
    if (!targetable(run, e)) continue;
    const d = e.x * e.x + e.y * e.y;
    if (d > range2) continue;
    const len = Math.hypot(e.x - ox, e.y - oy) || 1;
    const ux = (e.x - ox) / len;
    const uy = (e.y - oy) / len;
    let n = 0;
    for (const o of run.enemies) if (targetable(run, o) && !struck.includes(o.id) && onLine(run, o, ox, oy, ux, uy, width)) n++;
    if (n > bestN || (n === bestN && n > 0 && d < bestD)) {
      bestN = n;
      bestD = d;
      best = e;
    }
  }
  return best;
}

/** The nearest standoff body to (x, y) within `radius` (bosses aside); else the nearest of any kind. */
function standoffFirst(run: RunState, x: number, y: number, radius: number): Enemy | null {
  let best: Enemy | null = null;
  let bestD = radius * radius;
  for (const e of run.enemies) {
    if (!targetable(run, e) || e.boss || !STANDOFF.has(e.type)) continue;
    const d = (e.x - x) ** 2 + (e.y - y) ** 2;
    if (d <= bestD) {
      bestD = d;
      best = e;
    }
  }
  return best ?? nearestEnemy(run, x, y, radius);
}

/** Up to `n` targetable enemies within `radius` of the tower, nearest first. */
function nearestToTower(run: RunState, radius: number, n: number): Enemy[] {
  const r2 = radius * radius;
  const inRange: { e: Enemy; d: number }[] = [];
  for (const e of run.enemies) {
    if (!targetable(run, e)) continue;
    const d = e.x * e.x + e.y * e.y;
    if (d <= r2) inRange.push({ e, d });
  }
  // Ties broken by id so the order never depends on sort stability.
  inRange.sort((a, b) => a.d - b.d || a.e.id - b.e.id);
  return inRange.slice(0, n).map((x) => x.e);
}

function enemyById(run: RunState, id: number): Enemy | null {
  // `run.enemies` is in id order: every spawn takes `nextEnemyId++` and is pushed, and the sweep keeps order.
  // A binary search, since every homing projectile with a mark asks every step (plans/bugs-and-perf-2026-12.md L1).
  const list = run.enemies;
  let lo = 0;
  let hi = list.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const e = list[mid];
    if (e.id === id) return targetable(run, e) ? e : null;
    if (e.id < id) lo = mid + 1;
    else hi = mid - 1;
  }
  return null;
}

/** True once this run has made fusion `id` (N9). */
function fused(run: RunState, id: FusionId): boolean {
  return run.fused.includes(id);
}

/**
 * What a fusion (N9) does to a hit, as a multiplier: Blizzard's lightning on
 * a frozen body, Firestorm's blasts on a burning one, Dawnstar's bolts on
 * the beam's body.
 */
function fusionTaken(run: RunState, e: Enemy, source: DamageSource): number {
  if (run.fused.length === 0) return 1;
  const F = BALANCE.fusions;
  if (source === 'chain' && e.frozenUntil > run.time && fused(run, 'blizzard')) return F.blizzard.frozen;
  if (source === 'lob' && e.burnUntil > run.time && fused(run, 'firestorm')) return F.firestorm.burning;
  if (source === 'homing' && fused(run, 'dawnstar') && run.weapons.some((w) => w.id === 'sunlance' && w.beamTarget === e.id)) {
    return F.dawnstar.marked;
  }
  return 1;
}

/** What a fusion's hit leaves behind (N9): Blizzard's lightning freezes, Firestorm's blasts set alight. */
function fusionHit(run: RunState, e: Enemy, source: DamageSource, amount: number): void {
  if (run.fused.length === 0 || !e.alive) return;
  const F = BALANCE.fusions;
  if (source === 'chain' && !e.boss && fused(run, 'blizzard')) {
    e.frozenUntil = Math.max(e.frozenUntil, run.time + F.blizzard.freeze * run.stats.durationMult);
    e.stunnedUntil = Math.max(e.stunnedUntil, e.frozenUntil);
  }
  if (source === 'lob' && amount > 0 && fused(run, 'firestorm')) {
    ignite(run, e, amount * F.firestorm.burn, F.firestorm.seconds * run.stats.durationMult);
  }
}

/** The weapon of this id the tower carries, if evolved; null otherwise. */
function evolvedWeapon(run: RunState, id: WeaponId): WeaponState | null {
  for (const w of run.weapons) if (w.id === id) return w.evolved ? w : null;
  return null;
}

/** One hit's damage, crit rolled. */
function rollHit(run: RunState, p: WeaponParams, crit: Rng): { damage: number; crit: boolean } {
  const isCrit = crit.chance(run.stats.critChance);
  return { damage: p.damage * run.stats.damageMult * (isCrit ? run.stats.critMult : 1), crit: isCrit };
}

/**
 * Weapons act, each in its own pattern (§4.4). Most fire on a cooldown at
 * the nearest enemy in range; blades and drones act every step, and a beam
 * heats every step it holds its target.
 */
export function tickWeapons(run: RunState, dt: number): void {
  const crit = Rng.wrap(run.streams.crit);
  const B = BALANCE.behaviours;
  // Last Stand (§11.4): the tower fights harder near the end.
  const desperate = run.behaviours['last-stand'] && run.tower.hp < run.stats.maxHp * B.lastStandBelow;
  const rateMult = run.stats.fireRateMult * (desperate ? 1 + B.lastStandSpeed : 1) * overclock(run);
  for (const w of run.weapons) {
    // A Harbinger's gaze (§11.1): silenced, it holds its fire. Its drones
    // hang where they are, settled so the painter doesn't jitter them.
    if (w.silencedUntil > run.time) {
      for (const d of w.drones) {
        d.px = d.x;
        d.py = d.y;
      }
      continue;
    }
    const p = armed(run.stats, w);
    const rate = w.dampedUntil > run.time ? rateMult * 0.5 : rateMult;
    // An anomaly (plans/late-game/04) breaks its weapon's rule: its own routine.
    if (w.anomaly) {
      tickAnomaly(run, w, w.anomaly, p, dt, rate, crit);
      continue;
    }
    const pattern = WEAPON_BY_ID[w.id].pattern;
    switch (pattern) {
      case 'orbit':
        sweepBlades(run, w, p, dt * rate, crit);
        break;
      case 'drone':
        flyDrones(run, w, p, dt, rate, crit);
        break;
      case 'beam':
        holdBeam(run, w, p, dt, rate, crit);
        break;
      case 'tether':
        holdTethers(run, w, p, dt, rate, crit);
        break;
      case 'homing':
      case 'cone':
      case 'chain':
      case 'pulse':
      case 'lob':
      case 'boomerang':
      case 'mine':
      case 'rail':
        fireOnCooldown(run, w, p, pattern, dt, rate, crit);
        break;
      default: {
        const exhaustive: never = pattern;
        return exhaustive;
      }
    }
  }
}

/**
 * An anomalised weapon, one step (plans/late-game/04 §4). Each reuses its
 * pattern's hit routine with a new centre or path; the hits are credited to
 * the weapon's own pattern (T1), so Bog Lantern and Brittle read them as before.
 */
function tickAnomaly(run: RunState, w: WeaponState, id: AnomalyId, p: WeaponParams, dt: number, rate: number, crit: Rng): void {
  switch (id) {
    case 'whiteout':
      tickWhiteout(run, w, p, dt, rate, crit);
      return;
    case 'gyre':
      tickGyre(run, w, p, dt * rate, crit);
      return;
    case 'lighthouse':
      tickLighthouse(run, w, p, dt, rate, crit);
      return;
    case 'creeping-barrage':
      fireOnCooldown(run, w, p, 'lob', dt, rate, crit);
      return;
    default: {
      const exhaustive: never = id;
      return exhaustive;
    }
  }
}

/** An anomaly's moving centre, made at the tower the first time it is asked for. */
export function cellOf(w: WeaponState): AnomalyCell {
  return (w.cell ??= { x: 0, y: 0, px: 0, py: 0, tx: 0, ty: 0, target: 0, idle: 0, arc: w.spin });
}

/** Move (x, y) toward (tx, ty) by at most `step`. */
function approach(c: AnomalyCell, tx: number, ty: number, step: number): void {
  const dx = tx - c.x;
  const dy = ty - c.y;
  const d = Math.hypot(dx, dy);
  if (d <= step) {
    c.x = tx;
    c.y = ty;
    return;
  }
  c.x += (dx / d) * step;
  c.y += (dy / d) * step;
}

/** How often Whiteout's storm looks again for the thickest crowd, seconds. */
const WHITEOUT_LOOK = 0.5;

/**
 * Whiteout (Frost Ring's anomaly): the ring leaves the tower as a storm that
 * drifts toward the thickest crowd, no farther out than `reach` × range, and
 * pulses there, smaller and harder, whenever anything is inside it.
 */
function tickWhiteout(run: RunState, w: WeaponState, p: WeaponParams, dt: number, rate: number, crit: Rng): void {
  const A = BALANCE.anomalies.whiteout;
  const c = cellOf(w);
  c.px = c.x;
  c.py = c.y;
  approach(c, c.tx, c.ty, A.drift * dt);
  const r = p.radius * A.radius;
  if (c.idle <= run.time) {
    c.idle = run.time + WHITEOUT_LOOK;
    const goal = densest(run, r, []);
    if (goal) {
      const d = Math.hypot(goal.x, goal.y);
      const max = run.stats.range * A.reach;
      const k = d > max ? max / d : 1;
      c.tx = goal.x * k;
      c.ty = goal.y * k;
    }
  }
  w.cooldown -= dt;
  if (w.cooldown > 0) return;
  if (!nearestEnemy(run, c.x, c.y, r)) {
    w.cooldown = 0;
    return;
  }
  w.cooldown = Math.max(0, w.cooldown + 1 / (p.fireRate * rate));
  const m = mountOf(run, w);
  w.aim = Math.atan2(c.y - m.y, c.x - m.x);
  frostPulse(run, w, p, crit, c.x, c.y, r);
  run.events.push({ kind: 'fire', weapon: w.id, angle: w.aim });
}

/**
 * Gyre (Glaives' anomaly): the blades leave the tower to circle the toughest
 * body in range, flying `travel` u/s to the next when it falls. With none in
 * range they come home and circle the tower as before.
 */
function tickGyre(run: RunState, w: WeaponState, p: WeaponParams, dt: number, crit: Rng): void {
  const A = BALANCE.anomalies.gyre;
  const c = cellOf(w);
  c.px = c.x;
  c.py = c.y;
  const range2 = run.stats.range * run.stats.range;
  let t = c.target ? enemyById(run, c.target) : null;
  if (t && t.x * t.x + t.y * t.y > range2) t = null;
  // It holds its quarry unless something that matters more is in range, as Sunlance does.
  if (!t || toughness(t) < 3) {
    const best = toughest(run, run.stats.range);
    if (best && (!t || toughness(best) > toughness(t))) t = best;
  }
  c.target = t ? t.id : 0;
  approach(c, t ? t.x : 0, t ? t.y : 0, A.travel * dt);
  sweepBlades(run, w, p, dt, crit, c.x, c.y, gyreOrbit(w, p, t));
}

/** How wide Gyre's blades circle: round its quarry, past its body; round the tower, the weapon's own orbit. */
export function gyreOrbit(w: WeaponState, p: WeaponParams, quarry: Enemy | null): number {
  if (!quarry) return p.radius;
  // A level that widens the orbit widens it round the quarry too.
  const G = BALANCE.anomalies.gyre;
  return quarry.radius + G.orbit + G.widen * (p.radius - WEAPON_BY_ID[w.id].base.radius);
}

/**
 * Lighthouse (Sunlance's anomaly): the beam turns from its mount like a
 * lighthouse's, and each fire burns every body in the wedge it swept since
 * the last, out to range. It heats while the sweep finds bodies, cools over
 * empty ground, and is cold after a whole empty turn.
 */
function tickLighthouse(run: RunState, w: WeaponState, p: WeaponParams, dt: number, rate: number, crit: Rng): void {
  const A = BALANCE.anomalies.lighthouse;
  const TAU = Math.PI * 2;
  const c = cellOf(w);
  const turn = A.turn * rate * (w.level >= 4 ? A.turnStep : 1) * dt;
  w.spin += turn;
  if (w.spin > TAU) {
    w.spin -= TAU;
    c.arc -= TAU;
  }
  w.aim = w.spin;
  // It heats while the sweep finds bodies and cools as fast over empty ground; a whole empty turn and it is cold.
  if (c.idle === 0) w.heat = Math.min(p.rampCap, w.heat + p.ramp * dt);
  else if ((c.idle += turn) >= TAU) w.heat = 1;
  else w.heat = Math.max(1, w.heat - p.ramp * dt);
  w.cooldown -= dt;
  if (w.cooldown > 0) return;
  w.cooldown = Math.max(0, w.cooldown + 1 / (p.fireRate * rate));
  const from = c.arc;
  const sweep = w.spin - from;
  c.arc = w.spin;
  const m = mountOf(run, w);
  const range = run.stats.range;
  const hit = rollHit(run, p, crit);
  const damage = hit.damage * w.heat;
  let any = false;
  const n = run.enemies.length;
  for (let i = 0; i < n; i++) {
    const e = run.enemies[i];
    if (!targetable(run, e)) continue;
    const dx = e.x - m.x;
    const dy = e.y - m.y;
    const d = Math.hypot(dx, dy);
    if (d > range + e.radius) continue;
    // Inside the swept wedge, widened by the beam's half-width and the body's.
    const pad = (A.width + e.radius) / Math.max(d, 1);
    const off = ((Math.atan2(dy, dx) - from) % TAU + TAU) % TAU;
    if (off > sweep + pad && off < TAU - pad) continue;
    damageEnemy(run, e, damage, hit.crit, 'beam');
    any = true;
  }
  c.idle = any ? 0 : Math.max(c.idle, 1e-9);
  run.events.push({ kind: 'fire', weapon: w.id, angle: w.aim });
}

/**
 * Creeping Barrage (Mortar's anomaly): each shell of the salvo becomes a
 * line of blasts from the edge of range to the wall, through a crowd (the
 * densest, then the next, as a salvo spreads), landing one by one `stagger`
 * s apart, the far end first.
 */
function walkBarrage(run: RunState, w: WeaponState, p: WeaponParams, first: Enemy, crit: Rng): void {
  const taken: { x: number; y: number }[] = [];
  const crowd: Crowd = { counted: false, bodies: [], counts: [] };
  let target: Enemy | null = first;
  for (let i = 0; i < p.count; i++) {
    const t: Enemy = target ?? first;
    taken.push({ x: t.x, y: t.y });
    walkLine(run, w, p, Math.atan2(t.y, t.x), crit);
    if (i < p.count - 1) target = densest(run, p.radius, taken, crowd);
  }
}

/** One walking line along angle `a`: every shell leaves at once, each paced to land in turn. */
function walkLine(run: RunState, w: WeaponState, p: WeaponParams, a: number, crit: Rng): void {
  const C = BALANCE.anomalies['creeping-barrage'];
  const n = C.blasts;
  const near = run.stats.radius + p.radius * 0.6;
  const far = Math.max(near, run.stats.range);
  const { x: sx, y: sy } = muzzle(run, w, a);
  const flight = Math.hypot(Math.cos(a) * far - sx, Math.sin(a) * far - sy) / p.projectileSpeed;
  const bomblets = p.bomblets + BALANCE.behaviours.heavyShells * (run.behaviours['heavy-shells'] ?? 0);
  for (let i = 0; i < n; i++) {
    const d = far - ((far - near) * i) / Math.max(1, n - 1);
    const tx = Math.cos(a) * d;
    const ty = Math.sin(a) * d;
    const life = flight + i * C.stagger;
    const hit = rollHit(run, p, crit);
    launch(run, w, sx, sy, Math.atan2(ty - sy, tx - sx), Math.hypot(tx - sx, ty - sy) / life, {
      damage: hit.damage * C.damage, crit: hit.crit, blast: p.radius, tx, ty, bomblets, life,
    });
  }
}

/** Overclock (§11.6): the Artificer's ultimate speeds every weapon while it lasts. */
function overclock(run: RunState): number {
  if (run.ult.until <= run.time) return 1;
  const ult = frameById(run.frameId).ultimate;
  return ult.id === 'overclock' ? ult.speed : 1;
}

type CooldownPattern = 'homing' | 'cone' | 'chain' | 'pulse' | 'lob' | 'boomerang' | 'mine' | 'rail';

function fireOnCooldown(
  run: RunState, w: WeaponState, p: WeaponParams, pattern: CooldownPattern,
  dt: number, rateMult: number, crit: Rng,
): void {
  if (pattern === 'chain' && w.evolved) w.spin += BALANCE.evolutions['storm-crown'].spin * dt;
  if (pattern === 'lob' && w.evolved) rainMeteors(run, w, p, dt * rateMult, crit);
  w.cooldown -= dt;
  if (w.cooldown > 0) return;
  // Every rune the field can hold is down: wait for one to burst.
  if (pattern === 'mine' && run.runes.filter((r) => !r.echo).length >= p.count) {
    w.cooldown = 0;
    return;
  }
  // A pulse needs a body inside its own radius; everything else, inside
  // range. Whom it aims at there is its doctrine (U14).
  const m = mountOf(run, w);
  const target = aim(run, WEAPON_BY_ID[w.id].targeting, pattern === 'pulse' ? p.radius : run.stats.range, p.radius, m);
  if (!target) {
    // Idle: ready to fire the moment something enters range, with no backlog.
    w.cooldown = 0;
    return;
  }
  // Carry the overshoot into the next interval, so the fire rate is exact
  // rather than rounded up to whole steps (a +12% Haste stays +12%). At
  // most one attack per step, so the carry never builds up past one step.
  w.cooldown = Math.max(0, w.cooldown + 1 / (p.fireRate * rateMult));
  // Aimed from its own mount, so the barrel the eye sees points at the target.
  const angle = Math.atan2(target.y - m.y, target.x - m.x);
  w.aim = angle;
  switch (pattern) {
    case 'homing':
      fireVolley(run, w, p, target, angle, crit);
      break;
    case 'cone':
      fireCone(run, w, p, angle, crit);
      break;
    case 'chain': {
      const o = muzzle(run, w, angle);
      chainStrike(run, o.x, o.y, target, p, crit);
      // Storm Crown: each storm casts its own lightning from where it circles.
      if (w.evolved) {
        for (const s of storms(run, w)) {
          const first = nearestEnemy(run, s.x, s.y, p.jumpRange * STORM_REACH);
          if (first) chainStrike(run, s.x, s.y, first, p, crit);
        }
      }
      break;
    }
    case 'pulse':
      frostPulse(run, w, p, crit, 0, 0, p.radius);
      break;
    case 'lob':
      if (w.anomaly === 'creeping-barrage') walkBarrage(run, w, p, target, crit);
      else lobShells(run, w, p, target, crit);
      break;
    case 'boomerang':
      throwCrescents(run, w, p, angle, crit);
      break;
    case 'mine':
      layRune(run, p, target, crit);
      break;
    case 'rail':
      fireSlugs(run, w, p, target, crit);
      break;
    default: {
      const exhaustive: never = pattern;
      return exhaustive;
    }
  }
  run.events.push({ kind: 'fire', weapon: w.id, angle });
}

/** Storm Crown's storms, where they circle now (§11.2). The painter reads this too. */
export function storms(run: RunState, w: WeaponState): { x: number; y: number }[] {
  const S = BALANCE.evolutions['storm-crown'];
  const r = run.stats.range * S.orbit;
  const out: { x: number; y: number }[] = [];
  for (let i = 0; i < S.storms; i++) {
    const a = w.spin + (i / S.storms) * Math.PI * 2;
    out.push({ x: Math.cos(a) * r, y: Math.sin(a) * r });
  }
  return out;
}

function launch(run: RunState, w: WeaponState, x: number, y: number, angle: number, speed: number, over: Partial<Projectile>): void {
  run.projectiles.push({
    alive: true,
    weapon: w.id,
    x, y, px: x, py: y,
    vx: Math.cos(angle) * speed,
    vy: Math.sin(angle) * speed,
    speed,
    damage: 0,
    crit: false,
    homing: false,
    target: 0,
    pierce: 0,
    ignore: 0,
    knockback: 0,
    life: 0,
    blast: 0,
    tx: 0,
    ty: 0,
    sx: x,
    sy: y,
    bomblets: 0,
    meteor: false,
    seeker: false,
    boomerang: false,
    returning: false,
    struck: [],
    ...over,
  });
}

/** Launch from the weapon's barrel on the tower, in direction `angle`. */
function launchFromMount(run: RunState, w: WeaponState, angle: number, speed: number, over: Partial<Projectile>): void {
  const o = muzzle(run, w, angle);
  launch(run, w, o.x, o.y, angle, speed, over);
}

/** Homing bolts, one per body in reach, fanned as they leave the tower. */
function fireVolley(run: RunState, w: WeaponState, p: WeaponParams, first: Enemy, angle: number, crit: Rng): void {
  const targets = p.count > 1 ? nearestToTower(run, run.stats.range, p.count) : [first];
  for (let i = 0; i < p.count; i++) {
    const hit = rollHit(run, p, crit);
    launchFromMount(run, w, angle + (i - (p.count - 1) / 2) * VOLLEY_FAN, p.projectileSpeed, {
      ...hit,
      homing: true,
      target: targets[i % targets.length].id,
      pierce: p.pierce,
      life: BALANCE.projectiles.homingLife,
    });
  }
}

/** A fan of straight pellets that shove what they hit. */
function fireCone(run: RunState, w: WeaponState, p: WeaponParams, angle: number, crit: Rng): void {
  const life = (run.stats.range * BALANCE.projectiles.reach) / p.projectileSpeed;
  for (let i = 0; i < p.count; i++) {
    const offset = p.count === 1 ? 0 : p.spread * (i / (p.count - 1) - 0.5);
    launchFromMount(run, w, angle + offset, p.projectileSpeed, { ...rollHit(run, p, crit), pierce: p.pierce, knockback: p.knockback, life });
  }
}

/** Instant lightning from (x, y): the first body, then leaps to the nearest unstruck one in reach. */
function chainStrike(run: RunState, x: number, y: number, first: Enemy, p: WeaponParams, crit: Rng): void {
  const struck: number[] = [];
  const points = [x, y];
  let cur: Enemy | null = first;
  // Lightning Rod (plans/late-game/12 §8.9): one more leap a rank.
  const jumps = p.jumps + (run.behaviours['extra-leap'] ?? 0);
  for (let j = 0; j < jumps && cur; j++) {
    const hit = rollHit(run, p, crit);
    points.push(cur.x, cur.y);
    struck.push(cur.id);
    damageEnemy(run, cur, hit.damage, hit.crit, 'chain');
    if (p.stun > 0 && cur.alive) cur.stunnedUntil = Math.max(cur.stunnedUntil, run.time + p.stun);
    // Deep Arc (a Trial's notable, N5): the leap goes to the burrowed first, and brings them up.
    const dug: Enemy | null = run.behaviours['deep-arc'] ? unearth(run, cur.x, cur.y, p.jumpRange) : null;
    cur = dug ?? nearestUnstruck(run, cur.x, cur.y, p.jumpRange, struck);
  }
  run.events.push({ kind: 'chain', points });
}

/** The nearest burrowed body within `radius` of (x, y), brought to the surface; null if none. */
function unearth(run: RunState, x: number, y: number, radius: number): Enemy | null {
  let best: Enemy | null = null;
  let bestD = radius * radius;
  for (const e of run.enemies) {
    if (!e.alive || !e.under) continue;
    const d = (e.x - x) ** 2 + (e.y - y) ** 2;
    if (d <= bestD) {
      bestD = d;
      best = e;
    }
  }
  if (!best) return null;
  best.under = false;
  run.events.push({ kind: 'surface', x: best.x, y: best.y });
  return best;
}

/**
 * Frost Ring: every body within the pulse is hit and slowed (§11.2).
 * Absolute Zero freezes them solid instead, once per body: a thawed body is
 * only slowed after, or it would never move again. A boss is only slowed.
 */
function frostPulse(run: RunState, w: WeaponState, p: WeaponParams, crit: Rng, cx: number, cy: number, radius: number): void {
  const r2 = radius * radius;
  const freeze = w.evolved ? BALANCE.evolutions['absolute-zero'].freeze * run.stats.durationMult : 0;
  // Under Glide a pulse pushes out from where it went off (plans/late-game/12 D-22): the tower, for the ring's own.
  const push = glidePush(run, 'pulse');
  // Only what was there when it went off: a Splitter's fragments, born of
  // this pulse's kill, are the next pulse's (§11.1: AoE *after* the split).
  const n = run.enemies.length;
  for (let i = 0; i < n; i++) {
    const e = run.enemies[i];
    if (!targetable(run, e) || (e.x - cx) ** 2 + (e.y - cy) ** 2 > r2) continue;
    // Frozen before the hit lands, so a pulse that kills can shatter.
    if (freeze > 0 && !e.boss && e.frozenUntil === 0) {
      e.frozenUntil = run.time + freeze;
      e.stunnedUntil = Math.max(e.stunnedUntil, e.frozenUntil);
    }
    const hit = rollHit(run, p, crit);
    damageEnemy(run, e, hit.damage, hit.crit, 'pulse');
    if (e.alive) {
      e.slow = Math.max(e.slowUntil > run.time ? e.slow : 0, p.slow);
      e.slowUntil = run.time + p.slowSeconds;
    }
    if (push > 0) blastPush(run, e, push, cx, cy);
  }
  run.events.push(cx === 0 && cy === 0 ? { kind: 'pulse', radius } : { kind: 'pulse', radius, x: cx, y: cy });
}

function nearestUnstruck(run: RunState, x: number, y: number, radius: number, struck: readonly number[]): Enemy | null {
  let best: Enemy | null = null;
  let bestD = radius * radius;
  for (const e of run.enemies) {
    if (!targetable(run, e) || struck.includes(e.id)) continue;
    const d = (e.x - x) ** 2 + (e.y - y) ** 2;
    if (d <= bestD) {
      bestD = d;
      best = e;
    }
  }
  return best;
}

/**
 * The body in range with the most others within `radius` of it: where a
 * shell does the most (§11.2). Bodies near a point in `taken` are skipped,
 * so a salvo's shells spread over clusters. Ties go to the nearer body.
 */
function densest(run: RunState, radius: number, taken: readonly { x: number; y: number }[], crowd?: Crowd): Enemy | null {
  const range2 = run.stats.range * run.stats.range;
  const r2 = radius * radius;
  let best: Enemy | null = null;
  let bestN = -1;
  let bestD = Infinity;
  if (crowd?.counted) {
    // The salvo's later shells: the same field, so the same counts.
    for (let i = 0; i < crowd.bodies.length; i++) {
      const e = crowd.bodies[i];
      const d = e.x * e.x + e.y * e.y;
      if (d > range2) continue;
      if (taken.some((t) => (t.x - e.x) ** 2 + (t.y - e.y) ** 2 <= r2)) continue;
      const n = crowd.counts[i];
      if (n > bestN || (n === bestN && d < bestD)) {
        bestN = n;
        bestD = d;
        best = e;
      }
    }
    return best;
  }
  // Every body against every other is the hot spot of a late run: the light
  // test once a body, and the neighbours counted from the cells around it.
  aimable.length = 0;
  for (const e of run.enemies) if (targetable(run, e)) aimable.push(e);
  // A wide blast (an evolved Meteorfall's) spans more cells than there are
  // bodies: then each counts over all of them.
  const span = (2 * radius) / AIM_CELL + 2;
  const gridded = span * span < aimable.length;
  if (gridded) aimGrid.rebuild(aimable);
  for (const e of aimable) {
    const d = e.x * e.x + e.y * e.y;
    if (d > range2) continue;
    if (taken.some((t) => (t.x - e.x) ** 2 + (t.y - e.y) ** 2 <= r2)) continue;
    let n = 0;
    aimCells.length = 0;
    if (gridded) aimGrid.cellsNear(e.x, e.y, radius, aimCells);
    else aimCells.push(aimable);
    // The count this body needs to win, and the most it can still reach (all
    // it looks at but itself): once a miss leaves it short, it can't win. A
    // salvo's crowd counts every body in full, for its later shells.
    const need = crowd ? -1 : d < bestD ? bestN : bestN + 1;
    let bound = -1;
    for (const cell of aimCells) bound += cell.length;
    if (bound < need) continue;
    count: for (const cell of aimCells) {
      for (const o of cell) {
        if (o === e) continue;
        if ((o.x - e.x) ** 2 + (o.y - e.y) ** 2 <= r2) n++;
        else if (--bound < need) {
          n = -1;
          break count;
        }
      }
    }
    if (crowd) {
      crowd.bodies.push(e);
      crowd.counts.push(n);
    }
    if (n > bestN || (n === bestN && d < bestD)) {
      bestN = n;
      bestD = d;
      best = e;
    }
  }
  if (crowd) crowd.counted = true;
  return best;
}

/**
 * `densest`'s count of each body's neighbours, kept over a salvo: a lob only
 * launches, so nothing moves, dies or spawns between its shells' picks.
 * The bodies a pick could take (in range, clear of `taken` then), in order.
 */
interface Crowd {
  counted: boolean;
  bodies: Enemy[];
  counts: number[];
}

/** Mortar: a salvo of shells, each lobbed at a cluster, bursting where it lands. */
function lobShells(run: RunState, w: WeaponState, p: WeaponParams, first: Enemy, crit: Rng): void {
  const taken: { x: number; y: number }[] = [];
  const crowd: Crowd = { counted: false, bodies: [], counts: [] };
  let target: Enemy | null = first;
  for (let i = 0; i < p.count; i++) {
    // More shells than clusters: the spare ones land on the first.
    const t: Enemy = target ?? first;
    taken.push({ x: t.x, y: t.y });
    lob(run, w, p, t.x, t.y, crit, false);
    // The last shell's pick would go unused.
    if (i < p.count - 1) target = densest(run, p.radius, taken, crowd);
  }
}

function lob(run: RunState, w: WeaponState, p: WeaponParams, tx: number, ty: number, crit: Rng, meteor: boolean): void {
  const hit = rollHit(run, p, crit);
  if (meteor) {
    const M = BALANCE.evolutions.meteorfall;
    const from = BALANCE.weapons.meteorFrom;
    const sx = tx + from.x;
    const sy = ty + from.y;
    const speed = BALANCE.weapons.meteorSpeed;
    launch(run, w, sx, sy, Math.atan2(ty - sy, tx - sx), speed, {
      damage: hit.damage * M.meteor, crit: hit.crit, blast: M.radius * run.stats.areaMult,
      tx, ty, life: Math.hypot(tx - sx, ty - sy) / speed, meteor: true,
    });
    return;
  }
  const m = mountOf(run, w);
  const angle = Math.atan2(ty - m.y, tx - m.x);
  const { x: sx, y: sy } = muzzle(run, w, angle);
  launch(run, w, sx, sy, angle, p.projectileSpeed, {
    // Heavy Shells (a Trial's notable, N5): more bomblets in every shell.
    ...hit, blast: p.radius, tx, ty, bomblets: p.bomblets + BALANCE.behaviours.heavyShells * (run.behaviours['heavy-shells'] ?? 0),
    life: Math.hypot(tx - sx, ty - sy) / p.projectileSpeed,
  });
}

/**
 * Moonblade (§9): crescents thrown in a fan, out to the edge of range and
 * home again, cutting every body they cross once each way. Crescent Storm
 * also looses a ring of them in every direction.
 */
function throwCrescents(run: RunState, w: WeaponState, p: WeaponParams, angle: number, crit: Rng): void {
  const life = (run.stats.range * BALANCE.weapons.crescentReach) / p.projectileSpeed;
  const throwOne = (a: number): void => {
    launchFromMount(run, w, a, p.projectileSpeed, { ...rollHit(run, p, crit), boomerang: true, life });
  };
  for (let i = 0; i < p.count; i++) throwOne(angle + (p.count === 1 ? 0 : p.spread * (i / (p.count - 1) - 0.5)));
  if (w.evolved) {
    const ring = BALANCE.evolutions['crescent-storm'].ring;
    for (let k = 0; k < ring; k++) throwOne(angle + Math.PI / ring + (k / ring) * Math.PI * 2);
  }
}

/** A crescent, one step: out, then home, cutting what it crosses (§9). */
function flyCrescent(run: RunState, p: Projectile, dt: number): void {
  if (!p.returning && p.life <= 0) turnHome(run, p);
  if (p.returning) {
    // Home to the tower's heart; it is caught at the wall.
    const d = Math.hypot(p.x, p.y) || 1;
    if (d <= run.stats.radius * 0.6 + p.speed * dt) {
      p.alive = false;
      return;
    }
    p.vx = (-p.x / d) * p.speed;
    p.vy = (-p.y / d) * p.speed;
  }
  const sx = p.vx * dt;
  const sy = p.vy * dt;
  const len2 = sx * sx + sy * sy || 1;
  const reach = BALANCE.weapons.crescentWidth;
  const n = run.enemies.length;
  for (let i = 0; i < n; i++) {
    const e = run.enemies[i];
    if (!targetable(run, e) || p.struck.includes(e.id)) continue;
    const t = Math.max(0, Math.min(1, ((e.x - p.x) * sx + (e.y - p.y) * sy) / len2));
    const cx = p.x + sx * t - e.x;
    const cy = p.y + sy * t - e.y;
    const r = e.radius + reach;
    if (cx * cx + cy * cy > r * r) continue;
    p.struck.push(e.id);
    // A shield (or a mirror) turns its edge on the way out; coming home, it cuts the shield from behind.
    if (turnedAway(run, p, e)) continue;
    damageEnemy(run, e, p.damage, p.crit, 'boomerang');
  }
  p.x += sx;
  p.y += sy;
}

/** A crescent turns for home: a fresh pass, and faster (Moonstone faster still). */
function turnHome(run: RunState, p: Projectile): void {
  const stone = run.behaviours['swift-return'] ?? 0;
  p.returning = true;
  p.struck = [];
  p.speed *= BALANCE.weapons.crescentReturn * (stone > 0 ? rankValue(BALANCE.relics.swiftReturn, stone) : 1);
}

/** Rune Traps (§9): a rune laid in the path of `target`, between it and the wall. */
function layRune(run: RunState, p: WeaponParams, target: Enemy, crit: Rng): void {
  const hit = rollHit(run, p, crit);
  const k = BALANCE.weapons.runeLay;
  const x = target.x * k;
  const y = target.y * k;
  run.runes.push({
    x, y, armAt: run.time + BALANCE.weapons.runeArm, until: run.time + p.fuse * run.stats.durationMult,
    damage: hit.damage, crit: hit.crit, radius: p.radius, stun: p.stun, echo: false,
  });
  run.events.push({ kind: 'rune', x, y, burst: false, radius: p.radius });
}

/** A rune bursts: everything in reach is hit and, from level 5, stunned. Rune Chalk leaves an echo. */
function burstRune(run: RunState, r: (typeof run.runes)[number]): void {
  run.events.push({ kind: 'rune', x: r.x, y: r.y, burst: true, radius: r.radius });
  // Under Glide the burst pushes too (plans/late-game/12 D-22).
  const push = glidePush(run, 'mine');
  const n = run.enemies.length;
  for (let i = 0; i < n; i++) {
    const e = run.enemies[i];
    if (!targetable(run, e)) continue;
    const reach = r.radius + e.radius;
    if ((e.x - r.x) ** 2 + (e.y - r.y) ** 2 > reach * reach) continue;
    damageEnemy(run, e, r.damage, r.crit, 'mine');
    if (r.stun > 0 && e.alive && !e.boss) e.stunnedUntil = Math.max(e.stunnedUntil, run.time + r.stun * run.stats.durationMult);
    if (push > 0) blastPush(run, e, push, r.x, r.y);
  }
  const chalk = run.behaviours['echo-rune'] ?? 0;
  if (chalk > 0 && !r.echo) {
    run.runes.push({
      ...r, damage: r.damage * rankValue(BALANCE.relics.echoRune, chalk), crit: false, echo: true,
      armAt: run.time + BALANCE.weapons.runeArm, until: run.time + (r.until - r.armAt),
    });
  }
}

/** Runes on the ground: an armed one bursts under the first body to reach it; old ones fade. */
export function tickRunes(run: RunState): void {
  if (run.runes.length === 0) return;
  const trigger = BALANCE.weapons.runeTrigger;
  const keep: typeof run.runes = [];
  // Indexed: an echo laid by a burst waits for the next step.
  const runes = run.runes;
  run.runes = [];
  for (const r of runes) {
    if (r.until <= run.time) continue;
    if (r.armAt > run.time) {
      keep.push(r);
      continue;
    }
    let tripped = false;
    for (const e of run.enemies) {
      if (!targetable(run, e)) continue;
      const reach = trigger + e.radius;
      if ((e.x - r.x) ** 2 + (e.y - r.y) ** 2 <= reach * reach) {
        tripped = true;
        break;
      }
    }
    if (tripped) burstRune(run, r);
    else keep.push(r);
  }
  run.runes = [...keep, ...run.runes];
}

/**
 * Bulwark Runes (§9): a body that strikes the wall sets off a rune where it
 * stands, at most once every so often. Called from `hurtTower`.
 */
export function wallRune(run: RunState, source: Enemy): void {
  const w = evolvedWeapon(run, 'rune-traps');
  if (!w || run.time - run.wallRuneAt < BALANCE.evolutions['bulwark-runes'].every) return;
  run.wallRuneAt = run.time;
  const p = armed(run.stats, w);
  burstRune(run, {
    x: source.x, y: source.y, armAt: run.time, until: run.time, damage: p.damage * run.stats.damageMult,
    crit: false, radius: p.radius, stun: p.stun, echo: true,
  });
}

/**
 * Soul Tether (§9): threads held on the nearest bodies in range, draining
 * them on a fast tick: many small hits, which a Husk's shell soon runs out
 * of. Lifebloom mends the tower through them, and passes a thread on the
 * moment its body falls.
 */
function holdTethers(run: RunState, w: WeaponState, p: WeaponParams, dt: number, rateMult: number, crit: Rng): void {
  const range2 = run.stats.range * run.stats.range;
  const knot = run.behaviours['extra-tether'] ?? 0;
  const count = Math.min(BALANCE.caps.tethers, p.count + knot);
  const holding = (e: Enemy): boolean => targetable(run, e) && e.x * e.x + e.y * e.y <= range2;
  const thread = (): void => {
    w.tethers = w.tethers.filter((id) => {
      const e = enemyById(run, id);
      return !!e && holding(e);
    });
    if (w.tethers.length >= count) return;
    const free = run.enemies
      .filter((e) => holding(e) && !w.tethers.includes(e.id))
      .map((e) => ({ e, d: e.x * e.x + e.y * e.y }))
      .sort((a, b) => a.d - b.d || a.e.id - b.e.id);
    for (const f of free) {
      if (w.tethers.length >= count) break;
      w.tethers.push(f.e.id);
    }
  };
  thread();
  w.cooldown -= dt;
  if (w.tethers.length === 0) {
    w.cooldown = Math.max(0, w.cooldown);
    return;
  }
  if (w.evolved) {
    const L = BALANCE.evolutions.lifebloom;
    healTower(run, run.stats.maxHp * L.heal * w.tethers.length * dt);
  }
  const first = enemyById(run, w.tethers[0]);
  if (first) {
    const m = mountOf(run, w);
    w.aim = Math.atan2(first.y - m.y, first.x - m.x);
  }
  if (w.cooldown > 0) return;
  w.cooldown = Math.max(0, w.cooldown + 1 / (p.fireRate * rateMult));
  for (const id of [...w.tethers]) {
    const e = enemyById(run, id);
    if (!e) continue;
    const hit = rollHit(run, p, crit);
    damageEnemy(run, e, hit.damage, hit.crit, 'tether');
  }
  if (w.evolved) thread();
  run.events.push({ kind: 'fire', weapon: w.id, angle: w.aim });
}

/**
 * Gilded Rail (§9): a slug through everything in its line, from the tower
 * to the edge of range: one heavy hit on each body. Not a shot in flight, so
 * shields and mirrors don't turn it. Midas Lance gilds what it pierces.
 */
function fireSlugs(run: RunState, w: WeaponState, p: WeaponParams, first: Enemy, crit: Rng): void {
  const M = BALANCE.evolutions['midas-lance'];
  const burstRank = run.behaviours['rail-burst'] ?? 0;
  /** Bodies this volley's slugs have crossed: a further slug looks for the line through the most fresh ones (U14). */
  const crossed: number[] = [];
  const m = mountOf(run, w);
  for (let k = 0; k < p.count; k++) {
    const t = k === 0 ? first : bestLine(run, m.x, m.y, p.radius, crossed) ?? first;
    const a = Math.atan2(t.y - m.y, t.x - m.x);
    const ux = Math.cos(a);
    const uy = Math.sin(a);
    const hit = rollHit(run, p, crit);
    const struck: Enemy[] = [];
    const n = run.enemies.length;
    for (let i = 0; i < n; i++) {
      const e = run.enemies[i];
      if (targetable(run, e) && onLine(run, e, m.x, m.y, ux, uy, p.radius)) struck.push(e);
    }
    for (const e of struck) {
      crossed.push(e.id);
      if (w.evolved && e.alive) e.gildedUntil = run.time + M.seconds * run.stats.durationMult;
      damageEnemy(run, e, hit.damage, hit.crit, 'rail');
      // Gilt Edge (§9): a slug's kill bursts.
      if (!e.alive && burstRank > 0) {
        const r = BALANCE.relics.railBurstRadius * run.stats.areaMult;
        burstAt(run, e.x, e.y, r, hit.damage * rankValue(BALANCE.relics.railBurst, burstRank), false, 'shatter', e.id);
        run.events.push({ kind: 'blast', x: e.x, y: e.y, radius: r, weapon: w.id, style: 'shatter' });
      }
    }
    const o = muzzle(run, w, a);
    run.events.push({
      kind: 'rail', x1: o.x, y1: o.y, x2: m.x + ux * run.stats.range, y2: m.y + uy * run.stats.range, gilded: w.evolved,
    });
    w.aim = a;
  }
}

/** Meteorfall (§11.2): every few seconds a meteor on the densest crowd. */
function rainMeteors(run: RunState, w: WeaponState, p: WeaponParams, dt: number, crit: Rng): void {
  w.meteor -= dt;
  if (w.meteor > 0) return;
  const t = densest(run, BALANCE.evolutions.meteorfall.radius * run.stats.areaMult, []);
  if (!t) {
    w.meteor = 0;
    return;
  }
  w.meteor += BALANCE.evolutions.meteorfall.every;
  lob(run, w, p, t.x, t.y, crit, true);
}

/** Damage every body within `radius` of (x, y). Only those there when it lands. */
function burstAt(run: RunState, x: number, y: number, radius: number, damage: number, crit: boolean, source: DamageSource, skip = 0): void {
  // Under Glide a blast pushes too (plans/late-game/12 D-22); elsewhere 0, and nothing moves.
  const push = glidePush(run, source);
  const n = run.enemies.length;
  for (let i = 0; i < n; i++) {
    const e = run.enemies[i];
    if (!targetable(run, e) || e.id === skip) continue;
    const r = radius + e.radius;
    if ((e.x - x) ** 2 + (e.y - y) ** 2 > r * r) continue;
    damageEnemy(run, e, damage, crit, source);
    if (push > 0) blastPush(run, e, push, x, y);
  }
}

/** A shell or meteor lands: its burst, its bomblets, its burning ground. */
function detonate(run: RunState, p: Projectile): void {
  const W = BALANCE.weapons;
  burstAt(run, p.tx, p.ty, p.blast, p.damage, p.crit, 'lob');
  run.events.push({ kind: 'blast', x: p.tx, y: p.ty, radius: p.blast, weapon: p.weapon, style: p.meteor ? 'meteor' : 'shell' });
  if (p.bomblets > 0) {
    const rng = Rng.wrap(run.streams.arms);
    for (let i = 0; i < p.bomblets; i++) {
      const a = (i / p.bomblets) * Math.PI * 2 + rng.range(-0.5, 0.5);
      const d = W.bombletScatter * rng.range(0.6, 1.2);
      const bx = p.tx + Math.cos(a) * d;
      const by = p.ty + Math.sin(a) * d;
      const r = p.blast * W.bombletRadius;
      burstAt(run, bx, by, r, p.damage * W.bombletDamage, false, 'lob');
      run.events.push({ kind: 'blast', x: bx, y: by, radius: r, weapon: p.weapon, style: 'bomblet' });
    }
  }
  if (p.meteor) {
    const M = BALANCE.evolutions.meteorfall;
    run.fires.push({
      x: p.tx, y: p.ty, radius: M.groundRadius * run.stats.areaMult,
      dps: (p.damage / M.meteor) * M.burn, until: run.time + M.groundSeconds * run.stats.durationMult,
    });
  }
}

/** The Drowned Mire's region index, the Glass Wastes' and the Ember Rift's: where three secrets work (plans/late-game/05). */
const DROWNED_MIRE = 2;
const GLASS_WASTES = 3;
const EMBER_RIFT = 4;

/** Sunlance's reach: its range, or farther in the Mire once Beacon Road is found (plans/late-game/05). */
export function beamRange(run: RunState): number {
  const road = run.behaviours['beacon-road'] && run.regionId === DROWNED_MIRE ? BALANCE.secrets.beaconRoad.range : 1;
  return run.stats.range * road;
}

/**
 * Sunlance (§11.2): a beam that holds one body and burns hotter the longer it
 * holds. It lands on the cooldown; it heats every step. Judgment splits the
 * beam at full heat; at level 4 it burns through everything in its line.
 */
function holdBeam(run: RunState, w: WeaponState, p: WeaponParams, dt: number, rateMult: number, crit: Rng): void {
  let target = w.beamTarget ? enemyById(run, w.beamTarget) : null;
  const range = beamRange(run);
  const range2 = range * range;
  if (target && target.x * target.x + target.y * target.y > range2) target = null;
  // Its doctrine (U14): it holds what it has, unless something that matters
  // more (a plate, a boss, an elite) is in range.
  const doctrine = WEAPON_BY_ID[w.id].targeting;
  const best = !target || (doctrine === 'toughest' && toughness(target) < 3) ? aim(run, doctrine, range, 0, mountOf(run, w)) : target;
  if (best && (!target || toughness(best) > toughness(target))) {
    // Giant's Toe (plans/late-game/12 §8.9): a turn keeps part of the heat-up.
    const toe = run.behaviours['giants-toe'] ?? 0;
    w.heat = toe > 0 && w.beamTarget !== 0 ? 1 + (w.heat - 1) * rankValue(BALANCE.relics.giantsToe, toe) : 1;
    target = best;
    w.beamTarget = target.id;
  } else if (!target) {
    w.heat = 1;
    w.beamTarget = 0;
  }
  w.cooldown -= dt;
  if (!target) {
    w.cooldown = 0;
    return;
  }
  w.heat = Math.min(p.rampCap, w.heat + p.ramp * dt);
  const m = mountOf(run, w);
  w.aim = Math.atan2(target.y - m.y, target.x - m.x);
  if (w.cooldown > 0) return;
  w.cooldown = Math.max(0, w.cooldown + 1 / (p.fireRate * rateMult));
  const hit = rollHit(run, p, crit);
  const damage = hit.damage * w.heat;
  if (p.pierce > 0) {
    // Through everything in its line, out to the edge of range.
    const ux = Math.cos(w.aim);
    const uy = Math.sin(w.aim);
    const n = run.enemies.length;
    for (let i = 0; i < n; i++) {
      const e = run.enemies[i];
      if (targetable(run, e) && onLine(run, e, m.x, m.y, ux, uy, BALANCE.weapons.beamWidth)) damageEnemy(run, e, damage, hit.crit, 'beam');
    }
  } else {
    damageEnemy(run, target, damage, hit.crit, 'beam');
  }
  if (w.evolved && w.heat >= p.rampCap) {
    // Judgment: at full heat the beam forks to the nearest others.
    const J = BALANCE.evolutions.judgment;
    const struck = [target.id];
    const points: number[] = [];
    for (let i = 0; i < J.splits; i++) {
      const o = nearestUnstruck(run, target.x, target.y, J.splitRange, struck);
      if (!o) break;
      struck.push(o.id);
      points.push(target.x, target.y, o.x, o.y);
      damageEnemy(run, o, damage, hit.crit, 'beam');
    }
    if (points.length > 0) run.events.push({ kind: 'lance', points });
  }
  run.events.push({ kind: 'fire', weapon: w.id, angle: w.aim });
}

/** Where Glaives' blades circle now: Halo sweeps them from the wall to the edge of range and back. */
export function bladeOrbit(run: RunState, w: WeaponState, p: WeaponParams): number {
  if (!w.evolved) return p.radius;
  const lo = run.stats.radius + p.blade;
  const hi = run.stats.range;
  const t = (run.time / BALANCE.evolutions.halo.period) * Math.PI * 2;
  return lo + (hi - lo) * (0.5 - 0.5 * Math.cos(t));
}

/**
 * Glaives (§11.2): blades circle the tower and cut whatever they pass. A body
 * is hit when a blade's sweep this step crosses it, so the hit rate is the
 * blades' turn rate, and attack speed turns them faster.
 */
function sweepBlades(
  run: RunState, w: WeaponState, p: WeaponParams, dt: number, crit: Rng, cx = 0, cy = 0, r = bladeOrbit(run, w, p),
): void {
  const from = w.spin;
  // Astrolabe Ring (plans/late-game/12 §8.9): the blades turn faster.
  const ring = run.behaviours.astrolabe ?? 0;
  const sweep = p.spin * dt * (ring > 0 ? 1 + rankValue(BALANCE.relics.astrolabe, ring) : 1);
  w.spin = (w.spin + sweep) % (Math.PI * 2);
  w.aim = w.spin;
  const TAU = Math.PI * 2;
  const n = run.enemies.length;
  let cut = false;
  for (let i = 0; i < n; i++) {
    const e = run.enemies[i];
    if (!targetable(run, e)) continue;
    const d = Math.hypot(e.x - cx, e.y - cy);
    const reach = p.blade + e.radius;
    if (Math.abs(d - r) > reach) continue;
    // A blade cuts once per pass: when its centre crosses the body's near edge.
    const edge = Math.atan2(e.y - cy, e.x - cx) - reach / Math.max(r, 1);
    for (let k = 0; k < p.count; k++) {
      const start = from + (k / p.count) * TAU;
      const delta = (((edge - start) % TAU) + TAU) % TAU;
      if (delta < sweep) {
        const hit = rollHit(run, p, crit);
        damageEnemy(run, e, hit.damage, hit.crit, 'orbit');
        cut = true;
        break;
      }
    }
  }
  // Blades have no volley: a step that cuts is their shot (§10.4's sound).
  if (cut) run.events.push({ kind: 'fire', weapon: w.id, angle: w.spin });
}

/**
 * Sentinel Drones (§11.2): each flies to its own quarry, hovers off it and
 * fires homing shots. Hive's drones, called by kills, fade on a timer.
 */
function flyDrones(run: RunState, w: WeaponState, p: WeaponParams, dt: number, rateMult: number, crit: Rng): void {
  const W = BALANCE.weapons;
  const R = run.stats.radius;
  // The weapon's own drones: as many as its level gives, the first at the tower.
  const owned = w.drones.filter((d) => d.until === null).length;
  for (let i = owned; i < p.count; i++) {
    const a = (i / p.count) * Math.PI * 2;
    w.drones.unshift({ x: Math.cos(a) * R, y: Math.sin(a) * R, px: Math.cos(a) * R, py: Math.sin(a) * R, cooldown: 0, until: null });
  }
  w.drones = w.drones.filter((d) => d.until === null || d.until > run.time);
  const leash = run.stats.range * W.droneLeash;
  const leash2 = leash * leash;
  w.drones.forEach((d, i) => {
    d.px = d.x;
    d.py = d.y;
    // Its doctrine (U14): standoff bodies on its leash first, else the nearest to it.
    let quarry: Enemy | null = null;
    let best = Infinity;
    let standoff = false;
    for (const e of run.enemies) {
      if (!targetable(run, e) || e.x * e.x + e.y * e.y > leash2) continue;
      const first = WEAPON_BY_ID[w.id].targeting === 'standoff' && !e.boss && STANDOFF.has(e.type);
      if (standoff && !first) continue;
      const dd = (e.x - d.x) ** 2 + (e.y - d.y) ** 2;
      if (dd < best || (first && !standoff)) {
        best = dd;
        quarry = e;
        standoff = first;
      }
    }
    let gx: number;
    let gy: number;
    if (quarry) {
      const dist = Math.sqrt(best) || 1;
      gx = quarry.x - ((quarry.x - d.x) / dist) * W.droneHover;
      gy = quarry.y - ((quarry.y - d.y) / dist) * W.droneHover;
    } else {
      const a = (i / Math.max(1, w.drones.length)) * Math.PI * 2 + run.time * 0.4;
      gx = Math.cos(a) * R * DRONE_REST;
      gy = Math.sin(a) * R * DRONE_REST;
    }
    const mx = gx - d.x;
    const my = gy - d.y;
    const md = Math.hypot(mx, my);
    // Astrolabe Ring (plans/late-game/12 §8.9): the drones fly faster.
    const ring = run.behaviours.astrolabe ?? 0;
    const stepLen = Math.min(md, W.droneSpeed * (ring > 0 ? 1 + rankValue(BALANCE.relics.astrolabe, ring) : 1) * dt);
    if (md > 1e-6) {
      d.x += (mx / md) * stepLen;
      d.y += (my / md) * stepLen;
    }
    d.cooldown -= dt;
    // Idle or still closing in: ready to fire on arrival, with no backlog
    // (a drone that flew for two seconds must not arrive with a burst).
    if (!quarry || Math.sqrt(best) > W.droneHover * 1.6) {
      d.cooldown = Math.max(0, d.cooldown);
      return;
    }
    if (d.cooldown > 0) return;
    d.cooldown += 1 / (p.fireRate * rateMult);
    const angle = Math.atan2(quarry.y - d.y, quarry.x - d.x);
    launch(run, w, d.x, d.y, angle, p.projectileSpeed, {
      ...rollHit(run, p, crit), homing: true, target: quarry.id, pierce: p.pierce, life: BALANCE.projectiles.homingLife,
    });
    run.events.push({ kind: 'fire', weapon: w.id, angle });
  });
}

/** Hive (§11.2): a drone's kill calls another drone for a while, up to the cap. */
function callHiveDrone(run: RunState, x: number, y: number): void {
  const w = evolvedWeapon(run, 'sentinel-drones');
  if (!w) return;
  const until = run.time + BALANCE.evolutions.hive.seconds * run.stats.durationMult;
  if (w.drones.length < BALANCE.caps.drones) {
    w.drones.push({ x, y, px: x, py: y, cooldown: 0, until });
    return;
  }
  // At the cap: the oldest called drone stays longer instead.
  const called = w.drones.find((d) => d.until !== null);
  if (called) called.until = until;
}

/** Projectiles: homing shots steer and retarget, straight shots hit what they cross, shells fly to their mark. */
export function tickProjectiles(run: RunState, dt: number): void {
  // Indexed: a seeker launched mid-loop waits for the next step.
  const n = run.projectiles.length;
  shotGrid.stale = true;
  for (let i = 0; i < n; i++) {
    const p = run.projectiles[i];
    p.px = p.x;
    p.py = p.y;
    if (!p.alive) continue;
    p.life -= dt;
    if (p.boomerang) {
      flyCrescent(run, p, dt);
      shotGrid.stale = true;
      continue;
    }
    if (p.blast > 0) {
      // Lobbed: over everything, to burst where it was aimed.
      if (p.life <= 0) {
        p.x = p.tx;
        p.y = p.ty;
        p.alive = false;
        detonate(run, p);
        shotGrid.stale = true;
        continue;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      continue;
    }
    if (p.life <= 0) {
      p.alive = false;
      continue;
    }
    if (p.homing) {
      let target = p.target ? enemyById(run, p.target) : null;
      if (!target) {
        // Star Chart (plans/late-game/12 §8.9): a bolt that lost its mark looks farther for another.
        const chart = run.behaviours['star-chart'] ?? 0;
        const reach = RETARGET_RADIUS * (chart > 0 ? rankValue(BALANCE.relics.starChart, chart) : 1);
        target = nearestEnemy(run, p.x, p.y, reach, p.ignore);
        p.target = target ? target.id : 0;
      }
      if (target) {
        const dx = target.x - p.x;
        const dy = target.y - p.y;
        const d = Math.hypot(dx, dy) || 1;
        p.vx = (dx / d) * p.speed;
        p.vy = (dy / d) * p.speed;
        // Swept: a bolt that would pass through its target this step hits it.
        if (d <= target.radius + HIT_PAD + p.speed * dt) {
          strike(run, p, target);
          shotGrid.stale = true;
          if (!p.alive) continue;
        }
      }
    } else {
      const e = firstAlong(run, p, dt);
      if (e) {
        strike(run, p, e);
        shotGrid.stale = true;
        if (!p.alive) continue;
      }
    }
    p.x += p.vx * dt;
    p.y += p.vy * dt;
  }
}

/** The first body a straight shot's path crosses this step, or null. */
function firstAlong(run: RunState, p: Projectile, dt: number): Enemy | null {
  const sx = p.vx * dt;
  const sy = p.vy * dt;
  const len2 = sx * sx + sy * sy || 1;
  let best: Enemy | null = null;
  let bestT = Infinity;
  // Every straight shot against every body is the hot spot of a late run:
  // on a full field only the bodies in the cells around the path, the
  // geometry first, and `targetable`'s light test (pure) only on a hit.
  const enemies = run.enemies;
  if (enemies.length < SHOT_GRID_MIN) {
    for (const e of enemies) {
      const t = Math.max(0, Math.min(1, ((e.x - p.x) * sx + (e.y - p.y) * sy) / len2));
      const cx = p.x + sx * t - e.x;
      const cy = p.y + sy * t - e.y;
      const r = e.radius + HIT_PAD;
      if (cx * cx + cy * cy > r * r || t >= bestT || e.id === p.ignore || !targetable(run, e)) continue;
      bestT = t;
      best = e;
    }
    return best;
  }
  const g = shotGrid;
  if (g.stale) rebuildShotGrid(enemies);
  // The cells the path's box, widened by the reach, overlaps.
  const reach = g.reach;
  const cx0 = Math.max(0, Math.floor((Math.min(p.x, p.x + sx) - reach - g.x0) / SHOT_CELL));
  const cx1 = Math.min(g.cols - 1, Math.floor((Math.max(p.x, p.x + sx) + reach - g.x0) / SHOT_CELL));
  const cy0 = Math.max(0, Math.floor((Math.min(p.y, p.y + sy) - reach - g.y0) / SHOT_CELL));
  const cy1 = Math.min(g.rows - 1, Math.floor((Math.max(p.y, p.y + sy) + reach - g.y0) / SHOT_CELL));
  let bestI = -1;
  for (let cy = cy0; cy <= cy1; cy++) {
    for (let cx = cx0; cx <= cx1; cx++) {
      const c = cy * g.cols + cx;
      for (let k = g.start[c], end = g.start[c + 1]; k < end; k++) {
        const i = g.order[k];
        const e = enemies[i];
        const t = Math.max(0, Math.min(1, ((e.x - p.x) * sx + (e.y - p.y) * sy) / len2));
        const qx = p.x + sx * t - e.x;
        const qy = p.y + sy * t - e.y;
        const r = e.radius + HIT_PAD;
        // A tie goes to the body first in the list, as a scan of it finds.
        if (qx * qx + qy * qy > r * r || t > bestT || (t === bestT && i > bestI) || e.id === p.ignore || !targetable(run, e)) continue;
        bestT = t;
        bestI = i;
        best = e;
      }
    }
  }
  return best;
}

/**
 * True when a shot is turned away before it lands: a Shieldbearer's shield
 * meets shots flying at its face (§11.1), and a boss's mirror throws back
 * what strikes its glass (the Prism).
 */
function turnedAway(run: RunState, p: Projectile, e: Enemy): boolean {
  if (e.boss) return reflectShot(run, e, p.x, p.y);
  // A Mirrored elite (N3): a shield on every side.
  if (e.aura === 'mirrored') {
    run.events.push({ kind: 'deflect', x: e.x, y: e.y });
    return true;
  }
  const verb = ENEMY_BY_ID[e.type].verb;
  if (verb.kind !== 'shield' || e.court) return false;
  // The shield faces the tower: a shot flying outward, near head-on, meets it.
  const d = Math.hypot(e.x, e.y) || 1;
  const along = (p.vx * e.x + p.vy * e.y) / ((p.speed || 1) * d);
  if (along < Math.cos(verb.arc)) return false;
  run.events.push({ kind: 'deflect', x: e.x, y: e.y });
  return true;
}

function strike(run: RunState, p: Projectile, e: Enemy): void {
  const ex = e.x;
  const ey = e.y;
  if (turnedAway(run, p, e)) {
    p.alive = false;
    return;
  }
  // Point-blank (S5): Scattershot's pellets bite harder inside a third of range.
  const close = WEAPON_BY_ID[p.weapon].pointBlank;
  // Bellows (a secret, plans/late-game/05): read before the hit, which may kill it.
  const bellows = p.weapon === 'scattershot' && run.behaviours.bellows && run.regionId === EMBER_RIFT && e.burnUntil > run.time
    ? { burn: e.burn, left: e.burnUntil - run.time } : null;
  const near = close !== undefined && ex * ex + ey * ey <= (run.stats.range * BALANCE.weapons.pointBlankReach) ** 2;
  damageEnemy(run, e, p.damage * (near ? close : 1), p.crit, WEAPON_BY_ID[p.weapon].pattern);
  // Prism Heart (§11.5): a share of shots refract into a second target.
  const refract = run.behaviours.refract ?? 0;
  if (refract > 0 && !p.seeker && Rng.wrap(run.streams.arms).chance(rankValue(BALANCE.relics.refract, refract))) {
    const t = nearestEnemy(run, ex, ey, RETARGET_RADIUS * 1.5, e.id);
    if (t) {
      const w = run.weapons.find((x) => x.id === p.weapon);
      if (w) {
        launch(run, w, ex, ey, Math.atan2(t.y - ey, t.x - ex), p.speed, {
          damage: p.damage, crit: p.crit, homing: true, target: t.id, ignore: e.id, life: BALANCE.projectiles.homingLife, seeker: true,
        });
      }
    }
  }
  if (bellows) {
    const r2 = BALANCE.secrets.bellows.radius ** 2;
    for (const o of run.enemies) {
      if (o !== e && targetable(run, o) && (o.x - ex) ** 2 + (o.y - ey) ** 2 <= r2) ignite(run, o, bellows.burn, bellows.left);
    }
  }
  // An enraged boss's fury carries it through any shove: it reaches the wall (§4.3).
  if (p.knockback > 0 && e.alive && !(e.boss && run.boss?.enraged)) knockBack(run, e, p.knockback);
  // Dragonbreath (§11.2): the pellets set what they hit alight.
  if (p.weapon === 'scattershot' && e.alive && evolvedWeapon(run, 'scattershot')) {
    const D = BALANCE.evolutions.dragonbreath;
    ignite(run, e, p.damage * D.burn, D.burnSeconds * run.stats.durationMult);
  }
  // Seeker Swarm (§11.2): a critical bolt bursts into seekers that hunt fresh targets.
  if (p.weapon === 'arcane-bolt' && p.crit && !p.seeker) {
    const w = evolvedWeapon(run, 'arcane-bolt');
    if (w) {
      const S = BALANCE.evolutions['seeker-swarm'];
      const struck = [e.id];
      for (let i = 0; i < S.seekers; i++) {
        const t = nearestUnstruck(run, ex, ey, RETARGET_RADIUS * 1.5, struck) ?? nearestEnemy(run, ex, ey, RETARGET_RADIUS * 1.5, e.id);
        if (t) struck.push(t.id);
        const angle = t ? Math.atan2(t.y - ey, t.x - ex) : (i / S.seekers) * Math.PI * 2;
        launch(run, w, ex, ey, angle, p.speed * 0.8, {
          damage: p.damage * S.seekerDamage, homing: true, target: t ? t.id : 0, ignore: e.id,
          // A stray (no fresh target) flies shorter: it may still catch a body that comes along (P3).
          life: t ? BALANCE.projectiles.homingLife : S.strayLife, seeker: true,
        });
      }
    }
  }
  if (p.pierce > 0) {
    p.pierce--;
    p.ignore = e.id;
    p.target = 0;
  } else {
    p.alive = false;
  }
}

/** Set a body burning: the hotter of its burn and this one, for at least `seconds`. */
function ignite(run: RunState, e: Enemy, dps: number, seconds: number): void {
  if (e.burnUntil <= run.time) {
    e.burn = 0;
    e.burnTimer = BALANCE.weapons.burnTick;
    run.events.push({ kind: 'ignite', x: e.x, y: e.y });
  }
  e.burn = Math.max(e.burn, dps);
  e.burnUntil = Math.max(e.burnUntil, run.time + seconds);
}

/**
 * Burns bite on their own clock, and burning ground sets alight what stands
 * in it (§11.2). After the weapons, so a burn lit this step bites later.
 */
export function tickBurns(run: RunState, dt: number): void {
  if (run.fires.length > 0) {
    run.fires = run.fires.filter((f) => f.until > run.time);
    // Every patch lights for the same time and `ignite` keeps the hotter, so
    // a body standing in several burns as in the hottest of them: it looks
    // down the patches hottest first and stops at the first it stands in.
    // Late runs hold hundreds of patches, often arena-wide (an evolved
    // Meteorfall), over a full field; this keeps that one patch a body.
    hottest.length = 0;
    hottest.push(...run.fires);
    // Often already in order (one weapon lays them all): the stable sort would leave it as is.
    let sorted = true;
    for (let i = 1; i < hottest.length && sorted; i++) sorted = hottest[i - 1].dps >= hottest[i].dps;
    if (!sorted) hottest.sort((a, b) => b.dps - a.dps);
    for (const e of run.enemies) {
      if (!targetable(run, e)) continue;
      for (const f of hottest) {
        const r = f.radius + e.radius;
        if ((e.x - f.x) ** 2 + (e.y - f.y) ** 2 > r * r) continue;
        ignite(run, e, f.dps, BALANCE.weapons.burnTick * 2);
        break;
      }
    }
  }
  const tick = BALANCE.weapons.burnTick;
  const n = run.enemies.length;
  for (let i = 0; i < n; i++) {
    const e = run.enemies[i];
    if (!e.alive || e.burnUntil <= run.time) continue;
    e.burnTimer -= dt;
    if (e.burnTimer > 0) continue;
    e.burnTimer += tick;
    damageEnemy(run, e, e.burn * tick, false, 'burn');
  }
}

/**
 * Shove a body away from the tower; heavy bodies move less. An Anchored
 * elite's neighbours hold (plans/late-game/12 §6), and the Leviathan Scale
 * shoves harder and treats heavy bodies as light (§8.9). Under Glide (§4.3)
 * the shove becomes a slide, away from `from` (the tower when absent): a
 * velocity `tickEnemies` decays, worth `carry` × the old shove in all. A Floe
 * never slides, and a Sledge and its load slide as one, sharing the push.
 * Bosses, their court and plates are only ever shoved.
 */
export function knockBack(run: RunState, e: Enemy, push: number, from?: { x: number; y: number }): void {
  if (e.braced) return;
  const R = BALANCE.relics;
  const lev = run.behaviours.leviathan ?? 0;
  const skate = run.behaviours['skate-blade'] ?? 0;
  const lord = e.boss !== null || e.court !== 0 || e.plate !== 0;
  const glide = lord ? null : wakeRule(run, 'glide');
  if (!glide) {
    const d = Math.hypot(e.x, e.y) || 1;
    // Without the Scale, exactly the old shove: `push / mass`, straight out.
    const move = lev > 0 ? (push * (1 + rankValue(R.leviathan, lev))) / (lord ? e.mass : Math.min(e.mass, R.leviathanMass)) : push / e.mass;
    e.x += (e.x / d) * move;
    e.y += (e.y / d) * move;
    e.inContact = false;
    if (skate > 0) e.pushedUntil = run.time + R.skateSeconds;
    return;
  }
  if (ENEMY_BY_ID[e.type].verb.kind === 'slab') return;
  const pair = towPartner(run, e);
  if (pair?.braced) return;
  const dx = e.x - (from?.x ?? 0);
  const dy = e.y - (from?.y ?? 0);
  const d = Math.hypot(dx, dy) || 1;
  let mass = e.mass + (pair ? pair.mass : 0);
  let strength = push;
  if (lev > 0) {
    strength *= 1 + rankValue(R.leviathan, lev);
    mass = Math.min(mass, R.leviathanMass);
  }
  // × friction: under exponential decay the slide covers `v / friction`, so `carry × push / mass` in all.
  const v = (strength / mass) * glide.rule.carry * glide.rule.friction;
  e.slideX += (dx / d) * v;
  e.slideY += (dy / d) * v;
  e.inContact = false;
  if (skate > 0) e.pushedUntil = run.time + R.skateSeconds;
  if (pair) {
    pair.slideX = e.slideX;
    pair.slideY = e.slideY;
    pair.inContact = false;
    if (skate > 0) pair.pushedUntil = e.pushedUntil;
  }
}

/** The sources whose blasts push under Glide (plans/late-game/12 D-22): shells, rune bursts, shatters. */
const BLASTS: ReadonlySet<DamageSource> = new Set<DamageSource>(['lob', 'mine', 'shatter']);

/** How far a blast from `source` (or a Frost Ring pulse) pushes under Glide (D-22): 0 outside Glide, or for anything else. */
function glidePush(run: RunState, source: DamageSource): number {
  if (source !== 'pulse' && !BLASTS.has(source)) return 0;
  if (!wakeRule(run, 'glide')) return 0;
  const G = BALANCE.wake.glide;
  return source === 'pulse' ? G.pulsePush : G.blastPush;
}

/** A blast's push (D-22): what it hit and left standing slides out from (x, y). Never a boss's bodies. */
function blastPush(run: RunState, e: Enemy, push: number, x: number, y: number): void {
  if (push > 0 && e.alive && !e.boss && !e.court && !e.plate) knockBack(run, e, push, { x, y });
}

/**
 * What a body leaves when it falls to a weapon's evolution: Dragonbreath's
 * fire leaps to its neighbours, a frozen body shatters (§11.2), and a
 * drone's kill (or with Sky Hive, a blade's) calls a Hive drone.
 */
function evolvedDeath(run: RunState, e: Enemy, source: DamageSource): void {
  if (e.burnUntil > run.time && evolvedWeapon(run, 'scattershot')) {
    const D = BALANCE.evolutions.dragonbreath;
    const r2 = D.spread * D.spread;
    const left = e.burnUntil - run.time;
    for (const o of run.enemies) {
      if (o !== e && (o.x - e.x) ** 2 + (o.y - e.y) ** 2 <= r2 && targetable(run, o)) ignite(run, o, e.burn, left);
    }
  }
  if (e.frozenUntil > run.time) {
    const w = evolvedWeapon(run, 'frost-ring');
    if (w) {
      e.frozenUntil = 0;
      const A = BALANCE.evolutions['absolute-zero'];
      const r = A.shatterRadius * run.stats.areaMult;
      const hit = armed(run.stats, w).damage * run.stats.damageMult * A.shatter;
      run.events.push({ kind: 'blast', x: e.x, y: e.y, radius: r, weapon: 'frost-ring', style: 'shatter' });
      burstAt(run, e.x, e.y, r, hit, false, 'shatter', e.id);
    }
  }
  // Comet Tail (plans/late-game/12 §8.9): a blade's kill leaves burning ground.
  const tail = run.behaviours['comet-tail'] ?? 0;
  if (tail > 0 && source === 'orbit') {
    const R = BALANCE.relics;
    run.fires.push({ x: e.x, y: e.y, radius: R.cometTailRadius, dps: e.maxHp * rankValue(R.cometTail, tail), until: run.time + R.cometTailSeconds });
  }
  // Sky Hive (N9): a blade's kill calls one too.
  if (source === 'drone' || (source === 'orbit' && fused(run, 'sky-hive'))) callHiveDrone(run, e.x, e.y);
}

/** Relic rank numbers: rank n reads index n − 1. */
function rankValue(table: readonly number[], rank: number): number {
  return table[Math.min(rank, table.length) - 1];
}

/**
 * Everything the tower deals is scaled here, after the weapon's own numbers:
 * Hunter's Tally (kills this run), Stillwater Charm (a body standing still)
 * and a Shield elite's aura (§4.3, §11.5).
 */
function damageTaken(run: RunState, e: Enemy, raw: number, source: DamageSource): number {
  const R = BALANCE.relics;
  const b = run.behaviours;
  // Ward Breaker (§9): a ward or Shield aura protects only part as well.
  const wb = b.wardbreak ? rankValue(R.wardbreak, b.wardbreak) : 0;
  let out = raw * (1 - (1 - e.buffShield) * (1 - wb));
  // Midas Lance (§9): gilded, it takes more.
  if (e.gildedUntil > run.time) out *= 1 + BALANCE.evolutions['midas-lance'].vulnerable;
  // Daybreak (§9): everything in range takes more while it lasts.
  if (run.ult.until > run.time && e.x * e.x + e.y * e.y <= run.stats.range ** 2) {
    const ult = frameById(run.frameId).ultimate;
    if (ult.id === 'daybreak') out *= ult.vulnerable;
  }
  const tally = b.tally ?? 0;
  if (tally > 0) out *= 1 + rankValue(R.tally, tally) * Math.floor(run.kills / 100);
  const still = b['still-target'] ?? 0;
  if (still > 0 && !e.moving) out *= 1 + rankValue(R.stillTarget, still);
  // Brittle (§11.1): the Wastes crack under area.
  const rule = regionRule(run);
  if (rule?.kind === 'areaDamage' && AREA.has(source)) out *= rule.mult;
  // The P7 relics (§11.5): each a condition on the body, or on the clock.
  if (b['frost-brand'] && e.slowUntil > run.time && e.slow > 0) out *= 1 + rankValue(R.frostBrand, b['frost-brand']);
  if (b['close-quarters'] && e.x * e.x + e.y * e.y <= (run.stats.range / 3) ** 2) out *= 1 + rankValue(R.closeQuarters, b['close-quarters']);
  if (b.surge && run.time % R.surgeEvery < R.surgeSeconds) out *= rankValue(R.surge, b.surge);
  if (b.kindling && e.burnUntil > run.time) out *= 1 + rankValue(R.kindling, b.kindling);
  if (b['elite-bane'] && e.elite) out *= 1 + rankValue(R.eliteBane, b['elite-bane']);
  if (b['boss-bane'] && (e.boss || e.court || e.plate)) out *= 1 + rankValue(R.bossBane, b['boss-bane']);
  // The Wake's (plans/late-game/12 §8.9): the Tuning Fork, on the stunned and frozen; the Metronome, on the clock.
  if (b['tuning-fork'] && (e.stunnedUntil > run.time || e.frozenUntil > run.time)) out *= 1 + rankValue(R.tuningFork, b['tuning-fork']);
  if (b.metronome) {
    const steps = Math.min(R.metronomeSteps, Math.floor((run.time - run.tower.hurtAt) / R.metronomeEvery));
    out *= 1 + rankValue(R.metronome, b.metronome) * steps;
  }
  // Giants' Rest's: the Colossus Heart, on the hale; the Tick Bite, on what a crit marked.
  if (b.colossus && e.hp > e.maxHp / 2) out *= 1 + rankValue(R.colossus, b.colossus);
  if (b['tick-bite'] && e.marked) out *= 1 + rankValue(R.tickBite, b['tick-bite']);
  // The Frozen Sea's: the Skate Blade, on what was knocked back lately.
  if (b['skate-blade'] && e.pushedUntil > run.time) out *= 1 + rankValue(R.skateBlade, b['skate-blade']);
  // Lens Shard (a secret relic, plans/late-game/05): beams and chains bite bosses harder.
  if (b['lens-shard'] && (source === 'beam' || source === 'chain') && (e.boss || e.court || e.plate)) {
    out *= 1 + rankValue(BALANCE.secrets.lensShard, b['lens-shard']);
  }
  // Forgeheart's plates (S2): while one stands, the heart takes its guard's share.
  // The Colossus's heart (plans/late-game/12 §7.1): facing the tower, it takes its multiple.
  if (e.boss) out *= plateGuard(run) * weakPointMult(run, e);
  return out * fusionTaken(run, e, source);
}

/**
 * Armour-mitigated damage to one body. Returns what landed. A submerged
 * body takes nothing.
 */
export function damageEnemy(run: RunState, e: Enemy, raw: number, crit: boolean, source: DamageSource = 'homing'): number {
  // A cracked Floe (D-28) is no target, but a slider still breaks on it.
  if (!targetable(run, e) && !(source === 'impact' && e.alive && e.meltAt !== undefined)) return 0;
  const B = BALANCE.behaviours;
  // Might Mastery (plans/mastery-capstones.md): a weapon's hit spends the bank.
  const banked = run.capstones.bank > 0 || run.behaviours['might-capstone'] ? spendBank(run, raw, source) : 0;
  raw += banked;
  // The Hollow King's court: a hit on any of his bodies is a hit on him, full
  // on the crowned one and a share on the rest.
  const court = courtShare(run, e);
  if (e.court) {
    const king = bossBody(run);
    e.hitTick = run.tick;
    return king ? hitBody(run, king, raw * court, crit, source) : 0;
  }
  // Mirror Shard (§11.5): the first hit on a body is a crit.
  if (run.behaviours['first-crit'] && !crit && e.hitTick < 0 && !e.boss) {
    raw *= run.stats.critMult;
    crit = true;
  }
  // A Towering elite (plans/late-game/12 §6): only a crit lands whole.
  if (e.aura === 'towering' && !crit) raw *= BALANCE.elites.towering;
  const amount = hitBody(run, e, raw * court, crit, source);
  // Tick Bite (§8.9): a crit marks its body for every later hit.
  if (crit && run.behaviours['tick-bite'] && e.alive) e.marked = true;
  // Static Charge (§8.9): every crit charges the ultimate a little.
  const charge = run.behaviours.static ?? 0;
  if (crit && charge > 0) chargeUlt(run, rankValue(BALANCE.relics.static, charge), source);
  // Might rank 3: a banked hit that kills runs Executioner on everything near.
  if (banked > 0 && !e.alive && (run.behaviours['might-capstone'] ?? 0) >= 3) executeAround(run, e, source);
  // Field Kit (N6): a crit shoves its body back.
  if (crit && run.behaviours['set-fields'] && e.alive && !e.boss && !e.plate) knockBack(run, e, BALANCE.sets.fieldsPush);
  // Stormcaller (§11.6): a crit leaps to one more body.
  if (crit && run.behaviours.stormcaller && source !== 'leap' && source !== 'overkill') {
    const o = nearestEnemy(run, e.x, e.y, B.stormLeap, e.id);
    if (o) {
      run.events.push({ kind: 'chain', points: [e.x, e.y, o.x, o.y] });
      damageEnemy(run, o, raw * B.stormShare, false, 'leap');
    }
  }
  return amount;
}

/** The crowned body takes full damage, the others their share; 1 for anything outside the court. */
function courtShare(run: RunState, e: Enemy): number {
  const b = run.boss;
  if (!b || b.crown === 0 || (!e.court && !e.boss)) return 1;
  if (e.id === b.crown) return 1;
  const pattern = phasesOf(run, BOSS_BY_ID[b.id])[b.phase].patterns.find((p) => p.kind === 'court');
  return pattern?.kind === 'court' ? pattern.share : 1;
}

/** `chorusOf`'s index, for one run and one step. */
const chorusCache: { run: RunState | null; tick: number; groups: Map<number, Enemy[]> } = { run: null, tick: -1, groups: new Map() };

/**
 * A Chorus's bodies (§11.1), in list order: what a scan of the list for the
 * group finds, the dead included. Indexed once a step, and again when a group
 * is newer than the index: a Chorus spawns whole, so no group gains a body
 * after, and the sweep keeps the list's order. A full field hits its Choruses
 * hundreds of times a step.
 */
function chorusOf(run: RunState, group: number): readonly Enemy[] {
  const c = chorusCache;
  const known = c.run === run && c.tick === run.tick ? c.groups.get(group) : undefined;
  if (known) return known;
  // New arrays, not cleared ones: a caller up the stack may still walk its own.
  c.run = run;
  c.tick = run.tick;
  c.groups = new Map();
  for (const o of run.enemies) {
    if (!o.group) continue;
    const g = c.groups.get(o.group);
    if (g) g.push(o);
    else c.groups.set(o.group, [o]);
  }
  return c.groups.get(group) ?? [];
}

/** Armour, the kill, and what a kill carries over. A Chorus's bodies share the hit (§11.1). */
function hitBody(run: RunState, e: Enemy, raw: number, crit: boolean, source: DamageSource): number {
  const B = BALANCE.behaviours;
  // A Husk's shell (§9) swallows a hit whole, whatever its size.
  if (e.shell > 0) {
    e.shell--;
    e.hitTick = run.tick;
    run.events.push({ kind: 'shell', x: e.x, y: e.y });
    return 0;
  }
  const before = e.hp;
  let amount = mitigate(damageTaken(run, e, raw, source), e.armor);
  // Mire Lore (N6): a Splitter's fragment dies to any area hit.
  if (run.behaviours['set-mire'] && e.gen > 0 && AREA.has(source)) amount = Math.max(amount, e.hp);
  // Executioner (§11.4): a hit on a body already this low finishes it. Not a
  // boss. Annihilator, a second level of it, doubles the line.
  // Two sources at most: the Coin stands in for Executioner, never a third line.
  const execute = Math.min(B.executeMax, run.behaviours.executioner ?? 0);
  if (execute > 0 && !e.boss && e.hp - amount > 0 && e.hp <= e.maxHp * B.executeBelow * execute) amount = e.hp;
  // Shatterfall (a secret, plans/late-game/05): a shell landing on a frozen body shatters what it leaves.
  if (source === 'lob' && run.behaviours.shatterfall && !e.boss && !e.plate && e.frozenUntil > run.time
    && e.hp - amount > 0 && e.hp - amount <= e.maxHp * BALANCE.secrets.shatterfall.share) amount = e.hp;
  e.hp -= amount;
  e.hitTick = run.tick;
  fusionHit(run, e, source, amount);
  // T1: what the hit took off, not what it would have: overkill isn't landed.
  const by = damageBy(source);
  run.damageBy[by] = (run.damageBy[by] ?? 0) + Math.min(amount, Math.max(0, before));
  run.events.push({ kind: 'hit', x: e.x, y: e.y, amount, crit, by });
  if (e.group) {
    for (const o of chorusOf(run, e.group)) {
      if (o === e || !o.alive) continue;
      o.hp = e.hp;
      o.hitTick = run.tick;
      if (o.hp <= 0) kill(run, o, source);
    }
  }
  if (e.hp <= 0) {
    kill(run, e, source);
    // Overkill (§11.4): what the kill didn't need lands on the nearest body.
    // An overkill carry never carries again, unless Might Mastery chains it (rank 2).
    const excess = amount - before;
    if (excess > 0) {
      const rank = run.behaviours['might-capstone'] ?? 0;
      const carry = source === 'overkill';
      let landed = false;
      if (run.behaviours.overkill && (!carry || (rank >= 2 && leapDepth < BALANCE.capstones.chainLeaps))) {
        const next = nearestEnemy(run, e.x, e.y, B.overkillRange, e.id);
        if (next) {
          const depth = leapDepth;
          leapDepth = carry ? depth + 1 : 1;
          damageEnemy(run, next, excess, false, 'overkill');
          leapDepth = depth;
          landed = true;
        }
      }
      // Might rank 1: what lands nowhere is banked for the next weapon hit.
      if (!landed && rank >= 1) bankOverkill(run, excess);
    }
  }
  return amount;
}

/** Leaps the overkill landing now has made (Might Mastery's chain, rank 2): 1 on the first. */
let leapDepth = 0;

/**
 * Might Mastery's bank (plans/mastery-capstones.md): at most `bankCap` times
 * the tower's last weapon hit, twice that at rank 3 without Executioner.
 */
function bankCap(run: RunState): number {
  const C = BALANCE.capstones;
  const rank = run.behaviours['might-capstone'] ?? 0;
  const loose = rank >= 3 && !run.behaviours.executioner ? C.bankCapNoExecute : 1;
  return run.capstones.lastHit * C.bankCap * loose;
}

function bankOverkill(run: RunState, excess: number): void {
  const c = run.capstones;
  c.bank = Math.min(bankCap(run), c.bank + excess);
}

/** A weapon's hit notes its size (the bank's cap) and takes the whole bank with it. Returns what it took. */
function spendBank(run: RunState, raw: number, source: DamageSource): number {
  if (!PATTERN_WEAPON.has(source)) return 0;
  const c = run.capstones;
  c.lastHit = raw;
  const out = c.bank;
  c.bank = 0;
  return out;
}

/**
 * Might rank 3: a banked kill runs the Executioner check on every body within
 * Overkill's reach of it. Not a boss, its parts, a Chorus or a shelled Husk.
 */
function executeAround(run: RunState, at: Enemy, source: DamageSource): void {
  const B = BALANCE.behaviours;
  const execute = Math.min(B.executeMax, run.behaviours.executioner ?? 0);
  if (execute === 0) return;
  const r2 = B.overkillRange * B.overkillRange;
  const by = damageBy(source);
  const n = run.enemies.length;
  for (let i = 0; i < n; i++) {
    const o = run.enemies[i];
    if (o === at || !o.alive || o.boss || o.court || o.plate || o.group || o.shell > 0 || !targetable(run, o)) continue;
    const dx = o.x - at.x;
    const dy = o.y - at.y;
    if (dx * dx + dy * dy > r2 || o.hp > o.maxHp * B.executeBelow * execute) continue;
    const left = Math.max(0, o.hp);
    o.hp = 0;
    o.hitTick = run.tick;
    run.damageBy[by] = (run.damageBy[by] ?? 0) + left;
    run.events.push({ kind: 'hit', x: o.x, y: o.y, amount: left, crit: false, by });
    kill(run, o, source);
  }
}

/**
 * Charge the ultimate by `gain` (a share of full): a kill's, or Static
 * Charge's on a crit (plans/late-game/12 §8.9). Full, it holds, unless the
 * Engineering capstone banks past full.
 */
function chargeUlt(run: RunState, gain: number, source: DamageSource): void {
  const u = run.ult;
  const engineering = run.behaviours['engineering-capstone'] ?? 0;
  if (u.charge >= 1 && engineering === 0) return;
  if (engineering === 0) {
    u.charge = Math.min(1, u.charge + gain);
    if (u.charge >= 1) run.events.push({ kind: 'ultReady' });
    return;
  }
  // Engineering Mastery (plans/mastery-capstones.md): rank 2 refunds a
  // share of a kill made while the ultimate goes off; mid-cast, the charge
  // still stands full, so it waits for the cast to end.
  const refund = engineering >= 2 && ultGoing(run, source) ? gain * BALANCE.capstones.refund : 0;
  if (run.capstones.casting) {
    run.capstones.refund += refund;
    addUltCharge(run, gain);
  } else {
    addUltCharge(run, gain + refund);
  }
}

export function kill(run: RunState, e: Enemy, source: DamageSource = 'homing'): void {
  if (!e.alive) return;
  e.alive = false;
  run.kills++;
  // Read before its death's own effects: a shatter thaws it (plans/late-game/05).
  const frozen = e.frozenUntil > run.time;
  if (run.secrets) tallyKill(run, e, damageBy(source));
  if (run.current && e.wave === run.current.n) run.current.alive--;
  run.events.push({ kind: 'kill', x: e.x, y: e.y, enemy: e.type, radius: e.radius });
  const lantern = run.behaviours['storm-xp'] ?? 0;
  const xpMult = lantern > 0 && STORM.has(source) ? rankValue(BALANCE.relics.stormXp, lantern) : 1;
  gainXp(run, e.xp * xpMult);
  // Midas Lance (§9): slain gilded, it pays more.
  const gilt = e.gildedUntil > run.time ? BALANCE.evolutions['midas-lance'].shards : 1;
  // Herd Bell (plans/late-game/12 §8.9): a large body pays more.
  const herd = run.behaviours['herd-bell'] && e.radius >= BALANCE.relics.herdBellRadius ? 1 + rankValue(BALANCE.relics.herdBell, run.behaviours['herd-bell']) : 1;
  const shards = e.shards * run.stats.shardMult * gilt * herd;
  run.shards += shards;
  if (e.boss) run.shardsFrom.boss += shards;
  else if (e.elite) run.shardsFrom.elites += shards;
  else run.shardsFrom.kills += shards;
  // A rift's bounty (plans/late-game/02): the extra is the rift's.
  if (run.riftHolds.length > 0) {
    const extra = shards * (riftShardMult(run, e) - 1);
    run.shards += extra;
    run.shardsFrom.rifts += extra;
  }
  // Last Light (§11.5): below half HP, the ultimate fills faster.
  const light = run.behaviours['last-light'] ?? 0;
  const low = light > 0 && run.tower.hp < run.stats.maxHp / 2 ? rankValue(BALANCE.relics.lastLight, light) : 1;
  chargeUlt(run, (e.xp * run.stats.ultChargeMult * low) / run.ult.need, source);
  // Soul Jar (§11.5): every so many kills, the tower mends.
  const jar = run.behaviours['soul-jar'] ?? 0;
  if (jar > 0 && run.kills % BALANCE.relics.soulKills === 0) {
    healTower(run, run.stats.maxHp * rankValue(BALANCE.relics.soulJar, jar));
  }
  // The Gravekeeper (§9): every kill mends the tower a little.
  if (run.behaviours.siphon) {
    healTower(run, run.stats.maxHp * BALANCE.behaviours.siphon);
  }
  evolvedDeath(run, e, source);
  feedMaws(run, e);
  feedHungering(run, e);
  floeShard(run, e);
  // A Sledge and its load part when either falls (plans/late-game/12 §4.3).
  if (e.towing !== 0 || e.towedBy !== 0) untow(run, e);
  if (e.boss) {
    onBossKilled(run, e);
    return;
  }
  if (e.plate) {
    // Already down: `dropPlate` only counts it off and marks where it fell.
    dropPlate(run, e);
    return;
  }
  run.killsBy[e.type] = (run.killsBy[e.type] ?? 0) + 1;
  const verb = ENEMY_BY_ID[e.type].verb;
  if (verb.kind === 'split' && e.gen === 0 && !e.elite) {
    const frail = run.behaviours['frail-splits'] ?? 0;
    const hp = e.maxHp * verb.hp * (frail > 0 ? rankValue(BALANCE.relics.frailSplits, frail) : 1);
    burst(run, e, verb.count, { fragment: { hp, scale: verb.scale, share: verb.reward } });
  }
  if (e.elite) eliteDeath(run, e);
  lastWord(run, e, verb, frozen);
  ruleOnKill(run, e);
}

/**
 * Floe Shard (plans/late-game/12 §8.9): a body slain while slowed chills
 * every body near it, as frost does.
 */
function floeShard(run: RunState, dead: Enemy): void {
  const rank = run.behaviours['floe-shard'] ?? 0;
  if (rank === 0 || dead.slowUntil <= run.time || dead.slow <= 0) return;
  const R = BALANCE.relics;
  const chill = rankValue(R.floeShard, rank);
  const r2 = R.floeShardRadius * R.floeShardRadius;
  for (const o of run.enemies) {
    if (o === dead || !targetable(run, o) || (o.x - dead.x) ** 2 + (o.y - dead.y) ** 2 > r2) continue;
    o.slow = Math.max(o.slowUntil > run.time ? o.slow : 0, chill);
    o.slowUntil = Math.max(o.slowUntil, run.time + R.floeShardSeconds);
  }
}

/** The types that feed on the fallen: every kill looks for them, so the look is one set lookup a body. */
const DEVOURERS: ReadonlySet<string> = new Set(ENEMIES.filter((d) => d.verb.kind === 'devour').map((d) => d.id));

/** Maws near a fallen body feed on it (§9): healed, and grown, a few times over. Maw Tooth starves them. */
function feedMaws(run: RunState, dead: Enemy): void {
  if (run.behaviours.starve) return;
  for (const m of run.enemies) {
    if (!DEVOURERS.has(m.type) || m === dead || !m.alive || m.boss || m.court) continue;
    const verb = ENEMY_BY_ID[m.type].verb;
    if (verb.kind !== 'devour' || m.feeds >= verb.feeds) continue;
    if ((m.x - dead.x) ** 2 + (m.y - dead.y) ** 2 > verb.radius * verb.radius) continue;
    m.feeds++;
    m.maxHp *= 1 + verb.grow;
    m.hp = Math.min(m.maxHp, m.hp + m.maxHp * verb.heal);
    m.radius *= 1 + verb.grow / 3;
    run.events.push({ kind: 'feed', x: m.x, y: m.y });
  }
}

/** Hungering elites (N3) near a fallen body heal on it, as a Maw feeds. Maw Tooth starves them too. */
function feedHungering(run: RunState, dead: Enemy): void {
  if (run.behaviours.starve) return;
  const r2 = AURA_BY_ID.hungering.radius ** 2;
  for (const h of run.enemies) {
    if (h.aura !== 'hungering' || h === dead || !h.alive) continue;
    if ((h.x - dead.x) ** 2 + (h.y - dead.y) ** 2 > r2) continue;
    h.hp = Math.min(h.maxHp, h.hp + h.maxHp * BALANCE.elites.hunger);
    run.events.push({ kind: 'feed', x: h.x, y: h.y });
  }
}

/** What a body's verb does as it dies: a Bomber's blast, a Shardling's shards (§11.1). */
function lastWord(run: RunState, e: Enemy, verb: EnemyVerb, frozen = false): void {
  const shield = run.behaviours['blast-shield'] ?? 0;
  const soften = shield > 0 ? rankValue(BALANCE.relics.blastShield, shield) : 1;
  switch (verb.kind) {
    case 'explode': {
      run.events.push({ kind: 'explode', x: e.x, y: e.y, radius: verb.radius });
      if (Math.hypot(e.x, e.y) - run.stats.radius <= verb.radius) hurtTower(run, e.damage * verb.damage * soften, e.x, e.y, null, 'blasts', hurtFrom(e));
      // Rift Warden (N6): slain short of the wall, it leaves fire for its pack to walk through.
      else if (run.behaviours['set-rift']) {
        const S = BALANCE.sets;
        run.fires.push({ x: e.x, y: e.y, radius: verb.radius, dps: e.maxHp * S.riftBurn, until: run.time + S.riftSeconds });
      }
      return;
    }
    case 'shards': {
      run.events.push({ kind: 'explode', x: e.x, y: e.y, radius: e.radius * 2 });
      // Glassfrost (a secret, plans/late-game/05): in the Wastes, frozen glass breaks the other way.
      if (frozen && run.behaviours.glassfrost && run.regionId === GLASS_WASTES) {
        const G = BALANCE.secrets.glassfrost;
        const struck: number[] = [e.id];
        for (let i = 0; i < verb.count; i++) {
          const t = nearestUnstruck(run, e.x, e.y, G.reach, struck);
          if (!t) break;
          struck.push(t.id);
          run.events.push({ kind: 'chain', points: [e.x, e.y, t.x, t.y] });
          damageEnemy(run, t, e.maxHp * G.share, false, 'shatter');
        }
        return;
      }
      // They fly only so far: slain far from the wall, they fall short (§11.1).
      const speed = BALANCE.foes.shardSpeed;
      const at = Math.atan2(-e.y, -e.x);
      for (let i = 0; i < verb.count; i++) {
        const a = at + (i - (verb.count - 1) / 2) * 0.25;
        run.shots.push({
          x: e.x, y: e.y, px: e.x, py: e.y, vx: Math.cos(a) * speed, vy: Math.sin(a) * speed,
          damage: e.damage * verb.damage * soften, life: verb.reach / speed, from: hurtFrom(e),
        });
      }
      return;
    }
    case 'walker':
    case 'split':
    case 'ranged':
    case 'heal':
    case 'shield':
    case 'burrow':
    case 'blink':
    case 'phase':
    case 'leech':
    case 'summon':
    case 'silence':
    case 'chorus':
    case 'carapace':
    case 'charge':
    case 'ward':
    case 'devour':
    case 'retreat':
    case 'tide':
    // The Wake's (plans/late-game/12 §5): none acts at its death.
    case 'ring':
    case 'sleepwalk':
    case 'offbeat':
    case 'streak':
    case 'lane':
    case 'slab':
    case 'sledge':
    case 'trample':
    case 'ride':
    case 'herd':
    case 'grounded':
    case 'conduct':
    case 'squall':
      return;
    default: {
      const exhaustive: never = verb;
      return exhaustive;
    }
  }
}

/** The region's rule at a kill (§11.1): Cinders leaves fire; Echoes raises a shade. */
function ruleOnKill(run: RunState, e: Enemy): void {
  const rule = regionRule(run);
  if (!rule || e.boss || e.court) return;
  switch (rule.kind) {
    case 'cinders':
      run.fires.push({ x: e.x, y: e.y, radius: rule.radius, dps: e.maxHp * rule.burn, until: run.time + rule.seconds });
      return;
    case 'echoes': {
      if (e.shade || e.gen > 0 || e.group) return;
      // Blight Surge (§9): more of the slain rise.
      const region = runRegion(run);
      const chance = rule.chance * (1 + ruleSurge(pactLoad(run.pacts), region));
      if (!Rng.wrap(run.streams.foes).chance(chance)) return;
      const shade = spawnEnemy(run, region, e.type, e.wave, e.x, e.y, { shade: true, single: true });
      shade.hp = shade.maxHp = e.maxHp * rule.hp;
      // Gravewatch (N6): a shade pays as much as the body it rose from.
      const reward = run.behaviours['set-hollow'] ? 1 : rule.reward;
      shade.xp = e.xp * reward;
      shade.shards = e.shards * reward;
      shade.elite = false;
      run.events.push({ kind: 'rise', x: e.x, y: e.y });
      return;
    }
    case 'stat':
    case 'areaDamage':
    case 'blight':
    // The Wake's rules act where they move bodies or strike (`systems/wake.ts`), never at a kill.
    case 'toll':
    case 'orbit':
    case 'glide':
    case 'giants':
    case 'storm':
      return;
    default: {
      const exhaustive: never = rule;
      return exhaustive;
    }
  }
}

/** Bodies of `e`'s type bursting out of where it fell. */
function burst(run: RunState, e: Enemy, n: number, opts: Parameters<typeof spawnEnemy>[6]): void {
  const region = runRegion(run);
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + e.id;
    const r = e.radius * 0.6;
    const c = spawnEnemy(run, region, e.type, e.wave, e.x + Math.cos(a) * r, e.y + Math.sin(a) * r, opts);
    c.inContact = false;
  }
  run.events.push({ kind: 'split', x: e.x, y: e.y, n });
}

/** An elite fell (§4.3): its aura's last act, then a chance at a relic. */
function eliteDeath(run: RunState, e: Enemy): void {
  run.elitesKilled++;
  // Blightbane (N6): each elite slain mends the tower.
  if (run.behaviours['set-blight']) healTower(run, run.stats.maxHp * BALANCE.sets.blightHeal);
  run.events.push({ kind: 'eliteKill', x: e.x, y: e.y });
  const E = BALANCE.elites;
  if (e.aura === 'split') burst(run, e, E.split, {});
  // Molten (N3): slain near the wall, it leaves a burning pool there.
  if (e.aura === 'molten') {
    const M = E.molten;
    const d = Math.hypot(e.x, e.y) || 1;
    if (d - run.stats.radius <= run.stats.range * M.reach) {
      const at = run.stats.radius + M.radius * 0.5;
      const x = (e.x / d) * at;
      const y = (e.y / d) * at;
      run.pools.push({ x, y, radius: M.radius, dps: e.damage * M.dps, until: run.time + M.seconds, timer: 0.5, from: hurtFrom(e) });
      run.events.push({ kind: 'pool', x, y, radius: M.radius });
    }
  }
  // A Fog-caller (N3): the mist lifts with it.
  if (e.aura === 'fog') refreshStats(run);
  if (e.aura === 'vengeful') {
    const radius = AURA_BY_ID.vengeful.radius;
    for (const o of run.enemies) {
      if (o.alive && (o.x - e.x) ** 2 + (o.y - e.y) ** 2 <= radius * radius) o.fury = Math.max(o.fury, E.vengeful);
    }
    run.events.push({ kind: 'fury', x: e.x, y: e.y, radius });
  }
  // Relics drop only once there is somewhere to wear them (a relic slot, §5.3).
  // The Abyss's elites drop its lit sets instead (§9).
  const pool = run.regionId === ABYSS_INDEX ? run.abyssRelics : run.relicDrops ? eliteRelics(run.regionId) : [];
  const loot = Rng.wrap(run.streams.loot);
  // Treasure Hunter (§11.4): relics drop more often.
  const luck = run.behaviours['relic-luck'] ? BALANCE.behaviours.relicLuck : 1;
  // A Champion (N4) always drops one; at rank III it melts to shards as it banks.
  if (pool.length > 0 && (e.champion || loot.chance(BALANCE.relics.eliteDrop * luck))) {
    const relic = loot.pick(pool);
    run.relics.push(relic);
    run.events.push({ kind: 'relicDrop', relic, x: e.x, y: e.y });
  }
  // A cursed relic's reliquary (plans/late-game/03 §3.1): its own roll, its own stream.
  // A Keeper (plans/late-game/08) rolls at its own, higher chance.
  eliteReliquary(run, e, e.keeper);
}

export function sweepProjectiles(run: RunState): void {
  let w = 0;
  const list = run.projectiles;
  for (let i = 0; i < list.length; i++) {
    if (list[i].alive) list[w++] = list[i];
  }
  list.length = w;
}
