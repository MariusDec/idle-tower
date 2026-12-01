# Bugs and performance, December 2026: what stalls, what misreads, what ships

**Status:** 2026-12-01, a draft for the owner. Nothing here is built.
Every *proposed* call is listed in §5 for the owner to overturn.

**Where this comes from:**

- A test pass on `main` at `d61c097` (the working tree only had the
  GitNexus line in `AGENTS.md` / `CLAUDE.md` changed).
  - `npm run typecheck`: clean. `npx vitest run`: **63 files, 1302
    passed**, 84 s.
  - `vite build`, written to a scratch folder so `dist/` stayed as it
    was: one 760 KB chunk (236 KB gzip), 102 KB of CSS, and 2.9 MB of
    `.map` files.
  - The sim, headless (Node 26): `perf.test.ts`'s setup (the `all`
    Forge preset, 300 bodies that never fall) in eleven regions, with a
    CPU profile.
  - The app, in the desktop app's browser pane at 375×812. The pane
    emulates a Pixel 8 (DPR 2, Android user agent), so the canvas used
    Android's tier caps: 563×1218 on `high`. Two profiles: a fresh one,
    and `tools/fixtures/wake-frontiers.json` *thunderhead* seed 1
    (Stormcrown, Region 13). Appendix A says how to repeat it.
  - Machine: Ryzen 7 8845HS, Radeon 780M. **Every timing is desktop.**
    The phone check in `docs/performance.md` is still open. Where a
    phone figure is given, it is this desktop's figure ×4–6, as an
    estimate only.
- The pane was hidden for most of the session, so its rAF ran at 10 fps.
  Frame costs were therefore taken by calling the app's own hooks
  (`step`, `frame`, `Renderer.render`) from the console, with frames
  spaced 16 ms apart where the GPU's backlog would otherwise skew them.
  The 10 fps pane turned up B1 on its own.
- No console errors in about 40 runs across all ten hub views, except
  the one in B2, which a console call triggered.

**How to read this:** §1 is the summary and the order of work. §2 is
performance and §3 is bugs. §4 is low-priority clean-ups. §5 lists the
owner's decisions. Each item has the evidence, the cause with file:line
anchors (checked against `d61c097`), the change, the GitNexus blast
radius, the tests, and when it's done.

**GitNexus risk.** CLAUDE.md asks for `impact` before each edit. The
readings are in each item. Five targets come back **CRITICAL** (`seal`,
`snapshotRun`, `startRun`, `strike`, `enemyById`), mostly because every
save, or every hit, runs through them. That is why P1a and L1 are
specified so their output is provably the same, and why P3 is a
decision rather than a change.

**Already planned elsewhere (not re-planned here):** crit numbers piling
up late are `plans/playtest-fun-2026-12.md` G9f. The phone check, and
the enemy-motion measurement, are `docs/performance.md` and
`plans/enemy-animation.md` §10.

---

## 0. What's healthy (keep it)

- **The sim is cheap.** Against 300 bodies that never fall, a step costs
  0.30–0.38 ms mean (p95 0.45–0.57 ms) in every region (Appendix B.1).
  A natural late run's step costs 0.03 ms. Crowd separation is 47% of
  that worst case, and its grid is already tight.
- **The DOM is cheap.** The HUD costs 0.02 ms a frame and a hub frame
  0.15 ms. Neither the HUD nor the hub ever showed up in a profile.
- **No leaks.** Over 12 back-to-back runs, the DOM held at about 2,500
  nodes, and the heap went back to about 25 MB after a GC. The enemy
  painter's track pool stayed under 15 entries.
- **Audio** throttles each cue kind (`audio/cues.ts`, `GAP_MS`) and
  shares one noise buffer.
- **Saves are durable.** IndexedDB writes are transactional, and the
  file store writes through a `.tmp` file and a rename.
- **The sim's rules hold.** No `Math.random`, `Date.now` or DOM access
  under `src/sim`, `src/content`, `src/core` or `src/meta`.

---

## 1. Summary

### 1.1 Findings

| ID | Finding | Kind | Size |
|---|---|---|---|
| P1 | Every wave start stalls the main thread for **10–28 ms** on desktop (likely 50–150 ms on a phone): the run snapshot is sealed byte by byte, synchronously, in the frame | Perf | S (P1a) + M (P1b) |
| P2 | The projectile painter makes three paths, three style strings and three draw calls per projectile. A late boss fight has 400–590 in flight | Perf | S–M |
| P3 | Seeker Swarm launches 57% of its seekers with no target. Against a lone boss they can never hit, but each flies its full 2 s: drawn, saved in every snapshot, and re-searching every step | Perf, design | Decision |
| B1 | The quality scaler reads a frame rate capped by the browser or OS as overload. It drops `high` → `low` in 6 s at 1 ms of drawing, and can never climb back | Bug | S–M |
| B2 | `startRun` replaces the live run before it checks the screen transition. A second start throws, and silently discards an unbanked run | Bug | S |
| B3 | Release builds ship 2.9 MB of source maps, and dev device builds (`cap run`) inline them into a 4.5 MB main JS | Build | S |
| B4 | Offline pay: setting the clock back, opening the game, then setting it right pays the gap again | Exploit | S (decision) |
| L1 | `enemyById` is a linear scan per homing projectile per step. Its comment says it runs on a "rare" path | Clean-up | S |
| L2 | `docs/performance.md` says "at most 300 live enemies", but four spawn paths skip the cap | Docs | S |

### 1.2 Order of work

1. **P1a** (exact, S), then **B2** (S). Neither changes a run or a save
   format.
2. **B1** (S–M). Unit tests only.
3. **P2** (S–M), after §5 D1. Check the look at the boss fight.
4. **B3** (S). Build scripts and `check:release`.
5. **P1b** (M, optional per §5 D3), once a phone has been measured.
6. **P3** (§5 D2). A sim change, so the pacing gate applies.
7. **B4** (§5 D4), **L1**, **L2**.

Steps 1–5 never change what the sim computes. Per the owner's standing
note, they need typecheck and targeted tests, not pacing runs. L1 does
change sim code, but its result is identical, and the determinism and
resume tests prove it. P3 changes outcomes: run the full suite, then
`npm run pacing -- --hours 6 --seeds 4 --fast` and `npm run arsenal`,
and compare with the readings in `plans/playtest-2026-12.md`'s header.

---

## 2. Performance

### P1. The wave-start stall: the run snapshot

**Evidence.** On the thunderhead profile, the app snapshots the run at
every wave start (`App.ts:1004`). It also snapshots after a card pick,
at most every 2 s (`App.ts:1089`, `PICK_SNAPSHOT_MS` at `App.ts:86`). I
timed `snapshotRun` at each wave of one run:

| Wave | 1 | 2 | 5 | 9 | 14 | 16 | 18 | 20 |
|---|---|---|---|---|---|---|---|---|
| Snapshot | 15 KB | 119 KB | 120 KB | 176 KB | 193 KB | 197 KB | 211 KB | 191 KB |
| Time (desktop) | 1.3 ms | 10.5 ms | 21.5 ms | 16.5 ms | 16.5 ms | 27.9 ms | 19.8 ms | 14.1 ms |

On a 272 KB boss-wave state the split was `JSON.stringify` 1.4 ms and
`seal` **10.5 ms**. Projectiles are 70% of the payload (192 KB for 405
in flight). Inside `seal` (209 KB of JSON):

| Part (`src/meta/save/seal.ts`) | Now | Same bytes, rewritten |
|---|---|---|
| `toBase64` (`:68`): `String.fromCharCode(...32 KiB spread)` | 5.84 ms | 1.05 ms (8 KiB chunks through `apply`) |
| `tag` (`:26`): a closure `feed` called per byte (`:29`) | 3.78 ms | 0.36 ms (the closure inlined) |
| `scramble` (`:48`): byte by byte | 0.82 ms | 0.28 ms (32-bit words, little-endian) |

The whole `seal`, on a real 311 KB run state in the browser, went from
**15.45 ms to 2.61 ms, byte-identical**. In Node (272 KB) it went from
10.3 to 3.7 ms, and `unseal` from 12.2 to 5.4 ms, which speeds up boot
and import too.

**GitNexus.** `seal` is CRITICAL (3 direct callers, 26 flows: every
profile save, the snapshot, export). `snapshotRun` is CRITICAL (1
direct caller, `App#snapshot`, in 10 flows). Hence the golden test
first: the output must not change by a single byte.

#### P1a. Seal faster, same bytes (S)

1. **First, before touching `seal.ts`**, add `tests/seal.test.ts`.
   These values were produced by the current seal at `d61c097`:

   ```ts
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
   ```

   Run it: it must pass on the **old** code.
2. In `src/meta/save/seal.ts`, replace `tag`, `scramble` and `toBase64`.
   Leave `fromBase64`, `seal`, `unseal`, `PREFIX` and `KEY` as they
   are. This code was checked against the goldens above, and against
   the old seal for 300 lengths:

   ```ts
   /** True on every platform the game ships to; `scramble`'s word path assumes it, and falls back otherwise. */
   const LITTLE_ENDIAN = new Uint8Array(new Uint32Array([1]).buffer)[0] === 1;

   /** Two 32-bit FNV-1a-style lanes over the key and `bytes`, mixed at the end. */
   function tag(bytes: Uint8Array): Uint8Array {
     let a = 0x811c9dc5;
     let b = 0x9e3779b9;
     // The lane update is written out three times rather than called: a
     // closure call per byte cost ten times the loop (plans/bugs-and-perf-2026-12.md P1).
     for (let i = 0; i < KEY.length; i++) {
       const x = KEY.charCodeAt(i);
       a = Math.imul(a ^ x, 0x01000193);
       b = Math.imul(b ^ x, 0x5bd1e995);
       b ^= b >>> 15;
     }
     for (let i = 0; i < bytes.length; i++) {
       const x = bytes[i];
       a = Math.imul(a ^ x, 0x01000193);
       b = Math.imul(b ^ x, 0x5bd1e995);
       b ^= b >>> 15;
     }
     const n = bytes.length;
     for (const x of [n & 0xff, (n >>> 8) & 0xff, (n >>> 16) & 0xff]) {
       a = Math.imul(a ^ x, 0x01000193);
       b = Math.imul(b ^ x, 0x5bd1e995);
       b ^= b >>> 15;
     }
     a ^= a >>> 16; a = Math.imul(a, 0x85ebca6b); a ^= a >>> 13; a = Math.imul(a, 0xc2b2ae35); a ^= a >>> 16;
     b ^= Math.imul(a, 0x27d4eb2f); b ^= b >>> 13; b = Math.imul(b, 0x165667b1); b ^= b >>> 16;
     const out = new Uint8Array(8);
     const v = new DataView(out.buffer);
     v.setUint32(0, a >>> 0);
     v.setUint32(4, b >>> 0);
     return out;
   }

   /** XOR `bytes` in place with an xorshift128 stream seeded by the tag and the key. */
   function scramble(bytes: Uint8Array, t: Uint8Array): void {
     const v = new DataView(t.buffer, t.byteOffset, 8);
     let x = v.getUint32(0) ^ 0x6a09e667;
     let y = v.getUint32(4) ^ 0xbb67ae85;
     let z = 0x3c6ef372;
     let w = 0xa54ff53a;
     for (let i = 0; i < KEY.length; i++) w = Math.imul(w ^ KEY.charCodeAt(i), 0x01000193);
     if ((x | y | z | w) === 0) x = 1;
     const n = bytes.length;
     let i = 0;
     // Whole words where the bytes sit on a 4-byte boundary: word k's
     // little-endian bytes are exactly the byte loop's `word >>> (j * 8)`.
     if (LITTLE_ENDIAN && (bytes.byteOffset & 3) === 0) {
       const words = new Uint32Array(bytes.buffer, bytes.byteOffset, n >>> 2);
       for (let k = 0; k < words.length; k++) {
         const s = x ^ (x << 11);
         x = y; y = z; z = w;
         w = (w ^ (w >>> 19) ^ s ^ (s >>> 8)) >>> 0;
         words[k] ^= w;
       }
       i = words.length * 4;
     }
     let word = 0;
     for (; i < n; i++) {
       if ((i & 3) === 0) {
         const s = x ^ (x << 11);
         x = y; y = z; z = w;
         w = (w ^ (w >>> 19) ^ s ^ (s >>> 8)) >>> 0;
         word = w;
       }
       bytes[i] ^= (word >>> ((i & 3) * 8)) & 0xff;
     }
   }

   /** 8 KiB per `fromCharCode`: spreading 32 KiB of arguments was half of `seal`'s time. */
   const BASE64_CHUNK = 0x2000;

   function toBase64(bytes: Uint8Array): string {
     const parts: string[] = [];
     for (let i = 0; i < bytes.length; i += BASE64_CHUNK) {
       parts.push(String.fromCharCode.apply(null, bytes.subarray(i, i + BASE64_CHUNK) as unknown as number[]));
     }
     return btoa(parts.join(''));
   }
   ```

   Why the word path is safe in both directions: `seal` scrambles
   `out.subarray(8)`, whose `byteOffset` is 8. `unseal` scrambles
   `bytes.slice(8)`, a fresh buffer at offset 0. Both are aligned, and
   any other offset falls back to the byte loop.

**Tests.** `tests/seal.test.ts` (above), and the existing
`tests/save.test.ts` ("round-trips", "writes the profile sealed…", the
run snapshot block, and the export ones at `:463`) unchanged.

**Done when** the golden tests pass before and after the change, the
whole suite passes, and `seal` on a boss-wave state is under 4 ms on
desktop (Appendix A.3).

#### P1b. Seal after the frame (M, optional: §5 D3)

P1a leaves a wave start paying stringify (about 2.2 ms on a 311 KB
state) plus the faster seal (about 2.6 ms), all inside the frame. Only
the stringify has to happen on the step boundary; the string is
immutable, so it can be sealed later.

1. `src/meta/save/index.ts:140`: split `snapshotRun`, and keep its
   signature (`tests/save.test.ts` calls it):

   ```ts
   /** The run serialised now, unsealed: the part that has to happen on the step boundary. */
   export function snapshotJson(run: RunState, profile: Profile, burn?: SnapshotBurn): string {
     const snap: RunSnapshot = {
       version: SNAPSHOT_VERSION, profile: profile.createdAt, runs: profile.records.runs, run: { ...run, events: [] },
     };
     if (burn) snap.burn = { engaged: burn.engaged, handsOff: burn.handsOff, waveShards: burn.waveShards };
     return JSON.stringify(snap);
   }

   export function snapshotRun(run: RunState, profile: Profile, burn?: SnapshotBurn): string {
     return seal(snapshotJson(run, profile, burn));
   }
   ```

   `index.ts` already imports `seal` (`:7`), so nothing else changes here.
2. `src/app/App.ts`: add a deferral that `hidden()` can flush.
   **Important:** a WebView behind the launcher may never run a timer,
   and the write queue is serial (`App#write`, `:1572`). So a deferred
   seal still waiting when the app is hidden would hold up `hidden()`'s
   own snapshot and profile save, and Android may kill the app first.
   That is why `hidden()` must resolve every deferred seal at once.

   ```ts
   /** Seals waiting for the task after this frame (P1b); `hidden()` lets them all go at once. */
   private deferred: Array<() => void> = [];

   /** A promise that settles on the next task, or as soon as `releaseDeferred` runs. */
   private afterFrame(): Promise<void> {
     return new Promise((resolve) => {
       this.deferred.push(resolve);
       window.setTimeout(() => this.releaseDeferred(), 0);
     });
   }

   private releaseDeferred(): void {
     const ready = this.deferred;
     this.deferred = [];
     for (const resolve of ready) resolve();
   }
   ```

   Then replace `App#snapshot` (`:1013`):

   ```ts
   private snapshot(run: RunState, now = false): void {
     this.snapshotAt = Date.now();
     this.runDirty = false;
     // The step boundary is fixed here; sealing, most of the cost, waits until the frame is drawn (P1b).
     const json = snapshotJson(run, this.profile, { ...this.burn, waveShards: this.waveShards });
     const ready = now ? Promise.resolve() : this.afterFrame();
     this.write(() => ready.then(() => saveRunSnapshot(seal(json))));
   }
   ```

   In `hidden()` (`:1637`), release first, then seal at once:

   ```ts
   this.releaseDeferred();
   if (this.screen === 'run' && this.run && !this.run.outcome) this.snapshot(this.run, true);
   ```

   Import `snapshotJson` from `../meta/save` and `seal` from
   `../meta/save/seal`; `snapshotRun` is then unused in `App.ts`, so
   drop that import.
3. No `SNAPSHOT_VERSION` bump: the bytes on disk don't change.

**Tests.** The resume tests in `tests/save.test.ts` (`:312`, `:326`,
`:349`) still use `snapshotRun`, which now goes through `snapshotJson`.
Add one test showing that `seal(snapshotJson(...))` equals
`snapshotRun(...)` for the same run. `App` has no unit tests (it needs
the DOM). Check it in the browser (Appendix A.2):

- a reload mid-run resumes at the wave;
- a reload right after hiding the page (`document.visibilityState`)
  resumes too.

**Done when** a wave start's main-thread cost on desktop is under 3 ms
(stringify only), and both reload checks resume.

**Not recommended now: compacting projectiles.** They are 70% of a
boss-wave snapshot. Dropping default-valued fields would shrink it
about 40%, but `tests/save.test.ts` hashes `JSON.stringify(run)`. A
restored projectile would then need its original key order, and the
snapshot version would need a bump (a mid-run update loses the run).
P3 (b) removes about half the stray seekers anyway. Revisit only if the
phone check shows P1a+P1b over one frame.

---

### P2. The projectile painter: one path per look (S–M)

**Evidence.** `src/render/painters/projectiles.ts:19` draws each
projectile on its own. An Arcane Bolt is a trail stroke, a halo fill and
a core fill: three `beginPath` calls, three `fill`/`stroke` calls, and
three colour strings built fresh. `withAlpha` (`palette.ts:186`) parses
the hex and returns a new string, and `lighten` (`palette.ts:226`)
parses two. Canvas then re-parses each new string: about 0.5 µs per set,
against 0.03 µs for one it has seen.

- The thunderhead boss fight keeps 400–590 projectiles in flight (§P3).
  With 31 enemies alive, one frame made 1,229 `beginPath`, 822 `arc`,
  727 `fillStyle` and 486 `strokeStyle` calls.
- Paced frames on the live GPU canvas (medians):

| Set | Current | Batched (below) |
|---|---|---|
| 492 bolts, 301 of them stray seekers | 1.1 ms | 0.4 ms |
| 402 mixed (bolts, seekers, drones, pellets) | 0.8 ms | 0.3 ms |
| 413 bolts, back to back (no pacing) | 2.88 ms | 0.22 ms |

Caching the strings alone gave 2.15 ms against 2.88 ms: the draw calls
are the cost, not the strings.

**GitNexus.** `paintProjectiles` is LOW (1 caller, `Renderer#render`).
`withAlpha` is CRITICAL (69 direct callers), so this plan does **not**
memoise it globally: the cache stays local to the painter.

**The change.** Replace the body of `src/render/painters/projectiles.ts`
with the version below. It typechecks under the project's strict flags.
Bolts are grouped by (crit, seeker), and pellets, drone darts and
crescents by crit. Each group is one trail path and one or two disc
paths. Mortar shells and meteors are few and stay per projectile.
Moonblade's `translate` + `rotate` + `arc(0, 0, …)` becomes `arc(x, y,
…, spin − 1.2, spin + 1.2)`, which is the same curve with no save and
restore.

```ts
import type { Projectile } from '../../sim/state';
import { FX, INK, lighten, withAlpha } from '../palette';
import { drawStreak } from '../glow';

/** Trail length, as seconds of travel behind the shot. */
const TRAIL_SECONDS = 0.05;
/** How high a shell climbs, as a share of the distance it is lobbed. */
const SHELL_ARC = 0.28;
const TAU = Math.PI * 2;
/** Moonblade's crescent: its radius and half its sweep. */
const BLADE_R = 11;
const BLADE_HALF = 1.2;

/**
 * Colour strings by the hex they come from *now* and the alpha. Keyed by
 * value, never by name: `setPaletteMode` swaps `FX` in place, so a swap
 * only adds keys (two palettes' worth at most). A canvas parses a style
 * string it has not seen; one it has is nearly free.
 */
const styles = new Map<string, string>();
function alphaOf(hex: string, a: number): string {
  const key = `${hex}|${a}`;
  let s = styles.get(key);
  if (s === undefined) styles.set(key, (s = withAlpha(hex, a)));
  return s;
}
function lightOf(hex: string, a: number): string {
  const key = `${hex}^${a}`;
  let s = styles.get(key);
  if (s === undefined) styles.set(key, (s = lighten(hex, a)));
  return s;
}

/** Reused between frames, emptied after each draw. Bolts by (crit ? 2 : 0) + (seeker ? 1 : 0); the rest by crit. */
const bolts: Projectile[][] = [[], [], [], []];
const pellets: Projectile[][] = [[], []];
const darts: Projectile[][] = [[], []];
const blades: Projectile[][] = [[], []];

/** Trails: one path for a whole group, one stroke. */
function trails(ctx: CanvasRenderingContext2D, list: readonly Projectile[], alpha: number, seconds: number): void {
  ctx.beginPath();
  for (const p of list) {
    const x = p.px + (p.x - p.px) * alpha;
    const y = p.py + (p.y - p.py) * alpha;
    ctx.moveTo(x - p.vx * seconds, y - p.vy * seconds);
    ctx.lineTo(x, y);
  }
  ctx.stroke();
}

/** Discs of radius `r`: one path, one fill. `moveTo` first, so no edge joins two discs. */
function discs(ctx: CanvasRenderingContext2D, list: readonly Projectile[], alpha: number, r: number): void {
  ctx.beginPath();
  for (const p of list) {
    const x = p.px + (p.x - p.px) * alpha;
    const y = p.py + (p.y - p.py) * alpha;
    ctx.moveTo(x + r, y);
    ctx.arc(x, y, r, 0, TAU);
  }
  ctx.fill();
}

/** Crescents: the arc turned by the spin directly, which is what translate + rotate + arc drew. */
function crescents(ctx: CanvasRenderingContext2D, list: readonly Projectile[], alpha: number): void {
  ctx.beginPath();
  for (const p of list) {
    const x = p.px + (p.x - p.px) * alpha;
    const y = p.py + (p.y - p.py) * alpha;
    const spin = Math.atan2(p.vy, p.vx) + (p.returning ? Math.PI : 0) + x * 0.05;
    ctx.moveTo(x + Math.cos(spin - BLADE_HALF) * BLADE_R, y + Math.sin(spin - BLADE_HALF) * BLADE_R);
    ctx.arc(x, y, BLADE_R, spin - BLADE_HALF, spin + BLADE_HALF);
  }
  ctx.stroke();
}

/**
 * Projectiles, one look per weapon (§10.5), drawn a look at a time: one
 * path per trail, halo and core, not three per shot (plans/bugs-and-perf-2026-12.md P2).
 * Arcane bolts are a violet glow with a hot core, Seeker Swarm's seekers
 * smaller ones; Scattershot pellets are short amber streaks; drone shots
 * are blue-violet darts; Moonblade's crescents are pale moons that spin as
 * they fly; Mortar shells and meteors are drawn one by one. Crits burn gold.
 */
export function paintProjectiles(
  ctx: CanvasRenderingContext2D,
  projectiles: readonly Projectile[],
  alpha: number,
  additive: boolean,
): void {
  ctx.save();
  if (additive) ctx.globalCompositeOperation = 'lighter';
  ctx.lineCap = 'round';
  for (const p of projectiles) {
    if (!p.alive) continue;
    switch (p.weapon) {
      case 'arcane-bolt':
        bolts[(p.crit ? 2 : 0) + (p.seeker ? 1 : 0)].push(p);
        break;
      case 'scattershot':
        pellets[p.crit ? 1 : 0].push(p);
        break;
      case 'sentinel-drones':
        darts[p.crit ? 1 : 0].push(p);
        break;
      case 'moonblade':
        blades[p.crit ? 1 : 0].push(p);
        break;
      case 'mortar':
        paintShell(ctx, p, alpha);
        break;
      case 'chain-lightning':
      case 'frost-ring':
      case 'sunlance':
      case 'glaives':
      case 'rune-traps':
      case 'soul-tether':
      case 'gilded-rail':
        // Instant, held or laid: drawn as an effect or by the arsenal painter, never a projectile.
        break;
      default: {
        const exhaustive: never = p.weapon;
        ctx.restore();
        return exhaustive;
      }
    }
  }
  for (let k = 0; k < 4; k++) {
    const list = bolts[k];
    if (list.length === 0) continue;
    const crit = k >= 2;
    const tint = crit ? FX.gold : FX.arcane;
    const r = (crit ? 7 : 5.5) * (k & 1 ? 0.6 : 1);
    ctx.strokeStyle = alphaOf(tint, 0.55);
    ctx.lineWidth = r * 1.2;
    trails(ctx, list, alpha, TRAIL_SECONDS);
    ctx.fillStyle = alphaOf(tint, 0.3);
    discs(ctx, list, alpha, r * 2);
    ctx.fillStyle = lightOf(tint, 0.55);
    discs(ctx, list, alpha, r * 0.8);
    list.length = 0;
  }
  for (let k = 0; k < 2; k++) {
    const ember = k ? FX.gold : FX.ember;
    if (pellets[k].length > 0) {
      ctx.strokeStyle = alphaOf(ember, 0.8);
      ctx.lineWidth = k ? 5 : 3.5;
      trails(ctx, pellets[k], alpha, TRAIL_SECONDS * 0.7);
      ctx.fillStyle = lightOf(ember, 0.5);
      discs(ctx, pellets[k], alpha, 2.5);
      pellets[k].length = 0;
    }
    const mana = k ? FX.gold : FX.mana;
    if (darts[k].length > 0) {
      ctx.strokeStyle = alphaOf(mana, 0.75);
      ctx.lineWidth = 3;
      trails(ctx, darts[k], alpha, TRAIL_SECONDS * 0.8);
      ctx.fillStyle = lightOf(mana, 0.5);
      discs(ctx, darts[k], alpha, 3);
      darts[k].length = 0;
    }
    if (blades[k].length > 0) {
      const moon = k ? FX.gold : lightOf(FX.frost, 0.55);
      ctx.strokeStyle = alphaOf(moon, 0.35);
      ctx.lineWidth = 9;
      crescents(ctx, blades[k], alpha);
      ctx.strokeStyle = moon;
      ctx.lineWidth = 3.5;
      crescents(ctx, blades[k], alpha);
      blades[k].length = 0;
    }
  }
  ctx.restore();
}

/** A mortar shell lobbed on its arc with a fuse spark, or a meteor: one by one, as before. */
function paintShell(ctx: CanvasRenderingContext2D, p: Projectile, alpha: number): void {
  const x = p.px + (p.x - p.px) * alpha;
  const y = p.py + (p.y - p.py) * alpha;
  if (p.meteor) {
    // A baked strip, not a gradient per meteor per frame; the head covers its end.
    drawStreak(ctx, FX.ember, 0.9, x - p.vx * 0.12, y - p.vy * 0.12, x, y, 14);
    ctx.fillStyle = lightOf(FX.gold, 0.6);
    ctx.beginPath();
    ctx.arc(x, y, 9, 0, TAU);
    ctx.fill();
    return;
  }
  const total = Math.hypot(p.tx - p.sx, p.ty - p.sy) || 1;
  const t = Math.min(1, Math.hypot(x - p.sx, y - p.sy) / total);
  const lift = Math.sin(t * Math.PI) * total * SHELL_ARC;
  ctx.fillStyle = alphaOf(INK['950'], 0.35);
  ctx.beginPath();
  ctx.ellipse(x, y, 7, 4, 0, 0, TAU);
  ctx.fill();
  ctx.fillStyle = INK['700'];
  ctx.strokeStyle = p.crit ? FX.gold : FX.ember;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(x, y - lift, 7.5, 0, TAU);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = lightOf(FX.ember, 0.5);
  ctx.beginPath();
  ctx.arc(x + 4, y - lift - 6, 2.5, 0, TAU);
  ctx.fill();
}
```

**What it changes on screen (§5 D1).** Within one path, overlapping
discs fill once (their union) instead of adding up. On a 402-projectile
frame, 8% of lit pixels differed by more than 60/765 and the rest
matched. A side-by-side at 2× on the densest patch was hard to tell
apart: a stream of bolts is slightly less hot where the halos overlap.
Draw order also changes from shot order to look order. Under `lighter`
(high, and medium off Android) that makes no difference. On `low`
(source-over) a later look now sits over an earlier one.

**Tests.** `tests/palette.test.ts` already fails on a literal colour in
`render/`, and this code uses none. Typecheck. No pacing: presentation
only. Check the look at the thunderhead boss fight with Seeker Swarm
(Appendix A.4), on `high` and on `low`, with the colourblind palette on
(`setPaletteMode`: the cache keys by value, so a swap must recolour
at once).

**Done when** the boss fight looks right on every tier and palette, and
`paintProjectiles` on a 400-projectile frame is under 0.5 ms median,
paced, on desktop.

---

### P3. Seeker Swarm's stray seekers (decision: §5 D2)

**Evidence.**

- `src/sim/systems/combat.ts:1680–1695` (in `strike`, `:1640`): a crit
  bolt from an evolved Arcane Bolt launches 2 seekers
  (`BALANCE.evolutions['seeker-swarm'].seekers`, `balance.ts:198`).
  Each has `ignore: e.id` (the body just hit) and
  `life: BALANCE.projectiles.homingLife` (2 s, `balance.ts:769`).
- A seeker with no mark flies straight. Every step it searches
  `nearestEnemy` for a body other than `ignore`
  (`combat.ts:1530–1538`).
- Over one full thunderhead run with Arcane Bolt forced evolved:
  - 41,260 seekers launched, **23,370 (57%) with no mark**. Of those,
    19,908 expired unspent and 3,280 struck a body that came along later.
  - Share of seekers that expired unspent: **31% in waves 1–19, 59% in
    the boss fight**.
  - In the boss fight with only the boss alive, 520–555 projectiles
    were in flight, about 330 of them stray seekers.
  - Removing those seekers from a frame cut the full render from 3.3 ms
    to 1.3 ms (median, paced). They are also 60% of a boss-wave
    snapshot (P1).
  - A second run: of 11,828 late catches by markless seekers, 8% came
    within 0.5 s of launch and 66% within 1 s.

**The design question.** "A critical bolt bursts into seekers that hunt
*fresh* targets." Against a lone boss there is no fresh target, so the
evolution adds nothing there, yet it costs the most frames.

**Options** (§5 D2 picks one):

- **(a) No mark, no seeker.** In the loop at `combat.ts:1686`, `if (!t)
  continue;` before `launch`. Removes 57% of seekers. Loses every late
  catch: 3,280–11,828 strikes a run, up to about 16% of seeker hits.
  That is a real nerf to Seeker Swarm in waves.
- **(b) A stray lives 1 s** *(proposed)*. Launch a markless seeker with
  `life: S.strayLife`. Add `strayLife: 1` to
  `BALANCE.evolutions['seeker-swarm']` (`balance.ts:198`), with a
  comment saying why. Halves the strays' time in flight and keeps about
  two-thirds of the late catches.
- **(c) Leave the sim.** P1 and P2 make the strays cheap enough. No
  balance risk.
- **(d) A stray may strike its bolt's body.** If no fresh target exists,
  `target: e.id` and no `ignore`. A buff for boss fights (+2 × 0.6 of a
  crit bolt), which needs a balance pass. It also answers the design
  question rather than the frame cost.

**GitNexus.** `strike` is CRITICAL (1 direct caller,
`tickProjectiles`; 5 modules, through every hit). This is why it's a
decision, not a fix.

**Tests, for (a), (b) or (d).** `tests/arsenal.test.ts:240` ("Seeker
Swarm: a critical bolt bursts into seekers") places two bodies, so its
seekers have a mark and it still passes. Add one test: one body, crit
chance 1, the seekers' `life` at launch is `strayLife` (b), or there are
no seekers (a). Then the full suite (determinism compares two runs of
the same code, so it holds), then `npm run pacing -- --hours 6 --seeds
4 --fast` and `npm run arsenal`. Compare P3, P4, I1a, I6 and W1 with
`plans/playtest-2026-12.md`'s header, and the Seeker Swarm row of I4.
No `SNAPSHOT_VERSION` bump: no field changes shape.

**Done when** the pacing readings are within their usual noise, and on
the thunderhead boss fight the stray seekers in flight fall by about
half (b) or to none (a).

---

## 3. Bugs

### B1. The quality scaler reads a capped frame rate as overload (S–M)

**Evidence.** The pane's rAF ran at 10 fps while hidden, but
`document.hidden` stayed `false`. The scaler dropped `high` → `medium`
→ `low` with a mean draw time of 1.7 ms; its state showed `failures:
{ high: 2, medium: 1 }`. Fed directly with 33.3 ms frames and 1 ms of
drawing, as a display capped at 30 Hz would show it:

```text
uncapped budget (17 ms):  high→medium at 3.0 s, medium→low at 6.0 s, then low for good
the player's 30 fps cap:  stays high
```

From `low` it can never climb back: a climb needs a window under the
budget (`quality.ts:177`). Some browsers and systems cap rAF below the
display's rate. Desktop Chrome's Energy Saver can throttle the frame
rate, iOS Low Power Mode caps it at 30 Hz, and a game launcher or power
mode may do it on some Android phones. On those devices, a game drawing
in 1 ms ends up on `low` (DPR 1, no glow, a quarter of the particles)
for the whole session.

**Cause.** `QualityScaler#tick` (`src/render/quality.ts:161`) decides a
drop on the frame interval alone (`:177`). That's on purpose: canvas
raster can land outside `render`, so a GPU-bound phone shows long
frames but short draws. It has no way to tell "slow because of the
tier" from "slow whatever the tier".

**The change (proposed).** A drop has to pay for itself. If the first
window after a drop is no faster (at least 90% of the dropped window's
mean) and the drawing was a small share of the frame (under 25%), the
slowness wasn't the tier's. Then:

- go back to the tier it came from, without counting that as a failure;
- remember the frame mean as a floor, and judge windows against
  `max(budget, floor × 1.02)` from then on;
- forget the floor once frames run a quarter faster than it (the cap
  lifted).

A GPU-bound phone still drops and stays dropped, because its frames get
faster on the lower tier. A CPU-bound one (the sim at 3×), where the
tier can't help, goes back up, which is right. This passes every
existing scaler test unchanged; I checked it in a copy of the class
(Appendix B.4).

Edit `src/render/quality.ts`. Add constants after `RETRY_SECONDS`
(`:134`):

```ts
/** A drop that leaves frames at least this share of what they were did not pay (B1). */
const DROP_PAID = 0.9;
/** Under this share of the frame spent drawing, a slow window is the display's pace, not the game's load. */
const IDLE_DRAW_SHARE = 0.25;
/** Frames this much quicker than the learned floor: the cap has lifted. */
const FLOOR_LIFT = 0.75;
```

In `QualityScaler`, add two fields:

```ts
  /**
   * The display's own pace, learned from a drop that did not pay (B1): a
   * browser or OS capping rAF at 30 Hz reads as 33 ms frames on every
   * tier. 0 until learned.
   */
  private floorMs = 0;
  /** The last drop, until the window after it says whether it paid. */
  private dropped: { from: QualityTier; to: QualityTier; frameMean: number } | null = null;
```

In `tick`, after `this.draw = 0;` (`:175`) and before `const i =
TIERS.indexOf(tier);`:

```ts
    if (this.floorMs > 0 && frameMean < this.floorMs * FLOOR_LIFT) this.floorMs = 0;
    const drop = this.dropped;
    this.dropped = null;
    if (drop && drop.to === tier && frameMean >= drop.frameMean * DROP_PAID && drawMean < frameMean * IDLE_DRAW_SHARE) {
      // The drop did not pay: the frames are the display's pace. Go back, and judge against that pace from now on.
      this.floorMs = Math.max(this.floorMs, frameMean);
      this.failures[drop.from]--;
      this.retryAt[drop.from] = 0;
      this.reset();
      return drop.from;
    }
    const budget = Math.max(budgetMs, this.floorMs * 1.02);
```

Then use `budget` in place of `budgetMs` in the drop test (`:177`), and
record the drop just before `this.reset(); return TIERS[i - 1];`:

```ts
      this.dropped = { from: tier, to: TIERS[i - 1], frameMean };
```

`reset()` keeps both new fields: like the retry backoff, they hold for
the session. Update the class comment (`:137–143`) and
`docs/performance.md` ("The quality scaler"): one bullet for "a drop
that did not pay".

**GitNexus.** `QualityScaler` is MEDIUM (10 direct, 1 flow: `main` →
`App`). The `tick` signature doesn't change.

**Tests.** Add to `tests/quality-detect.test.ts`, inside "the quality
scaler", reusing its `run` helper (`:117`):

```ts
  it('a display capped at 30 Hz drops once, finds the drop did not pay, and goes back for good (B1)', () => {
    const s = new QualityScaler();
    expect(run(s, 33.3, 1, 'high')).toBe('medium');
    expect(run(s, 33.3, 1, 'medium')).toBe('high');
    expect(run(s, 33.3, 1, 'high', 60)).toBeNull();
  });

  it('a GPU-bound device keeps a drop that paid (B1)', () => {
    const s = new QualityScaler();
    expect(run(s, 25, 2, 'high')).toBe('medium');
    expect(run(s, 15, 1.5, 'medium', 20)).toBeNull();
  });

  it('forgets the learned pace once frames run well under it, and drops on real load again (B1)', () => {
    const s = new QualityScaler();
    run(s, 33.3, 1, 'high');
    run(s, 33.3, 1, 'medium');
    run(s, 16.7, 1, 'high', 6);
    expect(run(s, 25, 12, 'high')).toBe('medium');
  });
```

The five existing scaler tests must pass unchanged.

**Done when** those pass, and in the browser with the pane hidden (or
DevTools' rendering frame-rate throttle) a run on Auto settles back on
`high`, with one `[quality] high → medium` and one `[quality] medium →
high` in the console.

---

### B2. `startRun` discards a live run before its guard (S)

**Evidence.** A console call to `tower.startRun()` while a fallen run
was still on screen threw `illegal screen transition run → run`. By
then `this.run` was already a fresh run. The fallen one was never
banked (`records.runs` didn't move), and its bookkeeping (burn tally,
Stored Light pool, draft state) had been reset under it. In play, the
hub's Begin run is hidden during a run, so this needs a double
activation (two clicks, or Enter's key repeat, landing in one frame).
But the order is wrong, and the failure loses a run silently.

**Cause.** `App#startRun` (`src/app/App.ts:679`) assigns `this.run`
(`:682`) and resets a dozen fields before `this.go('run')` (`:711`)
asserts the transition.

**The change.** First line of `startRun`:

```ts
    // A start from anywhere but the hub or the results (two taps in one frame) is dropped, not half-made (B2).
    if (!canTransition(this.screen, 'run')) return;
```

Add `canTransition` to the import from `./screens` (`App.ts:74`).
`assertTransition` in `go` stays: it still guards every other move.

**GitNexus.** `startRun` is CRITICAL (8 direct callers: the hub's
start, Run again, auto-restart, `playFrontier`, `retryContract`,
`startOmen`, a Trial, the boot resume). The boot resume calls it from
`hub` (`go('hub')` at `App.ts:431` comes before the resume at `:433`), and every other caller from
`hub` or `results`, so none of them changes.

**Tests.** `App` needs the DOM, so no unit test. In the browser: on a
run whose tower has fallen, `tower.startRun()` from the console does
nothing, `tower.currentRun.outcome.kind` is still `'fell'`, and the
results follow as usual.

**Done when** that holds, and Begin run, Run again and auto-restart
still start runs.

---

### B3. Source maps ship in release builds, and inline in dev builds (S)

**Evidence.**

- `vite.config.ts:26`: `sourcemap: true` writes `index-*.js.map` (2.8
  MB) and four more into `dist/`. That's the whole TypeScript source,
  comments and plan references included.
- `npm run android:release` and `android:bundle` run `cap:sync`
  (`package.json:27–28`, `:22`). `cap sync` copies `dist/` as it is,
  so the maps go into the release APK/AAB. Nothing in
  `tools/checkRelease.ts` looks.
- `npx cap run` (`cap:run`, `android:dev`, `android:test-store`) syncs
  with inlining on: `node_modules/@capacitor/cli/dist/tasks/run.js:64`
  calls `sync(config, platformName, false, true)`. The maps are then
  base64'd into the JS. Today's
  `android/app/src/main/assets/public/assets/index-D_bT_8qa.js` is **4.5
  MB** against 747 KB in `dist/`. A dev build on a phone parses six
  times the JS at boot, which would skew the phone check's startup
  reading.

**The change (proposed, §5 D5).**

1. `vite.config.ts:26`: `sourcemap: process.env.BLUE_HOUR_RELEASE !==
   '1',` with a comment: a release ships no maps (the game has no crash
   reporting to symbolicate), and debug builds keep them.
2. `package.json`: in `android:release` and `android:bundle`, change
   `npm run cap:sync` to `BLUE_HOUR_RELEASE=1 npm run cap:sync`, then
   add `npm run check:release -- --synced` before `cd android`.
3. `tools/checkRelease.ts`: with `--synced`, walk
   `android/app/src/main/assets/public` and add a problem for any
   `*.map` file, and for any `*.js` containing
   `sourceMappingURL=data:`. Use `readdirSync` recursively, as the file
   already imports from `node:fs`.
4. `docs/performance.md` (the phone check) and `README.md` (Android):
   one line each saying on-device timing uses `npm run android:apk`,
   not `android:dev`, whose `cap run` inlines the maps.

**Tests.** Run `npm run check:release -- --synced` after a `cap run`
sync: it must fail and name the file. After `BLUE_HOUR_RELEASE=1 npm
run cap:sync` it must report no map problems. The RevenueCat key check
may still fail until the key exists; that is unrelated.

**Done when** a release sync leaves no map in `assets/public`, and the
check catches one.

---

### B4. Offline pay: a clock set back and forward pays twice (S, §5 D4)

**Evidence (code reading).** `App#welcomeBack` (`App.ts:450–452`)
computes `away = now − lastSeen`, then sets `lastSeen = now` whatever
the sign. `App#save` (`:1579`) also stamps `lastSeen = Date.now()`.
Set the clock back a day and open the game: it pays nothing, but
`lastSeen` moves a day into the past. Set the clock right and open
again: a day's offline pay, up to the tier's cap (`meta/offline.ts:77`).
Repeat as often as you like. It only affects the player's own game,
since the Omen is local, but Night Watch's caps are what the purchase
extends.

**The change (proposed).** `lastSeen` never moves back:

- `App.ts:452`: `this.profile.lastSeen = Math.max(this.profile.lastSeen,
  now);`
- `App.ts:1579`: `profile.lastSeen = Math.max(profile.lastSeen,
  Date.now());`

The cost: a device whose clock was set *ahead* and then corrected earns
no offline pay until real time catches up. `transfer.ts:74` reads
`lastSeen` as a backup's time; it stays ordered.

**GitNexus.** `welcomeBack` is HIGH (2 direct callers: `boot`,
`absent`; flows `main`, `frame`, `bindLifecycle`).

**Tests.** `App` needs the DOM. Extract the stamp as a pure helper in
`meta/offline.ts`, `export function stampSeen(lastSeen: number, now:
number): number { return Math.max(lastSeen, now); }`, use it in both
places, and test it in `tests/collection.test.ts`'s offline block:
back then forward pays once.

**Done when** the test passes and a normal absence still pays.

---

## 4. Clean-ups

### L1. `enemyById` scans the field per homing projectile per step (S)

`src/sim/systems/combat.ts:315–319` is a linear scan. Its comment says
"only on the rare retarget path", but `tickProjectiles` calls it for
every homing projectile with a mark, every step (`:1531`). The list is
in id order: both spawns take `run.nextEnemyId++` and push
(`waves.ts:422/488`, `boss.ts:98/164`), the sweep keeps order
(`enemies.ts:757`), and no test helper overrides an id
(`tests/helpers/body.ts:6`). So a binary search returns the same body:

```ts
function enemyById(run: RunState, id: number): Enemy | null {
  // `run.enemies` is in id order: every spawn takes `nextEnemyId++` and is pushed, and the sweep keeps order.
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
```

It was 0.2% of a 300-body profile, so this is tidiness. GitNexus:
CRITICAL (5 direct callers, all in `combat.ts`). That's why the result
must be identical: the determinism tests in `tests/sim.test.ts` and the
resume tests in `tests/save.test.ts` prove it. No pacing needed.

### L2. "At most 300 live enemies" isn't a hard cap (S, docs)

`docs/performance.md:12` says spawns wait while the field is full. Only
the wave placer (`waves.ts:635`), Floes (`boss.ts:449`) and spawner
verbs (`enemies.ts:642`) check `BALANCE.maxEnemies`. These skip it:

- a Chorus's siblings (`waves.ts:502`);
- a boss's `summon` (`boss.ts:354`);
- Echoes' shades (`combat.ts:2356`);
- a Splitter's burst (`combat.ts:2389`).

Natural runs peak at 50–160 bodies (`docs/performance.md`, measured
2026-10-01), so this is a guard, not a fire. Proposed (§5 D6): fix the
doc's row to say "wave placement, spawner verbs and Floes wait while
the field is full; a Chorus's siblings, a boss's summons, shades and
splits do not". Enforcing the cap there changes kills and XP at the
edge, which is a sim change for the pacing gate.

### Notes, no action proposed

- **Test time.** The suite's 84 s is mostly module import (142 s summed
  over workers, against 27 s in tests). `isolate: false` would cut it,
  but module-level state (the save store seam, the palette mode, caches
  like `rollOmen`'s) would then leak between files.
- **Noise in the test log:** Node's `localStorage is not available
  because --localstorage-file was not provided` warning (three files).
  It comes from Node exposing a `localStorage` getter, and is harmless.

---

## 5. Owner's decisions

| ID | Question | Proposed |
|---|---|---|
| D1 | P2: accept overlapping glows filling once (union) rather than adding up? | Yes. Within one look it's hard to see at 2×, and it saves ~0.5–2.6 ms a busy frame |
| D2 | P3: what should a seeker with no fresh target do? (a) not launch, (b) live 1 s, (c) nothing changes, (d) strike its bolt's body | (b), behind the pacing gate. (c) if no sim change is wanted this round |
| D3 | P1b: defer the seal past the frame? | After P1a, and only if the phone check shows a wave start over one frame |
| D4 | B4: should `lastSeen` never move back? | Yes |
| D5 | B3: release builds without source maps? | Yes. There's no crash reporting to read them |
| D6 | L2: fix the doc, or enforce the cap everywhere? | Fix the doc |

---

## Appendix A. How to repeat this

**A.1 A late profile on a separate origin.** Open the dev server as
`http://127.0.0.1:<port>/` rather than `localhost`: it is a separate
origin, so a test profile never touches the real save. Then load a
fixture from the hub (the snippet is from `plans/playtest-2026-12.md`
Appendix A):

```js
const fx = await (await fetch('/tools/fixtures/wake-frontiers.json')).json();
const p = fx.find((e) => e.boss === 'thunderhead' && e.seed === 1).profile;
const { seal } = await import('/src/meta/save/seal.ts');
const { importProfile } = await import('/src/meta/save/transfer.ts');
tower.replace(importProfile(seal(JSON.stringify(p))));  // reloads
```

**A.2 Driving a run without rAF.** A hidden pane runs rAF at about 10
fps. `tower` is the `App` in dev, and its private methods are reachable
from the console:

```js
const t = tower, R = t.renderer, run = t.currentRun;
for (let k = 0; k < 20000 && !run.outcome && run.wave < 20; k++) {
  if (run.draft) t.pick(run.draft.suggested);
  t.step();
  R.consume(run);          // hand events to the renderer, or a fall never finishes
  run.events.length = 0;
}
```

Leave a run through `tower.retreat()`, then `tower.leaveResults()`. If
a run fell while driven this way, set `tower.renderer.fallT = 99` and
call `tower.frame(0, 1/30)` so the results open. Don't click every
`.modal button` to clear cards: the pause menu's Retreat and Settings
are in there too. Use `tower.modal.close()`.

**A.3 Timing a snapshot.**

```js
const { snapshotRun } = await import('/src/meta/save/index.ts');
const t0 = performance.now();
const s = snapshotRun(tower.currentRun, tower.currentProfile, { engaged: 0, handsOff: 0, waveShards: 0 });
[(s.length / 1024).toFixed(0) + ' KB', (performance.now() - t0).toFixed(1) + ' ms']
```

**A.4 Seeker Swarm on demand.** After each step, `for (const w of
run.weapons) if (w.id === 'arcane-bolt') w.evolved = true;`, or
`await tower.form()` once to mark every weapon evolved. On the
thunderhead fixture the boss wave then carries 400–590 projectiles.

**A.5 Render timings.** Back-to-back `render` calls fill the GPU's
queue, and the CPU then waits on it: the same frame read 1.2 ms one
time and 3.7 ms another. Space the calls 16 ms apart (`await new
Promise(r => setTimeout(r, 16))`) and read medians.

**A.6 The sim, headless.** A copy of `tests/perf.test.ts`'s setup over
every region, bundled with `esbuild` like the `npm run` tools, and run
with `node --cpu-prof --cpu-prof-interval 200`. Sum the `.cpuprofile`'s
self time per function.

## Appendix B. Raw readings

**B.1 Sim step, 300 bodies that never fall, `all` Forge, 1200 steps**

| Region | Mean ms | p95 ms | Max ms |
|---|---|---|---|
| 1 Ashen Fields | 0.350 | 0.514 | 2.42 |
| 2 Drowned Mire | 0.299 | 0.502 | 1.17 |
| 3 Glass Wastes | 0.295 | 0.474 | 0.93 |
| 4 Ember Rift | 0.297 | 0.515 | 1.36 |
| 5 The Hollow | 0.342 | 0.534 | 3.02 |
| 6 Blight Heart | 0.538 | 0.876 | 2.09 |
| 9 Bell Marches | 0.305 | 0.484 | 1.01 |
| 10 Orrery | 0.375 | 0.566 | 2.80 |
| 11 Frozen Sea | 0.313 | 0.492 | 1.10 |
| 12 Giants' Rest | 0.323 | 0.447 | 1.11 |
| 13 Stormcrown | 0.299 | 0.532 | 1.26 |

Region 6 reads high because topping the field up with Chorus entries
spawned their siblings too (500 bodies; see L2). It's the harness, not
a natural run. Self time over Regions 1, 5, 10 and 13:

- `separateEnemies` 46.7%
- `cellsNear` 6.2%
- `tickEnemies` 5.8%
- `sweepBlades` 5.0%
- `step` 3.0%
- the grid's `rebuild` 3.0%
- GC 2.2%
- everything else under 2% each

**B.2 App frame, thunderhead, Region 13** (ms per frame, driven from
the console):

- A whole run, averaged: `frame` 2.49, of which `Renderer.render` 2.39.
  Then `hud.update` 0.019, `measure` 0.025, `showStored` 0.013,
  `consume` 0.011. `step` was 0.196 per step.
- The boss fight with only the boss alive (516 projectiles): `step`
  0.032 mean (p95 0.1), `render` 1.23.
- A hub frame: 0.15 (renderer 0.14) in every view.

**B.3 Snapshot and seal.** See P1's tables.

- Profile save: 14 KB, 0.57 ms.
- `snapshotRun` at a 272 KB boss state: 11.9 ms (stringify 1.4, seal
  10.5).

**B.4 The B1 rule, run against the scaler's tests.** A copy of
`QualityScaler` with §B1's change passed all five existing tests' 15
expectations. It also passed: 30 Hz display (drops, goes back, holds 60
s, floor 33); the cap lifting (floor cleared, then a real overload
drops); GPU-bound (drops, holds); CPU-bound at 3× with 3 ms draws in 24
ms frames (drops, goes back, holds).

**B.5 Build.**

- `index-*.js` 759.5 KB (236.2 KB gzip).
- `index-*.css` 102.3 KB (18.2 KB gzip).
- Maps: 2.88 MB plus four small ones.
- Vite warns that `@capacitor/app` is imported both statically
  (`platform/native.ts`) and dynamically (`app/entitlement.ts`), so the
  dynamic import splits nothing. That's harmless: the whole app is one
  chunk loaded from disk.
