import type { DamageNumbers, DraftTimer, FrameRate, MotionSetting, Profile } from '../meta/profile';
import { TEXT_SCALES } from '../meta/profile';
import { LONG_DRAFT_SECONDS, SHORT_DRAFT_SECONDS } from '../meta/automation';
import { BALANCE } from '../content/balance';
import type { QualityTier } from '../render/quality';
import type { CanvasMode } from '../render/canvasMode';
import { Capacitor } from '@capacitor/core';
import { formatNumber } from '../core/format';
import { importProfile, type BackupInfo } from '../meta/save/transfer';
import { segmented, switchRow, type Choice } from './controls';
import { turnPage } from './pageNav';
import { icon } from './icon';
import type { IconId } from '../content/icons';
import { FREE_REGIONS, type Plan } from '../meta/plan';

type Settings = Profile['settings'];

/** Everything the settings can ask the app to do. */
export interface SettingsActions {
  /**
   * Change the profile's settings: the app applies them, and saves them
   * unless `save` is false (a slider mid-drag; it saves when let go).
   */
  change(edit: (s: Settings) => void, save?: boolean): void;
  /** The stored quality preference and the tier in force. */
  quality(): { pref: 'auto' | QualityTier; tier: QualityTier };
  setQuality(pref: 'auto' | QualityTier): void;
  /** Where the canvas draws: the stored choice, and the mode this launch runs in. */
  canvas(): { pref: CanvasMode; active: CanvasMode };
  setCanvas(mode: CanvasMode): void;
  /** Erase the profile and start over (P9). Only offered between runs. */
  reset(): void;
  /** Copy the profile to the clipboard as text (U12); false if the platform refused. */
  copySave(): Promise<boolean>;
  /** Save the profile to a file (U12); where it went, in words. */
  saveFile(): Promise<string>;
  /** Ask for a save file and read it (U12); null if none was chosen. */
  pickFile(): Promise<string | null>;
  /** The rolling backups kept (U12), newest first, and one read back. */
  backups(): Promise<BackupInfo[]>;
  readBackup(slot: number): Promise<Profile | null>;
  /** Replace the profile with `profile` (an import or a backup) and start from it. Between runs only. */
  replace(profile: Profile): void;
  /** The panel closed. */
  closed(): void;
  /** The plan, and whether this build has the dev switch (plans/monetization.md §3.4). */
  purchase(): { plan: Plan; devSwitch: boolean; devPlan: Plan | null };
  /** Open the paywall. Between runs only. */
  paywall(): void;
  /** Ask Google Play for the purchase again; how it ended, in words. */
  restore(): Promise<string>;
  /** Dev and debug builds: play as `plan`, or null for what the store says. */
  setDevPlan(plan: Plan | null): void;
}

/** The dev switch's choices: the store's answer, or a plan forced. */
const DEV_PLAN_CHOICES: readonly Choice<'store' | Plan>[] = [
  { value: 'store', label: 'Store' },
  { value: 'free', label: 'Free' },
  { value: 'full', label: 'Full' },
];

const QUALITY_CHOICES: readonly Choice<'auto' | QualityTier>[] = [
  { value: 'auto', label: 'Auto' },
  { value: 'high', label: 'High' },
  { value: 'medium', label: 'Medium' },
  { value: 'low', label: 'Low' },
];
const CANVAS_CHOICES: readonly Choice<CanvasMode>[] = [
  { value: 'gpu', label: 'GPU' },
  { value: 'cpu', label: 'CPU' },
];
/** The draft's clock (R1 §5). */
const DRAFT_TIMER_CHOICES: readonly Choice<DraftTimer>[] = [
  { value: 'off', label: 'Off' },
  { value: 'short', label: 'Short' },
  { value: 'on', label: 'Standard' },
  { value: 'long', label: 'Long' },
];

const DRAFT_TIMER_NOTE: Readonly<Record<DraftTimer, string>> = {
  short: `The suggested card is taken after ${SHORT_DRAFT_SECONDS} seconds.`,
  on: `The suggested card is taken after ${BALANCE.draft.seconds} seconds (fewer with the Tactician).`,
  long: `The suggested card is taken after ${LONG_DRAFT_SECONDS} seconds.`,
  off: `The arena waits for your pick. Once you own the Tactician, it picks after ${LONG_DRAFT_SECONDS} seconds.`,
};

/** Frames drawn a second (R5 §2). */
const FRAME_RATE_CHOICES: readonly Choice<FrameRate>[] = [
  { value: 30, label: '30' },
  { value: 60, label: '60' },
  { value: 'device', label: 'Device' },
];

const MOTION_CHOICES: readonly Choice<MotionSetting>[] = [
  { value: 'system', label: 'Device' },
  { value: 'reduce', label: 'Reduced' },
  { value: 'full', label: 'Full' },
];
/** Crit numbers (playtest-fun G9f). */
const DAMAGE_NUMBER_CHOICES: readonly Choice<DamageNumbers>[] = [
  { value: 'on', label: 'On' },
  { value: 'big', label: 'Big hits' },
  { value: 'off', label: 'Off' },
];
const PALETTE_CHOICES: readonly Choice<Settings['palette']>[] = [
  { value: 'standard', label: 'Standard' },
  { value: 'safe', label: 'Colourblind' },
];
const KEEP_AWAKE_NOTE = {
  on: 'The screen stays on while a run plays, so a run left alone keeps going. Off in the hub and when paused.',
  off: 'The screen turns off on the phone’s usual timeout, and the run pauses until you come back.',
} as const;

/** A loaded profile waiting for the player's word, and where it came from. */
interface Pending {
  profile: Profile;
  from: string;
}

/** How long ago a wall-clock time was, in a few words. */
function ago(ms: number): string {
  const m = Math.max(0, Math.round((Date.now() - ms) / 60_000));
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  return h < 48 ? `${h} h ago` : `${Math.round(h / 24)} days ago`;
}

/**
 * Settings (§10.1: behind the hub's gear, and in the pause menu): sound
 * and its three levels (§10.4), quality, text size, colours, screen shake
 * and reduced motion, a Stats page (§10.2: the numbers the HUD leaves
 * out), and, between runs, the save (U12: copy, file, load, backups) and a
 * reset that asks twice.
 */
export class SettingsPanel {
  private el: HTMLElement | null = null;
  private page: 'options' | 'stats' = 'options';
  /** The page the card on screen shows: a redraw onto the other one turns the page. */
  private drawn: 'options' | 'stats' | null = null;
  private profile: Profile | null = null;
  private canReset = false;
  private confirming = false;
  /** U12: the paste box is open, with what is in it. */
  private loading: { text: string } | null = null;
  /** U12: a profile read from a paste, a file or a backup, waiting to replace this one. */
  private pending: Pending | null = null;
  /** U12: the last thing the save controls did, or what went wrong. */
  private message = '';
  /** The message is a refusal (an import that would not read): the identity's one legitimate red. */
  private failed = false;
  /** What Restore purchase last said. */
  private restoreMessage = '';
  private backupList: BackupInfo[] = [];

  constructor(private readonly host: HTMLElement, private readonly actions: SettingsActions) {}

  get open(): boolean {
    return this.el !== null;
  }

  show(profile: Profile, canReset: boolean): void {
    this.profile = profile;
    this.canReset = canReset;
    this.confirming = false;
    this.loading = null;
    this.pending = null;
    this.message = '';
    this.failed = false;
    this.restoreMessage = '';
    this.page = 'options';
    if (canReset) {
      void this.actions.backups().then((list) => {
        this.backupList = list;
        if (this.open) this.render();
      });
    }
    if (!this.el) {
      const scrim = document.createElement('div');
      scrim.className = 'modal-scrim';
      this.host.appendChild(scrim);
      this.el = scrim;
    }
    this.render();
    this.el.querySelector<HTMLElement>('.settings-done')?.focus({ preventScroll: true });
  }

  close(): void {
    if (!this.el) return;
    this.el.remove();
    this.el = null;
    this.drawn = null;
    this.actions.closed();
  }

  private render(): void {
    const p = this.profile;
    if (!p || !this.el) return;
    const card = document.createElement('div');
    card.className = 'modal-card settings';
    card.setAttribute('role', 'dialog');
    card.setAttribute('aria-modal', 'true');
    card.setAttribute('aria-label', 'Settings');
    const title = document.createElement('h2');
    title.className = 'modal-title';
    title.textContent = 'Settings';
    const pages = segmented<'options' | 'stats'>(
      [{ value: 'options', label: 'Options' }, { value: 'stats', label: 'Stats' }],
      this.page,
      (v) => { this.page = v; this.render(); },
      'Page',
    );
    const body = document.createElement('div');
    body.className = 'settings-body';
    if (this.page === 'options') this.options(body, p.settings);
    else this.stats(body, p);
    // The pages turn inside this box; the title, the tabs and Done stay put.
    const box = document.createElement('div');
    box.className = 'settings-pages';
    box.append(body);
    const done = document.createElement('button');
    done.type = 'button';
    done.className = 'btn btn-primary settings-done';
    done.textContent = 'Done';
    done.addEventListener('click', () => this.close());
    card.append(title, pages, box, done);
    // A redraw keeps the player's place in the list, and doesn't replay the
    // card's opening animation: only a card that wasn't up yet reveals.
    const prev = this.el.querySelector<HTMLElement>('.settings');
    const scroll = prev?.querySelector<HTMLElement>('.settings-pages')?.scrollTop ?? 0;
    if (prev) card.style.animation = 'none';
    // Options → Stats is a tab to the right: forward. The live page only, never one still leaving.
    const left = prev && this.drawn && this.drawn !== this.page
      ? prev.querySelector<HTMLElement>('.settings-pages > .settings-body:not(.page-leaving)')
      : null;
    this.el.replaceChildren(card);
    box.scrollTop = scroll;
    if (left) turnPage(box, left, body, this.page === 'stats' ? 'forward' : 'backward');
    this.drawn = this.page;
  }

  private options(body: HTMLElement, s: Settings): void {
    const set = (edit: (s: Settings) => void): void => {
      this.actions.change(edit);
      this.render();
    };
    // A switch flips in place and saves without a redraw, so its thumb slides; what it governs follows here.
    const flip = (edit: (s: Settings, on: boolean) => void, after?: (on: boolean) => void) => (on: boolean): void => {
      this.actions.change((x) => edit(x, on));
      after?.(on);
    };
    const q = this.actions.quality();
    const c = this.actions.canvas();
    const awakeNote = note(s.keepAwake ? KEEP_AWAKE_NOTE.on : KEEP_AWAKE_NOTE.off);
    body.append(
      section('Sound',
        switchRow('Sound', s.sound, flip((x, on) => { x.sound = on; })),
        row('Master', slider(s.volume.master, (v, save) => this.actions.change((x) => { x.volume.master = v; }, save), 'Master volume')),
        row('Effects', slider(s.volume.sfx, (v, save) => this.actions.change((x) => { x.volume.sfx = v; }, save), 'Effects volume')),
        row('Music', slider(s.volume.music, (v, save) => this.actions.change((x) => { x.volume.music = v; }, save), 'Music volume')),
      ),
      section('Display',
        row('Quality', segmented(QUALITY_CHOICES, q.pref, (v) => { this.actions.setQuality(v); this.render(); }, 'Quality')),
        note(q.pref === 'auto' ? `Running at ${q.tier}.` : ''),
        row('Drawing', segmented(CANVAS_CHOICES, c.pref, (v) => { this.actions.setCanvas(v); this.render(); }, 'Canvas drawing')),
        note(c.pref !== c.active ? `Applies on the next launch. Drawing on the ${c.active.toUpperCase()} now.` : ''),
        row('Text size', segmented(TEXT_SCALES.map((k) => ({ value: k, label: `${Math.round(k * 100)}%` })), s.textScale,
          (v) => set((x) => { x.textScale = v; }), 'Text size')),
        row('Colours', segmented(PALETTE_CHOICES, s.palette, (v) => set((x) => { x.palette = v; }), 'Weapon colours')),
        row('Damage numbers', segmented(DAMAGE_NUMBER_CHOICES, s.damageNumbers, (v) => set((x) => { x.damageNumbers = v; }), 'Damage numbers')),
        row('Frame rate', segmented(FRAME_RATE_CHOICES, s.frameRate, (v) => set((x) => { x.frameRate = v; }), 'Frame rate')),
        switchRow('Keep the screen on', s.keepAwake, flip((x, on) => { x.keepAwake = on; }, (on) => {
          awakeNote.textContent = on ? KEEP_AWAKE_NOTE.on : KEEP_AWAKE_NOTE.off;
        }), 'In runs'),
        awakeNote,
      ),
      section('Gameplay',
        row('Draft timer', segmented(DRAFT_TIMER_CHOICES, s.draftTimer, (v) => set((x) => { x.draftTimer = v; }), 'Draft timer')),
        note(DRAFT_TIMER_NOTE[s.draftTimer]),
        switchRow('Hurry quiet waves', s.hurry, flip((x, on) => { x.hurry = on; }), 'Double speed while nothing nears the tower'),
      ),
      section('Motion',
        switchRow('Screen shake', s.shake, flip((x, on) => { x.shake = on; })),
        row('Motion', segmented(MOTION_CHOICES, s.motion, (v) => set((x) => { x.motion = v; }), 'Reduced motion')),
      ),
    );
    body.append(section('Full game', this.purchase()));
    if (!this.canReset) {
      body.append(section('Progress', note('Reset is in the hub\'s settings, between runs.')));
      return;
    }
    body.append(section('Save', this.transfer()));
    const reset = document.createElement('div');
    reset.className = 'settings-reset';
    if (this.confirming) {
      reset.append(
        note('Erase every shard, node, relic and record? This cannot be undone.'),
        button('Keep it', 'btn btn-tertiary', () => { this.confirming = false; this.render(); }),
        button('Erase', 'btn btn-danger', () => this.actions.reset()),
      );
    } else {
      reset.append(button('Reset progress', 'btn btn-tertiary btn-danger', () => { this.confirming = true; this.render(); }));
    }
    body.append(section('Progress', reset));
  }

  /**
   * The purchase (plans/monetization.md §3.4): the plan, Restore purchase,
   * and between runs the way to the paywall. Dev and debug builds add the
   * plan switch, so the free plan can be played without a store.
   */
  private purchase(): HTMLElement {
    const box = document.createElement('div');
    box.className = 'settings-transfer';
    const { plan, devSwitch, devPlan } = this.actions.purchase();
    box.append(note(plan === 'full' ? 'Full game. Thank you for playing.' : `Free: Regions 1–${FREE_REGIONS}, their bosses and Trials.`));
    // Not mid-run: the paywall would stand over a run the pause menu can't resume.
    if (plan === 'free' && this.canReset) {
      box.append(button('Open the full game', 'btn', () => {
        this.close();
        this.actions.paywall();
      }));
    }
    box.append(
      button('Restore purchase', 'btn', () => {
        this.restoreMessage = 'Asking Google Play…';
        this.render();
        void this.actions.restore().then((said) => {
          this.restoreMessage = said;
          if (this.open) this.render();
        });
      }),
      note(this.restoreMessage),
    );
    if (devSwitch) {
      box.append(
        row('Plan (dev)', segmented(DEV_PLAN_CHOICES, devPlan ?? 'store', (v) => {
          this.actions.setDevPlan(v === 'store' ? null : v);
          this.render();
        }, 'Plan (dev)')),
      );
    }
    return box;
  }

  /** The save (U12): take the profile elsewhere as text or a file, bring one back, or restore a backup. */
  private transfer(): HTMLElement {
    const box = document.createElement('div');
    box.className = 'settings-transfer';
    const say = (text: string): void => {
      this.message = text;
      this.failed = false;
      this.render();
    };
    const take = (text: string, from: string): void => {
      try {
        this.pending = { profile: importProfile(text), from };
        this.loading = null;
        this.message = '';
      } catch (err) {
        this.message = err instanceof Error ? err.message : 'That is not a saved profile.';
        this.failed = true;
      }
      this.render();
    };
    if (this.pending) {
      const p = this.pending.profile;
      box.append(
        note(`Replace this profile with ${this.pending.from}? ${formatNumber(p.records.runs)} run${p.records.runs === 1 ? '' : 's'}, ${formatNumber(p.shards)} shards, best wave ${p.records.bestWave}. This one is lost unless you saved it.`),
        button('Keep mine', 'btn btn-tertiary', () => { this.pending = null; this.render(); }),
        button('Replace', 'btn btn-danger', () => this.actions.replace(p)),
      );
      return box;
    }
    if (this.loading) {
      const area = document.createElement('textarea');
      area.className = 'settings-paste';
      area.rows = 3;
      area.placeholder = 'Paste a saved profile here';
      area.setAttribute('aria-label', 'Saved profile');
      area.value = this.loading.text;
      area.addEventListener('input', () => { if (this.loading) this.loading.text = area.value; });
      box.append(
        area,
        button('Check', 'btn', () => take(area.value, 'the pasted one')),
        button('Choose file', 'btn', () => void this.actions.pickFile().then((text) => {
          if (text !== null) take(text, 'the one in the file');
        })),
        button('Cancel', 'btn btn-tertiary', () => { this.loading = null; this.message = ''; this.failed = false; this.render(); }),
        note(this.message, this.failed),
      );
      return box;
    }
    box.append(
      note(
        // R9: Auto Backup carries files/ (the save) to a new phone; see res/xml/backup_rules.xml.
        Capacitor.getPlatform() === 'android'
          ? 'Moves to a new phone with Android backup, or copy your save here.'
          : 'Take your progress to another install, or bring it back.',
      ),
      button('Copy save', 'btn', () => void this.actions.copySave().then((ok) => say(ok ? 'Copied. Paste it somewhere safe.' : 'The clipboard said no. Try Save file.'))),
      button('Save file', 'btn', () => void this.actions.saveFile().then((where) => say(`Saved to ${where}.`), () => say('The file couldn’t be saved. Try Copy save.')), 'io-share'),
      button('Load save', 'btn', () => { this.loading = { text: '' }; this.message = ''; this.failed = false; this.render(); }, 'io-download'),
      note(this.message, this.failed),
    );
    if (this.backupList.length > 0) {
      const list = document.createElement('ul');
      list.className = 'settings-backups';
      list.setAttribute('aria-label', 'Backups');
      for (const b of this.backupList) {
        const li = document.createElement('li');
        const label = document.createElement('span');
        label.textContent = `Run ${formatNumber(b.runs)} · ${formatNumber(b.shards)} shards · ${ago(b.savedAt)}`;
        li.append(label, button('Restore', 'btn btn-sm', () => void this.actions.readBackup(b.slot).then((profile) => {
          if (!profile) return say('That backup does not read any more.');
          this.pending = { profile, from: `the backup from ${ago(b.savedAt)}` };
          this.render();
        })));
        list.append(li);
      }
      box.append(note('Kept at the end of each of your last runs:'), list);
    }
    return box;
  }

  private stats(body: HTMLElement, p: Profile): void {
    const r = p.records;
    const bossKills = Object.values(p.bosses).reduce((n, b) => n + b.kills, 0);
    const feats = Object.keys(p.feats).length;
    const days = Math.max(1, Math.ceil((Date.now() - p.createdAt) / 86_400_000));
    const lines: [string, string][] = [
      ['Runs', formatNumber(r.runs)],
      ['Best wave', r.bestWave > 0 ? String(r.bestWave) : '—'],
      ['Enemies slain', formatNumber(r.kills)],
      ['Elites slain', formatNumber(r.elites)],
      ['Bosses felled', formatNumber(bossKills)],
      ['Most shards in a run', formatNumber(r.bestShards)],
      ['Relics found', String(Object.keys(p.relics).length)],
      ['Evolutions found', String(p.recipes.found.length)],
      ['Feats earned', String(feats)],
      ['Deepest Abyss floor', p.abyss.best > 0 ? String(p.abyss.best) : '—'],
      ['Days since the first light', String(days)],
    ];
    const dl = document.createElement('dl');
    dl.className = 'settings-stats';
    for (const [k, v] of lines) {
      const div = document.createElement('div');
      const dt = document.createElement('dt');
      dt.textContent = k;
      const dd = document.createElement('dd');
      dd.textContent = v;
      div.append(dt, dd);
      dl.append(div);
    }
    body.append(dl);
  }
}

function section(label: string, ...children: HTMLElement[]): HTMLElement {
  const s = document.createElement('section');
  s.className = 'settings-section';
  const h = document.createElement('h3');
  h.className = 'settings-heading';
  h.textContent = label;
  s.append(h, ...children);
  return s;
}

function row(label: string, control: HTMLElement): HTMLElement {
  const r = document.createElement('div');
  r.className = 'settings-row';
  const l = document.createElement('span');
  l.className = 'settings-label';
  l.textContent = label;
  r.append(l, control);
  return r;
}

function note(text: string, error = false): HTMLElement {
  const p = document.createElement('p');
  p.className = error ? 'settings-note settings-error' : 'settings-note';
  p.textContent = text;
  p.hidden = text === '';
  return p;
}

/** A labelled button, with an optional leading UI glyph (plans/visual-identity.md §8.1). */
function button(label: string, cls: string, onClick: () => void, glyph?: IconId): HTMLButtonElement {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = cls;
  b.textContent = label;
  if (glyph) b.prepend(icon(glyph, { size: 20 }));
  b.addEventListener('click', onClick);
  return b;
}

/**
 * A 0–1 level as a 0–100 slider. It reports while dragging, to be heard at
 * once, and again when let go, to be saved; it never re-renders under the thumb.
 */
function slider(value: number, change: (v: number, save: boolean) => void, label: string): HTMLElement {
  const input = document.createElement('input');
  input.type = 'range';
  input.className = 'settings-slider';
  input.min = '0';
  input.max = '100';
  input.step = '5';
  input.value = String(Math.round(value * 100));
  input.setAttribute('aria-label', label);
  // The accent fill up to the thumb (plans/visual-identity.md §5.6).
  const fill = (): void => input.style.setProperty('--fill', `${input.value}%`);
  fill();
  input.addEventListener('input', () => {
    fill();
    change(Number(input.value) / 100, false);
  });
  input.addEventListener('change', () => change(Number(input.value) / 100, true));
  return input;
}
