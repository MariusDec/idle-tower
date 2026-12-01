import { PROFILE_VERSION } from '../profile';

/**
 * The migration ladder (§12.4). Each rung takes a raw object at version `n`
 * and returns it at `n + 1`. Every rung has a fixture in `tests/save.test.ts`.
 */
export type RawProfile = { version: number } & Record<string, unknown>;
export type Migration = (raw: RawProfile) => RawProfile;

export const MIGRATIONS: Readonly<Record<number, Migration>> = {
  // v2 (P2): the draft's NEW stamps and the first-draft lesson.
  1: (raw) => ({ ...raw, version: 2, seenCards: [], tutorial: { firstDraft: false } }),
  // v3 (P3): the Forge, run totals and the enemies seen.
  2: (raw) => ({
    ...raw,
    version: 3,
    records: { bestShards: 0, kills: 0, ...(raw.records as object) },
    forge: {},
    seenEnemies: [],
    tutorial: { forgeIntro: false, ...(raw.tutorial as object) },
  }),
  // v4 (P4): bosses, regions, relics, feats, frames and the offline farm rate.
  3: (raw) => ({
    ...raw,
    version: 4,
    records: { elites: 0, ...(raw.records as object) },
    killsBy: {},
    regions: {},
    bosses: {},
    relics: {},
    equipped: [],
    feats: {},
    farm: [],
    lastSeen: raw.createdAt,
    ceremony: null,
    region: 1,
    frame: 'arcanist',
  }),
  // v5 (P5): the Recipe Book and the sound toggle.
  4: (raw) => ({
    ...raw,
    version: 5,
    recipes: { found: [], carried: {}, readied: {} },
    settings: { sound: true, ...(raw.settings as object) },
  }),
  // v6 (P6): the Tactician's lists and the Autocaster toggle.
  5: (raw) => ({
    ...raw,
    version: 6,
    tactics: {},
    settings: { autoUlt: true, ...(raw.settings as object) },
  }),
  // v7 (P8): Act 2: Starlight, the Constellations, the pacts and the Abyss.
  6: (raw) => ({
    ...raw,
    version: 7,
    starlight: 0,
    stars: {},
    pacts: { ranks: {}, best: {} },
    abyss: { best: 0 },
  }),
  // v8 (P9): the settings: volumes, screen shake, motion, palette, text size.
  7: (raw) => ({
    ...raw,
    version: 8,
    settings: {
      volume: { master: 1, sfx: 1, music: 0.6 },
      shake: true,
      motion: 'system',
      palette: 'standard',
      textScale: 1,
      ...(raw.settings as object),
    },
  }),
  // v9 (Q2, U7): the Tactician's Never lists.
  8: (raw) => ({ ...raw, version: 9, tacticsNever: {} }),
  // v10 (Q3): the Foreman's wishlist (N7), Trials won and chosen (N5), relic-set progress (N6).
  9: (raw) => ({ ...raw, version: 10, wishlist: [], trials: {}, trial: null, sets: {} }),
  // v11 (Q4): Boss Rush's records (N8) and the fusions found (N9).
  10: (raw) => ({ ...raw, version: 11, rush: { best: 0, time: null }, fusions: [] }),
  // v12: the camera's framing (plans/camera-and-fog.md §5.4), fully out.
  11: (raw) => ({ ...raw, version: 12, settings: { framing: null, ...(raw.settings as object) } }),
  // v13: the explainers read (§7.1). None yet: a player who has the mechanics is told of each once.
  12: (raw) => ({ ...raw, version: 13, tutorial: { explained: [], ...(raw.tutorial as object) } }),
  // v14: trims can be taken off (N5); every one stays worn.
  13: (raw) => ({ ...raw, version: 14, trimsOff: [] }),
  // v15: owned keystones can be switched off (§11.4); every one stays on.
  14: (raw) => ({ ...raw, version: 15, keystonesOff: [] }),
  // v16: Stored Light (plans/late-game/01): an empty pool, nothing burned yet.
  15: (raw) => ({ ...raw, version: 16, storedLight: 0, records: { storedBurned: 0, ...(raw.records as object) } }),
  // v17: rifts (plans/late-game/02): an empty journal, the First Tear still owed.
  16: (raw) => ({ ...raw, version: 17, rifts: {}, tutorial: { firstRift: false, ...(raw.tutorial as object) } }),
  // v18: cursed relics (plans/late-game/03): none worn, none bound, the first reliquary still a lesson.
  17: (raw) => ({
    ...raw, version: 18, cursedWorn: [], bound: {}, cursedBest: {}, tutorial: { firstReliquary: false, ...(raw.tutorial as object) },
  }),
  // v19: anomalies (plans/late-game/04): none found or glimpsed, no dry runs.
  18: (raw) => ({ ...raw, version: 19, anomalies: { found: [], glimpsed: [], dry: 0, taken: 0 } }),
  // v20: secrets (plans/late-game/05): none found, heard, tallied or sighted.
  19: (raw) => ({ ...raw, version: 20, secrets: { found: {}, heard: [], tally: {}, sighted: [] } }),
  // v21: Final Forms (plans/late-game/07): none reached.
  20: (raw) => ({ ...raw, version: 21, forms: {} }),
  // v22: the Abyss's strata (plans/late-game/08). `best` stays (Starlight was
  // paid against it, so no floor pays twice); the guardians' fights are new,
  // so none counts as felled, and every descent starts at the top.
  21: (raw) => ({ ...raw, version: 22, abyss: { ...(raw.abyss as object), felled: 0, start: 1 } }),
  // v23: the Contract board (plans/late-game/10): empty, filled on the next bank or boot once it is open.
  22: (raw) => ({ ...raw, version: 23, contracts: { seq: 0, board: [], pinned: null, taken: null, done: 0 } }),
  // v24: a taken card remembers where the player was, to go back once its run is banked.
  23: (raw) => ({ ...raw, version: 24, contracts: { ...(raw.contracts as object), back: null } }),
  // v25: the Daily Omen (plans/late-game/11): not yet opened, nothing played.
  24: (raw) => ({ ...raw, version: 25, omen: { since: 0, days: {}, played: 0, best: 0, pending: null } }),
  // v26 (R1): the draft timer setting, and runs per region. A region an old
  // save has a record for counts as played twice, so nothing it had open
  // (Feats, Trials: R1 §2) closes on the upgrade. The one exception: a save
  // that felled the Gatekeeper but never ended a run past Region 1 has no
  // record to count, so its Feats and Trials close until it does (one run,
  // two). Accepted: no released build wrote v25.
  25: (raw) => ({
    ...raw,
    version: 26,
    settings: { draftTimer: 'on', ...(raw.settings as object) },
    regions: Object.fromEntries(Object.entries((raw.regions ?? {}) as Record<string, object>)
      .map(([k, r]) => [k, { runs: 2, ...r }])),
  }),
  // v27 (R5): a 60 fps cap and the screen kept awake in runs, as a new profile starts.
  26: (raw) => ({ ...raw, version: 27, settings: { frameRate: 60, keepAwake: true, ...(raw.settings as object) } }),
  // v28 (plans/forge-weapon-pacing.md): when each Forge weapon was bought. Empty: no weapon
  // bought before the update is fresh, so nothing an old save owns is locked behind one.
  27: (raw) => ({ ...raw, version: 28, forgedAt: {} }),
  // v29 (plans/playtest-fun-2026-12.md G2a, G9f): quiet waves hurried, and every crit number drawn, as a new profile starts.
  28: (raw) => ({ ...raw, version: 29, settings: { hurry: true, damageNumbers: 'on', ...(raw.settings as object) } }),
};

export class MigrationError extends Error {}

/**
 * Walk `raw` up the ladder to `target`. Throws on a version from the future or
 * a missing rung — the caller decides what a broken save means, never this.
 */
export function migrate(
  raw: RawProfile,
  ladder: Readonly<Record<number, Migration>> = MIGRATIONS,
  target: number = PROFILE_VERSION,
): RawProfile {
  if (!Number.isInteger(raw.version) || raw.version < 1) {
    throw new MigrationError(`not a profile version: ${String(raw.version)}`);
  }
  if (raw.version > target) {
    throw new MigrationError(`profile v${raw.version} is newer than this build (v${target})`);
  }
  let cur = raw;
  while (cur.version < target) {
    const step = ladder[cur.version];
    if (!step) throw new MigrationError(`no migration from v${cur.version}`);
    const next = step(cur);
    if (next.version !== cur.version + 1) {
      throw new MigrationError(`migration from v${cur.version} produced v${next.version}`);
    }
    cur = next;
  }
  return cur;
}
