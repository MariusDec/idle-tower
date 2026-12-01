import { describe, expect, it } from 'vitest';
import { newProfile } from '../src/meta/profile';
import { hubGoal } from '../src/meta/goals';
import { nextGoal } from '../src/meta/forge';

describe('the Next goal opens its node (playtest U2)', () => {
  it('a Forge node that is ready links to the Forge, naming the node', () => {
    const p = newProfile(0);
    p.records.runs = 1;
    p.shards = 1e6;
    const node = nextGoal(p)!;
    expect(node.progress).toBeGreaterThanOrEqual(1);
    const goal = hubGoal(p)!;
    expect(goal.text).toMatch(/is ready/);
    expect(goal.open).toBe('forge');
    expect(goal.node).toBe(node.node.id);
  });

  it('a boss goal names no node and opens nothing', () => {
    const p = newProfile(0);
    p.records.runs = 1;
    const goal = hubGoal(p)!;
    expect(goal.text).toMatch(/Gatekeeper/);
    expect(goal.open).toBeUndefined();
    expect(goal.node).toBeUndefined();
  });
});
