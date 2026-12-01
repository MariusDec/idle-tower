# The Map and the Collection

Code: `meta/collection.ts` (what is unlocked: regions, frames, relic slots,
hub tabs; relics worn and gained), `meta/recipes.ts`, `ui/hub/map.ts`,
`ui/hub/collection.ts`. Data: `content/regions.ts`, `content/frames.ts`,
`content/relics.ts`, `content/evolutions.ts`.

Everything here is a pure function over the profile; the UI,
`buildRunConfig` and the pacing bot all ask the same functions.

## Hub tabs

Tabs appear as they unlock (R3), in the order Forge → Map → Collection →
Feats → Stars (`hubUnlocks`):

| Tab | Opens when |
|---|---|
| Forge | after the first run |
| Map | the Gatekeeper has fallen |
| Collection | enough enemy types seen for a Bestiary |
| Feats | the Gatekeeper has fallen and a run past Region 1 has ended (R1 §2; it opens with claims ready) |
| Stars | the Blight has fallen (Act 2) |

Tactics and Pacts have no tab: they open from the home view once the
Tactician is owned, and once Act 2 opens.

The Gatekeeper's fall used to open five things at once. They are staggered
(plans/review-risks.md R1 §2, `AFTER_GATEKEEPER`): the fall opens the Map
and its sealed nodes (and relic slot 1, which holds its own relic); Feats
wait for the first run ended past Region 1, and the first Trials
(`trialsOpen`) for the second. `runsPastFirst` counts them from
`profile.regions[i].runs`; v26 counts an old save's regions as played twice
so nothing it had open closes.

## Explainers (§7.1)

Each mechanic the hub unlocks has an explainer (`content/explainers.ts`):
a title and a few paragraphs on what it is and whether it changes a run.
`meta/explainers.ts#explainerOpen` says when each opens, from the same
functions as the tabs and pages (`hubUnlocks`, `collectionPages`,
`trialsOpen`, `act2Open`, `rushOpen`, `tacticsKey`; the home view's
*tower's look* once it wears a tier, trophy or trim). A card tells only
what is on screen (playtest U3): the Forge's first card is shards, minor
and notable nodes, and seals; *Keystones* waits for one out of the fog,
*Forge weapons* (the one-at-a-time cadence) for the first Forge weapon
owned, and *Alchemy* (Collection) for Alchemy owned, not the Recipe Book.
None of the three is told unasked to a player who has already done it (a
keystone bought, a second Forge weapon owned, an evolution made:
`practised`): a save from before the split read them whole in the Forge
and Recipes cards. A rift's card that waited out a draft is dropped if its
rift has shut (`app/screens.ts#runCardStale`), and told at the next one.
Opening a view tells its unread ones in one card (the Map waits for its
light to spread, and any view for a story card waiting: the ending, the
Abyss's opening, which tells it after), and `profile.tutorial.explained`
records them once dismissed, so a card pushed aside by another (welcome
back) comes back next visit; a hub card never rides into a run. A view
with any open shows a **?** in its title (on the home view, beside the
gear) that tells them all again. `tests/explainers.test.ts` fails when a
tab, a Collection page, Tactics or Pacts has none.

Three are told mid-run instead (view `run`, R1 §4): the first rift, the
first Champion and the first elite aura each hold the arena with a
one-sentence card (`App#tellInRun`), as the first draft does. Only a
player who touched the screen in the last 30 s gets one: a run left alone
never stops, and the next meeting while watching tells it. The first
anomaly needs no card: the draft's own line under it teaches it.

## The Map (§5.2)

The regions as a path from the tower's light toward the Blight Heart.
`regionUnlocked(profile, k)` is true once the boss of region k's `after`
has fallen (k − 1 in Act 1; the Wake chains 6 → 9 → 10 → 11 → 12 → 13);
`frontier` is the furthest one open. Selecting a region sets
`profile.region` for the next run. Each region shows its best wave and its
boss trophy (kills, fastest kill). A first boss kill's ceremony plays here:
the light spreads to the next region (skipped under reduced motion).

On the free plan ([monetization.md](monetization.md)) the first region past
the gate, the Hollow once Forgeheart falls, draws as a **locked card**:
visible but sealed, with its rule, its boss's silhouette and the store's
price behind a lock. Tapping it opens the paywall; nothing past it shows,
and the Abyss and Boss Rush cards wait for the full game. The Map's
`sealed` explainer tells of it once.

## Frames (§4.4, §11.6)

| Frame | Unlock |
|---|---|
| Arcanist | start |
| Bastion | the Bog Mother falls |
| Stormcaller | Forgeheart falls |
| Artificer | the secret feat *Tinkerer* |
| Lamplighter, Gravekeeper | Constellations (Act 2) |

The selected frame is `profile.frame`. Each Tactician II list is per frame.

## Relics (§5.3)

Twenty-four in Act 1, four per region: the boss's first-kill relic and
three its elites drop. The Wake adds twenty the same way, four per region
(the Carillon's Clapper, the Astrolabe Ring, the Leviathan Scale, the
Colossus Heart and the Thunderhead Core, plus three elite relics each). They
belong to no set (plans/late-game/12 D-14). Act 2 adds twelve in four sets, dropped by the
Abyss's elites once their Lantern stars are lit. Relics are qualitative and
each leans on a weapon family or the region's verb. A duplicate ranks a
relic up to III; `perRank` is what each rank adds. A duplicate past III is
melted down for that wave's wave pay (`relics.peakWaves`; five cut Act 1 by ~2.7 h).

**Relic sets** (N6, `RELIC_SETS`): a region's three elite relics worn
together give a bonus that leans on its verb (`activeSets`, applied by
`buildRunConfig` like a relic). Each set has ranks I–III: a duplicate past
a relic's rank III adds a point of its set's progress (D-12), and every
`BALANCE.sets.perRank` (5) points is a rank (+5% damage each past I); once
the set is at III, duplicates melt to shards again. Boss relics and the
Abyss's belong to no set.

| Set | Region | Bonus |
|---|---|---|
| Field Kit | Ashen Fields | crits knock enemies back |
| Mire Lore | Drowned Mire | Splitter fragments die to any blast, pulse or burn |
| Glasswright | Glass Wastes | Burrowers surface twice as far out |
| Rift Warden | Ember Rift | Bombers slain short of the wall leave fire for their pack |
| Gravewatch | The Hollow | risen shades pay full shards and XP |
| Blightbane | Blight Heart | each elite slain restores 5% of Max HP |

Relic slots: one per boss with `relicSlot` felled, plus the
Constellations' gift (`relicSlots`). `equipped` lists what is worn;
`equippedRelics` trims it to the slots. Relics drop only in live runs,
never offline.

## Trials (N5)

Three authored runs per region (`content/trials.ts`), opened by its boss
(`meta/trials.ts`). Each is an ordinary run in that region under fixed
rules, won by felling the boss, and pays once:

| Rule | What it does to the run (`buildRunConfig`) |
|---|---|
| `frame` | the run is that frame's |
| `weapons` | the first is mounted at the start (`RunConfig.startingWeapon`); the pool's weapons are those, unlocked or not |
| `slots` | a ceiling on weapon and passive slots |
| `omen` | Act 2's pacts as Act 1 omens, in place of the pacts; they pay no heat record |

| Reward | |
|---|---|
| `relic` | a rank of the region's boss relic |
| `trim` | a decoration on the tower, in the hub and in runs (N2); cosmetic only, and the Map and results say so |
| `notable` | effects no Forge node gives, applied to every run like a node's: Drill Sergeant (starting weapon +1 level), Mire Sight (+1 reroll), Deep Arc (Chain Lightning leaps to burrowed bodies first and surfaces them), Heavy Shells (+2 bomblets), Clear Mind (+1 Banish), Dawn Muster (start two levels higher) |

The Wake adds fifteen, three per region. Each rewards one relic rank, one
trim (Bronze Bells, Brass Rings, Icicles, Giant's Ribs, Storm Rods) and one
notable (Bell-Ringer +5% attack speed, Wide Sky +5% range, Cold Blood +10%
Max HP, Bonebreaker crits +10%, Stormward +5% damage).

The Map's region card lists them; **Begin** sets `profile.trial` (and the
region) and starts the run at once. `bankRun` marks a win, pays it
(`winTrial`), and clears `profile.trial` either way: the next run is an
ordinary one. A run's trial is `RunState.trial`, so a resumed snapshot
stays one.

## The Bestiary

Every enemy type seen (`profile.seenEnemies`) with its verb text, lore and
lifetime kills (`profile.killsBy`). The first sight of a type in a run
shows a toast.

## The Recipe Book

Evolutions show as "??? + ???" until found. Runs carrying a weapon reveal
its half of the recipe (`BALANCE.recipes`); runs taking it to its last
level add the riddle (`hint`) pointing at the other half. The page opens
once a first weapon is half revealed, so its hints can lead to the find.
`run.recipes` (the found ones) is what the draft scorer steers toward.

Its second page (N9, Act 2) lists the four fusions: "??? + ???" until a
Smith star lights one, its two evolutions after, and its riddle once both
have been found (`fusionBook`). `profile.fusions` keeps those made.
