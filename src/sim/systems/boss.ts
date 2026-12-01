import { Rng } from '../../core/rng';
import { BALANCE } from '../../content/balance';
import { BOSS_BY_ID } from '../../content/bosses';
import { ENEMY_BY_ID } from '../../content/enemies';
import { shimGuardianFloor } from '../../content/abyss';
import { STRATUM_BY_ID } from '../../content/strata';
import { shortEnds, spawnPoint } from '../../content/arena';
import type { BossDef, BossPattern, BossPhase, RegionDef } from '../../content/types';
import type { BossState, Enemy, RunState } from '../state';
import { bossPhases, pactLoad } from '../pacts';
import { clearFloor, foeHp, mayInvert, melt, runRegion, spawnEnemy, swallow, waveDamage, waveHp, waveShardMult } from './waves';
import { gateAngle, ruleLoad } from '../strata';
import { hurtTower } from './tower';
import { guardianReliquary } from './reliquaries';
import { formFor, secretsOnBossKill, sightForm } from './secrets';
import { SECRET_BY_ID } from '../../content/secrets';

/**
 * Bosses (§4.3): wave 20. A boss walks in from a flank to its standoff and
 * works from there, one readable pattern per phase; phases turn at HP
 * thresholds. A boss that outlasts its `enrageAfter` (`BALANCE.boss.enrageAfter` by default) enrages and
 * walks to the wall, so a fight the tower can't win ends rather than stalls.
 */

/** The live boss body, or null. */
export function bossBody(run: RunState): Enemy | null {
  const b = run.boss;
  if (!b || b.killedIn !== null) return null;
  for (const e of run.enemies) if (e.id === b.enemy) return e.alive ? e : null;
  return null;
}

/** A timer that never comes round again. */
const ONCE = 1e9;

/** The boss's phases as this run fights them: Tyranny adds more (§9). */
export function phasesOf(run: RunState, def: BossDef): readonly BossPhase[] {
  return bossPhases(formOf(run, def), pactLoad(run.pacts).tyranny);
}

/** The boss as this run meets it: its other form's phases (plans/late-game/05), or its own. */
function formOf(run: RunState, def: BossDef): BossDef {
  const id = run.boss && run.boss.id === def.id ? run.boss.form : null;
  const form = id ? SECRET_BY_ID[id].form : undefined;
  return form ? { ...def, phases: form.phases } : def;
}

/** How often a pattern acts: 0 for once, on entering its phase (a mirror, a rule, a peal, a weak point and a tempest are always on). */
function period(p: BossPattern): number {
  switch (p.kind) {
    case 'mirror':
    case 'rule':
    case 'peal':
    case 'weakpoint':
    case 'tempest':
      return 0;
    default:
      return p.every;
  }
}

function phaseTimers(patterns: readonly BossPattern[]): number[] {
  // Summons on entry and the court fire at once; everything else waits half
  // its period, so a phase opens with its new pattern rather than a lull.
  return patterns.map((p) => (period(p) === 0 || p.kind === 'court' ? 0 : period(p) * 0.5));
}

/**
 * A boss's HP share in the Abyss (§9): a stratum's guardian takes its
 * stratum's share (plans/late-game/08); past the strata a floor's boss is
 * lighter than its region's, and a guardian lighter still (S7.5). Boss
 * Rush's are all sized like guardians (N8).
 */
function abyssBossHp(region: RegionDef): number {
  if (region.rush) return BALANCE.abyss.guardianHp;
  if (!region.abyss) return 1;
  const s = region.abyss.stratum ? STRATUM_BY_ID[region.abyss.stratum] : undefined;
  if (s) return s.bossHp;
  return shimGuardianFloor(region.abyss.floor) ? BALANCE.abyss.guardianHp : BALANCE.abyss.bossHp;
}

export function arriveBoss(run: RunState, region: RegionDef): void {
  const def = BOSS_BY_ID[region.boss];
  const rng = Rng.wrap(run.streams.waves);
  // From an end of the light's short axis: a flank on a phone (see `waves.openingArc`).
  const angle = rng.pick(shortEnds(run.arena));
  const p = spawnPoint(angle, run.stats.light, run.arena);
  // The wave it holds: 20, or the floor's tenth in the Abyss, where a
  // guardian is a lighter fight (§9). Vigour and Tyranny swell it.
  const wave = run.wave;
  const load = pactLoad(run.pacts);
  // Its other form (plans/late-game/05): no die, only what the run carries.
  const formId = formFor(run, def.id);
  const form = formId ? SECRET_BY_ID[formId].form ?? null : null;
  const hp = waveHp(region, wave) * def.hp * abyssBossHp(region) * foeHp(run) * load.bossHp * (form?.hp ?? 1);
  const phases = form?.phases ?? def.phases;
  const body: Enemy = {
    id: run.nextEnemyId++,
    type: region.pool[0].enemy,
    boss: def.id,
    elite: false,
    aura: null,
    champion: false,
    gen: 0,
    wave,
    alive: true,
    x: p.x,
    y: p.y,
    px: p.x,
    py: p.y,
    hp,
    maxHp: hp,
    armor: waveHp(region, wave) * def.armor,
    speed: def.speed * load.speed,
    radius: def.radius,
    damage: waveDamage(region, wave) * def.damage,
    attackInterval: BALANCE.boss.attackInterval,
    xp: def.xp,
    shards: region.shardBase * def.shards * waveShardMult(wave, region) * (run.firstKill ? BALANCE.boss.firstKill : 1),
    mass: def.mass,
    stunnedUntil: 0,
    slow: 0,
    slowUntil: 0,
    hiddenUntil: 0,
    actTimer: 0,
    moving: true,
    buffSpeed: 1,
    buffShield: 1,
    fury: 1,
    attackTimer: 0,
    inContact: false,
    hitTick: -1,
    burn: 0,
    burnUntil: 0,
    burnTimer: 0,
    frozenUntil: 0,
    under: false,
    group: 0,
    shade: false,
    court: 0,
    plate: 0,
    slot: 0,
    shell: 0,
    dashUntil: 0,
    gildedUntil: 0,
    feeds: 0,
    auraTimer: 0,
    heading: 1,
    fled: false,
    keeper: false,
    slideX: 0,
    slideY: 0,
    impactAt: 0,
    towing: 0,
    towedBy: 0,
    riding: 0,
    lane: 0,
    buffOrbit: 1,
    braced: false,
    grounded: false,
    marked: false,
    pushedUntil: 0,
  };
  run.enemies.push(body);
  if (run.current) run.current.alive++;
  const state: BossState = {
    id: def.id,
    enemy: body.id,
    phase: 0,
    arrivedAt: run.time,
    timers: phaseTimers(phases[0].patterns),
    windup: 0,
    windupPattern: -1,
    submerged: false,
    enraged: false,
    staggeredUntil: 0,
    facet: 0,
    crown: 0,
    plates: 0,
    minHp: Math.max(0, run.tower.hp) / run.stats.maxHp,
    killedIn: null,
    wave,
    form: formId,
  };
  run.boss = state;
  wearPlates(run, region, body, def, phases[0].plates, true);
  run.events.push({ kind: 'bossArrive', boss: def.id });
  if (formId) sightForm(run, formId);
}

/** How far out a plate hangs off its boss's rim, and how wide its plates fan, radians either side of the line to the tower. */
const PLATE_REACH = 0.6;
const PLATE_FAN = 0.6;

/**
 * Forgeheart's plates (S2): a phase says how many it wears. Extra plates
 * crack away; `hang` (its arrival, or a phase Tyranny replays) hangs new
 * ones up to the count. Each is a body with its own HP and heavy armour.
 */
function wearPlates(run: RunState, region: RegionDef, boss: Enemy, def: BossDef, n: number | undefined, hang: boolean): void {
  const spec = def.plates;
  const b = run.boss;
  if (!spec || n === undefined || !b) return;
  const worn = run.enemies.filter((o) => o.alive && o.plate === boss.id);
  for (const o of worn.slice(n)) dropPlate(run, o);
  if (!hang) return;
  for (let k = worn.length; k < n; k++) {
    const s = spawnEnemy(run, region, boss.type, b.wave, boss.x, boss.y, { single: true });
    Object.assign(s, {
      // Orbiting plates (the Astrolabe's rings, plans/late-game/12 §7.2) spread evenly round it; the rest fan toward the tower.
      plate: boss.id, slot: spec.orbit ? (k / n) * Math.PI * 2 : n === 1 ? 0 : PLATE_FAN * (2 * (k / (n - 1)) - 1),
      hp: boss.maxHp * spec.hp, maxHp: boss.maxHp * spec.hp, armor: waveHp(region, b.wave) * spec.armor,
      radius: spec.radius, speed: 0, mass: def.mass, xp: 0, shards: 0, under: false, shell: 0, hiddenUntil: 0,
    });
    b.plates++;
  }
  placePlates(run, boss);
}

/** Plates ride on their boss, facing the tower; orbiting plates (§7.2) circle it on the run's clock. */
function placePlates(run: RunState, boss: Enemy): void {
  if (!run.boss || run.boss.plates === 0) return;
  const orbit = BOSS_BY_ID[run.boss.id].plates?.orbit;
  const toward = orbit ? run.time * orbit : Math.atan2(-boss.y, -boss.x);
  for (const o of run.enemies) {
    if (!o.alive || o.plate !== boss.id) continue;
    const a = toward + o.slot;
    const d = boss.radius + o.radius * PLATE_REACH;
    o.px = o.x;
    o.py = o.y;
    o.x = boss.x + Math.cos(a) * d;
    o.y = boss.y + Math.sin(a) * d;
  }
}

/** A plate falls: struck off (`kill`, which also calls this) or cracked away. */
export function dropPlate(run: RunState, o: Enemy): void {
  if (o.alive) {
    o.alive = false;
    if (run.current && o.wave === run.current.n) run.current.alive--;
  }
  if (run.boss) run.boss.plates = Math.max(0, run.boss.plates - 1);
  run.events.push({ kind: 'plateBreak', x: o.x, y: o.y, radius: o.radius });
}

/** The share of a hit the boss takes now: its guard while a plate stands, else all of it. */
export function plateGuard(run: RunState): number {
  const b = run.boss;
  if (!b || b.plates === 0) return 1;
  return BOSS_BY_ID[b.id].plates?.guard ?? 1;
}

/** True once the boss has walked in to where it works from. */
function atPost(e: Enemy, def: BossDef): boolean {
  return Math.hypot(e.x, e.y) <= def.standoff + 1;
}

/** The boss's patterns, its phases and its enrage, one step. */
export function tickBoss(run: RunState, region: RegionDef, dt: number): void {
  const b = run.boss;
  const e = bossBody(run);
  if (!b || !e) return;
  const def = BOSS_BY_ID[b.id];
  const phases = phasesOf(run, def);

  // Phases turn at HP thresholds; a big hit may skip one.
  const frac = e.hp / e.maxHp;
  while (b.phase + 1 < phases.length && frac <= phases[b.phase + 1].below) {
    b.phase++;
    const ph = phases[b.phase];
    b.timers = phaseTimers(ph.patterns);
    b.windup = 0;
    if (ph.armor !== undefined) e.armor = waveHp(region, b.wave) * ph.armor;
    // Plates crack away (Forgeheart); a phase Tyranny replays hangs them anew.
    wearPlates(run, region, e, def, ph.plates, b.phase >= formOf(run, def).phases.length);
    // A phase with no court gathers the shades back in.
    if (!ph.patterns.some((p) => p.kind === 'court')) dismissCourt(run);
    run.events.push({ kind: 'bossPhase', boss: b.id, phase: b.phase });
  }
  placePlates(run, e);
  // The mirror, and the Colossus's heart (plans/late-game/12 §7.1), turn all the time, not on a timer.
  for (const p of phases[b.phase].patterns) if (p.kind === 'mirror' || p.kind === 'weakpoint') b.facet += p.spin * dt;

  const B = BALANCE.boss;
  const since = run.time - b.arrivedAt;
  const enrageAfter = def.enrageAfter ?? B.enrageAfter;
  if (!b.enraged && since >= enrageAfter) {
    b.enraged = true;
    run.events.push({ kind: 'enrage' });
  }
  const fury = b.enraged ? Math.pow(B.enrageGrowth, Math.floor((since - enrageAfter) / B.enrageEvery) + 1) : 1;
  e.damage = waveDamage(region, b.wave) * def.damage * fury;

  // Under the water: it rises somewhere else on the same ring.
  if (b.submerged) {
    if (run.time < e.hiddenUntil) return;
    b.submerged = false;
    const rng = Rng.wrap(run.streams.waves);
    const d = Math.hypot(e.x, e.y);
    const a = Math.atan2(e.y, e.x) + rng.pick([-1, 1]) * rng.range(B.emergeArc[0], B.emergeArc[1]);
    e.x = e.px = Math.cos(a) * d;
    e.y = e.py = Math.sin(a) * d;
    run.events.push({ kind: 'emerge', x: e.x, y: e.y });
  }

  if (b.windup > 0) {
    b.windup -= dt;
    if (b.windup <= 0) {
      b.windup = 0;
      const p = phases[b.phase].patterns[b.windupPattern];
      if (p?.kind === 'slam') {
        run.rings.push({ x: e.x, y: e.y, radius: e.radius, speed: p.speed, damage: p.damage * waveDamage(region, b.wave) * fury, hit: false });
        run.events.push({ kind: 'slam', x: e.x, y: e.y });
      }
      // The Thunderhead's bolt (plans/late-game/12 §7.1): lightning on the wall.
      if (p?.kind === 'bolt') {
        hurtTower(run, p.damage * waveDamage(region, b.wave) * fury, 0, 0, null, 'storm', 'boss');
        run.events.push({ kind: 'strike', x: 0, y: 0, tower: true });
      }
    }
    return;
  }
  if (run.time < b.staggeredUntil) return;

  const patterns = phases[b.phase].patterns;
  for (let i = 0; i < patterns.length; i++) {
    b.timers[i] -= dt;
    if (b.timers[i] > 0) continue;
    const p = patterns[i];
    // A once-only pattern parks far in the future (JSON has no Infinity, and the run is snapshotted).
    b.timers[i] = period(p) === 0 ? ONCE : period(p);
    switch (p.kind) {
      case 'slam':
        // Only from its post: a slam on the walk in would be unreadable.
        if (!atPost(e, def)) {
          b.timers[i] = 0.5;
          break;
        }
        b.windup = p.windup;
        b.windupPattern = i;
        run.events.push({ kind: 'windup', x: e.x, y: e.y, seconds: p.windup });
        return;
      case 'summon': {
        const rng = Rng.wrap(run.streams.waves);
        const pack = ENEMY_BY_ID[p.enemy].pack;
        const spread = BALANCE.waves.packSpread;
        // The strata's rules hold on a guardian's call too: through its gates, and turned at the wall.
        const gates = ruleLoad(run).gates;
        for (let k = 0; k < p.packs; k++) {
          const a = gateAngle(gates, rng);
          const size = rng.int(pack[0], pack[1]);
          for (let j = 0; j < size; j++) {
            const at = spawnPoint(a + rng.range(-spread, spread), run.stats.light, run.arena);
            mayInvert(run, spawnEnemy(run, region, p.enemy, b.wave, at.x, at.y));
          }
        }
        break;
      }
      case 'submerge':
        if (!atPost(e, def)) {
          b.timers[i] = 0.5;
          break;
        }
        b.submerged = true;
        e.hiddenUntil = run.time + p.seconds;
        run.events.push({ kind: 'submerge', x: e.x, y: e.y });
        return;
      case 'mirror':
        // Always on: see the turn above and `reflectShot`.
        b.timers[i] = ONCE;
        break;
      case 'pool': {
        const rng = Rng.wrap(run.streams.waves);
        const a = rng.range(0, Math.PI * 2);
        const d = run.stats.radius + p.radius * 0.5;
        const x = Math.cos(a) * d;
        const y = Math.sin(a) * d;
        run.pools.push({ x, y, radius: p.radius, dps: p.dps * waveDamage(region, b.wave) * fury, until: run.time + p.seconds, timer: POOL_TICK, from: 'boss' });
        run.events.push({ kind: 'pool', x, y, radius: p.radius });
        break;
      }
      case 'court':
        holdCourt(run, region, e, p.shades);
        break;
      case 'rule':
        // Always on while its phase lasts: `ruleLoad` reads it.
        b.timers[i] = ONCE;
        break;
      // The Wake's (plans/late-game/12 §7.1).
      case 'peal':
        // Always on: the Toll clock rolls its ring on each toll (Wake step 1, with the Carillon).
        b.timers[i] = ONCE;
        break;
      case 'weakpoint':
        // Always on: see the turn above and `weakPointMult`.
        b.timers[i] = ONCE;
        break;
      case 'tempest':
        // Always on: `tickWake`'s storm clock reads it through `bossTempest`.
        b.timers[i] = ONCE;
        break;
      case 'quicken':
        // The toll comes sooner; §4.1's floor still holds when the next interval is set.
        if (run.wake?.toll) run.wake.toll.pace *= p.factor;
        break;
      case 'reverse':
        if (run.wake?.orbit) {
          run.wake.orbit.spin = run.wake.orbit.spin === 1 ? -1 : 1;
          run.events.push({ kind: 'orbitTurn', spin: run.wake.orbit.spin });
        }
        break;
      case 'feast':
        feast(run, e, p);
        break;
      case 'bolt':
        // As a slam: only from its post, a windup, then the strike (above).
        if (!atPost(e, def)) {
          b.timers[i] = 0.5;
          break;
        }
        b.windup = p.windup;
        b.windupPattern = i;
        run.events.push({ kind: 'windup', x: e.x, y: e.y, seconds: p.windup });
        return;
      case 'floes':
        crackFloes(run, region, e, def, p);
        break;
      default: {
        const exhaustive: never = p;
        return exhaustive;
      }
    }
  }
}

/**
 * The Leviathan cracks Floes loose (plans/late-game/12 §7.1): stationary
 * slabs that pay nothing, to slide bodies into. Loose ones land at random
 * (the `wake` stream) between the wall and the boss's post; a ring sits
 * evenly round the wall, starting at the boss's angle.
 */
function crackFloes(run: RunState, region: RegionDef, boss: Enemy, def: BossDef, p: Extract<BossPattern, { kind: 'floes' }>): void {
  const F = BALANCE.wake.floes;
  const rng = Rng.wrap(run.streams.wake);
  const wall = run.stats.radius;
  const from = Math.atan2(boss.y, boss.x);
  const near = wall + F.near;
  const far = Math.max(near, def.standoff - F.far);
  for (let k = 0; k < p.count && run.enemies.length < BALANCE.maxEnemies; k++) {
    const a = p.ring ? from + (k / p.count) * Math.PI * 2 : rng.range(0, Math.PI * 2);
    const d = p.ring ? wall + F.ring : rng.range(near, far);
    const x = Math.cos(a) * d;
    const y = Math.sin(a) * d;
    const f = spawnEnemy(run, region, 'floe', run.boss!.wave, x, y);
    // Terrain (D-28): nothing aims at it, so it melts.
    Object.assign(f, { speed: 0, xp: 0, shards: 0, meltAt: run.time + F.melt });
    run.events.push({ kind: 'floe', x, y });
  }
}

/**
 * A Nova that lands during a slam's wind-up staggers the boss (the
 * Gatekeeper's phase-1 line): the slam is lost and it pauses.
 */
export function staggerBoss(run: RunState): boolean {
  const b = run.boss;
  const e = bossBody(run);
  if (!b || !e || b.windup <= 0) return false;
  b.windup = 0;
  b.staggeredUntil = run.time + BALANCE.boss.staggerSeconds;
  run.events.push({ kind: 'stagger', x: e.x, y: e.y });
  return true;
}

/** Seconds between a molten pool's bites. */
const POOL_TICK = 0.5;

/** Molten pools burn the tower while they last (Forgeheart). */
export function tickPools(run: RunState, dt: number): void {
  if (run.pools.length === 0) return;
  run.pools = run.pools.filter((p) => p.until > run.time);
  for (const p of run.pools) {
    p.timer -= dt;
    if (p.timer > 0) continue;
    p.timer += POOL_TICK;
    hurtTower(run, p.dps * POOL_TICK, p.x, p.y, null, 'pools', p.from ?? null);
  }
}

/**
 * The Hollow King's court: the first time, he splits into his shades at his
 * own distance round the ring; after, the crown moves on to another body.
 */
function holdCourt(run: RunState, region: RegionDef, king: Enemy, shades: number): void {
  const b = run.boss!;
  const court = run.enemies.filter((o) => o.alive && o.court === king.id);
  const rng = Rng.wrap(run.streams.waves);
  if (court.length === 0) {
    const d = Math.hypot(king.x, king.y);
    const a0 = Math.atan2(king.y, king.x);
    for (let k = 1; k < shades; k++) {
      const a = a0 + (k / shades) * Math.PI * 2;
      const s = spawnEnemy(run, region, king.type, b.wave, Math.cos(a) * d, Math.sin(a) * d, { single: true });
      Object.assign(s, {
        court: king.id, under: false, hp: king.maxHp, maxHp: king.maxHp, armor: king.armor, radius: king.radius * 0.85,
        speed: king.speed, mass: king.mass, xp: 0, shards: 0, hiddenUntil: 0,
      });
      court.push(s);
    }
  }
  const bodies = [king, ...court];
  const others = bodies.filter((o) => o.id !== b.crown);
  const next = rng.pick(others);
  b.crown = next.id;
  run.events.push({ kind: 'crown', x: next.x, y: next.y });
}

/** The shades fade back into the king: no kill, no reward. */
function dismissCourt(run: RunState): void {
  const b = run.boss;
  if (!b) return;
  for (const o of run.enemies) {
    if (!o.alive || o.court !== b.enemy) continue;
    o.alive = false;
    if (run.current && o.wave === run.current.n) run.current.alive--;
  }
  b.crown = 0;
}

/**
 * A shot striking the boss at (x, y) meets one of its mirror's facets (the
 * Prism): it flies back at the tower. True when it was turned away.
 */
export function reflectShot(run: RunState, e: Enemy, x: number, y: number): boolean {
  const b = run.boss;
  if (!b || b.enemy !== e.id) return false;
  const p = phasesOf(run, BOSS_BY_ID[b.id])[b.phase].patterns.find((q) => q.kind === 'mirror');
  if (p?.kind !== 'mirror') return false;
  const at = Math.atan2(y - e.y, x - e.x);
  let hit = false;
  for (let k = 0; k < p.facets; k++) {
    const c = b.facet + (k / p.facets) * Math.PI * 2;
    const off = Math.abs(Math.atan2(Math.sin(at - c), Math.cos(at - c)));
    if (off <= p.arc / 2) hit = true;
  }
  if (!hit) return false;
  const d = Math.hypot(e.x, e.y) || 1;
  const speed = BALANCE.boss.reflectSpeed;
  run.shots.push({
    x: e.x, y: e.y, px: e.x, py: e.y, vx: (-e.x / d) * speed, vy: (-e.y / d) * speed,
    damage: p.damage * waveDamage(runRegion(run), b.wave), life: BALANCE.shots.life, from: 'boss',
  });
  run.events.push({ kind: 'deflect', x, y });
  return true;
}

/** Facet centres of the boss's mirror now, for the painter; empty without one. */
export function mirrorFacets(run: RunState): { angle: number; arc: number }[] {
  const b = run.boss;
  if (!b || b.killedIn !== null) return [];
  const p = phasesOf(run, BOSS_BY_ID[b.id])[b.phase].patterns.find((q) => q.kind === 'mirror');
  if (p?.kind !== 'mirror') return [];
  return Array.from({ length: p.facets }, (_, k) => ({ angle: b.facet + (k / p.facets) * Math.PI * 2, arc: p.arc }));
}

/** The Colossus's heart now (plans/late-game/12 §7.1), for the painter: where it faces, its arc, and whether it faces the tower; null without one. */
export function weakPoint(run: RunState): { angle: number; arc: number; facing: boolean } | null {
  const b = run.boss;
  const e = bossBody(run);
  if (!b || !e || b.killedIn !== null) return null;
  const p = phasesOf(run, BOSS_BY_ID[b.id])[b.phase].patterns.find((q) => q.kind === 'weakpoint');
  if (p?.kind !== 'weakpoint') return null;
  return { angle: b.facet, arc: p.arc, facing: facesTower(b.facet, e, p.arc) };
}

/** True when a heart at `facet` on `e` points within `arc / 2` of the tower. */
function facesTower(facet: number, e: Enemy, arc: number): boolean {
  const toward = Math.atan2(-e.y, -e.x);
  return Math.abs(Math.atan2(Math.sin(toward - facet), Math.cos(toward - facet))) <= arc / 2;
}

/**
 * What a hit on the boss's body is worth against its heart (§7.1): `mult`
 * while the heart faces the tower, else 1. Every hit comes from the tower,
 * so the heart facing it is when every weapon's hit counts.
 */
export function weakPointMult(run: RunState, e: Enemy): number {
  const b = run.boss;
  if (!b || b.enemy !== e.id) return 1;
  const p = phasesOf(run, BOSS_BY_ID[b.id])[b.phase].patterns.find((q) => q.kind === 'weakpoint');
  if (p?.kind !== 'weakpoint') return 1;
  return facesTower(b.facet, e, p.arc) ? p.mult : 1;
}

/** The Colossus feasts (§7.1): it swallows the nearest Titan within reach, and heals by its HP. */
function feast(run: RunState, e: Enemy, p: Extract<BossPattern, { kind: 'feast' }>): void {
  const r2 = p.radius * p.radius;
  let best: Enemy | null = null;
  let bestD = r2;
  for (const o of run.enemies) {
    if (!o.alive || o.boss || o.court || o.plate || ENEMY_BY_ID[o.type].verb.kind !== 'trample') continue;
    const d = (o.x - e.x) ** 2 + (o.y - e.y) ** 2;
    if (d > bestD) continue;
    bestD = d;
    best = o;
  }
  if (!best) return;
  swallow(run, best);
  e.hp = Math.min(e.maxHp, e.hp + p.heal * best.hp);
}

/** Shockwaves roll out; each hits the tower once, as it reaches the wall. */
export function tickRings(run: RunState, dt: number): void {
  const R = run.stats.radius;
  let w = 0;
  for (const r of run.rings) {
    r.radius += r.speed * dt;
    const d = Math.hypot(r.x, r.y);
    if (!r.hit && r.radius >= d - R) {
      r.hit = true;
      hurtTower(run, r.damage, r.x, r.y, null, 'slams', 'boss');
    }
    // Kept a little past the tower so the ring visibly rolls through it.
    if (r.radius < d + R * 3) run.rings[w++] = r;
  }
  run.rings.length = w;
}

/**
 * The boss fell: its time, and the ceremony's cue. Shards come with the
 * kill. In the Abyss its fall clears the floor (§9).
 */
export function onBossKilled(run: RunState, e: Enemy): void {
  const b = run.boss;
  if (!b || b.enemy !== e.id || b.killedIn !== null) return;
  b.killedIn = run.time - b.arrivedAt;
  b.windup = 0;
  dismissCourt(run);
  for (const o of run.enemies) if (o.alive && o.plate === e.id) dropPlate(run, o);
  // The Floes it cracked melt with the Leviathan (D-28): nothing could aim at them.
  for (const o of run.enemies) if (o.alive && o.meltAt !== undefined) melt(run, o);
  run.pools.length = 0;
  run.felled.push(b.id);
  run.events.push({ kind: 'bossKill', boss: b.id, first: run.firstKill, x: e.x, y: e.y });
  // A guardian's reliquary (plans/late-game/03 §3.1): only the Abyss's config holds any.
  guardianReliquary(run, b.id, e.x, e.y);
  // Secrets (plans/late-game/05): a form felled, a brink, a wayward road.
  if (run.secrets) secretsOnBossKill(run, e.x, e.y);
  const abyss = runRegion(run).abyss;
  if (abyss) clearFloor(run, abyss.floor);
}
