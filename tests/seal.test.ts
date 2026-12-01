import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { seal, unseal } from '../src/meta/save/seal';

/** Sealed by the seal as it stood at d61c097 (plans/bugs-and-perf-2026-12.md P1a): the format is fixed. */
const SMALL = JSON.stringify({ a: 1, name: 'Blue Hour · é', list: [1, 2, 3] }); // 47 bytes: a 3-byte tail
const SMALL_SEALED = 'TWR1.6NXOdFwOWNbTK4Io84y8gOReQ4zNLdkjXYkiUy0WayYjDOPsylWLWdtMKkqRgQvFx25N2Pf8cQ==';
const BIG = JSON.stringify(Array.from({ length: 20000 }, (_, i) => ({ i, x: i * 1.5, s: 'k' + (i % 97) })));
const BIG_LENGTH = 852569;
const BIG_SHA256 = 'c8c2d98022a60941a618c587c353d9adeb95699fe77faaaecf8937d7bac4fdaf';

describe("the seal's format (P1a)", () => {
  it('seals a short text, its tail bytes too, exactly as before', () => {
    expect(seal(SMALL)).toBe(SMALL_SEALED);
    expect(unseal(SMALL_SEALED)).toBe(SMALL);
  });

  it('seals a long text exactly as before', () => {
    const sealed = seal(BIG);
    expect(sealed.length).toBe(BIG_LENGTH);
    expect(createHash('sha256').update(sealed).digest('hex')).toBe(BIG_SHA256);
    expect(unseal(sealed)).toBe(BIG);
  });

  it('round-trips every length mod 4, and multi-byte text', () => {
    for (let n = 0; n < 64; n++) {
      const s = JSON.stringify({ n, pad: 'x'.repeat(n), u: 'é·'.repeat(n % 7) });
      expect(unseal(seal(s))).toBe(s);
    }
  });
});
