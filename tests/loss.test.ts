import { describe, expect, it } from 'vitest';
import { REGIONS, regionByIndex } from '../src/content/regions';
import { BOSS_BY_ID } from '../src/content/bosses';
import { newProfile, type Profile } from '../src/meta/profile';
import { buildRunConfig } from '../src/meta/runConfig';
import { answersTo, bankRun, lossCause, mainCause, type RunSummary } from '../src/meta/results';
import { MemorySaveStore } from '../src/meta/save/stores';
import { loadResume, saveRunSnapshot, snapshotRun } from '../src/meta/save/index';
import { createRun } from '../src/sim/run';
import { bossBody } from '../src/sim/systems/boss';
import { hurtFrom, hurtTower, tickShots } from '../src/sim/systems/tower';
import { initWake, tickWake } from '../src/sim/systems/wake';
import { startWave } from '../src/sim/systems/waves';
import type { RunState } from '../src/sim/state';
import { bossLineText, causeLine, sharePct } from '../src/ui/results';
import { bossTrophyText } from '../src/ui/hub/map';
import { body } from './helpers/body';

/** A fresh profile's run in `region`, with a deep tower so no hit ends it. */
function aRun(region = 1, p: Profile = newProfile(3)): RunState {
  p.region = region;
  const run = createRun(buildRunConfig(p), 5);
  run.tower.hp = run.stats.maxHp = 1e9;
  run.stats.armor = 0;
  return run;
}

describe('who hurt the tower (playtest-fun G3)', () => {
  it('a contact hit is its type, a boss body is the boss, and a sourceless hit counts only when named', () => {
    const run = aRun();
    const bomber = body(run, { type: 'bomber' });
    hurtTower(run, 30, 0, 0, bomber, 'contact');
    expect(run.takenFrom.bomber).toBeCloseTo(run.takenBy.contact!);
    const boss = body(run, { type: 'grunt', boss: 'gatekeeper' });
    hurtTower(run, 20, 0, 0, boss, 'contact');
    expect(run.takenFrom.boss).toBeCloseTo(20);
    expect(run.takenFrom.grunt).toBeUndefined();
    hurtTower(run, 50, 0, 0, null, 'blasts', 'bomber');
    expect(run.takenFrom.bomber).toBeCloseTo(80);
    hurtTower(run, 7, 0, 0, null, 'slams');
    expect(Object.values(run.takenFrom).reduce((a, b) => a + (b ?? 0), 0)).toBeCloseTo(100);
  });

  it('attribution never changes the hit: a named blast lands exactly as an unnamed one', () => {
    const a = aRun();
    const b = aRun();
    a.behaviours.rampart = 1;
    b.behaviours.rampart = 1;
    const dealtA = hurtTower(a, 1e8, 0, 0, null, 'blasts', 'bomber');
    const dealtB = hurtTower(b, 1e8, 0, 0, null, 'blasts');
    expect(dealtA).toBe(dealtB);
    expect(a.tower.hp).toBe(b.tower.hp);
  });

  it('a boss in another body is the boss: the Hollow King’s shades and the plates', () => {
    const run = aRun();
    // Shades and plates are spawned with the region's base type and no `boss` id.
    hurtTower(run, 10, 0, 0, body(run, { type: 'grunt', court: 99 }), 'contact');
    hurtTower(run, 5, 0, 0, body(run, { type: 'grunt', plate: 99 }), 'contact');
    expect(hurtFrom(body(run, { type: 'spitter', court: 99 }))).toBe('boss');
    expect(hurtFrom(body(run, { type: 'spitter' }))).toBe('spitter');
    expect(run.takenFrom.boss).toBeCloseTo(15);
    expect(run.takenFrom.grunt).toBeUndefined();
  });

  it('the storm’s strike on the tower is the Conductor’s, the rod it comes through', () => {
    const region = REGIONS.find((r) => r.rule?.effect.kind === 'storm')!;
    const run = aRun();
    // Stood in the storm's region directly: a fresh profile hasn't earned it.
    run.regionId = region.index;
    run.wake = initWake(region);
    run.wake!.storm!.next = 0;
    body(run, { type: 'conductor' });
    tickWake(run, region, 1 / 60);
    expect(run.takenBy.storm).toBeGreaterThan(0);
    expect(run.takenFrom).toEqual({ conductor: run.takenBy.storm });
  });

  it('a hostile shot carries who loosed it to the wall', () => {
    const run = aRun();
    run.shots.push({ x: 0, y: 0, px: 0, py: 0, vx: 0, vy: 0, damage: 12, life: 1, from: 'spitter' });
    tickShots(run, 1 / 60);
    expect(run.takenFrom.spitter).toBeCloseTo(12);
  });

  it('the tally counts no more than the tower had left, as takenBy does', () => {
    const run = aRun();
    run.tower.hp = 10;
    hurtTower(run, 50, 0, 0, null, 'blasts', 'bomber');
    expect(run.takenFrom.bomber).toBe(10);
    expect(run.takenBy.blasts).toBe(10);
  });

  it('mainCause: the top body at 40% or more; null below, and for nothing', () => {
    expect(mainCause({})).toBeNull();
    expect(mainCause({ bomber: 0 })).toBeNull();
    expect(mainCause({ bomber: 84, grunt: 16 })).toEqual({ from: 'bomber', share: 0.84 });
    expect(mainCause({ bomber: 39, grunt: 31, runner: 30 })).toBeNull();
    expect(mainCause({ bomber: 40, grunt: 30, runner: 30 })?.from).toBe('bomber');
  });

  it('answersTo: owned weapons whose counters name the enemy, in WEAPONS order', () => {
    expect(answersTo('bomber', ['arcane-bolt', 'scattershot'])).toEqual(['scattershot']);
    expect(answersTo('bomber', ['arcane-bolt'])).toEqual([]);
    expect(lossCause({ boss: 90, grunt: 10 }, ['scattershot'])).toEqual({ from: 'boss', share: 0.9, answers: [] });
  });

  it('causeLine reads for an enemy and the boss', () => {
    const base = { boss: null } as Pick<RunSummary, 'cause' | 'boss'>;
    expect(causeLine({ ...base, cause: { from: 'bomber', share: 0.84, answers: ['scattershot'] } }))
      .toBe('The Bomber did most of the harm (84%). Explodes when slain. Kill it far away, never at the wall. Scattershot answers it.');
    expect(causeLine({ ...base, cause: { from: 'bomber', share: 0.84, answers: ['scattershot', 'mortar'] } }))
      .toMatch(/Scattershot and Mortar answer it\.$/);
    expect(causeLine({ ...base, cause: { from: 'bomber', share: 0.5, answers: [] } })).toMatch(/wall\.$/);
    expect(causeLine({ ...base, cause: null })).toBeNull();
    expect(causeLine({ boss: { id: 'forgeheart', killedIn: null, first: false, hpLeft: 0.3, closest: false }, cause: { from: 'boss', share: 0.7, answers: [] } }))
      .toBe('Forgeheart did most of the harm (70%).');
  });

  it('a fallen region run banks its cause; a retreat banks none', () => {
    const p = newProfile(11);
    const run = aRun(1, p);
    hurtTower(run, 100, 0, 0, null, 'blasts', 'bomber');
    run.outcome = { kind: 'fell', wave: run.wave, time: run.time };
    const s = bankRun(p, run);
    expect(s.takenFrom.bomber).toBeCloseTo(100);
    expect(s.cause?.from).toBe('bomber');
    expect(s.cause?.share).toBeCloseTo(1);

    const q = newProfile(12);
    const left = aRun(1, q);
    hurtTower(left, 100, 0, 0, null, 'blasts', 'bomber');
    left.outcome = { kind: 'retreat', wave: left.wave, time: left.time };
    expect(bankRun(q, left).cause).toBeNull();
  });

  it('a snapshot from before the tally resumes with an empty one', async () => {
    const store = new MemorySaveStore();
    const p = newProfile(13);
    const run = createRun(buildRunConfig(p), 2);
    delete (run as Partial<RunState>).takenFrom;
    await saveRunSnapshot(snapshotRun(run, p), store);
    const back = await loadResume(p, store);
    expect(back?.run.takenFrom).toEqual({});
  });
});

describe('how near the boss came (playtest-fun G4)', () => {
  /** A Region 1 run that ends at its boss with `left` of its HP, or with it felled. */
  function bossRun(p: Profile, left: number | 'fell'): RunSummary {
    p.region = 1;
    const run = createRun(buildRunConfig(p), 7);
    startWave(run, regionByIndex(1), 20);
    const e = bossBody(run)!;
    expect(e).not.toBeNull();
    if (left === 'fell') {
      run.boss!.killedIn = 42;
      e.alive = false;
      run.outcome = { kind: 'cleared', wave: 20, time: run.time };
    } else {
      e.hp = e.maxHp * left;
      run.outcome = { kind: 'fell', wave: 20, time: run.time };
    }
    return bankRun(p, run);
  }

  it('records the share left, the closest loss, and leaves the record on a kill', () => {
    const p = newProfile(21);
    const a = bossRun(p, 0.4);
    expect(a.boss?.hpLeft).toBeCloseTo(0.4);
    expect(a.boss?.closest).toBe(false);
    expect(p.bosses.gatekeeper.closest).toBeCloseTo(0.4);

    const b = bossRun(p, 0.2);
    expect(b.boss?.closest).toBe(true);
    expect(p.bosses.gatekeeper.closest).toBeCloseTo(0.2);

    const c = bossRun(p, 0.3);
    expect(c.boss?.closest).toBe(false);
    expect(p.bosses.gatekeeper.closest).toBeCloseTo(0.2);

    const d = bossRun(p, 'fell');
    expect(d.boss?.hpLeft).toBe(0);
    expect(d.boss?.closest).toBe(false);
    expect(p.bosses.gatekeeper.closest).toBeCloseTo(0.2);
  });

  it('the boss line says what was left, never 0%, and when it was the closest yet', () => {
    const name = BOSS_BY_ID.astrolabe.name;
    expect(bossLineText({ id: 'astrolabe', killedIn: null, first: false, hpLeft: 0.18, closest: true })).toBe(`${name} still stands · 18% left · closest yet`);
    expect(bossLineText({ id: 'astrolabe', killedIn: null, first: false, hpLeft: 0.001, closest: false })).toBe(`${name} still stands · 1% left`);
    expect(bossLineText({ id: 'astrolabe', killedIn: null, first: false, hpLeft: 1, closest: false })).toBe(`${name} still stands.`);
    expect(bossLineText({ id: 'astrolabe', killedIn: 61, first: true, hpLeft: 0, closest: false })).toBe(`Region cleared! ${name} fell in 1:01.`);
    expect(sharePct(0.181)).toBe('19%');
  });

  it('the Map card shows the closest record until the boss falls', () => {
    expect(bossTrophyText('The Astrolabe', undefined)).toBe('The Astrolabe · unseen');
    expect(bossTrophyText('The Astrolabe', { kills: 0, fastest: null })).toBe('The Astrolabe · stands');
    expect(bossTrophyText('The Astrolabe', { kills: 0, fastest: null, closest: 0.18 })).toBe('The Astrolabe · closest 18%');
    expect(bossTrophyText('The Astrolabe', { kills: 1, fastest: 61, closest: 0.18 })).toMatch(/fastest/);
  });
});
