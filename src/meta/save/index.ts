import { newProfile, type Profile } from '../profile';
import { migrate, type RawProfile } from './migrate';
import type { RunState } from '../../sim/state';
import type { BurnTally } from '../storedLight';
import { isProfile, isRunState } from './schema';
import { getSaveStore, type SaveStore } from './stores';
import { isSealed, seal, unseal } from './seal';
import { listBackups, readBackup } from './transfer';

/** The rebuild's key (§12.4). */
export const PROFILE_KEY = 'tower-profile';
/** Where a broken or unreadable profile is parked before a fresh one replaces it. */
export const CORRUPT_KEY = 'tower-profile-corrupt';
/**
 * The pre-rebuild game's save key, and where it is copied to once (D3).
 * They keep that game's name because that is what it wrote; since R6's new
 * `appId` gives the app a fresh origin, nothing there has them any more.
 * Every other key here is fixed from the first store upload: renaming one
 * orphans every save (`plans/review-risks.md` R6).
 */
export const LEGACY_KEY = 'the-tower-save';
export const LEGACY_BACKUP_KEY = 'the-tower-save-legacy-backup';
/**
 * Set once the profile has been written sealed. Before it, a plain-JSON
 * profile (from a build without the seal) is read and resealed on the spot;
 * after it, plain JSON is an edit and reads as corrupt.
 */
export const SEALED_KEY = 'tower-sealed';

export interface LoadResult {
  profile: Profile;
  /** Why the profile is fresh, if it is. For the dev log, never the player. */
  fresh: 'new' | 'corrupt' | null;
  /** On `'corrupt'`: when the rolling backup the profile was restored from was taken; null if none would read. */
  restoredFrom: number | null;
  /** True when a legacy save was found and backed up this load. */
  backedUpLegacy: boolean;
}

/**
 * Load the profile, or start a fresh one.
 *
 * A save that fails to parse or migrate is never silently dropped: it is
 * copied to `CORRUPT_KEY` first, so a bug in a migration costs a restore, not
 * a profile. The newest rolling backup that reads takes its place: a fresh
 * profile would overwrite every backup within `BACKUPS` runs.
 */
export async function loadProfile(now: number, store: SaveStore = getSaveStore()): Promise<LoadResult> {
  const backedUpLegacy = await backUpLegacySave(store);
  const raw = await store.get(PROFILE_KEY);
  const marked = (await store.get(SEALED_KEY)) !== null;
  // Every profile written from here on is sealed, so from here on plain JSON is an edit.
  const mark = async (): Promise<void> => {
    if (!marked) await store.set(SEALED_KEY, '1');
  };
  if (raw === null) {
    await mark();
    return { profile: newProfile(now), fresh: 'new', restoredFrom: null, backedUpLegacy };
  }
  try {
    const plain = !isSealed(raw);
    if (plain && marked) throw new Error('unsealed profile');
    const migrated = migrate(JSON.parse(plain ? raw : unseal(raw)) as RawProfile);
    if (!isProfile(migrated)) throw new Error('not a profile');
    // Reseal before marking, so a kill between the two still reads next time.
    if (plain) await saveProfile(migrated, store);
    await mark();
    return { profile: migrated, fresh: null, restoredFrom: null, backedUpLegacy };
  } catch (err) {
    console.error('[save] profile unreadable', err);
    await store.set(CORRUPT_KEY, raw);
    const [newest] = await listBackups(store);
    const backup = newest ? await readBackup(newest.slot, store) : null;
    return {
      profile: backup ?? newProfile(now), fresh: 'corrupt', restoredFrom: backup ? newest.savedAt : null, backedUpLegacy,
    };
  }
}

export async function saveProfile(profile: Profile, store: SaveStore = getSaveStore()): Promise<void> {
  await store.set(PROFILE_KEY, seal(JSON.stringify(profile)));
}

/**
 * Copy the legacy save to a backup key, once (§12.4, D3). The original is left
 * where it is: the tag `legacy-final` can still read it.
 */
async function backUpLegacySave(store: SaveStore): Promise<boolean> {
  const legacy = await store.get(LEGACY_KEY);
  if (legacy === null) return false;
  if ((await store.get(LEGACY_BACKUP_KEY)) !== null) return false;
  await store.set(LEGACY_BACKUP_KEY, legacy);
  return true;
}

/** Where the live run's snapshot is kept (§12.4). */
export const RUN_KEY = 'tower-run';

/**
 * The snapshot's own format version. A snapshot is short-lived — it only has
 * to survive the app being killed mid-run — so it has no ladder: bump this
 * when `RunState` changes shape, and an older snapshot is dropped.
 */
export const SNAPSHOT_VERSION = 24;

interface RunSnapshot {
  version: number;
  /** The profile it belongs to; a snapshot never crosses into another profile. */
  profile: number;
  /**
   * `records.runs` when it was taken: the run's own number. Once the run is
   * banked the count moves on, so a snapshot whose clear never landed (the
   * app killed between the two writes) is dropped, never paid twice.
   */
  runs: number;
  run: RunState;
  /**
   * Stored Light's tally so far (plans/late-game/01 §5), in the envelope so
   * `RunState` and this version stay as they are. `waveShards` is
   * `run.shards` when the current wave began. Optional: a snapshot from
   * before it resumes with an empty tally.
   */
  burn?: SnapshotBurn;
}

/** The burn tally a snapshot carries, with the current wave's starting shards. */
export type SnapshotBurn = BurnTally & { waveShards: number };

/** A run to resume, and its Stored Light tally if the snapshot kept one. */
export interface Resume {
  run: RunState;
  burn: SnapshotBurn | null;
}

/**
 * The run as it stands, serialised now (§12.4). The app takes this at every
 * wave start, on a step boundary, so a resumed run continues exactly as the
 * original would have from that wave; the write itself may land later.
 */
export function snapshotRun(run: RunState, profile: Profile, burn?: SnapshotBurn): string {
  const snap: RunSnapshot = {
    version: SNAPSHOT_VERSION, profile: profile.createdAt, runs: profile.records.runs, run: { ...run, events: [] },
  };
  if (burn) snap.burn = { engaged: burn.engaged, handsOff: burn.handsOff, waveShards: burn.waveShards };
  return seal(JSON.stringify(snap));
}

export async function saveRunSnapshot(snapshot: string, store: SaveStore = getSaveStore()): Promise<void> {
  await store.set(RUN_KEY, snapshot);
}

/** The run to resume, or null. A snapshot that doesn't fit is dropped, never fatal. */
export async function loadRunSnapshot(profile: Profile, store: SaveStore = getSaveStore()): Promise<RunState | null> {
  return (await loadResume(profile, store))?.run ?? null;
}

/** The run to resume with its Stored Light tally, or null; as `loadRunSnapshot`. */
export async function loadResume(profile: Profile, store: SaveStore = getSaveStore()): Promise<Resume | null> {
  const raw = await store.get(RUN_KEY);
  if (raw === null) return null;
  try {
    const snap = JSON.parse(unseal(raw)) as Partial<RunSnapshot>;
    if (snap.version !== SNAPSHOT_VERSION || snap.profile !== profile.createdAt) throw new Error('stale snapshot');
    if (snap.runs !== profile.records.runs) throw new Error('run already banked');
    if (!isRunState(snap.run)) throw new Error('not a run');
    // A run saved before the harm's tally (playtest-fun G3) gains an empty one, rather than a
    // SNAPSHOT_VERSION bump that would drop the player's run in progress.
    snap.run.takenFrom ??= {};
    return { run: snap.run, burn: isBurn(snap.burn) ? snap.burn : null };
  } catch (err) {
    console.warn('[save] run snapshot dropped', err);
    await store.remove(RUN_KEY);
    return null;
  }
}

function isBurn(raw: unknown): raw is SnapshotBurn {
  if (typeof raw !== 'object' || raw === null) return false;
  const b = raw as Partial<SnapshotBurn>;
  return typeof b.engaged === 'number' && typeof b.handsOff === 'number' && typeof b.waveShards === 'number';
}

export async function clearRunSnapshot(store: SaveStore = getSaveStore()): Promise<void> {
  await store.remove(RUN_KEY);
}
