import { BALANCE } from '../content/balance';
import { EVOLUTIONS } from '../content/evolutions';
import { PASSIVES } from '../content/passives';
import { abyssRelics } from '../content/relics';
import { frameById } from '../content/frames';
import type { BehaviourId, CardItemId, Effect, FrameId, FusionId, PactId, StatMod, TrialRule, WeaponId } from '../content/types';
import { isWeaponId } from '../sim/systems/draft';
import { selectedTrial, trialEffects } from './trials';
import { contractLead, contractRules, takenContract } from './contracts';
import { secretConfig, secretEffects } from './secrets';
import {
  abyssStart, act2Open, activeSets, bossDown, equippedRelics, inAbyss, inRush, pastRegions, relicRank, relicSlots, selectedFrame, selectedRegion, wornCursed,
} from './collection';
import { cursedTable, isCursed } from '../content/cursed';
import { WEAPON_BY_ID } from '../content/weapons';
import { FORGE_WEB, activeNodes, freshWeapons } from './forge';
import { neverList, priorityList } from './automation';
import { runPacts } from './pacts';
import { pactLoad } from '../sim/pacts';
import type { Profile } from './profile';
import { STAR_WEB, starGifts } from './stars';
import type { AnomalyConfig, Card, ReliquaryConfig, RiftConfig, RunConfig } from '../sim/state';
import { BOSSES } from '../content/bosses';
import type { BossId, RelicId, RiftId } from '../content/types';
import { RELIC_BY_ID } from '../content/relics';
import { RIFTS } from '../content/rifts';

export type { RunConfig };

/** The first draft of the game (§7.1): one of each kind of card, nothing to misread. */
export const FIRST_DRAFT: readonly Card[] = [
  { kind: 'weapon', id: 'arcane-bolt', level: 2 },
  { kind: 'passive', id: 'power', level: 1 },
  { kind: 'passive', id: 'fortify', level: 1 },
];

/**
 * A profile's very first run (playtest F1): no run banked, nothing bought,
 * and the first draft still to teach. The last two keep the tools' synthetic
 * towers (a Forge preset on a fresh profile, `tools/inspect.ts#veteran` past
 * the first draft) from wearing the first run's ward.
 */
export function firstRun(profile: Profile): boolean {
  return profile.records.runs === 0 && Object.keys(profile.forge).length === 0 && !profile.tutorial.firstDraft;
}

/**
 * Profile → frozen `RunConfig` (§12.3). Resolves the chosen frame and region
 * and every Forge, Constellation and relic effect once per run, so the sim
 * never sees the profile. The region's rule is the sim's: it reads the
 * region it runs in; so are the pacts' numbers (`sim/pacts.ts`).
 *
 * `extra` rules fold in after a Trial's and a contract's: the Daily Omen
 * (plans/late-game/11) builds its day's tower this way, through the one consumer.
 */
export function buildRunConfig(profile: Profile, extra: readonly TrialRule[] = []): RunConfig {
  const abyss = inAbyss(profile);
  // A Trial (N5) sets the frame, the weapons, the slots and the omens; never in the Abyss or Boss Rush.
  // A contract (plans/late-game/10 §4.5) sets the same, in the Abyss and Boss Rush too; a run is one or the other.
  const contract = takenContract(profile);
  const trial = pastRegions(profile) || contract ? null : selectedTrial(profile);
  const rules = trialRules([...(trial?.rules ?? []), ...contractRules(contract), ...extra]);
  const frame = rules.frame ? frameById(rules.frame) : selectedFrame(profile);
  const region = selectedRegion(profile);
  const mods: StatMod[] = [];
  // A card that names a weapon (carry, evolve, a fusion's half) starts with it mounted, inside a `weapons` rule too.
  const lead = contractLead(contract);
  const first: WeaponId = lead && (!rules.weapons || rules.weapons.includes(lead)) ? lead : rules.weapons?.[0] ?? frame.startingWeapon;
  const pool: CardItemId[] = [first];
  let weaponSlots: number = BALANCE.slots.weapon;
  let passiveSlots: number = BALANCE.slots.passive;
  const behaviours: Partial<Record<BehaviourId, number>> = {};
  const fusions: FusionId[] = [];
  // Every effect applies once per owned level (a keystone switched off, none); a frame's quirk is one level.
  // A stat applies as one contribution of `level` times its size: the same
  // to the resolver, and a mastery hundreds of levels deep stays one line.
  // An ascended star's levels past its last (N10) are one multiplier more.
  const effects: Effect[] = [...frame.effects];
  const webs = [
    ...activeNodes(profile).map((o) => ({ ...o, stats: FORGE_WEB.statMods(o.node, o.level) })),
    ...STAR_WEB.ownedNodes(profile).map((o) => ({ ...o, stats: STAR_WEB.statMods(o.node, o.level) })),
  ];
  for (const { node, level, stats } of webs) {
    mods.push(...stats);
    for (const e of node.effects) {
      if (e.kind !== 'stat') for (let i = 0; i < level; i++) effects.push(e);
    }
  }
  // The notables Trials paid (N5) apply to every run, like a Forge node's.
  effects.push(...trialEffects(profile));
  // Found secrets (plans/late-game/05) do the same: a sideways rule, never bought.
  effects.push(...secretEffects(profile));
  // A relic's effects at rank I, and its per-rank effects once per rank past it (§5.3).
  // A cursed relic (plans/late-game/03) holds only in the Abyss: its boon at rank, its curse once.
  for (const { relic, rank } of equippedRelics(profile)) {
    if (isCursed(relic)) continue;
    effects.push(...relic.effects);
    for (let i = 1; i < rank; i++) effects.push(...relic.perRank);
  }
  for (const { relic, rank } of wornCursed(profile)) {
    effects.push(...relic.effects);
    for (let i = 1; i < rank; i++) effects.push(...relic.perRank);
    effects.push(...(relic.curse?.effects ?? []));
  }
  // A set worn whole (N6) adds its bonus the same way, at the set's rank.
  for (const { set, rank } of activeSets(profile)) {
    effects.push(...set.effects);
    for (let i = 1; i < rank; i++) effects.push(...set.perRank);
  }
  for (const e of effects) {
    switch (e.kind) {
      case 'stat':
        mods.push(e.mod);
        break;
      case 'unlockCard':
        if (!pool.includes(e.id)) pool.push(e.id);
        break;
      case 'slot':
        if (e.slot === 'weapon') weaponSlots += e.n;
        else if (e.slot === 'passive') passiveSlots += e.n;
        // A relic slot is the profile's: `relicSlots` counts it.
        break;
      case 'behaviour':
        behaviours[e.id] = (behaviours[e.id] ?? 0) + 1;
        break;
      case 'automation':
        // The app's, not the run's: `meta/automation.ts` consumes it.
        break;
      case 'fusion':
        if (!fusions.includes(e.id)) fusions.push(e.id);
        break;
      case 'frame':
      case 'mastery':
      case 'relics':
      case 'starlight':
        // The profile's, between runs: `meta/stars.ts#starGifts` consumes them.
        break;
      default: {
        const exhaustive: never = e;
        return exhaustive;
      }
    }
  }
  // A Trial's weapons (N5) are all the draft may offer, unlocked or not: it is authored.
  if (rules.weapons) {
    const only = rules.weapons;
    for (let i = pool.length - 1; i >= 0; i--) if (isWeaponId(pool[i]) && !only.includes(pool[i] as WeaponId)) pool.splice(i, 1);
    for (const id of only) if (!pool.includes(id)) pool.push(id);
  }
  // Passives that join with a weapon (§4.5) follow it into the pool; a
  // starred one (§9) is in it only if a star's `unlockCard` put it there.
  for (const p of PASSIVES) {
    if (p.starred || pool.includes(p.id)) continue;
    if (!p.joinsWith || pool.includes(p.joinsWith)) pool.push(p.id);
  }
  // The first run's ward (playtest F1): a profile that has never banked a run, so never bought a node.
  if (firstRun(profile)) mods.push({ key: 'maxHp', pct: BALANCE.tutorial.firstRunHp });
  // A Trial's slots (N5) are a ceiling on what the Forge gave.
  if (rules.weaponSlots !== undefined) weaponSlots = Math.min(weaponSlots, rules.weaponSlots);
  if (rules.passiveSlots !== undefined) passiveSlots = Math.min(passiveSlots, rules.passiveSlots);
  // A weapon fresh from the Forge (plans/forge-weapon-pacing.md): never in an
  // authored run (a Trial, a contract, the Daily Omen), the Abyss or Boss Rush.
  const authored = trial !== null || !!contract || extra.length > 0 || abyss || inRush(profile);
  const debut = authored ? null : freshWeapons(profile).find((w) => w !== first && pool.includes(w)) ?? null;
  return Object.freeze({
    frameId: frame.id,
    regionId: region.index,
    // A waypoint (plans/late-game/08 §4.4): the descent starts at a stratum's foot.
    ...(abyss && abyssStart(profile) > 1 ? { startFloor: abyssStart(profile) } : {}),
    startingWeapon: first,
    trial: trial?.id ?? null,
    contract: contract?.id ?? null,
    mods: Object.freeze(mods),
    weaponSlots,
    passiveSlots,
    pool: Object.freeze(pool),
    debut,
    firstDraft: profile.tutorial.firstDraft ? null : FIRST_DRAFT,
    behaviours: Object.freeze(behaviours),
    // The Abyss's guardians and Boss Rush's bosses are never a first kill: their regions' are.
    firstKill: !pastRegions(profile) && !bossDown(profile, region.boss),
    relicDrops: relicSlots(profile) > 0,
    recipes: Object.freeze(EVOLUTIONS.filter((e) => profile.recipes.found.includes(e.id)).map((e) => e.id)),
    fusions: Object.freeze(fusions),
    priority: tactics(priorityList(profile), pool),
    never: tactics(neverList(profile), pool),
    // A Trial's omens stand in for the pacts (N5): it is authored, and pays no heat.
    // A contract's omens are Act 1's (plans/late-game/10 §3): its heat is the player's own pacts.
    pacts: Object.freeze(trial ? rules.pacts : { ...runPacts(profile), ...rules.pacts }),
    abyssRelics: Object.freeze(abyss ? abyssRelics(starGifts(profile).relicSets) : []),
    rifts: riftConfig(profile, trial !== null),
    reliquaries: abyss ? reliquaryConfig(profile, pool) : null,
    anomaly: anomalyConfig(profile, trial !== null),
    // Secrets (plans/late-game/05): never in an authored or shared run.
    secrets: secretConfig(profile, trial !== null || inRush(profile)),
  });
}

/** True once anomalies can come (plans/late-game/04 §2): the profile has found its first recipe. */
export function anomaliesOpen(profile: Profile): boolean {
  return profile.recipes.found.length > 0;
}

/**
 * The chance a run holds an anomaly (plans/late-game/04 §3): 0 before the
 * gate, in a Trial and in Boss Rush; certain until the first is offered;
 * then the base, plus a step per dry run up to the cap, doubled in the Abyss.
 */
export function anomalyChance(profile: Profile, trial: boolean): number {
  if (trial || inRush(profile) || !anomaliesOpen(profile)) return 0;
  const A = BALANCE.anomalies;
  const met = profile.anomalies.found.length + profile.anomalies.glimpsed.length > 0;
  const base = met ? Math.min(A.dryCap, A.chance + profile.anomalies.dry * A.dryStep) : A.first;
  return Math.min(1, base * (inAbyss(profile) ? A.abyss : 1));
}

/** The run's anomaly roll (plans/late-game/04): null where none can come. */
export function anomalyConfig(profile: Profile, trial: boolean): AnomalyConfig | null {
  const chance = anomalyChance(profile, trial);
  return chance > 0 ? Object.freeze({ chance }) : null;
}

/**
 * Reliquaries (plans/late-game/03 §3.1): the Abyss only. Only the Gate's
 * cursed relics ship so far, so only the Deepwarden leaves one.
 * A relic leaning on a weapon missing from the pool never drops.
 */
export function reliquaryConfig(profile: Profile, pool: readonly CardItemId[]): ReliquaryConfig {
  const t = cursedTable('gate');
  const usable = (id: RelicId): boolean => {
    const leans = RELIC_BY_ID[id].leans;
    return !leans || (WEAPON_BY_ID[leans] !== undefined && pool.includes(leans));
  };
  const boss: Partial<Record<BossId, RelicId>> = {};
  for (const [b, id] of Object.entries(t.boss) as [BossId, RelicId][]) if (usable(id)) boss[b] = id;
  return Object.freeze({
    elite: Object.freeze(t.elite.filter(usable)),
    boss: Object.freeze(boss),
    sure: Object.freeze((Object.keys(boss) as BossId[]).filter((b) => relicRank(profile, boss[b]!) === 0)),
    first: !profile.tutorial.firstReliquary,
  });
}

/** What a Trial's or a contract's rules (N5, plans/late-game/10) come to, for `buildRunConfig`; empty for an ordinary run. */
export interface TrialRules {
  frame?: FrameId;
  weapons?: readonly WeaponId[];
  weaponSlots?: number;
  passiveSlots?: number;
  pacts: Partial<Record<PactId, number>>;
}

/** Fold a list of rules into one set of overrides: the rules' one consumer (shared with plans/late-game/11). */
export function trialRules(list: readonly TrialRule[]): TrialRules {
  const out: TrialRules = { pacts: {} };
  for (const r of list) {
    switch (r.kind) {
      case 'frame':
        out.frame = r.frame;
        break;
      case 'weapons':
        out.weapons = r.ids;
        break;
      case 'slots':
        if (r.weapon !== undefined) out.weaponSlots = r.weapon;
        if (r.passive !== undefined) out.passiveSlots = r.passive;
        break;
      case 'omen':
        out.pacts[r.pact] = r.rank;
        break;
      default: {
        const exhaustive: never = r;
        return exhaustive;
      }
    }
  }
  return out;
}

/** A Tactician's list as the run sees it: only items in the pool, frozen; null when none are. */
function tactics(list: CardItemId[] | null, pool: readonly CardItemId[]): readonly CardItemId[] | null {
  const ranked = list?.filter((id) => pool.includes(id)) ?? [];
  return ranked.length > 0 ? Object.freeze(ranked) : null;
}

/**
 * Rifts (plans/late-game/02 §3): none before the Gatekeeper's first fall,
 * in a Trial or in Boss Rush. The First Tear is owed until one is opened;
 * the journal's rifts lose the unseen weight. Act 2's rates are for a
 * region run under heat (§3's table): a heat-0 run past the Blight rolls as
 * Act 1 does, and the Abyss has its own (`sim/systems/rifts.ts#rates`).
 */
export function riftConfig(profile: Profile, trial: boolean): RiftConfig | null {
  if (trial || inRush(profile) || !bossDown(profile, BOSSES[0].id)) return null;
  const beat = heldBeat(profile);
  return Object.freeze({
    first: !profile.tutorial.firstRift,
    known: Object.freeze(Object.keys(profile.rifts) as RiftId[]),
    act2: act2Open(profile) && pactLoad(runPacts(profile)).heat > 0,
    ...(beat ? { beat } : {}),
  });
}

/**
 * The region's held rift owed to the next run (R2 §2–3): one a region,
 * placed from its run number `held` on until it is met. A plateau is more
 * runs in one region, so the beat comes due in the middle of one, where the
 * waves have nothing new left to show. Null in the Abyss and once met.
 */
export function heldBeat(profile: Profile): RiftId | null {
  if (inAbyss(profile)) return null;
  const region = selectedRegion(profile).index;
  const next = (profile.regions[region]?.runs ?? 0) + 1;
  const def = RIFTS.find((d) => d.where.held !== undefined && d.where.regions?.includes(region));
  return def && next >= def.where.held! && !(def.id in profile.rifts) ? def.id : null;
}
