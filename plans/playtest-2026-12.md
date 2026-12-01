# Playtest, December 2026: what broke, what dragged, what to fix

**Status:** 2026-12-01, built with every *proposed* option in §6 (D1 (a),
D2 compact card, D3 under pause, D4 dot, D6 copy only, D7 Forge on run 1).
F2 is measured (`docs/balancing.md`, "Playtest 2026-12"): the bot's beaten
Thunderhead is a real fight, so D5 stays open. Departures from the text:
`--hud-top-clear` is measured by the HUD (`ui/hud.ts#watchTop`), not a
fixed calc, so a boss or Stored Light bar moves it too; B7 holds the toasts
while a draft is open (the plan's fallback: a clipped band cut toasts, and
the compact band covered the first row too); the first run's ward also
needs the first draft untaught, so inspect's veterans never wear it; and a
hub explainer no longer rides into a resumed run (found while checking B3).

**Where this comes from:**

- About an hour of play on the dev server (`npm run dev`, `main` at
  `1a5be8e` plus the uncommitted Night Watch II change), driven in a
  headless Chromium at 375×812 (Playwright, `deviceScaleFactor` 1, touch
  on). Appendix A explains how to set this up and how to load later
  profiles.
  - A fresh profile: four Region 1 runs, the first Forge visits, the
    Collection and the home view.
  - `tools/fixtures/frontiers.json`, *gatekeeper* seed 1: a Region 2
    run, the Map, Feats, the first rift and the first elite aura.
  - `tools/fixtures/wake-frontiers.json`, *thunderhead* seed 1: a full
    Stormcrown run with its boss, every Act 2 view, settings and
    welcome back.
  - Size sweep: 360×640 at 100% and 130% text, 768×1024, 1280×800.
- Readings taken for this draft:
  - `npm run typecheck`: clean. `npx vitest run`: 59 files, **1238
    passed**.
  - `npm run pacing -- --hours 6 --seeds 4 --fast`: P3 26:54, P4 31:52,
    I1a 4/4, I1b 267:50, I6 4/4 and 4/4, W1 4/4. **R1 0/4** (new
    systems per 15 min, median: `5 3 11 1 2 3 2 1 0 2 1 1`).
  - `npm run pacing -- --hours 0.6 --seed 1` and `--seed 2`: run tables
    for the first 35 minutes (§3.2).
  - `npm run inspect -- --seeds 40` (active policy, no Forge) and
    `--seeds 30 --bare`: the first run's spread (§3.1).
- The browser console logged **no errors and no warnings** in the whole
  session. A reload mid-run resumed the run at its wave-start snapshot,
  as designed.

**How to read this:** §1 is the summary and the order of work. §2 is bugs
(wrong output, overlap, broken layout). §3 is fun and pacing. §4 is UX and
copy. §5 is accessibility. §6 lists the owner's decisions. Each item has an
ID, the evidence, the proposal with file:line anchors (checked against
`1a5be8e`), the tests, and when it's done.

**Already planned elsewhere (not re-planned here):** the systems flood
in the first hour is `plans/review-risks.md` R1; §3 of R1 (the Forge
shopping list) is still open. The Region 1–2 plateaus are R2. This plan
only adds new evidence to those two (§3.2, §4.4).

---

## 0. What worked (keep it)

- **The core loop reads at once.** First kill in under 3 s, first draft
  at about 10–15 s, a clear results screen, and a Forge that opens on a
  few nodes and spreads out as you buy.
- **Nothing crashed.** No console errors in about an hour across three
  profiles, three form factors and every hub view. Resume from snapshot
  works.
- **The opening draft** (*Opening · 1 of 6*, *Take all 6 suggested*)
  handles a long backlog well, and the rift choice panel and welcome
  back card are clear.
- **Act 2's views** (Pacts, Contracts, the Daily Omen, Tactics,
  Constellations, the Abyss on the Map) all render and read well at
  375×812.

---

## 1. Summary

### 1.1 Findings by severity

| ID | Finding | Kind | Size |
|---|---|---|---|
| B1 | HUD shows **221 / 220** HP (more than max) for a whole run | Bug | S |
| B2 | A draft with 4–6 cards overflows a 360×640 phone, and its title collides with the HUD's top bar (even at 375×812) | Bug, layout | M |
| B3 | Story cards ("The way down", "The light returns") fire on a blind 2.4 s timer. They close any open explainer, stack over Settings, and can land on a running arena | Bug | S |
| B4 | In-run explainers (first rift, first aura) open on top of an open draft. The rift one says "tap it" while the rift button reads *After draft* | Bug | S |
| B5 | The zoom **+ / −** column sits on the arena's right flank at mid-height: wave 1 spawns there, and a Wake boss fought under it | UX bug | S |
| B6 | NEW + SUGGESTED pills overflow the card (135.7 px of pills in a 111.7 px card) and are clipped at 375×812 | Bug, layout | S |
| B7 | Desktop (`expanded`): a toast covers the 5th draft card | Bug, layout | S |
| F1 | 6 of 40 first runs end at wave 4–5 in under a minute (target 90–180 s); the CI check reads 3 seeds | Fun, pacing | S–M |
| F2 | A beaten Wake boss is an 8-minute fight that never takes the tower below 99% HP | Fun | M (measure first) |
| U1 | Results: Run again / Forge float mid-screen and move between runs; the Next upgrade row starts hidden under them | UX | S |
| U2 | *Next goal* and *Next upgrade* name a Forge node but can't be tapped. The late Forge has 127 nodes | UX | M |
| U3 | Explainers teach systems long before the player meets them (Alchemy about 80 min early; keystones and seals on the first Forge visit) | UX, copy | S |
| U4 | The aura explainer says "worth killing first", but the player can't pick targets | Copy | S |
| U5 | The results list tags cards *seen* in a draft as "NEW PASSIVE" / "NEW WEAPON", which reads as a gain | Copy | S |
| U6 | Sub-views (Pacts, Contracts, Omen, Tactics) stack **Done** and **Begin run** as two full-width buttons; Contracts shows 2.5 cards | UX | S |
| U7 | Home at 360×640 / 130%: the Next run card and the four chips start under Begin run; the stat values touch ("2.55M20 · +17") | UX | S |
| U8 | Forge buy button shows only the price, with no verb on screen | UX | S |
| A1 | The Forge and Constellations webs can't be used by keyboard or screen reader | Accessibility | M |
| A2 | Web level labels render at about 9 px at the fit zoom (below the 12 px floor) | Accessibility | S |

### 1.2 Order of work

1. **Bugs, cheap and certain:** B1, B3, B4, B6, U5. Each is one file
   and a test. No sim or pacing impact.
2. **Layout:** B5, B2, B7, U1, U6, U7. Check each at 360×640, 375×812
   and 412×915 at 100% and 130%, and on `expanded` (Appendix A).
3. **Navigation and copy:** U2, U3, U4, U8.
4. **Accessibility:** A1, A2.
5. **Fun and pacing:** F1 (after §6 D1), then F2 (measure first). These
   touch the run's config and need the pacing gates (`docs/balancing.md`).

Items in steps 1–4 never reach `src/sim/` or `RunConfig`. Per the
owner's standing note, they need typecheck and targeted tests only, no
pacing runs.

---

## 2. Bugs

### B1. HP reads 221 / 220

**Evidence.** Region 2 run on the *gatekeeper* fixture: the HP bar read
`221 / 220` from wave 1 to the run's end. In the page,
`tower.run.tower.hp` and `tower.run.stats.maxHp` were both
`220.00000000000003` (float noise from the stat multiplications).
`src/ui/hud.ts:301` formats them differently:

```ts
setText(this.hpText, `${formatNumber(Math.ceil(hp))} / ${formatNumber(Math.round(max))}`);
```

`Math.ceil` takes 220.00000000000003 to 221, and `Math.round` takes it
to 220. `src/ui/rift.ts:47` and `:51` have the same `Math.ceil(hp)` on
the rift's HP preview ("HP 221 → …" at full health).

**Proposal.** One helper in `src/core/format.ts` (core imports nothing,
so `ui/` can use it):

```ts
/**
 * HP as the HUD shows it: rounded up, so a sliver left never reads 0, but
 * never above the rounded max (float noise in `maxHp` made 220 read 221).
 */
export function hpShown(hp: number, max: number): number {
  return Math.max(0, Math.min(Math.ceil(hp - 1e-9), Math.round(max)));
}
```

- `src/ui/hud.ts:297–301`: `formatNumber(hpShown(hp, max))` in place of
  `formatNumber(Math.ceil(hp))`.
- `src/ui/rift.ts:47` and `:51`: `hpShown(hp, max)` and
  `hpShown(after, max)`.

**Tests.** A new `tests/format.test.ts`, or add to an existing
`core/format` test if one exists (`grep -rn "formatNumber" tests/`):
- `hpShown(220.00000000000003, 220.00000000000003) === 220`
- `hpShown(0.2, 100) === 1`
- `hpShown(0, 100) === 0`
- `hpShown(-5, 100) === 0`
- `hpShown(99.01, 100) === 100`

**Done when:** a Region 2 run on the *gatekeeper* fixture reads
`220 / 220` at full health; the test passes.

### B2. The many-card draft overflows small phones and covers the HUD's top bar

**Evidence.**

| Stage | Text | Cards | What happens |
|---|---|---|---|
| 375×812 | 100% | 5 (*Opening*, thunderhead fixture) | Title box at y 70–97 overlaps the HP bar (y 60–74) and covers the region line |
| 360×640 | 100% | 4 | Content 748 px tall in a 640 px panel: Reroll / Take all / Pause sit below the fold; the title overlaps "Wave 2 / 20" |
| 360×640 | 130% | 5 | Content 939 px; actions at y 692–796 (off screen); the second row of cards is cut; names break as "Lightnin g", "Moonbla de" |

`.draft` (`src/styles/main.css:1849–1866`) reserves
`--hud-bottom-clear: 140px` at the bottom but only `var(--space-4)` at
the top. Once content outgrows the stage, `justify-content: safe
flex-end` starts it at the very top, under the HUD's top bar (wave, HP,
region, shards: about 110 px). `.draft-row.is-many .draft-card` keeps a
196 px floor (`main.css:1918–1921`), so two rows alone need 400 px.
`tests/r7.test.ts:73–84` pins "a tall draft scrolls", which still holds,
but the sweep that set it used three cards.

The mid-word breaks may come from the headless Chromium build lacking
hyphenation data (`.draft-card-name` has `hyphens: auto`,
`main.css:2064–2073`, and `index.html` has `lang="en"`). Check this on
an Android WebView before treating it as a bug.

**Proposal** (*proposed*; see §6 D2):

1. **Top clearance.** Add `--hud-top-clear` next to
   `--hud-bottom-clear` in `.draft` and use it in `padding-top`. Value:
   the bottom edge of `.hud-top` (or whatever holds Wave/HP/region; read
   `src/ui/hud.ts:100–130` for the class). Measure it once at 375×812
   and 100% text; it should be about 110 px. Scale it with text size,
   e.g. `calc(72px + 30px * var(--text-scale))`, and re-measure at 130%.
   With the title kept clear of the bar, a tall draft still scrolls (R7
   holds) and never covers HP.
2. **A compact card on short stages.** On a compact form whose stage
   is under 740 px tall, for 4+ cards (`.is-many`, `.is-quad`):

   ```css
   @media (max-height: 740px) {
     :root[data-form='compact'] :is(.draft-row.is-many, .draft-row.is-quad) .draft-card { min-height: 150px; }
     :root[data-form='compact'] :is(.draft-row.is-many, .draft-row.is-quad) .draft-card-kind { display: none; }
     :root[data-form='compact'] :is(.draft-row.is-many, .draft-row.is-quad) .draft-card-icon { width: 28px; height: 28px; }
   }
   ```

   `data-form` is `'compact' | 'medium' | 'expanded'`
   (`src/app/formFactor.ts:20`); `<html data-form="compact">` was
   confirmed in the browser at 375×812. The kind line ("NEW
   PASSIVE") goes because the icon tile's colour already says weapon
   (arcane) or passive (gold).
3. **Long-press stays the way to read the full text** (`docs/ui.md`
   §Draft), so a clipped effect line is acceptable at 130% on 360×640.
   A clipped name or a hidden action row is not.

**Tests.** Extend `tests/r7.test.ts` with the `rule()` helper (it reads
`main.css`):
- `.draft`'s `padding` uses `--hud-top-clear`.
- A `max-height` media rule lowers `.is-many` cards' `min-height`.

**Check by hand** (Appendix A): the thunderhead fixture's *Opening ·
1 of 6* (5–6 cards) at 360×640 and 375×812, 100% and 130%:

- The title never overlaps the HP bar.
- At 100%, Take all is on screen without scrolling.
- At 130%, the panel scrolls and the actions are reachable.

**Done when:** those checks pass and the R7 tests are green.

### B3. Story cards fire on a blind timer

**Evidence.** On the thunderhead fixture, I left the results and opened
Settings within about 2 s. "The way down" then appeared **on top of the
open Settings panel**: two glass panels, with the sliders showing
through the story text.

`src/app/App.ts:559–565` (`abyssOpens`) and `:571–583` (`ending`) call
`window.setTimeout(() => this.modal.show(…), 2400)` with no check when
the timer fires. `Modal.show` (`src/ui/modal.ts:31–32`) first calls
`this.close()`, so the story card also **silently closes** any open
modal. The Map's first-visit explainer opens on that same hub entry
(`App.explain`, `:1279–1290`). When the story replaces it, its *Got it*
never runs and the explainer is never marked read. And `simSpeed`
(`:707–720`) never checks `modal.open`. If the player taps Begin run
inside those 2.4 s, the card lands on a running arena that keeps playing
under it. That last path follows from the code; I didn't reproduce it.

**Proposal.** Queue the story instead of timing it out blind:

```ts
// App fields
/** A story card waiting for a free hub (B3): the Act 1 ending or the Abyss's opening. */
private story: { title: string; body: string; buttons: ModalButton[]; at: number } | null = null;
```

- `ending()` and `abyssOpens()` set `this.story = { …, at:
  performance.now() + 2400 }` in place of `setTimeout`. Keep the 2.4 s
  so the Map's light can spread first.
- A new `private showStory(): void`, called from `frame()` next to
  `showRunCard` (`App.ts:1036`). It returns early unless all of these
  hold: `this.story`, `performance.now() >= this.story.at`,
  `this.screen === 'hub'`, `!this.modal.open`, `!this.settings.open`.
  Otherwise it shows the card and sets `this.story = null`.
- Ordering with explainers: `explain()` also returns while a modal is
  open (`:1279`), so whichever comes first is shown and the other waits.
  *Proposed:* the story goes first. In `explain()`, add
  `|| this.story !== null` to the early return so the hub's explainer
  card waits for the story card.

**Tests.** `tests/screens.test.ts` (or wherever App-level flows are
tested; `grep -rn "new App\|leaveResults" tests/`). If App can't be
built in the node environment, move the gating into a pure function,
`storyReady(now, story, screen, modalOpen, settingsOpen): boolean`, in
`src/app/screens.ts` and test that.

**Done when:** the story card never appears while Settings or another
modal is open, or during a run; the Map explainer, if shown, is marked
read on *Got it*.

### B4. Run explainers open over an open draft

**Evidence.** *gatekeeper* fixture, Region 2:

- The first rift appeared while a draft was open. The card "A rift
  has opened: tap it before it closes…" came up over the draft (two
  layers, the draft dimmed underneath).
- The rift button behind it read *After draft* and couldn't be tapped.
- Later, the "Elite auras" card did the same over another draft.

`showRunCard` (`src/app/App.ts:1304–1305`) waits for `paused`,
`modal.open`, `settings.open` and `outcome`, but not for an open draft
or a rift being chosen.

**Proposal.** In `showRunCard`'s guard, add `|| run.draft !== null ||
run.rift?.phase === 'choosing'`. The queue (`this.runCards`) already
holds the card until the next frame where it can show. A rift stays
"shown" for 20 sim-seconds, and a draft runs the arena at 15%, so the
rift is still there when the card appears.

**Tests.** Same place as B3. If App isn't testable, extract the guard
as `runCardReady(run, paused, modalOpen, settingsOpen): boolean` and
test it: false while `run.draft` is set, true once it's null.

**Done when:** on the gatekeeper fixture's first Region 2 run, the rift
card appears only after the draft closes and the rift button is live
beneath it.

### B5. The zoom column sits where enemies arrive

**Evidence.**

- At 375×812 the `+ / −` column covers x 315–363, y 362–450, the right
  flank of the tall oval at mid-height.
- Wave 1 spawns there on purpose: `rollWave` spawns the opening wave at
  "the ends of the light's short axis: the flanks on a tall light"
  (`src/sim/systems/waves.ts:221–227`).
- The Thunderhead fought for its first minute at x ≈ 776 world units,
  under the "−" button, with its damage numbers piled on "+" (shots
  `boss2`, `after_boss`).
- The `expanded` form already moved the column for this reason ("not
  at mid-height: the rim's ends are there", `main.css:4357–4362`).

**Proposal** (*proposed*, §6 D3). Do the same on `compact` and
`medium`. Put the column under the pause button in the top-right corner,
which on a tall oval sits outside the light:

```css
.hud-zoom {
  position: absolute;
  right: max(var(--space-3), var(--safe-r));
  top: calc(max(var(--space-3), var(--safe-t)) + var(--hud-top-clear, 110px));
  transform: none;
  /* rest unchanged */
}
```

Use B2's `--hud-top-clear` if it's defined on a shared ancestor;
otherwise give the HUD its own variable. Then the `expanded` override
(`main.css:4357–4362`) can be deleted if it matches. Check the HP bar and
shards chip at 130%: the column must start below them. Also check
`.toasts` (`main.css:2569–2572`, `top: … + 132px`): the toasts would then
start beside the column, so move the column below the toasts' band or
narrow `.toasts` with `right: calc(var(--space-4) + var(--control-h-sm) +
var(--space-2))` on compact.

**Tests.** `tests/touch-targets.test.ts` and `tests/z-index.test.ts`
already cover the buttons. Add one `r7.test.ts` assertion that
`.hud-zoom` has no `top: 50%`.

**Done when:** wave 1 of a Region 1 run and a boss at the rim are never
under a HUD button at 375×812 and 360×640.

### B6. NEW and SUGGESTED overflow the card

**Evidence.** First draft of a fresh profile, 375×812, 100%: Arcane
Bolt wore both pills. `.draft-card-head` measured **135.7 px** inside a
**111.7 px** card, so both ends were clipped ("EW SUGGESTEI"). R7 capped
each pill at the card's width (`main.css:1958–1965`;
`tests/r7.test.ts:86`), but not the two together.

There is a second problem: "NEW" (never seen before,
`src/ui/draft.ts:319`, `isNew: !view.seen(…)`) sits right above the
kind line "NEW PASSIVE" (not yet held this run). Two different "new"s
on one card.

**Proposal** (*proposed*, §6 D4): when a card is both new and
suggested, drop the NEW pill and mark newness with a 6 px dot before the
kind line instead.

- `src/ui/draft.ts:418–430` (`cardFace`): render the `draft-card-new`
  pill only when `isNew && !suggested`. When `isNew && suggested`, add
  the class `is-first` to the card element.
- CSS, next to `.draft-card-new` (`main.css:2003`):
  `.draft-card.is-first .draft-card-kind::before { content: ''; display:
  inline-block; width: 6px; height: 6px; margin-right: 4px;
  border-radius: 50%; background: var(--success); vertical-align:
  middle; }`
- `src/ui/specimen.ts:141–142` shows both pills together. Update it to
  match, so the specimen page stays an honest picture.

**Tests.** `tests/q3.test.ts` covers `isNew`
(`grep -n "isNew" tests/q3.test.ts`). Add a case: a suggested new card
has no `.draft-card-new` and has `.is-first`.

**Done when:** the first draft of a fresh profile shows "SUGGESTED"
whole at 375×812 and 360×640, 100% and 130%.

### B7. Desktop: a toast covers a draft card

**Evidence.** 1280×800 (`expanded`), *Opening · 4 of 6*: the toast "The
light holds" (x 925–1263, y 216–300) covered the top of the 5th card
(x 911–1080, y 287–482). `expanded` toasts sit top-right
(`main.css:4673–4679`); the draft is a centred row up to about 960 px
wide.

**Proposal** (*proposed*). While a draft is open, keep the toasts above
the cards. Clamp the `expanded` toasts' band to end above the draft's
row:
`:root[data-form='expanded'] .overlay-root:has(.draft:not([hidden]))
.toasts { max-height: calc(50vh - 260px); overflow: hidden; }`. If that
clips toasts badly, the fallback is to hold toasts while a draft is open
(`src/ui/toast.ts`: buffer in `show()` while a `holding` flag is set,
flush on draft hide).

**Done when:** at 1280×800 and 1024×768 no toast overlaps a draft card.

---

## 3. Fun and pacing

### F1. The first run can end in under a minute

**Evidence.**

- `npm run inspect -- --seeds 40` (active bot, no Forge): death wave
  median 9, run median 102 s. But **6 of 40 end at wave 4–5** (`w4×1
  w5×5`), and those take under 60 s. Under `--bare` (no drafts), 25 of
  30 end at wave 5 (median 56 s).
- In play, 3 of my 4 fresh-profile runs fell at wave 5 (53 s, 57 s,
  59 s), each within about 5 s of wave 5 starting. Run 3 went into wave
  5 at 90/120 HP. Wave 5 is Ashen Fields' Runner *introduce* beat with
  two packs (`src/content/regions.ts:32`).
- Caveat: my runs 2–3 ran at a dev sim speed of 10. The draft timer is
  wall time, so each timed-out draft cost about 15 sim-seconds at 15%
  speed. That overstates those deaths. Run 1, at 3×, still fell at wave
  5.
- The target is "first death after 1.5–3 min at wave 5–8"
  (`plans/rebuild.md` §7.2). The CI check (`tests/pacing.test.ts:50–56`)
  reads only the first three pacing profiles, and the comment there
  already calls the first run's length "the tutorial's to tune".

A sub-minute first run isn't fatal: the results screen and the Forge
still come next. But it ends abruptly, with no visible cause (Runners
arrive from the flanks, under the zoom column, B5), and it lands on 15%
of first impressions.

**Proposal** (*proposed*, owner's call in §6 D1). Three options,
cheapest first:

- **(a) A first-run ward.** In `buildRunConfig`
  (`src/meta/runConfig.ts:46`), when `profile.records.runs === 0`, push
  one StatMod of Max HP +50% into `mods`. This is the same shape as a
  Forge node's stat effect; check `StatMod` in `src/sim/stats.ts` or
  `src/content/types.ts` for the exact field names (`{ key: 'maxHp',
  pct: 0.5 }`, by analogy with the region surge in
  `src/content/regions.ts:37`). Put the number in `BALANCE` (say
  `BALANCE.tutorial.firstRunHp = 0.5`), never in code. This is meta
  only; the sim is unchanged.
- **(b) Soften the beat for everyone.** Wave 5 Runner packs 2 → 1 in
  `regions.ts:32`. This moves every Region 1 run, so P3, P4, I1a and I6
  must be re-read.
- **(c) Leave it,** and widen the CI check (below) so the floor is
  known.

Whichever option is chosen, change the test so it reads all eight
profiles' first runs: median ≥ 90 s and no more than one under 60 s.

**Gates** (sim-adjacent, so run them): `npm run pacing -- --hours 1.5
--seeds 8` (P3, P4, I1a, I6 first 2 h), and `npm run inspect --
--seeds 40` for the first run's floor. Record the before/after table in
`docs/balancing.md`, as each balance change there does.

**Done when:** the eight pacing profiles' first runs have median ≥ 90 s,
at most one under 60 s, and P3 and P4 still pass.

### F2. A beaten Wake boss is a long fight with no threat

**Evidence.** The *thunderhead* fixture (the bot's profile at that
boss's first fall) replayed Stormcrown:

- Results said **"The Thunderhead fell in 8:03"**.
- From the moment I measured until the boss fell, the tower's lowest
  HP was 41 206 of 41 589 (**99.1%**).
- Every draft screenshot from waves 1–20 showed full HP.
- The Map listed its fastest at 13:27 before this run.

The profile is past this boss, so this is the farming case, not the
first kill. Farming the frontier for shards is still most of Act 2's
play time.

**Proposal** (*proposed*; measure before building):

1. Measure. `npm run inspect -- --seeds 12 --frontier --fixture act1
   --region 13 --stop-boss` gives boss seconds and "what hurt" per seed.
   Run it again for regions 9–12 on the wake fixture (check the flag that
   picks `wake-frontiers.json`; see AGENTS.md §Commands). Record median
   boss seconds and the share of seeds where the tower never drops under
   90%.
2. If the median is over 4 minutes with no threat, the options for the
   owner (§6 D5) are:
   - A **"Shatter"** rule: after a boss's first kill, its HP in later runs
     scales down by the tower's lead (e.g. `min(1, 4 min ÷ projected
     seconds)`, read from the run's DPS at wave 20).
   - Let the speed toggle reach ×4 during a boss already beaten.
   - Accept it: overtime and its trophies are the farm, and the boss is
     the toll.

**Done when:** the measurement is in `docs/balancing.md` and the owner
has chosen.

### 3.2 New evidence for R2 (the Region 1 plateau)

The bot's first 35 minutes (`npm run pacing -- --hours 0.6 --seed 1`):
runs 3–9 (3:44–22:06) end at waves 14, 15, 14, 16, 14, 16, 16. Seed 2's
runs 3–9 end at 15, 15, 15, 13, 16, 17, 16. That is seven runs in a row
dying in the same three waves over about 18 minutes. The pacing reveals
fill this stretch (I6 passes), but a person sees "wave 15" seven times.
This is R2's subject; it's noted here only because the playtest felt it.
No new item.

---

## 4. UX and copy

### U1. Results: the buttons move, and the next upgrade starts hidden

**Evidence.**

- `.results` centres its column (`justify-content: safe center`,
  `main.css:1268–1275`). Run again sat at y 656, 629, 707 and 721 on
  four results screens at 375×812, depending on the list's length.
- A player who runs again by thumb has to hunt for the button each time.
- On the first run's results (7 rows), the sticky `.results-actions`
  (`main.css:1478–1488`) sat over **NEXT UPGRADE · Sharpened · Ready**,
  the one line that tells a new player what to do next. It showed only
  after scrolling.

**Proposal** (*proposed*):

- Anchor the actions to the bottom always. Keep `.results` centred, but
  give the last list element above the actions `margin-bottom: auto` so
  the actions sit at the stage's foot whatever the list's length.
  Simplest: `.results-actions { margin-top: auto; }`, plus `.results {
  justify-content: flex-start; }` with the hero block keeping its own top
  margin. Check that a long list still scrolls under the fade.
- Move `.results-next` (`src/ui/results.ts:233–238`) into
  `.results-actions`'s container, above the buttons, so it's pinned with
  them and never covered.
- On a profile's first results (`records.runs === 1`), make **Forge**
  the primary and Run again secondary (*proposed*). The first lesson is
  the Forge (§7.1 "First death → Forge"). One primary per screen still
  holds.

**Tests.** `tests/r7.test.ts`: `.results-actions` has `margin-top: auto`.
A results test that the first run's summary renders `.results-next`
inside the actions container.

**Done when:** Run again sits at the same y on every results screen at a
given size, and the next upgrade is visible without scrolling.

### U2. Make Next goal and Next upgrade go to their node

**Evidence.** The thunderhead fixture's home said "Next goal · Forge:
Glass Cannon is ready". Tapping it did nothing (`div.hub-goal`, not a
link). The Forge web at that point has 127 nodes, and about 25 fit on
screen at the minimum zoom. The results' *Next upgrade* row works the
same way.

The plumbing is half there:

- `HubGoal.open?: 'contracts'` (`src/meta/goals.ts:16–22`) already
  makes the line a button for contracts.
- `hub.ts:261–270` routes the click.
- `hub.ts:538–551` sets `role="button"`.

**Proposal.**

1. `src/meta/goals.ts`: widen the type.

   ```ts
   export interface HubGoal {
     icon: IconId;
     text: string;
     progress: number | null;
     /** The hub view a tap opens; absent: no link. */
     open?: 'contracts' | 'forge' | 'stars';
     /** With `open: 'forge' | 'stars'`: the node to select and centre. */
     node?: string;
   }
   ```

   Set `open: 'forge', node: node.node.id` on both Forge returns
   (`goals.ts:41` and the last line of `hubGoal`). Set `open: 'stars',
   node: star.node.id` on the Stars return.
2. `src/ui/hub/forge.ts`, `WebView`: a public method.

   ```ts
   /** Select `id` and pan so it sits at the view's centre (U2). Keeps the zoom. */
   focus(id: string): void {
     const n = this.src.web.nodes.find((x) => x.id === id);
     if (!n) return;
     const at = position(n);
     this.view = { ...this.view, x: -at.x * this.view.scale, y: -at.y * this.view.scale };
     this.fitted = false;
     this.applyView();
     this.select(id);
   }
   ```

   `show()` (`forge.ts:197–207`) fits on the next animation frame, which
   would undo a focus. Add an optional `focusId` parameter to `show()`
   and, inside its `requestAnimationFrame`, call `this.fit()` and then
   `if (focusId) this.focus(focusId)`.
3. `src/ui/hub/hub.ts`: store `goal.node` in `this.goal.dataset.node`
   next to `dataset.open`. Let `setView(view, …, focusId?)` pass it to
   `this.forge.show(p, intro, focusId)` (`hub.ts:489`) or
   `this.stars.show(p, false, focusId)` (`:494`).
4. Results: make `.results-next` a `<button>` (it stays a row
   visually: no border, `btn-tertiary` look) when the goal names a node,
   and route it through the app's existing hub action with a focus id.
   Find the action the results' Forge button calls (`results.ts`,
   `grep -n "hubLabel\|onHub" src/ui/results.ts`) and add an optional
   `focus?: string`.

**Tests.** `tests/forge.test.ts` or a new `tests/goals.test.ts`: on a
profile where `nextGoal` is ready, `hubGoal(p)` returns `open: 'forge'`
and the node id. A unit test of `focus` if WebView can be built in node
(it uses `document`; if not, test only `goals.ts`).

**Done when:** on the thunderhead fixture, tapping Next goal opens the
Forge with Glass Cannon selected and centred, and its card open.

### U3. Explainers that arrive too early

**Evidence** (first-time-in-view cards, fresh profile):

| When | Card | What it explains that isn't on screen yet |
|---|---|---|
| After run 1 (0:53) | The Forge (`content/explainers.ts:73–80`) | Keystones, sealed nodes, the three-run weapon cadence |
| About 8 min, first Collection visit | The Collection + Recipes (`:134–153`) | Alchemy, level-5 evolutions, partner passives, riddles. Alchemy is a Bog Mother–sealed node (`content/forge.ts:240–242`), bought about 84 min in (pacing "first evolution 86:04") |
| Gatekeeper's fall, first Map visit | The Map (`:82–90`) + Trials (`:91–97`) | 7 paragraphs in one card |

`meta/explainers.ts:43` opens Recipes with `collectionPages().recipes`
(the Recipe Book, about 6 min in), not with Alchemy.

**Proposal** (*proposed*). Split each card so it tells only what's on
screen, and let the rest open on its own event. Every new id needs:
the `ExplainerId` union (`content/explainers.ts:17–45`), an
`EXPLAINERS` entry, a `case` in `explainerOpen`
(`meta/explainers.ts:17–80`; the switch ends in `never`, so the compiler
will demand it), and nothing in the save schema (`tutorial.explained` is
a `string[]`, `meta/profile.ts:189`).

| New id | View | Lines (moved from) | Opens when |
|---|---|---|---|
| `alchemy` | `collection` | Recipes' first line, the Alchemy sentence | `levelOf(profile, 'alchemy') > 0` (`meta/forge.ts:118`) |
| `keystones` | `forge` | Forge's "Keystones are big trades…" sentence | any keystone node is not `hidden`/`fog` in `FORGE_WEB.states(profile)` |
| `weapons` | `forge` | Forge's last line (weapon cadence) | the profile owns its first weapon notable (Scattershot: check the node id in `content/forge.ts`) |

The `forge` card keeps "Shards… reveals its neighbours" and "Minor
nodes… Notables unlock something new". The sealed sentence can stay,
because the first web already shows a sealed node at the edge (it did
in my first Forge view). Recipes keeps the second line (carrying a
weapon reveals half a recipe).

**Tests.** `tests/explainers.test.ts` checks unique ids (line 20).
Add: on a fresh profile after one run, `unreadExplainers(p, 'forge')`
doesn't include `keystones`, and `explainersFor(p, 'collection')`
doesn't include `alchemy` until Alchemy is owned. `tests/r1.test.ts`
reads explainer opens for R1's report; re-run it.

**Done when:** the first Forge card is two short paragraphs, and Alchemy
is explained the first time the Collection is opened after buying it.

### U4. "Worth killing first" with no way to choose

**Evidence.** `content/explainers.ts:256–257`: "…a power for itself or
its neighbours, so it is often worth killing first." `RunInput`
(`src/sim/state.ts:1040–1058`) has no target input, and the arena has no
tap-to-target. The tower chooses.

**Proposal.** Copy only (*proposed*): "This elite wears an aura, shown
by its halo: a power for itself or its neighbours. Area and chain
weapons reach it through the crowd." A tap-to-mark target is a real
mechanic (sim input, determinism, the Tactician); it isn't proposed
here, but it's listed as §6 D6 for the owner.

**Done when:** the copy no longer promises a choice the player can't
make.

### U5. Seen cards read as gains

**Evidence.** First results: Haste and Precision, offered but never
taken, were listed as **NEW PASSIVE** next to Arcane Bolt **NEW WEAPON**
(taken). `src/ui/results.ts:96` (`CARD_TAG`) and `:427–431`.

**Proposal.** `CARD_TAG` → `{ weapon: 'Weapon seen', passive: 'Passive
seen', anomaly: 'New anomaly' }` (*proposed* wording). An anomaly is
already only listed once taken (`:428`), so its tag stays.

**Tests.** If a results test renders `newCards`
(`grep -rn "newCards" tests/`), update its expected tag.

### U6. Two full-width buttons under every sub-view

**Evidence.** Pacts, Contracts, the Omen and Tactics each end in
**Done** and **Begin run**, both full width, about 140 px with the gap,
above the 60 px tab bar. Contracts at 375×812 shows two and a half
cards. On the Omen, *Begin the Omen* (primary) and *Begin run*
(secondary) are 300 px apart and read alike.

**Proposal** (*proposed*). Replace **Done** with a back chevron button
in each sub-view's header row, next to the title, `aria-label="Back"`,
using Ionicons `io-chevron-back` (add it to
`scripts/fetch-icons.mjs`'s manifest and run `npm run icons`, per
AGENTS.md). The Done buttons are `class="btn tactics-done"` in
`src/ui/hub/tactics.ts:78`, `pacts.ts:40`, `contracts.ts:50` and
`omen.ts:48`; remove them there and wire the chevron to the same
handler (`grep -n "tactics-done" src/ui/hub/*.ts`).
On the Omen view, hide the hub's Begin run (the Omen has its own
primary), the same way the hub already demotes Begin run there.

**Done when:** Contracts shows three cards at 375×812, and the Omen view
has one begin button.

### U7. Home at 360×640, 130% text

**Evidence.** The hub home scrolls (`.hub-home`, `overflow-y: auto`,
pinned by `tests/r7.test.ts:63`). But at rest, the Next run card and the
Tactics / Pacts / Contracts / Omen chips (y 492–632) sit under Begin run
(y 511–563), with no hint that there's more. The stats row ran
together: "2.55M20 · +17".

**Proposal** (*proposed*):

- A bottom fade on `.hub-home` while it can scroll further (a
  `mask-image` gradient toggled by a `can-scroll` class set on scroll
  and resize), so the hidden rows announce themselves.
- `.hub-stats`: allow `font-size: clamp()` on `dd`, or wrap to two rows
  under a container query when the card is narrower than about 340 px.
  Find the rule at `main.css:1255–1262` (`.hub-stats dd`, `white-space:
  nowrap`).

**Done when:** at 360×640 and 130%, the chips are either visible or
clearly behind a fade, and the stat values have visible space between
them.

### U8. A verb on the Forge's buy button

**Evidence.** The node card's buy button shows only "◆ 8"; the verb
lives only in `aria-label` (`src/ui/hub/forge.ts:484–495`). AGENTS.md:
"a verb on every button".

**Proposal.** `buy.innerHTML = \`<span>${verb}</span>${iconMarkup(…)}<span>${formatNumber(cost)}</span>\``,
with `verb` computed before it (move `forge.ts:493` up). Check that
"Upgrade ◆ 1.50K" still fits beside "Not enough shards yet · … to go"
at 360 px; if not, put the to-go line under the button.

### 4.4 New evidence for R1 (the systems flood)

Two observations to add to R1's record, with no new item:

- In the first 10 minutes a fresh profile met four first-time cards
  (draft hint, Forge, Collection, tower's look). By the Gatekeeper's
  fall, three of them had described systems still an hour away (U3).
- The pacing reading for this draft is R1 0/4 (`5 3 11 …` per 15 min).
  It's unchanged since R1's status note.

---

## 5. Accessibility

### A1. The webs can't be used without a pointer

**Evidence.** The Forge web is an SVG with `role="application"`
(`src/ui/hub/forge.ts:188`). Each node is a `<g>` with no `tabindex`,
`role` or label (`forge.ts:299–310`), and it's selected only by a
`pointerup` hit test (`forge.ts:709–710`). Keyboard users (`expanded`
desktop) and TalkBack users can't buy anything. `WebView` is shared by
the Forge and the Constellations (`forge.ts:142`, `:731`, `:783`), so
one fix covers both.

**Proposal.**

1. In `node()` (`forge.ts:295`), for every state but `hidden`:
   `g.setAttribute('tabindex', '0')`, `g.setAttribute('role',
   'button')`, and `g.setAttribute('aria-label', …)` built from the name,
   the branch, the level and the state. Examples: "Sharpened, Might
   minor, level 1 of 5, 14 shards"; "Unknown node" for fog; "Sealed by
   the Bog Mother" for sealed.
2. One `keydown` listener on the SVG: Enter or Space on a focused
   `.forge-node` → `this.select(id)`, then move focus to the card's buy
   button. Escape → `this.select(null)` (or reuse `back()`).
3. On focus, pan the node into view with U2's `focus()` without
   selecting it (split a `panTo(id)` out of `focus`).
4. Change the SVG's role from `application` to `group`, with
   `aria-label` "Forge web". `application` tells screen readers to pass
   keys through, which doesn't help once the nodes are buttons.

**Tests.** `tests/touch-targets.test.ts` audits tap targets; add a
check there (or in a new test) that `WebView`'s node markup carries
`role="button"` and `tabindex`, if it can be rendered in node. If not, a
string check on `forge.ts` in the style of `tests/r7.test.ts`.

**Done when:** at 1280×800 a player can Tab to a node, open it with
Enter, buy with Enter, and close with Escape. TalkBack reads each node's
label (device check).

### A2. Web labels below the floor

**Evidence.** The level labels ("0/5", "5+43") are 12 px in SVG units,
drawn inside a world scaled to 0.7 at the fit zoom. Measured glyph boxes
were 11 px tall, so rendered type is about 9 px (shots `forge7`,
`th_forge2`). AGENTS.md sets a 12 px floor.

**Proposal.** Counter-scale the labels: in `applyView()`
(`forge.ts:252–257`), set
`this.world.style.setProperty('--label-k', String(Math.max(1, 1 / v.scale)))`
and give `.forge-level` (and the Stars equivalent)
`font-size: calc(12px * var(--label-k))`. Check that they don't collide
with neighbouring nodes at 0.7; if they do, show labels only for open
and owned nodes at scales under 0.85.

---

## 6. Owner's decisions

| # | Question | Options | Proposed |
|---|---|---|---|
| D1 | The first run's floor (F1) | (a) first-run Max HP ward in `runConfig`; (b) one Runner pack at wave 5 for everyone; (c) leave it, widen the test | (a): meta only, and it can't touch any later run |
| D2 | The many-card draft on short phones (B2) | Compact card (no kind line, small icon, 150 px floor); or one scrolling row of cards; or always 3 cards on compact, with Foresight's extra cards on a second page | Compact card |
| D3 | Where the zoom column lives (B5) | Under pause, top-right (as on `expanded`); bottom-left above Level; hide it until the first pinch | Under pause |
| D4 | NEW + SUGGESTED (B6) | Dot on the kind line; let pills wrap to two rows; drop NEW entirely | Dot |
| D5 | Beaten-boss length (F2) | Measure, then "Shatter"; ×4 speed on beaten bosses; accept | Measure first |
| D6 | Player targeting (U4) | Copy fix only; tap-to-mark a target (sim input, a new mechanic) | Copy fix now; targeting only if the playtest asks for it |
| D7 | Primary on the first results (U1) | Forge primary on run 1 only; always Run again | Forge on run 1 |

---

## Appendix A. How to repeat this playtest

**A dev profile at any milestone.** On the dev server, from the hub
(not mid-run), paste into the browser console. Replace the fixture,
boss and seed; `frontiers.json` holds `gatekeeper`, `bog-mother`,
`prism`, `forgeheart`, `hollow-king` and `blight`, and
`wake-frontiers.json` holds `blight` through `thunderhead`, seeds 1–3:

```js
const fx = await (await fetch('/tools/fixtures/wake-frontiers.json')).json();
const p = fx.find((e) => e.boss === 'thunderhead' && e.seed === 1).profile;
const { seal } = await import('/src/meta/save/seal.ts');
const { importProfile } = await import('/src/meta/save/transfer.ts');
tower.replace(importProfile(seal(JSON.stringify(p))));  // dev: `tower` is the App; it reloads
```

If Vite refuses to serve `/tools/…`, paste the profile JSON in place of
the fetch. This **overwrites the current save**; export it first from
Settings › Save.

**Speed.** Dev builds take keys `1` `2` `3`. `tower.devSpeed = 10`
also works, up to 12 steps a frame (`src/app/loop.ts`). The draft timer
is wall time, so at high speed a draft left to time out costs many
sim-seconds. Pick cards yourself, or use *Take all*, when the outcome
matters.

**Many-card drafts** (B2): the thunderhead fixture opens every run on
*Opening · 1 of 6* with 5 cards (it owns Foresight).

**The in-app browser pane** throttles its frame loop while hidden; keep
it visible while playing. The headless route used for this plan was a
small Playwright script serving `screenshot` / `click` / `eval` over
HTTP. `playwright` is already a devDependency; its browsers need
`npx playwright install chromium` if the cached build doesn't match.
