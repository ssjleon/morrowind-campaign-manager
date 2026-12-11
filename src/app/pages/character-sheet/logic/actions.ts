/**
 * What the player does on the sheet, as pure functions: each takes the play state and the
 * derived view and returns the new state and the journal line, or a problem (shown to
 * the player, nothing changes). Tested without Angular.
 */
import {
  AttributeId,
  ConditionId,
  FortifyEffect,
  FortifyTarget,
  NewLogEntry,
} from '../../../models';
import { addFortify } from '../../../rules/resources';
import {
  damageAttributeScore,
  damageResource,
  PoolName,
  Pools,
  restoreAttributeScore,
  restoreResource,
} from '../../../rules/resources';
import { hitDieHealing, longRest, shortRest } from '../../../rules/rests';
import {
  currentPools,
  PowerView,
  SheetState,
  SheetView,
  SPELL_MASTERY_KEY,
  SpellView,
} from './derive';

/** A log line without the fields the store fills in (author, character, time). */
export type LogLine = Pick<NewLogEntry, 'kind' | 'text' | 'detail' | 'flag'>;

export type ActionResult = { state: SheetState; log: LogLine } | { problem: string };

export const POOL_LABEL: Record<PoolName, string> = {
  health: 'Health',
  magicka: 'Magicka',
  fatigue: 'Fatigue',
};

/** A whole number above 0, or a problem. */
export function amountProblem(amount: number): string | null {
  return Number.isInteger(amount) && amount > 0 ? null : 'Enter a whole number above 0';
}

function line(kind: LogLine['kind'], text: string, detail: string | null = null): LogLine {
  return { kind, text, detail, flag: null };
}

function withPools(
  state: SheetState,
  view: SheetView,
  pools: Pools,
  hitDiceSpent?: number,
): SheetState {
  return {
    ...state,
    resources: {
      ...pools,
      hitDiceSpent: hitDiceSpent ?? state.resources?.hitDiceSpent ?? 0,
    },
  };
}

function pools(state: SheetState, view: SheetView): Pools {
  return currentPools(state.resources, {
    health: view.pools.health.max,
    magicka: view.pools.magicka.max,
    fatigue: view.pools.fatigue.max,
  });
}

/** Damage (Health), or spending / losing Magicka and Fatigue: never below 0. */
export function damagePool(
  state: SheetState,
  view: SheetView,
  pool: PoolName,
  amount: number,
): ActionResult {
  const problem = amountProblem(amount);
  if (problem) return { problem };
  const now = pools(state, view);
  const after = damageResource(now[pool], amount);
  const label = POOL_LABEL[pool];
  const text =
    pool === 'health'
      ? `Took ${amount} damage: Health ${now.health} → ${after}`
      : `Lost ${amount} ${pool}: ${label} ${now[pool]} → ${after}`;
  return { state: withPools(state, view, { ...now, [pool]: after }), log: line('damage', text) };
}

/** Restoring a pool: never above its (fortified) maximum. */
export function restorePool(
  state: SheetState,
  view: SheetView,
  pool: PoolName,
  amount: number,
): ActionResult {
  const problem = amountProblem(amount);
  if (problem) return { problem };
  const now = pools(state, view);
  const max = view.pools[pool].max;
  if (now[pool] >= max) return { problem: `${POOL_LABEL[pool]} is already full` };
  const after = restoreResource(now[pool], amount, max);
  return {
    state: withPools(state, view, { ...now, [pool]: after }),
    log: line(
      'restore',
      `Restored ${after - now[pool]} ${pool}: ${POOL_LABEL[pool]} ${now[pool]} → ${after}`,
    ),
  };
}

function attributeName(view: SheetView, id: AttributeId): string {
  return view.attributes.find((a) => a.id === id)!.name;
}

/** Damaging an attribute: its own score never goes below 0. */
export function damageAttribute(
  state: SheetState,
  view: SheetView,
  attribute: AttributeId,
  amount: number,
): ActionResult {
  const problem = amountProblem(amount);
  if (problem) return { problem };
  const row = view.attributes.find((a) => a.id === attribute)!;
  if (row.damage >= row.normal) return { problem: `${row.name} can't go any lower` };
  const damage = damageAttributeScore(row.damage, amount, row.normal);
  const after = Math.max(0, Math.min(30, row.normal - damage + row.fortify));
  return {
    state: { ...state, attributeDamage: { ...state.attributeDamage, [attribute]: damage } },
    log: line('damage', `${row.name} damaged by ${damage - row.damage}: ${row.current} → ${after}`),
  };
}

/** Restoring an attribute: never above the character's own (unfortified) score. */
export function restoreAttribute(
  state: SheetState,
  view: SheetView,
  attribute: AttributeId,
  amount: number,
): ActionResult {
  const problem = amountProblem(amount);
  if (problem) return { problem };
  const row = view.attributes.find((a) => a.id === attribute)!;
  if (row.damage === 0) return { problem: `${row.name} isn't damaged` };
  const damage = restoreAttributeScore(row.damage, amount);
  const after = Math.max(0, Math.min(30, row.normal - damage + row.fortify));
  const attributeDamage = { ...state.attributeDamage };
  if (damage === 0) delete attributeDamage[attribute];
  else attributeDamage[attribute] = damage;
  return {
    state: { ...state, attributeDamage },
    log: line(
      'restore',
      `${row.name} restored by ${row.damage - damage}: ${row.current} → ${after}`,
    ),
  };
}

export function targetLabel(view: SheetView, target: FortifyTarget): string {
  if (target === 'armorClass') return 'AC';
  if (target === 'health' || target === 'magicka' || target === 'fatigue')
    return POOL_LABEL[target];
  return attributeName(view, target);
}

/** The effect source as typed: trimmed, at most 60 characters. */
export const EFFECT_SOURCE_MAX = 60;

/**
 * Adds a Fortify effect. Fortify Health / Magicka / Fatigue raise the current value with
 * the maximum.
 */
export function addEffect(
  state: SheetState,
  view: SheetView,
  effect: Omit<FortifyEffect, 'source'> & { source: string },
): ActionResult {
  const source = effect.source.trim().slice(0, EFFECT_SOURCE_MAX);
  if (!source) return { problem: 'Name the source, e.g. "Fortify Strength potion"' };
  const problem = amountProblem(effect.amount);
  if (problem) return { problem };
  const now = pools(state, view);
  const added = addFortify(state.effects, now, { ...effect, source });
  const changesPools = added.current !== now;
  return {
    state: {
      ...(changesPools ? withPools(state, view, added.current) : state),
      effects: added.effects,
    },
    log: line(
      'fortify',
      `Fortify ${targetLabel(view, effect.target)} +${effect.amount} (${source})`,
    ),
  };
}

/**
 * Removes a Fortify effect. The store then clamps every pool to its new maximum (a lost
 * Fortify Endurance lowers max health too).
 */
export function removeEffect(state: SheetState, view: SheetView, id: string): ActionResult {
  const effect = state.effects.find((e) => e.id === id);
  if (!effect) return { problem: 'That effect is already gone' };
  return {
    state: { ...state, effects: state.effects.filter((e) => e.id !== id) },
    log: line(
      'fortify',
      `Fortify ${targetLabel(view, effect.target)} +${effect.amount} ended (${effect.source})`,
    ),
  };
}

/** Adds a condition (Basic Rules, Conditions). Automatic ones are already on. */
export function addCondition(state: SheetState, view: SheetView, id: ConditionId): ActionResult {
  const rule = view.conditions.find((c) => c.id === id);
  if (rule) {
    return {
      problem: rule.source === 'player' ? `Already ${rule.name}` : `${rule.name} already applies`,
    };
  }
  if (!view.conditionRules.some((r) => r.id === id)) return { problem: 'Unknown condition' };
  return {
    state: { ...state, conditions: [...state.conditions, id] },
    log: line('condition', `Gained a condition: ${conditionName(view, id)}`),
  };
}

/** Removes a condition the player added (automatic ones end with their cause). */
export function removeCondition(state: SheetState, view: SheetView, id: ConditionId): ActionResult {
  if (!state.conditions.includes(id)) return { problem: 'That condition is already gone' };
  return {
    state: { ...state, conditions: state.conditions.filter((c) => c !== id) },
    log: line('condition', `Condition ended: ${conditionName(view, id)}`),
  };
}

function conditionName(view: SheetView, id: ConditionId): string {
  return view.conditionRules.find((c) => c.id === id)?.name ?? id;
}

/** Casting pays the spell's magicka; it can't be cast without enough (or when collapsed). */
export function castSpell(state: SheetState, view: SheetView, spell: SpellView): ActionResult {
  if (spell.castProblem) return { problem: spell.castProblem };
  const now = pools(state, view);
  if (spell.cost === 0) {
    return {
      state,
      log: line('cast', `Cast ${spell.spell.name} (Spell Mastery: no magicka)`),
    };
  }
  const after = now.magicka - spell.cost;
  return {
    state: withPools(state, view, { ...now, magicka: after }),
    log: line(
      'cast',
      `Cast ${spell.spell.name} (${spell.cost} magicka): Magicka ${now.magicka} → ${after}`,
    ),
  };
}

/** Spell Mastery's Journeyman spell, cast without magicka once per short rest. */
export function castFree(state: SheetState, spell: SpellView): ActionResult {
  if (!spell.freeCast) return { problem: `${spell.spell.name} has no free cast` };
  if (!spell.freeCast.available) {
    return { problem: spell.freeCast.problem ?? 'The free cast is used' };
  }
  return {
    state: { ...state, powerUses: { ...state.powerUses, [SPELL_MASTERY_KEY]: 1 } },
    log: line('cast', `Cast ${spell.spell.name} (Spell Mastery: free, once per short rest)`),
  };
}

/** Uses one charge of a limited power. */
export function usePower(state: SheetState, power: PowerView): ActionResult {
  if (!power.uses) return { problem: `${power.name} has no uses to count` };
  if (power.used >= power.uses.max) {
    return { problem: `${power.name} is used up until your next ${power.uses.recharge} rest` };
  }
  const used = power.used + 1;
  return {
    state: { ...state, powerUses: { ...state.powerUses, [power.key]: used } },
    log: line('power', `Used ${power.name} (${used} of ${power.uses.max})`),
  };
}

/**
 * Short rest: fatigue in full, and each hit die rolled (`rolls`) heals its roll + Endurance
 * mod. The caller rolls only as many dice as are available.
 */
export function takeShortRest(state: SheetState, view: SheetView, rolls: number[]): ActionResult {
  if (rolls.length > view.hitDice.available) return { problem: 'Not enough hit dice left' };
  const now = pools(state, view);
  const max = {
    health: view.pools.health.max,
    magicka: view.pools.magicka.max,
    fatigue: view.pools.fatigue.max,
  };
  const shortRestPowers = [
    ...view.powers.filter((p) => p.uses?.recharge === 'short').map((p) => p.key),
    SPELL_MASTERY_KEY,
  ];
  const after = shortRest(
    { current: now, hitDiceSpent: state.resources?.hitDiceSpent ?? 0, powerUses: state.powerUses },
    max,
    rolls,
    view.mods.endurance,
    shortRestPowers,
  );
  const dice = rolls.length
    ? `spent ${rolls.length} hit ${rolls.length === 1 ? 'die' : 'dice'}, healed ${after.healed} (Health ${now.health} → ${after.current.health})`
    : 'no hit dice spent';
  const detail = rolls.length
    ? rolls
        .map(
          (r) =>
            `${view.hitDice.die} (${r}) + End ${view.mods.endurance} = ${hitDieHealing(r, view.mods.endurance)}`,
        )
        .join('; ')
    : null;
  return {
    state: {
      ...withPools(state, view, after.current, after.hitDiceSpent),
      powerUses: after.powerUses,
    },
    log: line('rest', `Short rest: ${dice}; fatigue restored`, detail),
  };
}

/** Long rest: everything back (except The Atronach's magicka); Fortify effects stay. */
export function takeLongRest(state: SheetState, view: SheetView): ActionResult {
  const now = pools(state, view);
  const max = {
    health: view.pools.health.max,
    magicka: view.pools.magicka.max,
    fatigue: view.pools.fatigue.max,
  };
  const after = longRest(
    { current: now, hitDiceSpent: state.resources?.hitDiceSpent ?? 0, powerUses: state.powerUses },
    max,
    view.modifiers,
  );
  const atronach = after.current.magicka < max.magicka;
  return {
    state: { ...withPools(state, view, after.current, 0), powerUses: after.powerUses },
    log: line(
      'rest',
      atronach
        ? 'Long rest: health, fatigue, hit dice and powers restored (no magicka: The Atronach)'
        : 'Long rest: health, magicka, fatigue, hit dice and powers restored',
    ),
  };
}

/** Adding or spending gold: never below 0. The player manages their own gold. */
export function changeGold(state: SheetState, delta: number): ActionResult {
  const problem = amountProblem(Math.abs(delta));
  if (problem) return { problem };
  if (state.gold + delta < 0) return { problem: `You only have ${state.gold} gold` };
  const after = state.gold + delta;
  return {
    state: { ...state, gold: after },
    log: line(
      'gold',
      `${delta > 0 ? 'Added' : 'Spent'} ${Math.abs(delta)} gold: ${state.gold} → ${after}`,
    ),
  };
}

/** Saved resources clamped to the maximums of `view` (after a maximum went down). */
export function settle(state: SheetState, view: SheetView): SheetState {
  if (!state.resources) return state;
  const now = pools(state, view);
  const { health, magicka, fatigue } = state.resources;
  if (now.health === health && now.magicka === magicka && now.fatigue === fatigue) return state;
  return withPools(state, view, now);
}

/** The roll of hit dice for a short rest, e.g. 2 × d12. */
export function hitDieSides(view: SheetView): number {
  return Number(view.hitDice.die.slice(1));
}
