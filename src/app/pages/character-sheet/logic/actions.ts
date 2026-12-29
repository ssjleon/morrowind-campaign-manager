/**
 * What the player does on the sheet, as pure functions: each takes the play state and the
 * derived view and returns the new state and the journal line, or a problem (shown to
 * the player, nothing changes). Tested without Angular.
 */
import { VOICE_KEY } from '../../../rules/shouts';
import {
  AddedDefense,
  AttributeId,
  AttributeScores,
  CarryEffect,
  ConditionId,
  DiseaseEffect,
  DiseaseId,
  FortifyEffect,
  FortifyTarget,
  LogLine,
} from '../../../models';
import { BOUND, boundEffects, isBound } from '../../../rules/bound';
import { carryText, isCarry, MAX_EFFECTS, TOO_MANY_EFFECTS } from '../../../rules/carry';
import {
  attributeLabel,
  catchProblem,
  diseaseInfo,
  DRAINED,
  drainedPoints,
  isDisease,
  restoreDrain,
  startSymptoms,
  symptomsDue,
} from '../../../rules/diseases';
import { creaturesAfterRest, isCreature } from '../../../rules/creatures';
import { addFortify } from '../../../rules/resources';
import {
  countedDamage,
  damageAttributeScore,
  effectiveAttribute,
  damageResource,
  PoolName,
  Pools,
  restoreAttributeScore,
  restoreResource,
} from '../../../rules/resources';
import { hitDieHealing, longRest, shortRest } from '../../../rules/rests';
import {
  damageTaken,
  damageTypeLabel,
  DamageType,
  DefenseKind,
} from '../../../rules/defenses';
import {
  DEATH_SAVES_NEEDED,
  DeathSaveResult,
  deathSaveStatus,
  failDeathSave,
  hasDeathSaves,
  isMassiveDamage,
  MASSIVE_DAMAGE,
  noDeathSaves,
  rollDeathSave,
} from '../../../rules/death-saves';
import { isTwoHands, withTwoHands } from '../../../rules/two-hands';
import { isRegen, regenText } from '../../../rules/fatigue';
import { formatParts } from '../../../rules/roll-parts';
import { OVERCHARGE_TEXT, SpellOvercharge } from '../../../rules/spell-overcharge';
import { currentPools, SheetState, SheetView, SPELL_MASTERY_KEY, SpellView } from './derive';

/** A log line without the fields the store fills in (author, character, time). */
export type { LogLine };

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

export function withPools(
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

export function pools(state: SheetState, view: SheetView): Pools {
  return currentPools(state.resources, {
    health: view.pools.health.max,
    magicka: view.pools.magicka.max,
    fatigue: view.pools.fatigue.max,
  });
}

/**
 * Damage (Health), or spending / losing Magicka and Fatigue: never below 0. Health damage
 * of a type goes through the character's defenses first (immunity, resistance, weakness,
 * The Lord's Trollkin), then temporary Health takes it before Health. What still gets
 * through at 0 Health is a failed death save, two on a critical hit.
 */
export function damagePool(
  state: SheetState,
  view: SheetView,
  pool: PoolName,
  amount: number,
  type: DamageType | null = null,
  /** Uncanny Dodge: the attack's damage is halved (rounded down) first. */
  halve = false,
  /** A critical hit: only matters at 0 Health. */
  critical = false,
): ActionResult {
  const problem = amountProblem(amount);
  if (problem) return { problem };
  if (halve && pool === 'health' && view.halveDamage) {
    const half = Math.floor(amount / 2);
    const result = damagePool(state, view, pool, half, type, false, critical);
    if ('problem' in result) {
      // Halved to 0: nothing is lost, but the reaction is logged.
      return {
        state,
        log: line('damage', `Took no damage (${view.halveDamage}: ${amount} halved to 0)`),
      };
    }
    return {
      state: result.state,
      log: {
        ...result.log,
        detail: [`${view.halveDamage}: ${amount} halved to ${half}`, result.log.detail]
          .filter(Boolean)
          .join('; '),
      },
    };
  }
  const now = pools(state, view);
  const label = POOL_LABEL[pool];
  if (pool !== 'health') {
    const after = damageResource(now[pool], amount);
    return {
      state: withPools(state, view, { ...now, [pool]: after }),
      log: line('damage', `Lost ${amount} ${pool}: ${label} ${now[pool]} → ${after}`),
    };
  }
  const taken = damageTaken(amount, type, view.defenses, type === 'fire' ? view.trollkin : null);
  const temp = state.tempHealth ?? 0;
  const fromTemp = Math.min(temp, taken.amount);
  const lost = taken.amount - fromTemp;
  const after = damageResource(now.health, lost);
  const typed = type ? ` ${type}` : '';
  const steps = [
    ...taken.parts,
    ...(fromTemp ? [`temporary Health took ${fromTemp} (${temp} → ${temp - fromTemp})`] : []),
  ];
  const atZero = now.health <= 0;
  // Dropping from above 0 always starts with no saves.
  let deathSaves = atZero ? state.deathSaves : noDeathSaves();
  let deathText = '';
  if (atZero && lost > 0) {
    deathSaves = failDeathSave(deathSaves, critical);
    deathText = `. ${critical ? 'Critical hit: 2 failed death saves' : '1 failed death save'} (${deathSaves.failures}/${DEATH_SAVES_NEEDED})`;
  } else if (isMassiveDamage(lost, now.health, view.pools.health.max)) {
    deathSaves = { ...deathSaves, massive: true };
    deathText = `. ${MASSIVE_DAMAGE}`;
  }
  const text =
    taken.amount === amount
      ? `Took ${amount}${typed} damage: Health ${now.health} → ${after}`
      : `Took ${taken.amount} of ${amount}${typed} damage: Health ${now.health} → ${after}`;
  return {
    state: {
      ...withPools(state, view, { ...now, health: after }),
      tempHealth: temp - fromTemp,
      deathSaves,
    },
    log: line('damage', text + deathText, steps.length ? steps.join('; ') : null),
  };
}

/**
 * Clears the death saves once Health is above 0, and says so in the journal line. Every path
 * that writes the play state ends here (SheetStore.apply, inventoryWrite, levelWrite), so no
 * source of healing is missed.
 */
export function resetDeathSaves(
  state: SheetState,
  log: LogLine,
): { state: SheetState; log: LogLine } {
  const awake = !state.resources || state.resources.health > 0;
  if (!awake || !hasDeathSaves(state.deathSaves)) return { state, log };
  return {
    state: { ...state, deathSaves: noDeathSaves() },
    log: { ...log, text: `${log.text}; death saves reset` },
  };
}

const DEATH_SAVE_TEXT: Record<Exclude<DeathSaveResult, 'revived'>, string> = {
  success: 'success',
  failure: 'failure',
  twoFailures: 'natural 1, two failures',
};

/** "1/3 successes, 2/3 failures". */
function deathSaveCount({ successes, failures }: SheetState['deathSaves']): string {
  return `${successes}/${DEATH_SAVES_NEEDED} successes, ${failures}/${DEATH_SAVES_NEEDED} failures`;
}

function deathSaveEnd(before: SheetState['deathSaves'], after: SheetState['deathSaves']): string {
  const status = deathSaveStatus(after);
  if (status === 'dying' || status === deathSaveStatus(before)) return '';
  return status === 'dead' ? ': Dead' : ': Stable';
}

/** The player ticks or unticks the boxes of one row: `count` are ticked now. */
export function tickDeathSaves(
  state: SheetState,
  view: SheetView,
  row: 'successes' | 'failures',
  count: number,
): ActionResult {
  if (view.pools.health.current > 0) return { problem: 'Death saves are only for 0 Health' };
  const before = state.deathSaves;
  const deathSaves = { ...before, [row]: Math.max(0, Math.min(DEATH_SAVES_NEEDED, count)) };
  const how = deathSaves[row] < before[row] ? 'unticked' : 'ticked';
  return {
    state: { ...state, deathSaves },
    log: line(
      'condition',
      `Death saves ${how} by hand (${deathSaveCount(deathSaves)})${deathSaveEnd(before, deathSaves)}`,
    ),
  };
}

/** A rolled death save: a plain d20, no modifiers (Basic Rules). */
export function deathSaveRoll(state: SheetState, view: SheetView, d20: number): ActionResult {
  if (view.pools.health.current > 0) return { problem: 'Death saves are only for 0 Health' };
  const before = state.deathSaves;
  const status = deathSaveStatus(before);
  if (status !== 'dying') {
    return { problem: `${status === 'dead' ? 'Dead' : 'Stable'}: no more death saves to roll` };
  }
  const { result, saves } = rollDeathSave(before, d20);
  if (result === 'revived') {
    const now = pools(state, view);
    return {
      state: { ...withPools(state, view, { ...now, health: 1 }), deathSaves: saves },
      log: line('roll', 'Death save: 20 (natural 20), back with 1 Health; death saves reset'),
    };
  }
  return {
    state: { ...state, deathSaves: saves },
    log: line(
      'roll',
      `Death save: ${d20}, ${DEATH_SAVE_TEXT[result]} (${deathSaveCount(saves)})${deathSaveEnd(before, saves)}`,
    ),
  };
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

/**
 * "Regain N" at the end of the player's turn (Basic Rules: "Pay first, regen after"). It works
 * while Collapsed; nothing is counted.
 */
export function regainFatigue(state: SheetState, view: SheetView): ActionResult {
  const { amount, parts, problem } = view.fatigueRecovery;
  if (problem) return { problem };
  const { current, max } = view.pools.fatigue;
  if (current >= max) return { problem: 'Fatigue is already full' };
  const after = restoreResource(current, amount, max);
  return {
    state: withPools(state, view, { ...pools(state, view), fatigue: after }),
    log: line(
      'restore',
      `Regained ${after - current} fatigue: ${current} → ${after}`,
      `${formatParts(parts)} = ${amount}`,
    ),
  };
}

/** Temporary Health doesn't stack: the higher one stays. */
export function gainTempHealth(state: SheetState, amount: number): ActionResult {
  const problem = amountProblem(amount);
  if (problem) return { problem };
  const now = state.tempHealth ?? 0;
  if (now >= amount) return { problem: `You already have ${now} temporary Health` };
  return {
    state: { ...state, tempHealth: Math.min(1000, amount) },
    log: line('restore', `Temporary Health ${now} → ${Math.min(1000, amount)}`),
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
  const own = row.normal - drainedPoints(state.effects, attribute);
  const damage = damageAttributeScore(row.damage, amount, own);
  if (damage === row.damage) return { problem: `${row.name} can't go any lower` };
  const after = effectiveAttribute(row.normal, damage, row.fortify);
  return {
    state: { ...state, attributeDamage: { ...state.attributeDamage, [attribute]: damage } },
    log: line('damage', `${row.name} damaged by ${damage - row.damage}: ${row.current} → ${after}`),
  };
}

/**
 * Restoring an attribute: never above the character's own (unfortified) score. Damage goes
 * first, then what a disease drained (Armory, "lost to Damage effects or disease").
 */
export function restoreAttribute(
  state: SheetState,
  view: SheetView,
  attribute: AttributeId,
  amount: number,
): ActionResult {
  const problem = amountProblem(amount);
  if (problem) return { problem };
  const row = view.attributes.find((a) => a.id === attribute)!;
  const drained = drainedPoints(state.effects, attribute);
  if (row.damage === 0 && drained === 0) return { problem: `${row.name} isn't damaged` };
  const damage = restoreAttributeScore(row.damage, amount);
  const undrained = Math.min(drained, amount - (row.damage - damage));
  const after = effectiveAttribute(row.normal, damage, row.fortify + undrained);
  const attributeDamage = { ...state.attributeDamage };
  if (damage === 0) delete attributeDamage[attribute];
  else attributeDamage[attribute] = damage;
  return {
    state: {
      ...state,
      attributeDamage,
      ...(undrained ? { effects: restoreDrain(state.effects, attribute, undrained) } : {}),
    },
    log: line(
      'restore',
      `${row.name} restored by ${row.damage - damage + undrained}: ${row.current} → ${after}`,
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
  if (state.effects.length >= MAX_EFFECTS) return { problem: TOO_MANY_EFFECTS };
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

/** Adds a Feather or Burden typed by the player (an enemy's spell, a power...). */
export function addCarry(
  state: SheetState,
  effect: Pick<CarryEffect, 'id' | 'kind' | 'amount' | 'source'> & { duration?: string | null },
): ActionResult {
  const { source, duration } = cleanLabel(effect);
  if (!source) return { problem: 'Name the source, e.g. "Burden from an ogre"' };
  const problem = amountProblem(effect.amount);
  if (problem) return { problem };
  if (state.effects.length >= MAX_EFFECTS) return { problem: TOO_MANY_EFFECTS };
  const { id, kind, amount } = effect;
  const added: CarryEffect = { id, target: 'carry', kind, amount, source, duration };
  return {
    state: { ...state, effects: [...state.effects, added] },
    log: line('fortify', `${carryText(added)}${labelText(added)}`),
  };
}

/**
 * Removes a Fortify, Feather or Burden effect, or ends a bound spell (what it replaced is
 * worn again: it never left the inventory). The store then clamps every pool to its new
 * maximum (a lost Fortify Endurance lowers max health too).
 */
export function removeEffect(state: SheetState, view: SheetView, id: string): ActionResult {
  const effect = state.effects.find((e) => e.id === id);
  if (!effect) return { problem: 'That effect is already gone' };
  if (isBound(effect)) {
    const back = Object.values(view.setAside).includes(BOUND[effect.bound].name);
    return {
      state: { ...state, effects: state.effects.filter((e) => e.id !== id) },
      log: line(
        'fortify',
        `${BOUND[effect.bound].name} ended${back ? ': the equipment it replaced is back' : ''}`,
      ),
    };
  }
  if (isDisease(effect)) return { problem: `${effect.source} has to be cured` };
  if (isCreature(effect)) return { problem: `${effect.name} is dismissed, released or ended in Creatures` };
  if (isTwoHands(effect)) return setTwoHands(state, view, effect.itemId, false, id);
  const what = isCarry(effect)
    ? carryText(effect)
    : isRegen(effect)
      ? regenText(effect)
      : `Fortify ${targetLabel(view, effect.target)} +${effect.amount}`;
  return {
    state: { ...state, effects: state.effects.filter((e) => e.id !== id) },
    log: line('fortify', `${what} ended (${effect.source})`),
  };
}

/** "Use two hands" on a Versatile weapon's attack, on or off. */
export function setTwoHands(
  state: SheetState,
  view: SheetView,
  itemId: string,
  on: boolean,
  id: string,
): ActionResult {
  const attack = view.attacks.find((a) => a.itemId === itemId);
  if (!attack?.versatile) return { problem: "This weapon can't be used in two hands" };
  const { versatile, weapon } = attack;
  if (on && versatile.problem) return { problem: versatile.problem };
  if (on && !versatile.on && state.effects.length >= MAX_EFFECTS) {
    return { problem: TOO_MANY_EFFECTS };
  }
  const added = on ? ({ id, source: weapon.name, target: 'twoHands', itemId } as const) : null;
  return {
    state: { ...state, effects: withTwoHands(state.effects, itemId, added) },
    log: line('item', `${weapon.name}: now in ${on ? `two hands (${versatile.die})` : 'one hand'}`),
  };
}

/** Optional texts of a condition or defense: where it comes from, how long it lasts. */
export interface AfflictionLabel {
  source?: string | null;
  duration?: string | null;
}

export const DURATION_MAX = 30;
/** Firestore rules cap the list too. */
export const MAX_ADDED_DEFENSES = 20;

/** The texts as saved: trimmed, cut to length, null when empty. */
function cleanLabel(label: AfflictionLabel): { source: string | null; duration: string | null } {
  return {
    source: label.source?.trim().slice(0, EFFECT_SOURCE_MAX) || null,
    duration: label.duration?.trim().slice(0, DURATION_MAX) || null,
  };
}

/** " (Paralyze poison, 10 rounds)", or "". */
function labelText(label: { source: string | null; duration: string | null }): string {
  const parts = [label.source, label.duration].filter(Boolean);
  return parts.length ? ` (${parts.join(', ')})` : '';
}

const DEFENSE_NAME: Record<DefenseKind, string> = {
  weakness: 'Weakness',
  resistance: 'Resistance',
  immunity: 'Immunity',
};

/** "Weakness to Fire". */
export function defenseName(d: Pick<AddedDefense, 'defense' | 'type'>): string {
  return `${DEFENSE_NAME[d.defense]} to ${damageTypeLabel(d.type as DamageType)}`;
}

/** Adds a weakness, resistance or immunity; the same one may be added again (it stacks). */
export function addDefense(
  state: SheetState,
  added: Pick<AddedDefense, 'id' | 'defense' | 'resistEffect'> & { type: DamageType },
  label: AfflictionLabel = {},
): ActionResult {
  if (state.addedDefenses.length >= MAX_ADDED_DEFENSES) {
    return { problem: `At most ${MAX_ADDED_DEFENSES}: remove one first` };
  }
  const defense: AddedDefense = {
    ...added,
    ...cleanLabel(label),
    resistEffect: added.defense === 'resistance' && added.resistEffect,
  };
  return {
    state: { ...state, addedDefenses: [...state.addedDefenses, defense] },
    log: line('condition', `Gained ${defenseName(defense)}${labelText(defense)}`),
  };
}

export function removeDefense(state: SheetState, id: string): ActionResult {
  const defense = state.addedDefenses.find((d) => d.id === id);
  if (!defense) return { problem: 'That effect is already gone' };
  return {
    state: { ...state, addedDefenses: state.addedDefenses.filter((d) => d.id !== id) },
    log: line('condition', `${defenseName(defense)} ended${labelText(defense)}`),
  };
}

/** Adds a condition (Basic Rules, Conditions). Automatic ones are already on. */
export function addCondition(
  state: SheetState,
  view: SheetView,
  id: ConditionId,
  label: AfflictionLabel = {},
): ActionResult {
  if (id === 'collapsed') return { problem: 'Collapsed comes by itself at Fatigue 0' };
  const immune = view.conditionImmune[id];
  if (immune) return { problem: `${immune}: you can't be ${conditionName(view, id).toLowerCase()} now` };
  const rule = view.conditions.find((c) => c.id === id);
  if (rule) {
    return {
      problem: rule.source === 'player' ? `Already ${rule.name}` : `${rule.name} already applies`,
    };
  }
  if (!view.conditionRules.some((r) => r.id === id)) return { problem: 'Unknown condition' };
  const added = { id, ...cleanLabel(label) };
  return {
    state: { ...state, conditions: [...state.conditions, added] },
    log: line('condition', `Gained a condition: ${conditionName(view, id)}${labelText(added)}`),
  };
}

/** Removes a condition the player added (automatic ones end with their cause). */
export function removeCondition(state: SheetState, view: SheetView, id: ConditionId): ActionResult {
  if (!state.conditions.some((c) => c.id === id)) {
    return { problem: 'That condition is already gone' };
  }
  return {
    state: { ...state, conditions: state.conditions.filter((c) => c.id !== id) },
    log: line('condition', `Condition ended: ${conditionName(view, id)}`),
  };
}

function conditionName(view: SheetView, id: ConditionId): string {
  return view.conditionRules.find((c) => c.id === id)?.name ?? id;
}

// ---------------------------------------------------------------- diseases (rules/diseases.ts)

/** What the player enters: the disease, a name for "another" one, and the drained attributes. */
export interface DiseaseInput {
  disease: DiseaseId;
  name?: string;
  attributes: readonly AttributeId[];
}

export const DISEASE_NAME_MAX = 40;

/** The disease as it would be caught, or why it can't be. */
export function newDisease(
  state: SheetState,
  view: SheetView,
  input: DiseaseInput,
  id: string,
): { disease: DiseaseEffect } | { problem: string } {
  const info = diseaseInfo(input.disease);
  const other = info.id === 'other-common' || info.id === 'other-blight';
  const source = other ? (input.name ?? '').trim().slice(0, DISEASE_NAME_MAX) : info.name;
  if (!source) return { problem: 'Name the disease' };
  const problem = catchProblem({ source, kind: info.kind }, state.effects, view.defenses);
  if (problem) return { problem };
  const attributes = info.attribute ? [info.attribute] : [...new Set(input.attributes)];
  const count = DRAINED[info.kind];
  if (count && attributes.length !== count) {
    return {
      problem: count === 1 ? 'Pick the attribute it drains' : 'Pick two different attributes',
    };
  }
  if (state.effects.length >= MAX_EFFECTS) return { problem: TOO_MANY_EFFECTS };
  return {
    disease: {
      id,
      source,
      target: 'disease',
      disease: info.id,
      kind: info.kind,
      attributes: count ? attributes : [],
      symptoms: false,
      drain: {},
    },
  };
}

/** Catches a disease: its symptoms start after the next long rest. */
export function catchDisease(
  state: SheetState,
  view: SheetView,
  input: DiseaseInput,
  id: string,
): ActionResult {
  const made = newDisease(state, view, input, id);
  if ('problem' in made) return made;
  const { disease } = made;
  const what =
    disease.kind === 'lycanthropy'
      ? 'cure it within three days'
      : `symptoms start after the next long rest${
          disease.attributes.length
            ? ` (drains ${disease.attributes.map(attributeLabel).join(' and ')})`
            : ''
        }`;
  return {
    state: { ...state, effects: [...state.effects, disease] },
    log: line('condition', `Caught ${disease.source}: ${what}`),
  };
}

/** "Mark as cured": a temple, a Medicine check, someone else's spell, a quest. */
export function markCured(state: SheetState, id: string, how: string | null): ActionResult {
  const disease = state.effects.find((e) => e.id === id);
  if (!disease || !isDisease(disease)) return { problem: 'That disease is already gone' };
  return {
    state: { ...state, effects: state.effects.filter((e) => e.id !== id) },
    log: line(
      'condition',
      how ? `Cured of ${disease.source} (${how})` : `${disease.source} removed (added by mistake)`,
    ),
  };
}

/** Casting pays the spell's magicka; it can't be cast without enough (or when collapsed). */
export function castSpell(
  state: SheetState,
  view: SheetView,
  spell: SpellView,
  overcharge: SpellOvercharge | null = null,
): ActionResult {
  if (spell.castProblem) return { problem: spell.castProblem };
  if (overcharge && !spell.overcharge) return { problem: `${spell.spell.name} can't be overcharged` };
  const now = pools(state, view);
  const cost = spell.cost + (overcharge ? spell.overcharge!.extraCost : 0);
  const how = overcharge ? `, overcharged: ${OVERCHARGE_TEXT[overcharge]}` : '';
  if (cost === 0) {
    const source =
      spell.mastery === 'free'
        ? 'Spell Mastery'
        : (spell.costParts.find((p) => p.value < 0)?.label ?? 'free');
    return { state, log: line('cast', `Cast ${spell.spell.name} (${source}: no magicka)`) };
  }
  if (cost > now.magicka) {
    return { problem: `Not enough magicka (${now.magicka} of ${cost})` };
  }
  const after = now.magicka - cost;
  const costParts = [
    ...spell.costParts,
    ...(overcharge ? [{ label: 'Overcharge', value: spell.overcharge!.extraCost }] : []),
  ];
  const parts = costParts.length > 1 ? formatParts(costParts) : null;
  return {
    state: withPools(state, view, { ...now, magicka: after }),
    log: line(
      'cast',
      `Cast ${spell.spell.name}${how} (${cost} magicka): Magicka ${now.magicka} → ${after}`,
      parts,
    ),
  };
}

/**
 * Casts a spell without magicka with a feature (Spell Mastery, Curing Touch, Saint's Path, Grand
 * Working): spends one of its uses, in the same write as the cast.
 */
export function castFree(
  state: SheetState,
  spell: SpellView,
  key: string,
  overcharge: SpellOvercharge | null = null,
): ActionResult {
  const free = spell.freeCasts.find((f) => f.key === key);
  if (!free) return { problem: `${spell.spell.name} has no free cast` };
  if (free.problem) return { problem: free.problem };
  const { max, used, reset } = free.uses;
  const how = overcharge ? `, overcharged: ${OVERCHARGE_TEXT[overcharge]}` : '';
  const left = `; ${max - used - 1} of ${max} left until your next ${reset} rest`;
  return {
    state: { ...state, powerUses: { ...state.powerUses, [key]: used + 1 } },
    log: line('cast', `Cast ${spell.spell.name} (${free.name}: no magicka${how}${left})`),
  };
}

/** Short rest extras from features (Mage Meditation, Bard Song of Rest). */
export interface ShortRestOptions {
  /** Meditation: magicka 5 × level (none for The Atronach), once per long rest. */
  meditate?: boolean;
  /** Song of Rest: the extra Health die rolled. */
  songOfRest?: number;
}

/** The Meditation feature, if the character has it. */
export function meditationFeature(view: SheetView) {
  return view.features.find((f) => f.results.some((r) => r.type === 'meditation')) ?? null;
}

/** Song of Rest's die for the level, if the character has it ("1d6"). */
export function songOfRestDice(view: SheetView): string | null {
  for (const a of view.applied) {
    if (a.modifier.type === 'songOfRest') {
      const dice = a.modifier.dice;
      if (typeof dice === 'string') return dice;
      let best: string | null = null;
      let at = 0;
      for (const [k, v] of Object.entries(dice.byLevel)) {
        if (Number(k) <= view.level && Number(k) >= at) {
          at = Number(k);
          best = v;
        }
      }
      return best;
    }
  }
  return null;
}

/**
 * Short rest: fatigue in full, and each hit die rolled (`rolls`) heals its roll + Endurance
 * mod. The caller rolls only as many dice as are available. Features that come back on a
 * short rest are reset; Meditation and Song of Rest are options.
 */
export function takeShortRest(
  state: SheetState,
  view: SheetView,
  rolls: number[],
  options: ShortRestOptions = {},
): ActionResult {
  if (rolls.length > view.hitDice.available) return { problem: 'Not enough hit dice left' };
  const meditation = options.meditate ? meditationFeature(view) : null;
  if (options.meditate) {
    if (!meditation) return { problem: 'You don’t have Meditation' };
    if (meditation.uses && meditation.uses.left <= 0) {
      return { problem: 'Meditation is used until your next long rest' };
    }
  }
  const now = pools(state, view);
  const max = {
    health: view.pools.health.max,
    magicka: view.pools.magicka.max,
    fatigue: view.pools.fatigue.max,
  };
  const shortRestPowers = [
    ...view.features.filter((f) => f.uses?.reset === 'short').map((f) => f.key),
    SPELL_MASTERY_KEY,
    // The Voice recovers fully on a short rest (Classes, "Shout rules").
    VOICE_KEY,
  ];
  const after = shortRest(
    { current: now, hitDiceSpent: state.resources?.hitDiceSpent ?? 0, powerUses: state.powerUses },
    max,
    rolls,
    view.mods.endurance,
    shortRestPowers,
  );
  const extras: string[] = [];
  let current = after.current;
  let powerUses = after.powerUses;
  if (options.songOfRest !== undefined) {
    const health = Math.min(max.health, current.health + options.songOfRest);
    extras.push(`Song of Rest +${health - current.health} Health`);
    current = { ...current, health };
  }
  if (meditation) {
    const atronach = view.modifiers.some((m) => m.type === 'noRestMagickaRecovery');
    const perLevel = meditation.results.find((r) => r.type === 'meditation');
    const gain = atronach ? 0 : (perLevel?.type === 'meditation' ? perLevel.perLevel : 5) * view.level;
    const magicka = Math.min(max.magicka, current.magicka + gain);
    extras.push(
      atronach
        ? 'Meditation: no magicka (The Atronach)'
        : `Meditation: Magicka ${current.magicka} → ${magicka}`,
    );
    current = { ...current, magicka };
    powerUses = { ...powerUses, [meditation.key]: (powerUses[meditation.key] ?? 0) + 1 };
  }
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
  // Companions regain Health as the player does (Green Pact Taming).
  const creatures = creaturesAfterRest(state.effects, { healed: after.healed });
  extras.push(...creatures.healed, ...creatures.released);
  return {
    state: {
      ...withPools(state, view, current, after.hitDiceSpent),
      powerUses,
      effects: creatures.effects,
    },
    log: line(
      'rest',
      `Short rest: ${dice}; fatigue restored${extras.length ? '; ' + extras.join('; ') : ''}`,
      detail,
    ),
  };
}

/**
 * Long rest: everything back (except The Atronach's magicka); bound spells, summons and
 * control of creatures end, the other effects (Fortify, Feather, Burden) stay. The symptoms of diseases start (`roll` rolls their
 * drain); the store then settles the pools on the new maximums.
 */
export function takeLongRest(
  state: SheetState,
  view: SheetView,
  roll?: (dice: string) => number,
): ActionResult {
  if (!roll && symptomsDue(state.effects).length) return { problem: 'The symptoms need a roll' };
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
  const creatures = creaturesAfterRest(state.effects, { long: true });
  const ended = [
    ...boundEffects(state.effects).map((b) => BOUND[b.bound].name),
    ...creatures.ended,
  ];
  const normal = Object.fromEntries(
    view.attributes.map((a) => [a.id, a.normal]),
  ) as AttributeScores;
  const sick = startSymptoms(
    creatures.effects,
    normal,
    countedDamage(state.attributeDamage, normal),
    roll ?? (() => 0),
  );
  return {
    // Toggles end and temporary Health is lost; Fortify effects stay.
    state: {
      ...withPools(state, view, after.current, 0),
      powerUses: after.powerUses,
      activeFeatures: {},
      tempHealth: 0,
      effects: sick.effects.filter((e) => !isBound(e)),
    },
    log: line(
      'rest',
      (atronach
        ? 'Long rest: health, fatigue, hit dice and powers restored (no magicka: The Atronach)'
        : 'Long rest: health, magicka, fatigue, hit dice and powers restored') +
        (ended.length ? `; ${ended.join(' and ')} ended` : '') +
        [...creatures.released, ...creatures.healed].map((l) => `; ${l}`).join('') +
        sick.lines.map((l) => `; ${l}`).join(''),
      sick.rolls.join('; ') || null,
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
