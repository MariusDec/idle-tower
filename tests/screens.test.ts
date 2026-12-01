import { describe, expect, it } from 'vitest';
import { assertTransition, canTransition, runCardReady, runCardStale, storyReady, type Screen } from '../src/app/screens';

describe('screen state machine', () => {
  it('allows the loop boot → hub → run → results → run → results → hub', () => {
    const path: Screen[] = ['boot', 'hub', 'run', 'results', 'run', 'results', 'hub'];
    for (let i = 1; i < path.length; i++) expect(() => assertTransition(path[i - 1], path[i])).not.toThrow();
  });

  it('refuses leaving a run except through results', () => {
    expect(canTransition('run', 'hub')).toBe(false);
    expect(canTransition('run', 'boot')).toBe(false);
  });

  it('never returns to boot', () => {
    for (const s of ['hub', 'run', 'results'] as Screen[]) expect(canTransition(s, 'boot')).toBe(false);
  });
});

describe('story cards wait for a free hub (playtest B3)', () => {
  const story = { at: 1000 };
  it('waits for its delay', () => {
    expect(storyReady(999, story, 'hub', false, false)).toBe(false);
    expect(storyReady(1000, story, 'hub', false, false)).toBe(true);
  });
  it('never lands on another card, on Settings or off the hub', () => {
    expect(storyReady(2000, story, 'hub', true, false)).toBe(false);
    expect(storyReady(2000, story, 'hub', false, true)).toBe(false);
    expect(storyReady(2000, story, 'run', false, false)).toBe(false);
    expect(storyReady(2000, story, 'results', false, false)).toBe(false);
  });
  it('is never ready without a story', () => {
    expect(storyReady(2000, null, 'hub', false, false)).toBe(false);
  });
});

describe('mid-run explainers wait for a free arena (playtest B4)', () => {
  const free = { draft: null, rift: null, outcome: null };
  it('shows on a free arena', () => {
    expect(runCardReady(free, false, false, false)).toBe(true);
    expect(runCardReady({ ...free, rift: { phase: 'shown' } }, false, false, false)).toBe(true);
  });
  it('waits while a draft is open, then shows once it closes', () => {
    expect(runCardReady({ ...free, draft: {} }, false, false, false)).toBe(false);
    expect(runCardReady(free, false, false, false)).toBe(true);
  });
  it('waits while a rift is being chosen', () => {
    expect(runCardReady({ ...free, rift: { phase: 'choosing' } }, false, false, false)).toBe(false);
  });
  it('waits for pause, another card, Settings, and never shows after the run', () => {
    expect(runCardReady(free, true, false, false)).toBe(false);
    expect(runCardReady(free, false, true, false)).toBe(false);
    expect(runCardReady(free, false, false, true)).toBe(false);
    expect(runCardReady({ ...free, outcome: { kind: 'fell' } }, false, false, false)).toBe(false);
  });
});

describe('a rift card never outlives its rift (playtest B4)', () => {
  it('drops the rift card once the rift is gone, never while it shows', () => {
    expect(runCardStale('tear', { rift: { phase: 'shown' } })).toBe(false);
    expect(runCardStale('tear', { rift: null })).toBe(true);
    expect(runCardStale('tear', { rift: { phase: 'pending' } })).toBe(true);
  });
  it('keeps every other card', () => {
    expect(runCardStale('aura', { rift: null })).toBe(false);
    expect(runCardStale('champion', { rift: null })).toBe(false);
  });
});
