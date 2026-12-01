import { describe, expect, it } from 'vitest';
import { hpShown } from '../src/core/format';

describe('hpShown (playtest B1)', () => {
  it('never reads above the rounded max through float noise', () => {
    expect(hpShown(220.00000000000003, 220.00000000000003)).toBe(220);
  });
  it('rounds a sliver up, so a living tower never reads 0', () => {
    expect(hpShown(0.2, 100)).toBe(1);
    expect(hpShown(99.01, 100)).toBe(100);
  });
  it('reads 0 at or below zero', () => {
    expect(hpShown(0, 100)).toBe(0);
    expect(hpShown(-5, 100)).toBe(0);
  });
});
