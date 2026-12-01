/**
 * R7 (`plans/review-risks.md`): text that fits, and a phone that stays
 * portrait (a tablet turns since plans/large-screens.md §10.1). The size sweep itself runs in a browser (360×640, 375×812,
 * 412×915 at 100% and 130%); this pins what it found, so a later edit to the
 * manifest or the stylesheet can't quietly undo it.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (path: string): string => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const MANIFEST = read('android/app/src/main/AndroidManifest.xml');
const CSS = read('src/styles/main.css').replace(/\/\*[\s\S]*?\*\//g, '');
const TOKENS = read('src/styles/tokens.css');
const ACTIVITY = read('android/app/src/main/java/com/mariusdonci/bluehour/MainActivity.java');

/** Every declaration in the rules whose selector is exactly `sel`, joined. */
function rule(sel: string): string {
  const esc = sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const found = [...CSS.matchAll(new RegExp(`(?:^|\\})\\s*${esc}\\s*\\{([^}]*)\\}`, 'g'))].map((m) => m[1]);
  if (found.length === 0) throw new Error(`no rule for ${sel}`);
  return found.join('\n');
}

describe('R7: tablets and foldables', () => {
  it('declares a game, so Android 16 keeps the orientation lock on large screens', () => {
    expect(MANIFEST).toMatch(/<application[^>]*android:appCategory="game"/);
  });

  it('locks a phone to portrait and frees a large screen (plans/large-screens.md §10.1)', () => {
    // The manifest leaves orientation to the activity: a fixed lock there would hold tablets too.
    expect(MANIFEST).not.toMatch(/android:screenOrientation=/);
    expect(ACTIVITY).toMatch(/LARGE_SCREEN_DP\s*=\s*600/);
    expect(ACTIVITY).toMatch(/smallestScreenWidthDp\s*<\s*LARGE_SCREEN_DP\s*\?\s*ActivityInfo\.SCREEN_ORIENTATION_PORTRAIT\s*:\s*ActivityInfo\.SCREEN_ORIENTATION_FULL_USER/);
    // Applied at start and again on a fold or unfold, which the activity handles itself.
    expect(ACTIVITY).toMatch(/onCreate[\s\S]*applyOrientation\(/);
    expect(ACTIVITY).toMatch(/onConfigurationChanged[\s\S]*applyOrientation\(newConfig\)/);
    expect(MANIFEST).toMatch(/android:configChanges="[^"]*\borientation\b[^"]*\bscreenSize\b[^"]*\bsmallestScreenSize\b/);
  });

  it('centres a phone-width stage on anything wider', () => {
    expect(TOKENS).toMatch(/--stage-max-width:\s*480px/);
    expect(rule('.stage')).toMatch(/max-width:\s*var\(--stage-max-width\)/);
    expect(rule('#app')).toMatch(/justify-content:\s*center/);
  });

  it('lifts the letterbox only on a large stage (plans/large-screens.md §4.1)', () => {
    expect(rule(":root[data-form='medium']")).toMatch(/--stage-max-width:\s*none/);
    expect(rule(":root[data-form='expanded']")).toMatch(/--stage-max-width:\s*none/);
    expect(CSS).not.toMatch(/:root\[data-form='compact'\][^{]*\{[^}]*--stage-max-width/);
    expect(TOKENS).toMatch(/--content-max:\s*640px/);
  });

  it('puts the Forge web in the arena region only on an expanded stage (plans/large-screens.md §7.2)', () => {
    const web = rule(":root[data-form='expanded'] .hub .forge-web");
    expect(web).toMatch(/right:\s*100%/);
    expect(web).toMatch(/width:\s*var\(--arena-w/);
    // The panel-only parts stay hidden on every other stage.
    expect(CSS).toMatch(/\.forge-empty,\s*\.forge-queue\s*\{\s*display:\s*none;\s*\}/);
  });
});

describe('R7: 130% text on a small phone', () => {
  it('lets the hub home scroll rather than slide under the dock', () => {
    expect(rule('.hub-home')).toMatch(/overflow-y:\s*auto/);
    expect(rule('.hub-home')).toMatch(/min-height:\s*0/);
  });

  it('caps a tab label at what its tab fits', () => {
    expect(rule('.hub-tab')).toMatch(/container-type:\s*inline-size/);
    expect(rule('.hub-tab-label')).toMatch(/font-size:\s*min\(var\(--fs-xs\),\s*\d+cqi\)/);
  });

  it('keeps a tall draft on the stage: anchored low, scrolling, its title first', () => {
    const draft = rule('.draft');
    expect(draft).toMatch(/justify-content:\s*safe flex-end/);
    expect(draft).toMatch(/overflow-y:\s*auto/);
  });

  it('sizes draft cards by their content, with today’s heights as the floor', () => {
    expect(rule('.draft-row .draft-card')).toMatch(/height:\s*auto/);
    expect(rule('.draft-row .draft-card')).toMatch(/min-height:\s*232px/);
    expect(rule('.draft-row.is-many .draft-card')).toMatch(/min-height:\s*196px/);
    expect(rule('.draft-row.is-many .draft-card')).not.toMatch(/(^|[^-])height:\s*196px/);
  });

  it('caps a card’s pills at the card’s width, never below their 100% size', () => {
    expect(rule('.draft-card')).toMatch(/container-type:\s*inline-size/);
    expect(rule('.draft-card :is(.draft-card-new, .draft-card-suggested, .draft-card-badge)'))
      .toMatch(/font-size:\s*max\(min\(var\(--fs-xs\),\s*[\d.]+cqi\),\s*min\(var\(--fs-xs\),\s*12px\)\)/);
  });
});

describe('playtest 2026-12: layout', () => {
  const FORGE_TS = read('src/ui/hub/forge.ts');
  const HUD_TS = read('src/ui/hud.ts');

  it('B2: the draft clears the HUD’s top bar, measured by the HUD', () => {
    expect(rule('.draft')).toMatch(/padding:\s*var\(--hud-top-clear,/);
    expect(HUD_TS).toMatch(/setProperty\('--hud-top-clear'/);
  });

  it('B2: a short phone stage lowers the many-card floor', () => {
    expect(CSS).toMatch(/@media \(max-height:\s*740px\)\s*\{[^@]*:is\(\.draft-row\.is-many, \.draft-row\.is-quad\) \.draft-card \{\s*min-height:\s*150px/);
  });

  it('B5: the zoom column sits under the top bar, not at mid-height', () => {
    const zoom = rule('.hud-zoom');
    expect(zoom).not.toMatch(/top:\s*50%/);
    expect(zoom).toMatch(/top:\s*var\(--hud-top-clear,/);
  });

  it('U1: Next upgrade and the actions are pinned together at the foot', () => {
    expect(rule('.results-foot')).toMatch(/margin-top:\s*auto/);
    expect(rule('.results-foot')).toMatch(/position:\s*sticky/);
    expect(read('src/ui/results.ts')).toMatch(/<div class="results-foot">\s*<button type="button" class="results-next">[\s\S]*?<div class="results-actions">/);
  });

  it('U6: sub-views go back by a chevron, not a full-width Done', () => {
    for (const f of ['tactics', 'pacts', 'contracts', 'omen']) {
      const src = read(`src/ui/hub/${f}.ts`);
      expect(src, f).toMatch(/class="view-back" aria-label="Back">\$\{iconMarkup\('io-chevron-back'\)\}/);
      expect(src, f).not.toMatch(/tactics-done/);
    }
  });

  it('A1: the web’s nodes are buttons a keyboard reaches', () => {
    expect(FORGE_TS).toMatch(/tabindex: '0', role: 'button', 'aria-label':/);
    expect(FORGE_TS).toMatch(/role: 'group'/);
    expect(FORGE_TS).not.toMatch(/role: 'application'/);
    expect(FORGE_TS).toMatch(/addEventListener\('keydown'/);
  });

  it('A2: the level labels are counter-scaled against the zoom', () => {
    expect(rule('.forge-level')).toMatch(/font-size:\s*calc\(var\(--fs-xs\)\s*\*\s*var\(--label-k,\s*1\)\)/);
    expect(FORGE_TS).toMatch(/setProperty\('--label-k', String\(Math\.max\(1, 1 \/ v\.scale\)\)\)/);
  });

  it('U8: the buy button says its verb', () => {
    expect(FORGE_TS).toMatch(/<span class="forge-buy-verb">\$\{verb\}<\/span>/);
  });
});
