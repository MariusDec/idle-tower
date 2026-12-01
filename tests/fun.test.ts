import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { BALANCE } from '../src/content/balance';
import { calm, lastLightDue } from '../src/app/screens';
import { affordableForgeLevels, buyNode, nextGoal, OVERDRIVE } from '../src/meta/forge';
import { newProfile, PROFILE_VERSION } from '../src/meta/profile';
import { buildRunConfig } from '../src/meta/runConfig';
import { migrate } from '../src/meta/save/migrate';
import { MIGRATIONS } from '../src/meta/save/migrate';
import { createRun } from '../src/sim/run';
import { carried } from '../src/sim/systems/waves';
import type { RunState } from '../src/sim/state';
import { critShown } from '../src/render/effects';
import { overrunCount } from '../src/ui/hud';
import { RESULTS_GUARD_MS } from '../src/ui/results';
import { hubTagline } from '../src/ui/hub/hub';
import { body } from './helpers/body';

const CSS = readFileSync(new URL('../src/styles/main.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

function aRun(): RunState {
  const run = createRun(buildRunConfig(newProfile(4)), 9);
  run.wave = 6;
  return run;
}

describe('falling behind (playtest-fun G1a)', () => {
  it('counts the living from earlier waves, never the boss or its court', () => {
    const run = aRun();
    body(run, { wave: 5 });
    body(run, { wave: 4 });
    body(run, { wave: 6 });
    body(run, { wave: 5, alive: false });
    body(run, { wave: 5, boss: 'gatekeeper' });
    body(run, { wave: 5, court: 1 });
    expect(carried(run)).toBe(2);
  });

  it('warns from BALANCE.ui.overrun bodies behind, and says nothing while a boss stands', () => {
    const run = aRun();
    for (let i = 0; i < BALANCE.ui.overrun - 1; i++) body(run, { wave: 5 });
    expect(overrunCount(run)).toBeNull();
    body(run, { wave: 5 });
    expect(overrunCount(run)).toBe(BALANCE.ui.overrun);
    run.boss = { killedIn: null } as RunState['boss'];
    expect(overrunCount(run)).toBeNull();
  });

  it('the warning is the warning colour, and the low-HP pulse rests under reduced motion', () => {
    expect(CSS).toMatch(/\.hud-overrun\s*\{[^}]*color:\s*var\(--warning\)/);
    expect(CSS).toMatch(/:root\[data-motion='reduce'\] \.hud-hp\.is-low \.hud-hp-fill\s*\{\s*animation:\s*none/);
  });
});

describe('the light fails (playtest-fun G1b)', () => {
  it('fires once, under the share, never at 0 or exactly at it', () => {
    expect(lastLightDue(24, 100, false, 0.25)).toBe(true);
    expect(lastLightDue(25, 100, false, 0.25)).toBe(false);
    expect(lastLightDue(24, 100, true, 0.25)).toBe(false);
    expect(lastLightDue(0, 100, false, 0.25)).toBe(false);
    expect(lastLightDue(10, 0, false, 0.25)).toBe(false);
  });
});

describe('quiet waves (playtest-fun G2a)', () => {
  it('is calm on an empty field and with far bodies of this wave', () => {
    const run = aRun();
    expect(calm(run)).toBe(true);
    body(run, { wave: 6, x: run.stats.range, y: 0 });
    expect(calm(run)).toBe(true);
  });

  it('is not calm with a boss standing, at 94% HP, a carried body, or a body inside half range', () => {
    const boss = aRun();
    boss.boss = { killedIn: null } as RunState['boss'];
    expect(calm(boss)).toBe(false);
    const hurt = aRun();
    hurt.tower.hp = hurt.stats.maxHp * 0.94;
    expect(calm(hurt)).toBe(false);
    const behind = aRun();
    body(behind, { wave: 5, x: behind.stats.range * 2 });
    expect(calm(behind)).toBe(false);
    const near = aRun();
    body(near, { wave: 6, x: near.stats.range * 0.4, y: 0 });
    expect(calm(near)).toBe(false);
  });

  it('a v28 profile migrates with quiet waves hurried and every crit drawn, keeping its settings', () => {
    expect(PROFILE_VERSION).toBe(29);
    const out = migrate({ version: 28, createdAt: 1, settings: { speed: 2, shake: false } }, MIGRATIONS, 29);
    expect(out.version).toBe(29);
    expect(out.settings).toMatchObject({ speed: 2, shake: false, hurry: true, damageNumbers: 'on' });
    const kept = migrate({ version: 28, createdAt: 1, settings: { hurry: false } }, MIGRATIONS, 29);
    expect((kept.settings as { hurry: boolean }).hurry).toBe(false);
    expect(newProfile(1).settings.hurry).toBe(true);
  });
});

describe('Overdrive in reach (playtest-fun G8 (a))', () => {
  it('the Next line points at the affordable step towards ×2, then at ×2, then as before', () => {
    const p = newProfile(5);
    p.shards = 10;
    // Nothing on the way is buyable yet: the web's own rule.
    expect(nextGoal(p)?.node.id).toBe('fortune-shards');
    expect(buyNode(p, 'fortune-shards')).toBe(true);
    p.shards = 50;
    expect(nextGoal(p)?.node.id).toBe('fortune-xp');
    expect(buyNode(p, 'fortune-xp')).toBe(true);
    expect(nextGoal(p)?.node.id).toBe(OVERDRIVE);
    expect(nextGoal(p)?.progress).toBe(1);
    p.shards = 5;
    // Short of it: the cheapest node's line, as before.
    expect(nextGoal(p)?.node.id).not.toBe(OVERDRIVE);
    p.shards = 50;
    expect(buyNode(p, OVERDRIVE)).toBe(true);
    expect(nextGoal(p)?.node.id).not.toBe(OVERDRIVE);
  });
});

describe('paper cuts (playtest-fun G9)', () => {
  it('the results take no input for a moment, well under a second', () => {
    expect(RESULTS_GUARD_MS).toBeGreaterThan(0);
    expect(RESULTS_GUARD_MS).toBeLessThan(1000);
  });

  it('the hub’s tagline turns to the Wake once the Blight falls', () => {
    const p = newProfile(6);
    expect(hubTagline(p)).toMatch(/closing in/);
    p.bosses.blight = { kills: 1, fastest: 300 };
    expect(hubTagline(p)).toMatch(/Wake/);
  });

  it('a long press counts the levels the wallet buys, up to the cap, and buys nothing', () => {
    const p = newProfile(7);
    p.shards = 1e9;
    expect(buyNode(p, 'fortune-shards')).toBe(true);
    const before = p.shards;
    expect(affordableForgeLevels(p, 'fortune-shards', 10)).toBe(4); // maxLevel 5, one owned
    expect(affordableForgeLevels(p, 'fortune-shards', 2)).toBe(2);
    expect(p.shards).toBe(before);
    expect(p.forge['fortune-shards']).toBe(1);
    p.shards = 0;
    expect(affordableForgeLevels(p, 'fortune-shards', 10)).toBe(0);
  });

  it('damage numbers: all, big hits over the share of a body, or none', () => {
    expect(critShown('on', 1, 1000)).toBe(true);
    expect(critShown('off', 1e9, 1000)).toBe(false);
    expect(critShown('big', 1000 * BALANCE.ui.bigHit + 1, 1000)).toBe(true);
    expect(critShown('big', 1000 * BALANCE.ui.bigHit, 1000)).toBe(false);
  });
});
