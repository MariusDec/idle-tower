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

/** Empty every bucket, so no projectile is held past the frame it was drawn in. */
function clearBuckets(): void {
  for (const groups of [bolts, pellets, darts, blades]) for (const list of groups) list.length = 0;
}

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
        clearBuckets();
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
