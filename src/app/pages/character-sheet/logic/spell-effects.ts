/**
 * What casting a spell on yourself, reading a scroll, drinking a potion or using an item puts
 * on the character by itself (Feather, Burden, bound equipment): the effects are added in the same write as the
 * magicka, the potion or the charge. Pure: the dice and the ids come in through EffectTools.
 */
import {
  AddedDefense,
  BoundEffect,
  BoundId,
  CreatureEffect,
  FortifyEffect,
  PlayEffect,
  PotionEffect,
  Spell,
} from '../../../models';
import { BOUND, boundOfSpell, withBound } from '../../../rules/bound';
import {
  CarryGain,
  carryOfPotion,
  carryOfSpell,
  carryText,
  MAX_EFFECTS,
  roundsText,
  spellDuration,
  TOO_MANY_EFFECTS,
  withCarry,
} from '../../../rules/carry';
import { CatalogEntry } from '../../../rules/catalog';
import { controlEndedText, takesSummonPlace } from '../../../rules/controlled';
import { creatureOfSpell, isCreature, SUMMONABLE } from '../../../rules/creatures';
import { regenText, withRegen } from '../../../rules/fatigue';
import {
  curedBy,
  CureKind,
  curesOfEffects,
  curesOfPotion,
  curesOfSpell,
  nameList,
} from '../../../rules/diseases';
import { DamageType } from '../../../rules/defenses';
import { ActionResult, MAX_ADDED_DEFENSES } from './actions';
import { InventoryResult } from './armory-actions';
import { SheetState } from './derive';

/** A new effect id, unique within the character. */
export function newEffectId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export interface EffectTools {
  /** Rolls dice such as "1d4 + 1". */
  roll: (dice: string) => number;
  newId: () => string;
}

/** A bound weapon, armor or shield. */
export interface BoundGain {
  kind: 'bound';
  bound: BoundId;
  source: string;
  duration: string | null;
}

/** Fiend and Devil items: AC and resistance to an element for a few rounds. */
export interface ShieldGain {
  kind: 'shield';
  ac: number;
  resist: DamageType;
  source: string;
  duration: string | null;
}

/** Cure Common / Blight Disease: ends the diseases of these kinds on the character. */
export interface CureGain {
  kind: 'cure';
  cures: readonly CureKind[];
  source: string;
  /** Who can be cured: Rilm's Gift and Panacea may be for someone else (the player is asked). */
  target: 'self' | 'anyone';
  /** False when Sanies Lupinus' three days are over: it stays (the player is asked). */
  sanies: boolean;
}

/** Fatigue regained each turn for a few rounds (Merisan Helm, Potion of Heroism). */
export interface RegenGain {
  kind: 'regen';
  amount: number;
  source: string;
  duration: string | null;
}

function regenGain(
  regen: { amount: number; rounds: number } | null | undefined,
  source: string,
): RegenGain[] {
  return regen
    ? [{ kind: 'regen', amount: regen.amount, source, duration: roundsText(regen.rounds) }]
    : [];
}

/** A summoned creature. The place, and the temporary Health, are settled before anything is paid. */
export interface SummonGain {
  kind: 'summon';
  /** creatures.json id. */
  creature: string;
  source: string;
  duration: string | null;
  /** Temporary Health it starts with (Empowered Summons). */
  temp: number;
  /** The creatures in the summon places it replaces (effect ids; commanded ones too). */
  replaces: readonly string[];
}

/** An effect to add; dice are rolled when it is. */
export type EffectGain = CarryGain | BoundGain | ShieldGain | CureGain | RegenGain | SummonGain;

export const isSummonGain = (gain: EffectGain): gain is SummonGain => gain.kind === 'summon';

function cureGain(
  cures: readonly CureKind[],
  source: string,
  target: CureGain['target'] = 'self',
): CureGain[] {
  return cures.length ? [{ kind: 'cure', cures, source, target, sanies: true }] : [];
}

/** The diseases these gains end now. */
export function curedNames(
  effects: readonly PlayEffect[],
  gains: readonly EffectGain[],
): string[] {
  const ids = new Map(
    gains.flatMap((g) =>
      g.kind === 'cure'
        ? curedBy(effects, g.cures, g.sanies).map((d) => [d.id, d.source] as const)
        : [],
    ),
  );
  return [...ids.values()];
}

/** The bound items among the gains, to check before anything is paid (rules/bound.ts). */
export function boundIdsOf(gains: readonly EffectGain[]): BoundId[] {
  return gains.flatMap((g) => (g.kind === 'bound' ? [g.bound] : []));
}

/**
 * What these spells give their caster. `times`: how many times as long they last; summons from
 * scrolls and items have their own (`summonTimes`: Binder and Bound Commander count there too).
 */
export function gainsOfSpells(
  spells: readonly Spell[],
  source?: string,
  times = 1,
  summonTimes = times,
): EffectGain[] {
  return spells.flatMap((s): EffectGain[] => {
    const from = source ?? s.name;
    const bound = boundOfSpell(s);
    if (bound) return [{ kind: 'bound', bound, source: from, duration: spellDuration(s, times) }];
    const creature = creatureOfSpell(s);
    if (creature) {
      const duration = spellDuration(s, summonTimes);
      return [{ kind: 'summon', creature, source: from, duration, temp: 0, replaces: [] }];
    }
    const cure = cureGain(curesOfSpell(s), from, s.target === 'self' ? 'self' : 'anyone');
    if (cure.length) return cure;
    const carry = carryOfSpell(s, from, times);
    return carry ? [carry] : [];
  });
}

/** What using this item's Used enchantment gives its wearer. */
export function gainsOfUse(entry: CatalogEntry, summonTimes = 1): EffectGain[] {
  const e = entry.enchantment;
  if (e?.kind !== 'used') return [];
  const carry: EffectGain[] = e.carry
    ? [
        {
          kind: 'feather',
          amount: e.carry.amount,
          source: entry.name,
          duration: roundsText(e.carry.rounds),
          origin: 'cast',
        },
      ]
    : [];
  const bound: EffectGain[] = [];
  if (e.bound) {
    const { id, rounds, shield } = e.bound;
    bound.push({ kind: 'bound', bound: id, source: entry.name, duration: roundsText(rounds) });
    if (shield) {
      bound.push({
        kind: 'shield',
        ac: shield.ac,
        resist: shield.resist as DamageType,
        source: entry.name,
        duration: roundsText(shield.rounds),
      });
    }
  }
  return [
    ...carry,
    ...bound,
    ...regenGain(e.fatigueRegen, entry.name),
    ...(e.summons ?? []).map(
      (s): SummonGain => ({
        kind: 'summon',
        creature: s.id,
        source: entry.name,
        duration: roundsText(s.rounds * summonTimes),
        temp: 0,
        replaces: [],
      }),
    ),
    ...gainsOfSpells(e.spells, entry.name, 1, summonTimes),
  ];
}

/** What drinking this potion gives. */
export function gainsOfPotion(entry: CatalogEntry): EffectGain[] {
  const effects = entry.potion?.effects ?? [];
  const cures =
    entry.potion && !entry.potion.poison
      ? curesOfPotion({ effects, description: entry.description })
      : [];
  return [
    ...carryOfPotion(effects, entry.name),
    ...regenGain(entry.potion?.fatigueRegen, entry.name),
    ...cureGain(cures, entry.name),
  ];
}

/** What eating an ingredient with this effect gives. */
export function gainsOfEating(effect: PotionEffect, source: string): EffectGain[] {
  return [...carryOfPotion([effect], source), ...cureGain(curesOfEffects([effect]), source)];
}

/** What the gains change: the effects, and the resistances of Fiend and Devil items. */
export type GainState = Pick<SheetState, 'effects' | 'addedDefenses'>;

/** The state with the gains added, and what to say about it ('' when nothing changed). */
export function addGains(
  state: GainState,
  gains: readonly EffectGain[],
  tools: EffectTools,
): (GainState & { text: string }) | { problem: string } {
  let next: PlayEffect[] = [...state.effects];
  let defenses: AddedDefense[] = state.addedDefenses;
  const lines: string[] = [];
  for (const gain of gains) {
    if (gain.kind === 'cure') {
      const cured = curedBy(next, gain.cures, gain.sanies);
      if (!cured.length) continue;
      next = next.filter((e) => !cured.some((d) => d.id === e.id));
      lines.push(`cured of ${nameList(cured.map((d) => d.source))}`);
      continue;
    }
    if (gain.kind === 'summon') {
      const { creature, source, duration, temp, replaces } = gain;
      const gone = next.filter(isCreature).filter((e) => replaces.includes(e.id) && takesSummonPlace(e));
      const { name, color } = SUMMONABLE[creature];
      next = [
        ...next.filter((e) => !gone.some((g) => g.id === e.id)),
        {
          id: tools.newId(),
          target: 'creature',
          kind: 'summon',
          sourceKey: `creature:${creature}`,
          name,
          color,
          source,
          lost: 0,
          temp,
          duration,
        },
      ];
      lines.push(
        `${name} appears${duration ? `, ${duration}` : ''}` +
          (temp ? `, ${temp} temporary Health` : '') +
          replacedText(gone),
      );
      continue;
    }
    if (gain.kind === 'regen') {
      const { amount, source, duration } = gain;
      next = withRegen(next, {
        id: tools.newId(),
        target: 'fatigueRegen',
        amount,
        source,
        duration,
      });
      lines.push(`${regenText(gain)}${duration ? `, ${duration}` : ''}`);
      continue;
    }
    if (gain.kind === 'bound') {
      const { bound, source, duration } = gain;
      const effect: BoundEffect = { id: tools.newId(), source, target: 'bound', bound, duration };
      const result = withBound(next, effect);
      next = result.effects;
      lines.push(
        `${BOUND[bound].name}${duration ? `, ${duration}` : ''}` +
          (result.ended.length ? ` (${result.ended.join(' and ')} ended)` : ''),
      );
      continue;
    }
    if (gain.kind === 'shield') {
      // Using the item again only starts it again: its own effects are replaced.
      const source = `${gain.source}${gain.duration ? `, ${gain.duration}` : ''}`;
      const ac: FortifyEffect = {
        id: tools.newId(),
        source,
        target: 'armorClass',
        amount: gain.ac,
      };
      next = [...next.filter((e) => !(e.target === 'armorClass' && e.source === source)), ac];
      defenses = [
        ...defenses.filter((d) => !(d.source === gain.source && d.type === gain.resist)),
        {
          id: tools.newId(),
          defense: 'resistance',
          type: gain.resist,
          source: gain.source,
          duration: gain.duration,
          resistEffect: false,
        },
      ];
      if (defenses.length > MAX_ADDED_DEFENSES) {
        return { problem: `At most ${MAX_ADDED_DEFENSES} resistances: remove one first` };
      }
      lines.push(
        `+${gain.ac} AC and resistance to ${gain.resist}${gain.duration ? `, ${gain.duration}` : ''}`,
      );
      continue;
    }
    const amount =
      typeof gain.amount === 'number' ? gain.amount : Math.max(1, tools.roll(gain.amount));
    const { duration } = gain;
    next = withCarry(next, { ...gain, amount, target: 'carry', id: tools.newId() });
    const rolled = typeof gain.amount === 'string' ? ` (${gain.amount})` : '';
    lines.push(
      `${carryText({ kind: gain.kind, amount })}${rolled}${duration ? `, ${duration}` : ''}`,
    );
  }
  if (next.length > MAX_EFFECTS) return { problem: TOO_MANY_EFFECTS };
  return { effects: next, addedDefenses: defenses, text: lines.join('; ') };
}

/** " (Scamp dismissed); Control of Wolf ended (23 / 40 Health)", or '' when none is replaced. */
export function replacedText(gone: readonly CreatureEffect[]): string {
  const summons = gone.filter((e) => e.kind === 'summon').map((e) => e.name);
  return [
    summons.length ? ` (${summons.join(' and ')} dismissed)` : '',
    ...gone.filter((e) => e.kind === 'controlled').map((e) => `; ${controlEndedText(e)}`),
  ].join('');
}

/** A cast, with what the spell puts on its caster. */
export function withCastGains(
  result: ActionResult,
  gains: readonly EffectGain[],
  tools: EffectTools,
): ActionResult {
  if ('problem' in result || !gains.length) return result;
  const added = addGains(result.state, gains, tools);
  if ('problem' in added) return added;
  const { effects, addedDefenses } = added;
  return {
    state: { ...result.state, effects, addedDefenses },
    log: { ...result.log, text: [result.log.text, added.text].filter(Boolean).join('; ') },
  };
}

/** An inventory action (a potion, a scroll, an item's use), with what it puts on you. */
export function withItemGains(
  result: InventoryResult,
  state: GainState,
  gains: readonly EffectGain[],
  tools: EffectTools,
): InventoryResult {
  if ('problem' in result || !gains.length) return result;
  const added = addGains(state, gains, tools);
  if ('problem' in added) return added;
  if (!added.text) return result;
  return {
    commit: {
      ...result.commit,
      effects: added.effects,
      ...(added.addedDefenses !== state.addedDefenses
        ? { addedDefenses: added.addedDefenses }
        : {}),
      log: { ...result.commit.log, text: `${result.commit.log.text}; ${added.text}` },
    },
  };
}
