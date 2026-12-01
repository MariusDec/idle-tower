/**
 * The screen state machine (§12.3): boot → hub ⇄ run → results.
 *
 * Kept as a pure table so the legal moves are testable without a DOM, and so
 * an illegal one (results → run without passing a new seed through the hub's
 * start path, say) is a thrown error in development rather than a UI that
 * quietly ends up in two states at once.
 */
import type { RunState } from '../sim/state';

export type Screen = 'boot' | 'hub' | 'run' | 'results';

const TRANSITIONS: Readonly<Record<Screen, readonly Screen[]>> = {
  boot: ['hub'],
  hub: ['run'],
  // A run ends in results; there is no way back to the hub mid-run except
  // Retreat, which is a run end like any other (§4.2).
  run: ['results'],
  // "Run again" goes straight to a new run; "Forge" goes to the hub.
  results: ['hub', 'run'],
};

export function canTransition(from: Screen, to: Screen): boolean {
  return TRANSITIONS[from].includes(to);
}

export function assertTransition(from: Screen, to: Screen): void {
  if (!canTransition(from, to)) throw new Error(`illegal screen transition ${from} → ${to}`);
}

/**
 * A story card (the Act 1 ending, the Abyss's opening) waits for a free hub
 * (playtest B3): its delay past, on the hub, with no modal and no Settings
 * over it. It never lands on another card or on a running arena.
 */
export function storyReady(
  now: number,
  story: { at: number } | null,
  screen: Screen,
  modalOpen: boolean,
  settingsOpen: boolean,
): boolean {
  return story !== null && now >= story.at && screen === 'hub' && !modalOpen && !settingsOpen;
}

/**
 * A mid-run explainer waits for a free arena (R1 §4, playtest B4): not over
 * the pause menu, another card, Settings, an open draft or a rift being
 * chosen, and never once the run is over.
 */
export function runCardReady(
  run: { draft: unknown; rift: { phase: string } | null; outcome: unknown },
  paused: boolean,
  modalOpen: boolean,
  settingsOpen: boolean,
): boolean {
  if (paused || modalOpen || settingsOpen || run.outcome) return false;
  return run.draft === null && run.rift?.phase !== 'choosing';
}

/**
 * A mid-run explainer whose moment has passed: the rift card ("tap it before
 * it closes") once its rift has shut, which a long draft can outlast (B4).
 * Dropped unread, it is told at the next rift instead.
 */
export function runCardStale(id: string, run: { rift: { phase: string } | null }): boolean {
  return id === 'tear' && run.rift?.phase !== 'shown';
}

/**
 * The light-fails beat (playtest-fun G1b): once a run, the first dip under
 * `at` of Max HP. Not at 0: a fall has its own beat.
 */
export function lastLightDue(hp: number, maxHp: number, told: boolean, at: number): boolean {
  return !told && hp > 0 && maxHp > 0 && hp / maxHp < at;
}

/**
 * Nothing threatens the tower (playtest-fun G2a): no boss standing, near
 * full health, nobody carried over from an earlier wave, and no body within
 * half the tower's range. The tower sits at the origin (sim/systems/tower.ts).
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

/**
 * Quiet waves hurried (playtest-fun G2a): the setting on, the field `calm`,
 * and nothing the speed must not touch: a dev speed, a slow beat, a pause, a
 * draft, a rift shown or being chosen, a run over. A stopped arena is never
 * hurrying, so the speed button never says ×6 over a still field.
 */
export function hurrying(
  run: Pick<RunState, 'boss' | 'tower' | 'stats' | 'enemies' | 'wave' | 'draft' | 'rift' | 'outcome'>,
  gate: { on: boolean; dev: boolean; beat: boolean; paused: boolean },
): boolean {
  if (!gate.on || gate.dev || gate.beat || gate.paused) return false;
  if (run.draft || run.rift?.phase === 'shown' || run.rift?.phase === 'choosing' || run.outcome) return false;
  return calm(run);
}
