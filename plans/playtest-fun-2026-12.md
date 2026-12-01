# Playtest, December 2026 (II): what makes it fun, what makes it dull

**Status:** 2026-12-01, built where the plan said to build; the rest waits
on the owner. Every design call made while detailing is marked *proposed*;
§7 lists the ones the owner must settle.

**Built (2026-12-01).** G1a, G1b, G2a (default On), G3, G4, G8 (a), G9a–f,
G6 step 2 (the measurement, in `docs/balancing.md`), and D5 **(b)**, the
owner's choice: the free plan runs through Region 4 (`FREE_REGIONS = 4`).
G5a was measured and **not taken** (below).
Departures from the text, found while building:

- G3: molten pools also come from Molten elites, so pools carry their own
  `from` (the plan had them all as the boss's).
- G9a: the rule refuses a fill only when the choice gives nothing else, so
  the Hollow Choir's "fills now, and charges 30% faster" stays legal.
- G5a: 900 moved the first evolution only 91 → 85 min (the bot buys the
  cheapest level first, so Alchemy waits behind every cheaper minor); 500
  → 76, 400 → 69, 300 → **50 min**, the 8-seed gates and the 4-seed I5
  passing. But every Gatekeeper-sealed cost (300–900) fails CI's seed-1 I5
  reading (`tests/pacing.test.ts`), and 300 pulls the Bog Mother's first
  fall 70 → 53 min, under §7.1's 60–75 aim. Alchemy stays at 2000 behind
  the Bog Mother; the table and the owner's options are in
  `docs/balancing.md` ("Alchemy at the Gatekeeper, measured and not taken").

**Reviewed (2026-12-01), and fixed:**

- G3: the Hollow King's shades and the bosses' plates carry the region's
  base type, so their harm was blamed on it ("the Grunt did most of the
  harm"); `tower.ts#hurtFrom` makes them the boss. Stormcrown's strike
  only finds the tower through a Conductor, so it is the Conductor's
  (its line says to kill it), not the rule's; `'rule'` left `HurtFrom`.
- G2a: the speed button showed ×6 while paused or while a rift was being
  chosen. The rule is now `screens.ts#hurrying`, pure and tested.
- G1b: a dip under 25% just before a pause spent the beat on the paused
  wall clock; it now waits for the arena.
- G9f: "Big hits" measured against the wave's base HP, without heat or
  pacts, so in Act 2 (where the clutter is) nearly every crit still
  showed; it now uses `waves.ts#bodyHp`.
- G8: the search for Overdrive's step walked past a buyable but
  unaffordable step; harmless on today's web, now it stops there.
- D5: the gate's results row read "The light reaches The Hollow"
  (`gateTitle`); `docs/monetization.md` still named Ember Rift there.
- Not this plan's, found while testing: the Omen code's keyed-hash check
  let about one rules tag in 2 000 through a one-character edit (the
  "flaky" `tests/omen.test.ts`: G5a's cost trials changed the tag). The
  check is now a keyed CRC-20, format 2 (`docs/act2.md`).

**Not built, waiting on the owner:** G5a (D3: see above), D4 (Region 4's Bombers: blasts are
78% of the damage, over the 60% line; the plan asks for a person to
re-play the wall with G3/G4 first), G2b and G5b (each its own plan), G5c.

**How this differs from `plans/playtest-2026-12.md`.** That plan hunted
bugs, layout and copy (and is built, `7339db2`). This one asks a
different question: **where does a player have fun, and where would they
put the phone down?** It reads the game's *shape*: how a run feels from
first wave to death, what a loss teaches, how many real choices a draft
offers, and where the long arc stalls.

**Where this comes from:**

- Play in the desktop app's browser pane at 375×812 (`npm run dev`,
  `main` at `7339db2` plus the uncommitted Night Watch II / U3 work in
  the tree). Profiles:
  - a fresh profile: two Region 1 runs by hand at 1×, the first Forge
    visit;
  - `tools/fixtures/frontiers.json` *prism* seed 1 (the bot at the Prism's
    first fall): one Region 4 run with a legendary rift taken;
  - `frontiers.json` *blight* seed 1 (the bot at the Blight's fall): one
    Region 9 run to overtime +14 (death), 23 drafts.
  - A small in-page helper took the suggested card and logged each wave's
    HP (Appendix A), so the runs read like a casual player's.
- `npm run pacing -- --hours 6 --seed 1 --fast`: 141 runs, the reveal
  timeline and verdicts (Appendix B.1). All gates PASS except R1 (as
  known).
- `npm run inspect -- --frontier --fixture act1 --region R --seed S` for
  R ∈ {2, 4, 6}, S ∈ {1, 2, 3}: per-wave damage taken against Max HP
  (Appendix B.2).
- `npm run pacing -- --act2` was started and stopped: as
  `docs/balancing.md` (§The Wake: first tuning) says, it is too slow to
  read. Act 2 evidence here is the Act 1 bot's post-Blight runs (runs
  118–141) and the one hand-played Region 9 run.

**How to read this.** §1 is the summary and the order of work. §2–§6 are
the findings, grouped by what the player feels. Each has an ID, the
evidence, a proposal with file:line anchors (checked against the tree on
2026-12-01), the tests, and when it's done. §7 lists the owner's
decisions. Appendix A says how to repeat the play; Appendix B holds the
raw readings.

**Already planned elsewhere (not re-planned here):** the systems flood
(`plans/review-risks.md` R1), reveals inside plateaus (R2: held rifts,
the plateau line, both built), Act 1's length (R3). This plan adds
evidence to R2 (§5, G6) and only proposes what R2 did not cover.

**Standing rules that apply** (AGENTS.md, owner's notes):

- `src/sim/` stays deterministic and DOM-free; `ui/` reads `RunState`
  and never writes it. Every new UI rule goes in a pure function, because
  the test suite runs in node with no DOM (`vitest.config.ts`).
- Changes that never reach `src/sim/` or `RunConfig` need typecheck and
  targeted tests only, no pacing runs. Changes that do reach them need the
  gates named in their item.
- Run GitNexus `impact` on every symbol before editing it, and
  `detect_changes` before committing (CLAUDE.md).

---

## 0. What's fun (keep it)

- **The Forge's fog.** Buying the first node and watching four "?" nodes
  appear around it is a small, real pleasure. It makes the first shop
  visit feel like exploring, not shopping.
- **The arena gets lively.** Region 1 is sparse, but by Region 4 (two
  weapons, burns, Cinders) and Act 2 (five weapons, crowds, overtime) the
  screen is busy and readable at a glance.
- **A legendary rift feels like an event.** *Split Sky* ("every weapon
  gains a level, the boss arrives with 50% more HP") is a good, simple
  gamble with a visible payoff.
- **The run details exist.** "What wore it down" and "Damage dealt" are
  the right idea; G3 only moves the answer to where the player looks.
- **The plateau line** (R2 §4) is good: "Further than your last 5 runs"
  turns a loss into progress. G4 extends it to boss fights, which it
  can't see today.
- **Nothing broke.** No console errors in the session; fixtures load and
  play.

---

## 1. Summary

### 1.1 Findings

| ID | Finding | What the player feels | Severity | Size | Touches sim? |
|---|---|---|---|---|---|
| G1 | A run ends on a cliff: full HP for most of the run, then dead within one or two waves, with no warning | "I died out of nowhere"; nothing to do about it | High | S (a, b) | No |
| G2 | Long stretches inside a run where nothing threatens the tower (25–31 waves in late regions) | "I'm just watching" | High | S (a) / L (b) | (a) no, (b) yes |
| G3 | A loss doesn't say who killed the tower or what answers it; the answer is two taps deep and names a damage kind, not an enemy | "Why do I keep dying at wave 9?" | High | S–M | Accounting only |
| G4 | A boss loss reads the same at 5% as at 95%: "The Astrolabe still stands." | "Am I even getting closer?" | Med–High | S | No |
| G5 | For about the first 90 minutes nearly every draft is a stat bump; the first rule-changing card (an evolution) lands at ~84–91 min | "The level-ups all feel the same" | High | M (a) / L (b) | Yes |
| G6 | Three walls where the same death repeats: Region 4 (27 runs, 55 min, Bombers), Region 6 (20 runs, 77 min), Region 10 (8 boss losses × 8 min) | "Stuck" | High | Measure first | Maybe |
| G7 | The free plan ends at the Prism; the first paid region is the game's longest wall | Buyer's remorse in the first paid hour | Medium | Decision | No |
| G8 | Game speed is 1× until Overdrive, which the bot buys at ~13 min (run 6) | "Slow start" | Low–Med | S | No (wall time only) |
| G9 | Small frictions: a rift choice that does nothing, an accept row with no verb, a tap-through onto the results, an Act 1 tagline in Act 2, ×15 Forge taps, crit-number clutter | Paper cuts | Low | S each | (a) yes, rest no |

### 1.2 Order of work

1. **What a loss teaches** (no pacing impact): G3, G4. These turn the
   walls in G6 from "stuck" into "nearly there", so do them first, then
   re-read G6 with a person.
2. **The run's shape, presentation only:** G1a, G1b, G2a. App and UI
   only; the sim and every bot are unchanged.
3. **Paper cuts:** G9b, G9c, G9d (UI); G9a (sim, tiny). G9e and G9f if
   time allows.
4. **Owner decisions, then measured changes:** G5a, G6, G7, G8 (§7).
   These move pacing and need the gates in each item.
5. **Content:** G5b (weapon level-3 "turns") and G2b (waypoint starts),
   only if the owner wants them after 1–4.

---

## 2. The run's shape

### G1. A run ends on a cliff

**Evidence.**

- **Region 4, prism fixture, by hand:** the tower started wave 9 at
  445/445 HP (sim 107 s) and was dead at 121 s. It took 1 317 damage from
  Bomber blasts and 242 at the wall: three times its Max HP in 14 seconds.
- **Region 9, blight fixture, by hand:** full HP from wave 1 to overtime
  +12 (wave 32, 449 s), then 8 041 → 5 688 → 4 694/9 207 → dead at wave 34
  (505 s).
- **Region 1, first run, by hand:** 96/150 at wave 9, dead about five
  seconds later.
- **Inspect, frontier profiles** (Appendix B.2): no earlier wave takes
  more than about a third of Max HP, then one or two waves deal more than
  all of it:

  | Run | Most taken in any earlier wave | Killing stretch |
  |---|---|---|
  | R2 seed 3 | 69 of 198–220 (31%), wave 6 | wave 8: 341 vs 220 Max HP |
  | R4 seed 1 | 137 of 533 (26%), wave 5 | waves 9–11: 608, 1 137, dead |
  | R6 seed 2 | 89 of 5 524 (2%) outside the boss wave | waves 27–28: 1 880, then 16 394 vs 5 524 |
  | R6 seed 3 | 272 of 1 061 (26%), wave 8 | wave 9: 3 242 vs 1 061 |

  (R4 seed 3 is the exception: its wave 5 took 471 of 462 and the tower
  lived, on regen, to fall at wave 10.)

**Why it happens.** Enemy HP grows ×1.17–1.18 a wave
(`content/regions.ts`, `hpGrowth`), and the next wave starts once
spawning ends and ≤ 25% of the current wave is alive, or 10 s after
(`content/balance.ts:776–782`). Once DPS falls behind, bodies carry into
the next wave, the next wave's bodies stack on them, and the wall takes
everything at once. Inspect's `carried` column shows it starting a wave
or two before death (R4 seed 1: 4 → 5 → 5 → 10).

**Why it matters for fun.** The player gets no rising tension and no
moment to act. The one in-run verb that could matter, the ultimate, is
often on the Autocaster by then. Death reads as random.

**Proposal.** Two presentation-only changes. Neither touches `src/sim/`,
so the bots and pacing are unchanged.

**G1a. Say "falling behind" one wave early** (*proposed*).

1. A read-only helper next to `runWave` in `src/sim/systems/waves.ts`
   (it reads, never writes; `ui/` may import sim read helpers, as
   `hud.ts:9` already does):

   ```ts
   /**
    * Bodies still alive from waves before the current one: the tower
    * falling behind (inspect's "carried"). Bosses and their court don't count.
    */
   export function carried(run: RunState): number {
     let n = 0;
     for (const e of run.enemies) if (e.alive && !e.boss && e.wave < run.wave) n++;
     return n;
   }
   ```

   `Enemy.wave` is "the wave that spawned it" (`sim/state.ts:313–314`).
2. `BALANCE.ui = { overrun: 4, lowHp: 0.3 }` (*proposed* numbers; if
   `BALANCE` already has a UI-ish group, add the two fields there
   instead; `grep -n "^  [a-z]*: {" src/content/balance.ts`).
3. A pure function in `src/ui/hud.ts` (exported for the test):

   ```ts
   /** The HUD's warning (playtest-fun G1a): bodies behind, or null when calm. */
   export function overrunCount(run: RunState): number | null {
     if (run.boss && run.boss.killedIn === null) return null; // the boss bar says enough
     const n = carried(run);
     return n >= BALANCE.ui.overrun ? n : null;
   }
   ```

4. Markup, `hud.ts:96`: inside `.hud-wave`, after `.hud-wave-n`, add
   `<span class="hud-overrun" hidden></span>`. Query it in the constructor
   next to `this.wave`.
5. In `update()` (`hud.ts:297`), after the wave text: show
   `· ${n} behind` when `overrunCount(run)` is a number, else hide it.
   Toggle `is-low` on `.hud-hp` when `hp / max < BALANCE.ui.lowHp`.
6. CSS next to `.hud-wave` (`src/styles/main.css:841`):
   `.hud-overrun { color: var(--warning); font-weight: 600; margin-left:
   var(--space-1); }` and a slow pulse on `.hud-hp.is-low .hud-hp-fill`
   (opacity 1 → 0.6, 0.8 s), switched off under
   `:root[data-motion='reduce']` (`main.css:31`).

**G1b. A beat when the light fails** (*proposed*).

The first time in a run the tower drops under 25% HP, the arena slows to
35% for 1.2 wall seconds. If the ultimate is ready and the Autocaster is
off, a toast says "{Nova} is ready". This is the same machinery as the
boss-kill slow motion (`App.ts:95`, `BOSS_KILL_SLOWMO`; applied at
`:1194`), so it changes only wall time, never the sim.

1. `src/app/screens.ts`, a pure predicate:

   ```ts
   /** The light-fails beat (playtest-fun G1b): once a run, the first dip under `at` of Max HP. */
   export function lastLightDue(hp: number, maxHp: number, told: boolean, at = 0.25): boolean {
     return !told && hp > 0 && maxHp > 0 && hp / maxHp < at;
   }
   ```

2. `App.ts`: a field `private lastLightTold = false;`, reset where
   `slowMo` is reset for a new run (`:692`). A constant next to
   `BOSS_KILL_SLOWMO`: `const LAST_LIGHT_SLOWMO = { seconds: 1.2, speed:
   0.35 };`.
3. In `frame()`, after the sim steps and before rendering (find the
   block that reads `run.outcome` at `:1058`), when
   `lastLightDue(run.tower.hp, run.stats.maxHp, this.lastLightTold)` and
   there's no `run.draft` and no rift choosing: set `this.slowMo =
   { left: LAST_LIGHT_SLOWMO.seconds, speed: LAST_LIGHT_SLOWMO.speed }`,
   set `this.lastLightTold = true`, and if `run.ult.charge >= 1 &&
   !autoUlt(this.profile)` show a toast with the frame's ultimate name
   (`frameById(run.frameId).ultimate.name`; the toast API is
   `this.toasts.show(icon, title, body)`, as at `:717`).
4. Don't stack it on a boss-kill or phase slow motion: skip when
   `this.slowMo.left > 0`.

**Tests.**

- `tests/screens.test.ts`: `lastLightDue` is false when told, at 0 HP,
  at 25% exactly; true at 24%.
- New `tests/overrun.test.ts`: build a run with `createRun` (see
  `tests/q4.test.ts:140–165` for the pattern), push enemies with
  `wave < run.wave`, check `carried` and `overrunCount`, and that a
  standing boss makes `overrunCount` null.
- `tests/r7.test.ts`-style CSS check: `.hud-overrun` uses
  `var(--warning)`, and the pulse is off under `data-motion='reduce'`.

**Done when:** on the prism fixture's Region 4, "· N behind" shows
before the wave that kills the tower, and the slow beat plays once per
run at 25% HP.

### G2. Long stretches where nothing threatens the tower

**Evidence.**

- R6 seed 2 (inspect): 25 of 28 waves took **zero** damage.
- The hand-played Region 9 run: 31 waves and ~7.5 sim minutes at full
  HP, the Carillon included (the bot's Carillon median is 0:39, 6/6 at
  full HP: `docs/balancing.md`, "Playtest 2026-12" F2 table).
- The previous playtest's Thunderhead: 8 minutes, never under 99%.
- At ×3 a 7-minute quiet stretch is still ~2.5 wall minutes of watching,
  every run, in every region the player has outgrown.

**Proposal.**

**G2a. Hurry the quiet waves** (*proposed*, §7 D2). While nothing
threatens the tower, the app plays at twice the chosen speed. This is
app-only: `simSpeed()` (`App.ts:721–735`) already multiplies the step
rate (for slow motion), and the loop caps a frame at 12 steps
(`loop.ts:22`), so ×3 × 2 = ×6 fits. The sim, offline earnings and every
bot are unchanged, because the bots never go through `simSpeed`.

1. `src/app/screens.ts`:

   ```ts
   /**
    * Nothing threatens the tower (playtest-fun G2a): no boss standing, near
    * full health, nobody carried over, and no body within half the tower's
    * range. The tower sits at the origin (sim/systems/tower.ts:142).
    */
   export function calm(run: Pick<RunState, 'boss' | 'tower' | 'stats' | 'enemies' | 'wave'>): boolean {
     if (run.boss && run.boss.killedIn === null) return false;
     if (run.tower.hp < 0.95 * run.stats.maxHp) return false;
     const r2 = (0.5 * run.stats.range) ** 2;
     for (const e of run.enemies) {
       if (!e.alive) continue;
       if (e.wave < run.wave) return false;
       if (e.x * e.x + e.y * e.y < r2) return false;
     }
     return true;
   }
   ```

2. `simSpeed()`: after the rift line (`:728`), before the draft check:
   `if (this.profile.settings.hurry && calm(run)) speed *= HURRY;` with
   `const HURRY = 2;` next to `BOSS_KILL_SLOWMO`. Skip when
   `this.devSpeed !== null`, so dev speeds stay exact.
3. A setting, Settings › Gameplay, under Draft timer (`ui/settings.ts:271`):
   "Hurry quiet waves", On / Off. Default **On** (*proposed*).
   - `Profile['settings']` (`meta/profile.ts:205–234`): `hurry: boolean;`
     with a doc comment.
   - Default in `newProfile` (`:270–277`): `hurry: true`.
   - Migration rung 28 → 29 in `meta/save/migrate.ts` after `:130`:
     `28: (raw) => ({ ...raw, version: 29, settings: { hurry: true, ...(raw.settings as object) } }),`
     and `PROFILE_VERSION = 29` (`profile.ts:236`). Copy the `26:` rung
     (`:127`), which added two settings the same way.
4. While hurrying, the speed button (`.hud-speed`) gets an `is-hurry`
   class and shows "×6" (or ×4, ×2), so the player sees why it's fast.
   Its `aria-label` says "Game speed 3×, hurrying".

**G2b. Waypoint starts** (*proposed*, owner's call, L). A region whose
boss has fallen offers "Start at wave 11": waves 1–10 are paid as a lump
(their wave pays, from `waveBonus`), and their level-ups are banked as
the Opening (the panel already handles "Opening · 1 of N"). The sim
already starts runs past wave 1 in the Abyss (`sim/run.ts:68`,
`startWave`; `waves.ts:600`). This changes run length, shards per hour,
I5 and the bots, so it needs the full gate set (P3, P4, I1a/b, I5, I6,
W1) and its own plan. Listed so the owner can weigh it against G2a.

**Tests (G2a).**

- `tests/screens.test.ts`: `calm` is false with a standing boss, at 94%
  HP, with a carried body, and with a body inside half range; true on an
  empty field and with far bodies of this wave.
- `tests/save.test.ts`, in the "migration ladder" block (`:116`): a v28
  profile migrates with `settings.hurry === true` and keeps its other
  settings.

**Done when:** the blight fixture's Region 9 run plays its quiet waves at
×6 with the toggle on, drops to ×3 the moment a body gets inside half
range or the tower is hurt, and plays exactly as before with it off.

---

## 3. What a loss teaches

### G3. A loss doesn't say who or what answers it

**Evidence.**

- Region 4 run: the results' main screen lists **"Bomber · NEW ENEMY"**
  beside a relic and a feat. Why the run ended is only in *Run details*
  (a second tap): **"What wore it down · Blasts 84% · At the wall 16%"**.
  "Blasts" names a damage kind, not the enemy, and nothing says what
  answers it.
- The game already knows both answers:
  - the Bomber's own line: "Explodes when slain. Kill it far away, never
    at the wall." (`content/enemies.ts:191–205`);
  - which weapons answer it: each weapon's `counters`
    (`content/weapons.ts`, e.g. Scattershot's at `:43` and Mortar's at
    `:94` include `bomber`).
- The Bomber is Region 4's base enemy (`regions.ts:122–126`, `from: 1,
  weight: 1`), and Region 4 is where the bot dies 27 times (G6). The
  lesson is the same every time; the screen never gives it.

**Proposal** (*proposed* wording). One line on the results' main screen,
under the boss line: **"The Bomber did most of the harm (84%). Kill it
far away, never at the wall. Scattershot answers it."**

The sim needs one new tally to know *which body* hurt the tower. Today
`hurtTower(…, source, by)` (`sim/systems/tower.ts:36`) gets
`source: null` for blasts, shots, pools, slams and storms
(`combat.ts:2267`, `tower.ts:104`, `boss.ts:317/486/621`, `wake.ts:176`).
Passing the dying Bomber as `source` would **change the sim** (Rampart
caps hits that have a source, `tower.ts:52–55`; Warding Salt slows the
source, `:66–71`). So attribution gets its own parameter, used only for
the tally.

1. `src/sim/state.ts`:
   - Next to `HurtBy` (`:726`): `export type HurtFrom = EnemyId | 'boss' | 'rule';`
   - In `RunState`, after `takenBy` (`:982`):

     ```ts
     /** Damage the tower took, after armour, by the body that dealt it (playtest-fun G3): its type, the boss, or the region's rule. */
     takenFrom: Partial<Record<HurtFrom, number>>;
     ```

   - `HostileShot` (`:518–527`): `from?: HurtFrom;` (optional, so old
     snapshots still load).
2. `src/sim/run.ts:169`: `takenFrom: {},` next to `takenBy`.
3. `src/sim/systems/tower.ts:36`: add a last parameter
   `from: HurtFrom | null = source ? (source.boss ? 'boss' : source.type) : null`.
   After the `takenBy` line (`:72`), with the same amount:

   ```ts
   if (from) run.takenFrom[from] = (run.takenFrom[from] ?? 0) + Math.min(amount, Math.max(0, t.hp));
   ```

   Note `Enemy.type` on a boss body is the region's first pool enemy
   (`boss.ts:99`), which is why the boss gets its own key.
4. Call sites:
   - `combat.ts:2267` (a dying body's blast): pass `e.boss ? 'boss' : e.type`.
   - `tower.ts:104` (a hostile shot lands): pass `s.from ?? null`.
   - Where shots are made: `enemies.ts:232` add `from: e.type`;
     `boss.ts:549` add `from: 'boss'`; `combat.ts:2295` add the shooter's
     type (read the block; it's a body's last word, so `e.type`).
   - `boss.ts:317`, `:486`, `:621`: pass `'boss'`.
   - `wake.ts:176` (a region rule's storm): pass `'rule'`.
5. A resumed run from before this change has no `takenFrom`. In
   `loadResume` (`meta/save/index.ts:165`), after `isRunState`, add
   `snap.run.takenFrom ??= {};` rather than bumping `SNAPSHOT_VERSION`
   (a bump drops the player's run in progress; *proposed*).
6. `src/meta/results.ts`: `RunSummary.takenFrom: Partial<Record<HurtFrom,
   number>>` next to `takenBy` (`:100`), filled at `:502` and `:560` with
   `{ ...run.takenFrom }`.
7. A pure function in `src/meta/results.ts`, exported:

   ```ts
   /** The loss's lesson (playtest-fun G3): the body that did most of the harm, if one did at least `least` of it. */
   export function mainCause(takenFrom: RunSummary['takenFrom'], least = 0.4): { from: HurtFrom; share: number } | null {
     let total = 0;
     let top: HurtFrom | null = null;
     for (const [k, v] of Object.entries(takenFrom) as [HurtFrom, number][]) {
       total += v;
       if (top === null || v > (takenFrom[top] ?? 0)) top = k;
     }
     if (top === null || total <= 0) return null;
     const share = (takenFrom[top] ?? 0) / total;
     return share >= least ? { from: top, share } : null;
   }

   /** The weapons the player owns that answer an enemy (its `counters`), in WEAPONS order. */
   export function answersTo(enemy: EnemyId, owned: readonly WeaponId[]): WeaponId[] {
     return WEAPONS.filter((w) => owned.includes(w.id) && w.counters.includes(enemy)).map((w) => w.id);
   }
   ```

   The weapon def's field is `readonly counters: readonly EnemyId[]`
   (`content/types.ts:773`). `ownedWeapons(profile)`
   lives in `meta/contracts.ts:119`; import it, or move it to a shared
   meta module if that creates a cycle.
8. `RunSummary` gains `cause: { from: HurtFrom; share: number; answers:
   WeaponId[] } | null`, set in `bankRun` only when `run.outcome?.kind
   === 'fell'` (null for a cleared run, a retreat, an Omen and the Abyss).
9. `src/ui/results.ts`:
   - Markup (`:216`): after `.results-boss`, add
     `<p class="results-cause" hidden></p>`; query it next to
     `this.bossLine` (`:270`).
   - A pure, exported `causeLine(s: RunSummary, region: RegionDef):
     string | null`:
     - an enemy: `The ${def.name} did most of the harm (${pct}). ${def.text}`
       and, when `answers` is not empty, ` ${names} answer${one ? 's' : ''} it.`
       (names joined "A", "A and B", "A, B and C");
     - `'boss'`: `${bossName} did most of the harm (${pct}).` (the boss's
       own `line`, if `BossDef` has one, can follow);
     - `'rule'`: `${region.rule.name} did most of the harm (${pct}).`
   - In `show()` (`:344`), after the boss line (`:383`): set the text,
     hide when null.
   - Style like `.results-plateau` (find its rule in `main.css`), but in
     the body text colour, not gold: it's a lesson, not a gain.

**Tests.**

- `tests/sim.test.ts` or `tests/enemies.test.ts`: a Bomber killed at the
  wall adds to `takenFrom.bomber` the same amount it adds to
  `takenBy.blasts`; a contact hit adds to its type; a boss slam adds to
  `boss`. Use `hurtTower` directly with a built run.
- **Determinism:** the existing determinism checks (`grep -rln
  "determin" tests/`) must stay green; this change must not move any
  pacing number. Run `npx vitest run tests/pacing.test.ts` once to
  confirm (it's sim-adjacent).
- `tests/r2.test.ts` style: `mainCause` returns null under 40% and for an
  empty tally; `answersTo('bomber', ['arcane-bolt', 'scattershot'])`
  returns `['scattershot']`; `causeLine` reads as above for an enemy, the
  boss and a rule.
- `tests/save.test.ts`: a snapshot without `takenFrom` resumes with `{}`.

**Done when:** the prism fixture's Region 4 death shows "The Bomber did
most of the harm (8x%). Kill it far away, never at the wall. Scattershot
answers it." on the main results screen, and `npm run pacing -- --hours
1.5 --seed 1 --fast` prints the same run table as before.

### G4. A boss loss reads the same at 5% as at 95%

**Evidence.**

- The bot's Region 10: eight runs in a row end at wave 20, the
  Astrolabe (279:02 → 326:38), each ~8 sim minutes (Appendix B.1). Region
  12: four more. Region 4's first boss runs too.
- Each loss says only "{Boss} still stands." (`ui/results.ts:379–380`).
  The plateau line (R2 §4) compares *waves*, and every boss loss is wave
  20, so it says nothing either.
- The Map's card says "{Boss} · stands" (`ui/hub/map.ts:386–388`).
- The HUD already draws the boss's HP share (`hud.ts:366`), so the number
  exists during the fight; it's dropped at the end.

**Proposal** (*proposed* wording): "The Astrolabe still stands · 18% left
· closest yet". The Map: "The Astrolabe · closest 18%".

1. `src/meta/results.ts`, `BossResult` (`:39–45`):

   ```ts
   /** Its HP share when the run ended: 0 if it fell (playtest-fun G4). */
   hpLeft: number;
   /** True when it stood, closer to falling than any earlier loss to it. */
   closest: boolean;
   ```

2. `src/meta/profile.ts:53`: `bosses: Record<string, { kills: number;
   fastest: number | null; closest?: number }>`. `closest` is the lowest
   `hpLeft` a standing boss has ended a run at. Optional: no save rung.
3. `bankRun`, the `else if (run.boss && !rush)` branch (`:390–398`):

   ```ts
   const body = bossBody(run); // sim/systems/boss.ts:26; null once it fell
   const hpLeft = b.killedIn !== null ? 0 : body ? Math.max(0, Math.min(1, body.hp / body.maxHp)) : 1;
   const closest = b.killedIn === null && rec.closest !== undefined && hpLeft < rec.closest;
   if (b.killedIn === null) rec.closest = Math.min(rec.closest ?? 1, hpLeft);
   boss = { id: b.id, killedIn: b.killedIn, first, hpLeft, closest };
   ```

   `body` is null for a standing boss only in odd cases (the Hollow
   King's crown dead and his court alive); 1 is the safe reading. Note it
   in the comment.
4. The preview summary at `:576`: `hpLeft: 0, closest: false`.
5. `ui/results.ts:379–380`: when it stood, `${name} still stands ·
   ${pct(b.hpLeft)} left${b.closest ? ' · closest yet' : ''}`. Use
   `Math.max(1, Math.ceil(x * 100))` so a sliver never reads 0%.
6. `ui/hub/map.ts:386–388`: when `rec` exists with `kills === 0` and
   `rec.closest !== undefined`: `${boss.name} · closest ${pct}`.

**Tests.** A new `describe` in `tests/r2.test.ts` (or a new
`tests/boss-near.test.ts`), banking runs built as `tests/q4.test.ts`
does:

- a run that fell with its boss at 40% → `hpLeft` 0.4, `closest` false,
  `profile.bosses[id].closest` 0.4;
- a second at 20% → `closest` true, record 0.2;
- a third at 30% → `closest` false, record stays 0.2;
- a kill → `hpLeft` 0 and the record unchanged.

**Done when:** losing to a boss twice shows the share left both times
and "closest yet" on the closer one, and the Map card shows the record.

---

## 4. Choices

### G5. The draft is a stat bump for most of the first 90 minutes

**Evidence.**

- The design says "every level-up is a choice that changes what the
  tower does" (`docs/draft.md`, first paragraph).
- **First run:** one weapon slot and two passive slots
  (`run.weaponSlots` 1, `run.passiveSlots` 2; `BALANCE.slots`). By level 3
  both passive slots were full; from level 4 on, every hand was "+% of
  something I already have". Run 2's five hands (suggested card taken):
  `Precision|Arcane Bolt|Fortify`, `Haste|Precision|Fortify`,
  `Haste|Mending|Fortify`, `Mending|Insight|Power`, `Haste|Power|Arcane Bolt`.
- **Passives:** 13 of the 16 are a flat stat (`content/passives.ts:15–119`).
  Greed (a growing bonus), Velocity (pierce at 3 and 5) and Conduit are
  the only ones with a twist.
- **Weapon levels:** most are "+1 count", "+30% damage" or "+X% speed"
  (`content/weapons.ts:30–216`). The few that change behaviour come late
  (Chain Lightning's stun at 5, Mortar's bomblets at 5, Sunlance's
  burn-through at 4).
- **Slots grow slowly** (pacing seed 1): a second weapon at 7:42
  (Scattershot brings the slot, `forge.ts:201`), a third passive at
  42:04, a third weapon at 107:00.
- **The first rule-changing card is an evolution:** Alchemy is sealed by
  the Bog Mother and costs 2 000 (`forge.ts:240–242`); the bot bought it
  at 81:02 (after run 31) and evolved at 84:13. `docs/balancing.md` reads the first
  evolution median at 91:15. Anomalies come at ~147 min, fusions in Act 2.
- The Region 4 and Region 9 hands I played were the same: Power, Haste,
  Area, Fortify, Focus, Bulwark, a weapon level.

**Why it matters.** The draft is the run's main decision. When every
card is a number, the "best" card is a sum, and the suggestion is right
almost every time. Taking the suggestion, or the Tactician, stops being a
convenience and becomes the only sensible play.

**Proposal** (owner's call, §7 D3):

**G5a. The first evolution in the first hour** (*proposed*, M). Move
Alchemy's seal from the Bog Mother to the Gatekeeper and its cost
2 000 → 900 (`forge.ts:240–242`; numbers *proposed*, to be tuned).
Target: first evolution median 45–60 min.
- This is a power spike in Region 2, so read: `npm run pacing --
  --hours 3 --seeds 8` (P3, P4, I1a, I3, I6, W1, the first evolution
  median), `npm run pacing -- --hours 6 --seeds 8` (I1b), and I5 on
  4 seeds. Record the before/after table in `docs/balancing.md`, as each
  balance change there does.
- Read `src/content/lint.ts` first: seals and rings have lint rules.
- The `alchemy` explainer opens when Alchemy is owned
  (`meta/explainers.ts`, U3), so it moves with the node. Check
  `tests/explainers.test.ts` and `tests/r1.test.ts` (R1's system count
  will move a system from ~81 min to ~35–45 min: re-read R1).
- If 900 lands evolutions before the Gatekeeper's fall would allow,
  raise the cost, not the seal.

**G5b. A "turn" at weapon level 3** (*proposed*, L, content). Give each
of the first four weapons (Arcane Bolt, Scattershot, Chain Lightning,
Frost Ring) a behaviour at level 3 and move a number to where the
behaviour was. Example shape, not final: Arcane Bolt L3 "Bolts that kill
split into two"; Scattershot L3 "×2 knockback" (moved from L4); Chain
Lightning L3 "Stuns each enemy struck for 0.2 s" (moved from L5); Frost
Ring L3 "Frozen enemies shatter for 20% of their HP". Each new effect is
sim code and needs `npm run calibrate` (T2, `tests/calibration.test.ts`)
and the arsenal reading (I4). It needs its own plan; listed here so the
owner can choose between G5a and G5b, or both.

**G5c (optional, S).** Show a card's DPS change on offence cards ("+18%
DPS"). `scoreCard` already computes `buildDps(after) / buildDps(before) −
1` (`sim/suggest.ts:412–420`); export that ratio as `cardDpsGain(run,
card): number | null`. This makes number cards comparable at a glance but
doesn't add choices; it is QoL, not fun. Only if the owner wants it.

**Done when (G5a):** the 8-seed first-evolution median is 45–60 min and
every gate in the reading passes.

---

## 5. The long arc

### G6. Three walls where the same death repeats

**Evidence** (pacing seed 1, Appendix B.1; R2's own reading agrees: "Region
4 runs ~30 times at waves 9–15"):

| Wall | Runs before the first kill | Wall time | What the runs look like |
|---|---|---|---|
| Region 4, Ember Rift | 27 (79:49 → 134:25) | ~55 min | death waves 8–18, median 13; the best wave creeps 15 → 18 over 40 min |
| Region 6, Blight Heart | 20 (190:42 → 267:26) | ~77 min | death waves 8–20 |
| Region 10, the Orrery | 8 (279:02 → 326:38) | ~48 min | every run ends at wave 20, at the Astrolabe, ~8 sim min each |

Region 4's deaths are mostly Bombers: 79% (inspect seed 1) and 84% (by
hand) of the damage taken was blasts. A Bomber pack's blasts at the wall
did three times the tower's Max HP in one wave.

R2 added a held rift per region (Region 4's Ashen Anvil at run 12) and
the plateau line. Those fill the *timeline*; they don't change what each
death feels like. The same Bomber death 27 times is the wall.

**Proposal.**

1. Build G3 and G4 first. They turn each Region 4 death into a lesson
   ("Scattershot answers it") and each Region 10 loss into progress
   ("18% left · closest yet"). Then re-play the prism fixture's Region 4
   with a person and decide whether the wall still needs a change.
2. **Measure Region 4's blast share** (S):
   `npm run inspect -- --seeds 12 --frontier --fixture act1 --region 4`
   prints "hurt by" shares per run. Record the median blast share in
   `docs/balancing.md`.
3. If blasts are > 60% of the damage on most seeds, the owner picks (§7
   D4):
   - **(a) Blasts fall off with distance** from the wall: full at the
     wall, half at the blast's radius. This rewards exactly what the
     Bomber's text asks ("kill it far away") and what Scattershot's
     knockback and Frost Ring's slow do. Sim change at `combat.ts:2267`
     (`verb.radius` is already read there), with a `BALANCE` falloff
     number.
   - **(b) A cap per blast** at a share of Max HP (like Rampart's for
     contact, `tower.ts:52–55`).
   - **(c) Leave the Bomber**, and lean on G3's lesson.

   (a) and (b) move Forgeheart's first fall (I1a-like gate for Region 4,
   `docs/balancing.md` §Invariants) and I1b; read `npm run pacing --
   --hours 6 --seeds 8`.

**Done when:** G3 and G4 are built, a person has re-played the wall, and
the owner has chosen in D4.

### G7. The free plan ends right before the longest wall

**Evidence.** Free is Regions 1–3 (`meta/plan.ts:24`, `FREE_REGIONS =
3`; `docs/monetization.md`). The Prism (Region 3's boss) falls at ~79 min
(pacing seed 1). The first paid region is Ember Rift: the 55-minute,
27-run Bomber wall (G6). A player who just paid meets the dullest hour in
the game first. That is the hour most likely to turn into a refund or a
1★ "paid and got stuck".

**Proposal** (owner's call, §7 D5):

- **(a)** Keep the gate, and make G6's Region 4 work the first priority
  after G3/G4.
- **(b)** Move the gate to after Region 4 (`FREE_REGIONS = 4`), so the
  wall is met before paying, and the first paid hour is Region 5 (also
  long, but shorter: 47 min to the Hollow King).
- **(c)** Leave it.

This plan proposes **(a)**. (b) is a business call outside this plan's
scope; if chosen, `docs/monetization.md` and `plans/monetization.md`
need the change, and `tests/plan.test.ts` pins `FREE_REGIONS`.

### G8. 1× speed for the first ~13 minutes

**Evidence.** Overdrive (×2) is ring 1, 30 shards, but sits behind
`fortune-xp` in the Engineering branch (`forge.ts:330–332`). The bot
bought it on run 6 (13:22); runs 1–6 played at 1×. At 1×, Region 1's
first waves are a few Grunts walking across a large dark oval, the first
kill takes ~10 s, and a run holds about five drafts in two minutes.

**Proposal** (owner's call, §7 D6):

- **(a)** *Proposed:* after the first run, point the results' *Next
  upgrade* line at Overdrive whenever it's affordable and not owned, so
  the player finds it on run 2 or 3. The line comes from `nextGoal`
  (`meta/forge.ts:191`, which calls `FORGE_WEB.nextGoal`; `meta/goals.ts:42`
  reads it for the hub, and U2 made both lines links). Add the Overdrive
  case in `meta/forge.ts#nextGoal` before it defers to the web, so the
  web's own rule is unchanged. Pure meta, but the pacing tool's I3 reads
  the next node ("every results screen shows a node at ≥ 50%"): run
  `npx vitest run tests/pacing.test.ts tests/goals.test.ts`.
- **(b)** Link Overdrive to the root, so it's visible on the first Forge
  visit (`links: ['fortune-xp']` → the root's id). Changes the web; read
  `content/lint.ts` and run `tests/forge.test.ts`.
- **(c)** ×2 from the start. Pacing measures wall time, so P3 and I1a
  would read faster; their bands would need re-reading.

**Done when:** on a fresh profile, a person who follows *Next upgrade*
owns ×2 by run 3.

---

## 6. Small frictions

### G9a. A rift choice that can't help (sim, tiny)

*Stillness*'s second choice, "The ultimate fills now, then charges no
more for two waves", is offered with the ultimate already full; the panel
shows **"Ultimate 100% → 100%"** and the choice is pure cost
(`content/rifts.ts:47–55`). `riftLegal` (`sim/systems/rifts.ts:312–357`)
groups `'ult'` with the always-legal kinds (`:347`).

**Fix.** Give `'ult'` its own case:

```ts
case 'ult':
  if (f.charge > 0 && run.ult.charge >= 1) return 'The ultimate is already full';
  break;
```

The panel already greys out an illegal choice with its reason
(`ui/rift.ts:162`). The bots pick rifts through the same legality, so
this can move a seed's rift outcome: run `npx vitest run
tests/rifts.test.ts tests/pacing.test.ts`.

**Test.** `tests/rifts.test.ts`: with `run.ult.charge = 1` and a
Stillness rift, `riftLegal(run, 1)` is the reason; at 0.5 it's null.

### G9b. The rift's accept row has no verb (UI)

The choices are buttons but read as plain cards; the only thing that looks
like a button is **Leave it**. In `ui/rift.ts:143–158`, add a small
`<span class="rift-choice-take">Take</span>` at the row's end (hidden when
`b.disabled`), styled as the draft card's action affordance. AGENTS.md
asks for a verb on every button.

### G9c. A tap meant for the ultimate lands on the results (UI)

At my first death I tapped *Nova* as the tower fell; the tap landed on
the results' *Next upgrade* row, which sits where the Nova button was,
and opened the Forge. In `Results.show()` (`ui/results.ts:344`), make
the screen inert for a moment:

```ts
this.root.inert = true;
window.setTimeout(() => { this.root.inert = false; }, RESULTS_GUARD_MS); // 450, proposed
```

Export `RESULTS_GUARD_MS` and pin it in a test (`> 0 && < 1000`). Keep
the auto-restart countdown as is: it starts after the guard either way.

### G9d. Act 1's tagline in Act 2 (copy)

The hub still says "The Blight is closing in. Hold the light." after the
Blight has fallen (`ui/hub/hub.ts:203`). *Proposed:* once
`bossDown(profile, 'blight')` (`meta/collection.ts:28`), "The Blight has
fallen. Past it, the Wake." Set the text in the hub's render, not the static markup. A pure
`hubTagline(profile): string` in `ui/hub/hub.ts`, tested in
`tests/collection.test.ts` or a new test.

### G9e. Late Forge: fifteen taps for fifteen levels (UI, M)

The bot's run 117 bought "Sharpened ×15, Stoneworks ×15, Quick Hands
×13, …": a person does that one tap at a time. The Foreman (`docs/idle.md`
§The Foreman) buys a pinned list, but only what's pinned. *Proposed:* a
long-press on *Upgrade* (`ui/hub/forge.ts:548`; reuse `ui/longPress.ts`)
buys as many levels as are affordable, up to 10, with one toast. Pure
helper `affordableLevels(profile, node, cap): number` in `meta/forge.ts`,
tested in `tests/forge.test.ts`.

### G9f. Crit numbers pile up late (render, S)

In Act 2, crit numbers overlap into unreadable stacks ("113K" over
"64.4K"). They're crits only, merged per spot, capped at 40
(`render/effects.ts:71`, `:318–333`). *Proposed:* Settings › Display
"Damage numbers: On / Big hits / Off"; "Big hits" shows a crit only above
5% of the current wave's body HP. Lowest priority here.

---

## 7. Owner's decisions

| # | Question | Options | Proposed |
|---|---|---|---|
| D1 | The light-fails beat (G1b) | slow motion + ult toast at 25% HP; HUD pulse only; none | Slow motion + toast |
| D2 | Quiet waves (G2) | (a) hurry ×2 while calm, a setting, default On; (a) default Off; (b) waypoint starts; accept | (a), default On |
| D3 | Draft variety (G5) | (a) Alchemy at the Gatekeeper, cheaper; (b) level-3 turns; both; neither; (c) DPS readout | (a) now, (b) as its own plan |
| D4 | Region 4's Bombers (G6) | (a) blast falloff by distance; (b) blast cap; (c) leave, rely on G3 | Measure first; then (a) if blasts > 60% |
| D5 | The paywall's placement (G7) | (a) keep it, fix Region 4 first; (b) free through Region 4; (c) leave | (a) |
| D6 | The first minutes at 1× (G8) | (a) *Next upgrade* points at Overdrive; (b) link it to the root; (c) ×2 from the start | (a) |
| D7 | Cause line wording (G3) | as written; shorter ("Bombers: kill them far away"); in Run details only | As written |

---

## Appendix A. How to repeat this playtest

**Profiles.** From the hub (not mid-run), in the browser console. This
overwrites the save; the dev server's port gives each origin its own
save, so a fresh port is a fresh profile.

```js
const fx = await (await fetch('/tools/fixtures/frontiers.json')).json();
const p = fx.find((e) => e.boss === 'prism' && e.seed === 1).profile; // or 'blight', 'gatekeeper', …
const { seal } = await import('/src/meta/save/seal.ts');
const { importProfile } = await import('/src/meta/save/transfer.ts');
tower.replace(importProfile(seal(JSON.stringify(p)))); // reloads the page
```

A fixture is the bot's profile, so it has read no explainers and every
first-time card fires in its first run. Mark them read before playing:

```js
const { EXPLAINERS } = await import('/src/content/explainers.ts');
for (const e of EXPLAINERS) if (!tower.profile.tutorial.explained.includes(e.id)) tower.profile.tutorial.explained.push(e.id);
for (const k of Object.keys(tower.profile.tutorial)) if (typeof tower.profile.tutorial[k] === 'boolean') tower.profile.tutorial[k] = true;
```

**A casual player.** Takes the suggested card and logs each wave's HP.
Paste after the run starts:

```js
window.__waves = []; window.__done = null;
window.__picker = setInterval(() => {
  const r = tower.run; if (!r) return;
  const s = document.querySelector('.draft:not([hidden]) .draft-card.is-suggested') || document.querySelector('.draft:not([hidden]) .draft-card');
  if (s && r.draft) s.click();
  const last = window.__waves.at(-1);
  if (!last || last.wave !== r.wave) window.__waves.push({ wave: r.wave, t: Math.round(r.time), hp: Math.round(r.tower.hp), max: Math.round(r.stats.maxHp) });
  if (r.outcome && !window.__done) window.__done = { wave: r.wave, t: r.time, taken: r.takenBy };
}, 300);
```

The tower sits at the origin: distance to it is `Math.hypot(e.x, e.y)`.
`tower.devSpeed = 6` speeds a run up; the browser pane throttles while
hidden, so keep it visible when timing matters.

**Per-wave damage.**

```bash
npm run inspect -- --frontier --fixture act1 --region 4 --seed 1
```

The table's `taken` and `hp` columns are Appendix B.2's.

---

## Appendix B. Raw readings

### B.1 `npm run pacing -- --hours 6 --seed 1 --fast` by region

| Region | Runs | First → last | Death waves, in order | Boss kills at |
|---|---|---|---|---|
| 1 | 21 | 0:00 → 303:42 | 12 10 14 11 14 16 15 18 16 18 20 15 22 23 24 31 40… | 29:12 … |
| 2 | 17 | 32:27 → 173:32 | 13 14 12 16 16 16 18 16 18 20 19 21 29 30 29 31 34 | 67:28 … |
| 3 | 9 | 71:18 → 249:43 | 14 14 22 31 28 20 25 29 30 | 75:59 … |
| 4 | 36 | 79:49 → 274:42 | 10 8 15 12 15 11 12 13 12 13 11 12 11 17 11 14 13 10 17 17 13 16 14 14 14 17 18 21 … | **134:25** … |
| 5 | 21 | 140:15 → 344:22 | 11 13 18 15 17 14 14 14 17 14 15 18 10 21 … | 187:37 … |
| 6 | 21 | 190:42 → 318:20 | 8 11 10 10 11 13 17 12 12 16 15 16 20 18 20 20 19 20 20 23 39 | **267:26**, 318:20 |
| 9 | 1 | 270:37 | 36 | 270:37 |
| 10 | 10 | 279:02 → 351:38 | 20 20 20 20 20 20 20 20 32 20 | 326:38 |
| 12 | 4 | 340:50 → 359:10 | 20 20 20 20 | — |

Verdicts: P3 26:57, I1a 31:54, I1b 270:03, I3, I6 (8:22 / 8:10), W1 all
PASS; R1 FAIL (`6 3 12 1 2 4 0 1 0 2 1 0` systems per 15 min). Slots:
second weapon 7:42, third passive 42:04, third weapon 107:00. First
evolution 84:13, first anomaly 146:50.

### B.2 Inspect, frontier profiles: damage taken / Max HP per wave

```
R2 s2  w1–14: 0 · w15 46/362 · w16 61 · w17 34 · w18 182/368 · w19 312/211 · w20 548/368 · w21 561 → fell
R2 s3  w1–4: 0 · w5 26/220 · w6 69/198 · w7 11 · w8 341/220 → fell
R4 s1  w1–2: 0 · w3 60/533 · w4 0 · w5 137 · w6 69 · w7–8: 0 · w9 608/533 · w10 1137 · w11 → fell (carried 4,5,5,10)
R4 s2  w1–9: ≤7 · w10 62/914 · … · w15 794 · w18 1261 · w20 3515 · w21 2083 · w22 → fell
R4 s3  w1–4: 0 · w5 471/462 · w6 137 · w7 0 · w8 163 · w9 168 · w10 1299/462 → fell
R6 s2  w1–19: 0 · w20 4184/5524 (boss) · w21–25: 0 · w26 89 · w27 1880 · w28 16394/5524 → fell
R6 s3  w1–4: 0 · w5 73/1061 · w6 109 · w7 148 · w8 272 · w9 3242/1061 → fell
```

### B.3 The hand-played runs

| Run | Profile | Result | Notes |
|---|---|---|---|
| Fresh, run 1 | new, 1× | wave 9, 1:52, 32 shards | 150 HP (first-run ward); 4 drafts; HP 96 → 0 in ~5 s; Nova tap went through to the results (G9c) |
| Fresh, run 2 | new, 3× dev | wave 10, 2:00 | 100 HP (ward gone); 5 drafts, all stat cards (G5) |
| prism s1, Region 4 | Arcanist, Bolt + Sunlance | wave 9, 2:01, 5.20K | Split Sky taken; 445/445 at wave 9's start, dead 14 s later: blasts 1 317, contact 242 (G1, G3) |
| blight s1, Region 9 | five weapons | overtime +14 (wave 34), 8:25 sim | full HP waves 1–31, Carillon included; 23 drafts; Stillness offered "Ultimate 100% → 100%" (G2, G9a) |
