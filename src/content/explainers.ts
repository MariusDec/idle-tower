/**
 * Explainers (§7.1): a short note on a mechanic, shown once the first time
 * the player meets it in the hub, and again behind the view's "?". Each is
 * a few plain sentences: what it is, why it matters, and whether it changes
 * a run. When each one opens is `meta/explainers.ts#explainerOpen`.
 *
 * Not a `CONTENT` table: these run past R4's fifteen words by design.
 */

/**
 * Where an explainer is told: one of the hub's views (`ui/hub/hub.ts#HubView`),
 * or `run`: a one-line card that holds the arena the first time the player
 * meets the thing mid-run (R1 §4), as the first draft does.
 */
export type ExplainerView = 'home' | 'forge' | 'map' | 'collection' | 'feats' | 'stars' | 'tactics' | 'pacts' | 'contracts' | 'omen' | 'run';

export type ExplainerId =
  | 'tower'
  | 'stored'
  | 'forge'
  | 'keystones'
  | 'weapons'
  | 'map'
  | 'trials'
  | 'sealed'
  | 'wake'
  | 'abyss'
  | 'waypoints'
  | 'rush'
  | 'bestiary'
  | 'relics'
  | 'recipes'
  | 'alchemy'
  | 'frames'
  | 'rifts'
  | 'cursed'
  | 'anomalies'
  | 'whispers'
  | 'forms'
  | 'feats'
  | 'stars'
  | 'tactics'
  | 'pacts'
  | 'contracts'
  | 'omen'
  | 'tear'
  | 'champion'
  | 'aura';

export interface ExplainerDef {
  readonly id: ExplainerId;
  readonly view: ExplainerView;
  readonly title: string;
  /** Paragraphs, each a sentence or two. */
  readonly lines: readonly string[];
}

/** In the order a view tells them, when several open at once. */
export const EXPLAINERS: readonly ExplainerDef[] = [
  {
    id: 'tower', view: 'home', title: 'The tower’s look',
    lines: [
      'The tower wears what you have earned: a new course of stone for each Forge ring you complete, a light for each overtime trophy, and a trim for each Trial that pays one.',
      'All of it is cosmetic. It shows how far you have come and changes no stats.',
    ],
  },
  {
    id: 'stored', view: 'home', title: 'Stored Light',
    lines: [
      'From Night Watch III, most of a night away is stored as Stored Light instead of paid at once.',
      'While you play, every shard a run earns is matched from the store, several times over. Left to play itself, a run spends it slowly.',
      'Any touch in the last 30 seconds counts as playing. Stored Light never fades and never runs out on its own.',
    ],
  },
  {
    // Only what the first web shows (playtest U3): keystones and the weapon cadence wait for their own cards.
    id: 'forge', view: 'forge', title: 'The Forge',
    lines: [
      'Shards from every run are spent here, on upgrades that last forever. Buying a node reveals its neighbours.',
      'Minor nodes are stat steps you can level up. Notables unlock something new: a weapon, a slot, an automation. Some nodes are sealed until you defeat a particular boss.',
    ],
  },
  {
    id: 'keystones', view: 'forge', title: 'Keystones',
    lines: [
      'Keystones, the six-sided nodes, are big trades that shape a build: something gained, something given up.',
    ],
  },
  {
    id: 'weapons', view: 'forge', title: 'Forge weapons',
    lines: [
      'Weapons come one at a time: a new one is offered in your next drafts, and the next weapon waits until you have carried it in three runs.',
    ],
  },
  {
    id: 'map', view: 'map', title: 'The Map',
    lines: [
      'Each boss you defeat opens the next region. Pick a region here: the next run is fought there.',
      'Later regions are harder and pay more shards. Each one has its own enemies and a rule that bends the fight.',
      'Holding out past a region’s boss (overtime) earns trophies at +5, +10 and +15 waves: a one-time shard payout and a light on the tower.',
      'Twenty waves past the boss, the region holds and the run is won.',
    ],
  },
  {
    id: 'trials', view: 'map', title: 'Trials',
    lines: [
      'A defeated region offers three Trials: runs there under a fixed rule, such as one weapon or no passives. Defeat the region’s boss to win one.',
      'Each pays once. A relic rank and a notable change your runs; a tower trim is cosmetic.',
    ],
  },
  {
    // The free plan's gate (plans/monetization.md §3.5): told once, when the locked card first shows.
    id: 'sealed', view: 'map', title: 'The rest of the tower',
    lines: [
      'The first three regions are yours to keep, with their bosses, Trials, relics and trophies, and the Forge and Feats go on growing.',
      'Ember Rift and everything past it open with one purchase: three more regions, the Blight, and all of Act 2. Yours for good, offline, with no ads.',
    ],
  },
  {
    id: 'wake', view: 'map', title: 'The Wake',
    lines: [
      'The Blight’s death changed the land it held. Each region of the Wake bends one rule of the fight.',
      'Each boss opens the next. Stormcrown’s opens the Abyss. Heat records here pay half the Starlight.',
    ],
  },
  {
    id: 'abyss', view: 'map', title: 'The Abyss',
    lines: [
      'The Abyss falls in strata of six floors, each with its own rule, natives and guardian. Floors are ten waves; a Keeper ends each, and the guardian the sixth.',
      'A new deepest floor pays Starlight, and a guardian’s first fall pays more. Pacts don’t apply.',
    ],
  },
  {
    id: 'waypoints', view: 'map', title: 'Waypoints',
    lines: [
      'A fallen guardian opens the stratum below it. Start your next descent there, with the tower already grown.',
      'Records and Starlight count from the floor you reach, wherever you started.',
    ],
  },
  {
    id: 'rush', view: 'map', title: 'Boss Rush',
    lines: [
      'Every boss, back to back, against the clock. The tower starts high-level, with its drafts banked.',
      'Clearing a new stage, or a faster full clear, pays Starlight.',
    ],
  },
  {
    id: 'bestiary', view: 'collection', title: 'The Collection',
    lines: [
      'A record of what you have found. The Bestiary lists every enemy you have seen, what each one does and how many you have slain.',
      'More pages open as you find relics, evolutions and new frames.',
    ],
  },
  {
    id: 'relics', view: 'collection', title: 'Relics',
    lines: [
      'Bosses and elites drop relics. Wear them in your relic slots and they apply to every run. Defeating certain bosses adds slots.',
      'A duplicate ranks a relic up, to rank III. Wearing a region’s three elite relics together gives a set bonus.',
    ],
  },
  {
    // Alchemy is told once it is owned (playtest U3), not with the Recipe Book about an hour before.
    id: 'recipes', view: 'collection', title: 'Recipes',
    lines: [
      'The Recipe Book tracks pairs: a weapon and the passive that is its partner.',
      'Carrying a weapon reveals its half of a recipe. Taking it to its last level adds a riddle that points at the other half.',
    ],
  },
  {
    id: 'alchemy', view: 'collection', title: 'Alchemy',
    lines: [
      'With the Forge’s Alchemy owned, a weapon at level 5 with its partner passive at level 5 can evolve into something stronger: its card joins the draft.',
    ],
  },
  {
    id: 'frames', view: 'collection', title: 'Frames',
    lines: [
      'A frame is the tower’s body. Each has its own starting weapon, stats and ultimate.',
      'Choose one here; the next run uses it.',
    ],
  },
  {
    id: 'rifts', view: 'collection', title: 'Rifts',
    lines: [
      'A rift is a tear that opens mid-wave. Tap it before it closes and it makes you an offer.',
      'Some offers are gifts; most are wagers. Leaving is always free.',
      'Only a player who is watching can open one. The Autocaster never does.',
      'Each region has its own rifts. The ones you have met are kept here.',
    ],
  },
  {
    id: 'cursed', view: 'collection', title: 'Cursed relics',
    lines: [
      'The Abyss’s elites, Keepers and guardians can leave a reliquary. Tap it before it fades to claim a cursed relic.',
      'Each has a boon and a curse. They hold only in the Abyss, in their own slot. Duplicates rank the boon up; the curse never changes.',
      'Past rank III, five more duplicates bind a cursed relic: it may then sit in an ordinary slot too. At most three curses are worn at once.',
    ],
  },
  {
    id: 'anomalies', view: 'collection', title: 'Anomalies',
    lines: [
      'Some cards break a weapon’s rule. They’re rare: one run in nine or so, and never twice in a run.',
      'They’re never suggested, and a draft that runs out of time won’t take one. You have to be there.',
      'An anomalised weapon keeps levelling, but it never evolves or fuses. It’s the weapon’s other road.',
      'Anomalies you take are kept here. Nobody says how many there are.',
    ],
  },
  {
    id: 'whispers', view: 'collection', title: 'Whispers',
    lines: [
      'Some things in the tower are in no book until you find them. When one stirs, a line is written in the Recipe Book’s margin.',
      'The margin never says how many there are. A whisper points at a pair, a place, or a way of fighting.',
    ],
  },
  {
    id: 'forms', view: 'collection', title: 'Final Forms',
    lines: [
      'Evolve two weapons in one run and the tower takes its Final Form until the run ends.',
      'Each frame has its own form. The Collection keeps the earliest wave you reached it.',
    ],
  },
  {
    id: 'feats', view: 'feats', title: 'Feats',
    lines: [
      'Feats are challenges worth chasing: a build, a region’s answer, a boss beaten a particular way.',
      'Each pays shards once. Earned feats wait here until you claim them.',
    ],
  },
  {
    id: 'stars', view: 'stars', title: 'The Constellations',
    lines: [
      'A second web, paid in Starlight. Its stars bring new weapons and fusions, frames, relic sets and an extra slot, and the Forge’s masteries.',
      'Starlight comes from beating regions at a new heat record, new Abyss depths, Boss Rush records and Act 2’s feats. Nothing here refunds.',
    ],
  },
  {
    id: 'tactics', view: 'tactics', title: 'The Tactician',
    lines: [
      'Rank the cards you want and the draft suggests them first, ahead of its own judgement. An evolution still comes first.',
      'Cards on the Never list are suggested only when nothing else is offered.',
    ],
  },
  {
    id: 'pacts', view: 'pacts', title: 'Pacts and heat',
    lines: [
      'Pacts make the regions harder, rank by rank. Their total is your heat.',
      'Each point of heat adds 10% shards. Defeating a region’s boss at a new heat record pays Starlight.',
      'Pacts apply to the regions only, not the Abyss or Boss Rush.',
    ],
  },
  {
    id: 'contracts', view: 'contracts', title: 'Contracts',
    lines: [
      'Three contracts wait here. Each asks for one run played a certain way, and pays when you manage it.',
      'Take one to start its run at once. Fail, and it stays. Finish it, and a new one takes its place.',
      'Rerolling is free. It changes what you do, not what you earn: harder asks pay more.',
    ],
  },
  {
    id: 'omen', view: 'omen', title: 'The Daily Omen',
    lines: [
      'Each day brings one Omen: a run that everyone playing on that date faces too. Same place, same rules, same waves, and the same tower, whatever you have built.',
      'Your first try of the day is the one that counts. After it, practise as much as you like.',
      'Copy your result to send to a friend. Paste theirs to compare, or to play their day.',
    ],
  },
  // Mid-run (R1 §4): one sentence each, told as the thing first appears. The Collection's pages say more later.
  {
    id: 'tear', view: 'run', title: 'A rift',
    lines: ['A rift has opened: tap it before it closes and it makes you an offer, which you are always free to leave.'],
  },
  {
    id: 'champion', view: 'run', title: 'A Champion',
    lines: ['Past the boss, every fifth wave sends a Champion: a tougher elite in the boss’s colours, sure to drop one of this region’s relics.'],
  },
  {
    id: 'aura', view: 'run', title: 'Elite auras',
    // The tower picks its own targets (playtest U4): the card promises no choice the player can't make.
    lines: ['This elite wears an aura, shown by its halo: a power for itself or its neighbours, and area and chain weapons reach it through the crowd.'],
  },
];

export const EXPLAINER_BY_ID: Readonly<Record<ExplainerId, ExplainerDef>> = Object.fromEntries(
  EXPLAINERS.map((e) => [e.id, e]),
) as Record<ExplainerId, ExplainerDef>;
