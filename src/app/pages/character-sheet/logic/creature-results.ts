/**
 * What the player does with their summons, companions and controlled creatures, pure: each
 * returns the new play state and one Journal line, or why not. Health is stored as what was lost (CreatureEffect), so the
 * maximum follows the player's level; the numbers come from the stat block (campaigns/creatures).
 */
import { BestiaryEntry } from '../../../campaigns/bestiary';
import { CreatureView } from '../../../campaigns/creatures';
import { CreatureEffect, LogKind, LogLine } from '../../../models';
import { MAX_EFFECTS, TOO_MANY_EFFECTS } from '../../../rules/carry';
import {
  companionsOf,
  CreatureHit,
  damageCreature,
  healCreature,
  withCreature,
} from '../../../rules/creatures';
import { controlEndedText } from '../../../rules/controlled';
import { ActionResult } from './actions';
import { FeatureView, SheetState, SheetView } from './derive';

export const GONE = 'That creature is already gone';
export const NO_STATS = 'Its stat block is still loading';

const line = (kind: LogKind, text: string, detail: string | null = null): LogLine => ({
  kind,
  text,
  detail,
  flag: null,
});

const without = (state: SheetState, id: string): SheetState => ({
  ...state,
  effects: state.effects.filter((e) => e.id !== id),
});

/** Apex Pack, while its use is left: a companion at 0 Health drops to 1 instead. */
export function companionStands(view: SheetView): FeatureView | null {
  return (
    view.features.find(
      (f) => f.results.some((r) => r.type === 'companionStands') && !!f.uses && f.uses.left > 0,
    ) ?? null
  );
}

/**
 * Damage after its defenses, temporary Health first. At 0 a summon disappears, a controlled one
 * dies; a companion needs
 * the player's answer (`zero`): it dies, or it stands with 1 Health (Apex Pack's use).
 */
export function damageCreatureResult(
  state: SheetState,
  view: SheetView,
  creature: CreatureView | null,
  hit: CreatureHit,
  zero: 'dies' | 'stands' | null,
): ActionResult {
  if (!creature) return { problem: GONE };
  if (!creature.stats) return { problem: NO_STATS };
  const { effect, stats } = creature;
  const d = damageCreature(effect, stats.max, hit, stats.block.defenses);
  const detail = d.parts.join('; ') || null;
  const took = (after: number) =>
    `${effect.name} took ${d.taken} damage` +
    (d.absorbed ? ` (${d.absorbed} from temporary Health)` : '') +
    ` (Health ${d.before} → ${after})`;
  if (d.after > 0) {
    const change = { lost: stats.max - d.after, temp: d.temp };
    return {
      state: { ...state, effects: withCreature(state.effects, effect.id, change) },
      log: line('damage', took(d.after), detail),
    };
  }
  if (effect.kind !== 'companion') {
    const gone = effect.kind === 'summon' ? 'disappears' : 'dies';
    return {
      state: without(state, effect.id),
      log: line('damage', `${took(0)} and ${gone}`, detail),
    };
  }
  if (zero === 'stands') {
    const feature = companionStands(view);
    if (!feature) return { problem: 'No Apex Pack use left' };
    return {
      state: {
        ...state,
        effects: withCreature(state.effects, effect.id, { lost: stats.max - 1, temp: d.temp }),
        powerUses: { ...state.powerUses, [feature.key]: (state.powerUses[feature.key] ?? 0) + 1 },
      },
      log: line('damage', `${took(1)}: ${feature.name}, it drops to 1 instead of 0`, detail),
    };
  }
  if (zero !== 'dies') return { problem: 'Health changed meanwhile: try again' };
  return { state: without(state, effect.id), log: line('damage', `${took(0)} and dies`, detail) };
}

export function healCreatureResult(
  state: SheetState,
  creature: CreatureView | null,
  amount: number,
): ActionResult {
  if (!creature) return { problem: GONE };
  if (!creature.stats) return { problem: NO_STATS };
  const { effect, stats } = creature;
  const { before, after } = healCreature(effect, stats.max, amount);
  if (after === before) return { problem: `${effect.name} is at full Health` };
  return {
    state: {
      ...state,
      effects: withCreature(state.effects, effect.id, { lost: stats.max - after }),
    },
    log: line('restore', `${effect.name} healed ${after - before} (Health ${before} → ${after})`),
  };
}

/** "Dismiss" a summon, "Release" a companion, "End control" (with its Health, for the DM). */
export function endCreature(state: SheetState, id: string): ActionResult {
  const effect = state.effects.find((e): e is CreatureEffect => e.id === id && 'sourceKey' in e);
  if (!effect) return { problem: GONE };
  if (effect.kind === 'controlled') {
    return { state: without(state, id), log: line('power', controlEndedText(effect)) };
  }
  const verb = effect.kind === 'summon' ? 'Dismissed' : 'Released';
  return { state: without(state, id), log: line('power', `${verb} ${effect.name}`) };
}

/** A tamed beast joins; `releases`: the companions it takes the place of. */
export function tameResult(
  state: SheetState,
  view: SheetView,
  beast: BestiaryEntry,
  id: string,
  releases: readonly string[],
): ActionResult {
  const { limits, level } = view.creatureOwner;
  if (!limits.companion) return { problem: 'Only a Beastmaster can tame beasts' };
  if (beast.group !== 'beasts' || beast.level > level) {
    return { problem: `${beast.name} is above your level` };
  }
  const gone = companionsOf(state.effects).filter((c) => releases.includes(c.id));
  if (companionsOf(state.effects).length - gone.length >= limits.companion) {
    return { problem: 'Release a companion first' };
  }
  const effects = state.effects.filter((e) => !gone.some((g) => g.id === e.id));
  if (effects.length >= MAX_EFFECTS) return { problem: TOO_MANY_EFFECTS };
  return {
    state: {
      ...state,
      effects: [
        ...effects,
        {
          id,
          target: 'creature',
          kind: 'companion',
          sourceKey: beast.key,
          name: beast.name,
          color: beast.color,
          source: 'Green Pact Taming',
          lost: 0,
          temp: 0,
          duration: null,
        },
      ],
    },
    log: line(
      'power',
      `Tamed ${beast.name} (level ${beast.level})` +
        (gone.length ? `, released ${gone.map((g) => g.name).join(' and ')}` : ''),
    ),
  };
}

/** More creatures than the level allows (after levelling down): nothing is removed by itself. */
export function overLimitText(state: SheetState, view: SheetView): string | null {
  const { limits } = view.creatureOwner;
  if (companionsOf(state.effects).length <= limits.companion) return null;
  return limits.companion
    ? `You can keep ${limits.companion} companion${limits.companion > 1 ? 's' : ''} at your level: release one.`
    : 'You no longer have Green Pact Taming: release your companion.';
}
