/**
 * Using class features, racial and birthsign powers on the sheet: powers, reactions and
 * toggles (rules/features.ts). Pure: the caller rolls the dice first (`diceFor`) and passes
 * the totals in, so the result can be tested without randomness.
 */
import { AttributeId, FeatureResult, LogLine } from '../../../models';
import { POOL_LABEL, pools, withPools, ActionResult } from './actions';
import { FeatureView, SheetState, SheetView } from './derive';

/** What the player gave or the dice gave for one use. */
export interface FeatureInput {
  /** Dice totals, one per entry of `diceFor(feature)`, in that order. */
  rolls?: number[];
  /** The typed amount (Arcane Barrier, Temple's Mercy, Star of the West). */
  amount?: number;
  /** The option picked (Seven Graces: an attribute id). */
  choice?: string;
  /** Histskin: the hit dice rolled, one per die spent. */
  hitDice?: number[];
  /** A free cast: the spell id. */
  spellId?: string;
}

export type FeatureResultAction =
  { state: SheetState; log: LogLine; summary: string[] } | { problem: string };

/** The dice a use rolls, in order (heal, restore and roll results with dice). */
export function diceFor(feature: Pick<FeatureView, 'results'>): string[] {
  return feature.results.flatMap((r) =>
    (r.type === 'heal' || r.type === 'restore') && r.dice
      ? [r.dice]
      : r.type === 'roll' && typeof r.dice === 'string'
        ? [r.dice]
        : [],
  );
}

/** The input a use needs before it can run: an amount, an attribute, hit dice, a spell. */
export function inputNeeded(
  feature: Pick<FeatureView, 'results' | 'kind'> & { choiceKind?: 'attribute' | null },
): ('amount' | 'hitDice' | 'spell')[] {
  const needs: ('amount' | 'hitDice' | 'spell')[] = [];
  if (feature.results.some((r) => r.type === 'amount')) needs.push('amount');
  if (feature.results.some((r) => r.type === 'hitDiceHeal')) needs.push('hitDice');
  if (feature.results.some((r) => r.type === 'freeCast')) needs.push('spell');
  return needs;
}

function line(text: string, detail: string | null = null): LogLine {
  return { kind: 'power', text, detail, flag: null };
}

const ATTRIBUTE_NAMES: Record<AttributeId, string> = {
  strength: 'Strength',
  intelligence: 'Intelligence',
  willpower: 'Willpower',
  agility: 'Agility',
  speed: 'Speed',
  endurance: 'Endurance',
  personality: 'Personality',
  luck: 'Luck',
};

/**
 * Carries out results in order on the pools and the play state. Returns the new state and
 * the lines that describe what happened ("Healed 9: Health 12 → 21").
 */
function runResults(
  state: SheetState,
  view: SheetView,
  feature: FeatureView,
  results: readonly FeatureResult[],
  input: FeatureInput,
): { state: SheetState; summary: string[] } | { problem: string } {
  let now = pools(state, view);
  let next: SheetState = { ...state };
  let hitDiceSpent = state.resources?.hitDiceSpent ?? 0;
  let touchedPools = false;
  const rolls = [...(input.rolls ?? [])];
  const summary: string[] = [];
  const level = view.level;
  const mod = (a?: AttributeId) => (a ? view.mods[a] : 0);
  const max = (p: 'health' | 'magicka' | 'fatigue') => view.pools[p].max;

  for (const r of results) {
    switch (r.type) {
      case 'heal': {
        const before = now.health;
        if (r.full) {
          now = { ...now, health: max('health') };
          touchedPools = true;
          summary.push(`Health restored to full: ${before} → ${now.health}`);
          break;
        }
        const rolled = r.dice ? (rolls.shift() ?? 0) : 0;
        const amount = Math.max(0, rolled + (r.perLevel ?? 0) * level + mod(r.attribute));
        const health = Math.min(max('health'), before + amount);
        const excess = before + amount - health;
        now = { ...now, health };
        touchedPools = true;
        const parts = [
          r.dice ? `${r.dice} (${rolled})` : null,
          r.perLevel ? `${r.perLevel === 1 ? '' : r.perLevel + ' × '}level ${level}` : null,
          r.attribute ? `${ATTRIBUTE_NAMES[r.attribute].slice(0, 3)} ${mod(r.attribute)}` : null,
        ].filter(Boolean);
        summary.push(`Healed ${amount} (${parts.join(' + ')}): Health ${before} → ${health}`);
        if (r.excessToTemp && excess > 0) {
          const temp = Math.max(next.tempHealth ?? 0, excess);
          next = { ...next, tempHealth: Math.min(1000, temp) };
          summary.push(`${excess} over your maximum: temporary Health ${temp}`);
        }
        break;
      }
      case 'restore': {
        const rolled = r.dice ? (rolls.shift() ?? 0) : 0;
        const amount = rolled + (r.amount ?? 0) + (r.perLevel ?? 0) * level;
        const before = now[r.pool];
        const after = Math.min(max(r.pool), before + amount);
        now = { ...now, [r.pool]: after };
        touchedPools = true;
        summary.push(`${POOL_LABEL[r.pool]} +${amount}: ${before} → ${after}`);
        break;
      }
      case 'spend': {
        const before = now[r.pool];
        const after = Math.max(0, before - r.amount);
        now = { ...now, [r.pool]: after };
        touchedPools = true;
        summary.push(`${POOL_LABEL[r.pool]} −${r.amount}: ${before} → ${after}`);
        break;
      }
      case 'spendFatigue': {
        const before = now.fatigue;
        const lost = Math.ceil(before / 2);
        now = { ...now, fatigue: before - lost };
        touchedPools = true;
        summary.push(`Lost half your fatigue (${lost}): ${before} → ${now.fatigue}`);
        break;
      }
      case 'tempHealth': {
        const value = r.perLevel * level;
        const temp = Math.max(next.tempHealth ?? 0, value);
        next = { ...next, tempHealth: Math.min(1000, temp) };
        summary.push(
          temp === value
            ? `Temporary Health ${value}`
            : `Temporary Health stays ${temp} (higher than ${value})`,
        );
        break;
      }
      case 'setHealth': {
        const before = now.health;
        now = { ...now, health: Math.min(max('health'), r.value) };
        touchedPools = true;
        summary.push(`Health ${before} → ${now.health}`);
        break;
      }
      case 'amount': {
        const amount = input.amount ?? 0;
        if (!Number.isInteger(amount) || amount < 1) {
          return { problem: 'Enter a whole number above 0' };
        }
        const limit =
          r.max === 'prof3' ? 3 * view.proficiencyBonus : r.max ? r.max.perLevel * level : null;
        if (limit !== null && amount > limit) return { problem: `At most ${limit}` };
        const before = now[r.pool];
        if (r.direction === 'spend') {
          if (before < amount) {
            return { problem: `Not enough ${r.pool} (you have ${before})` };
          }
          now = { ...now, [r.pool]: before - amount };
          summary.push(`${POOL_LABEL[r.pool]} −${amount}: ${before} → ${before - amount}`);
        } else {
          const after = Math.min(max(r.pool), before + amount);
          now = { ...now, [r.pool]: after };
          summary.push(`${POOL_LABEL[r.pool]} +${after - before}: ${before} → ${after}`);
        }
        touchedPools = true;
        break;
      }
      case 'addCondition': {
        if (!next.conditions.includes(r.condition)) {
          next = { ...next, conditions: [...next.conditions, r.condition] };
        }
        const name = view.conditionRules.find((c) => c.id === r.condition)?.name ?? r.condition;
        summary.push(`Condition: ${name}`);
        break;
      }
      case 'removeCondition': {
        const removed = next.conditions.filter((c) => r.conditions.includes(c));
        next = { ...next, conditions: next.conditions.filter((c) => !r.conditions.includes(c)) };
        summary.push(
          removed.length
            ? `Ended: ${removed.map((c) => view.conditionRules.find((x) => x.id === c)?.name ?? c).join(', ')}`
            : 'No such condition on you',
        );
        break;
      }
      case 'roll': {
        const rolled = rolls.shift() ?? 0;
        const extra = mod(r.attribute) + (r.perLevel ?? 0) * level;
        const total = rolled + extra;
        const dice = typeof r.dice === 'string' ? r.dice : '';
        summary.push(
          `${r.label}: ${total} (${dice} ${rolled}${r.attribute ? ` + ${ATTRIBUTE_NAMES[r.attribute].slice(0, 3)} ${mod(r.attribute)}` : ''}${r.perLevel ? ` + level ${level}` : ''})`,
        );
        break;
      }
      case 'hitDiceHeal': {
        const dice = input.hitDice ?? [];
        if (!dice.length) return { problem: 'Choose how many hit dice to spend' };
        if (dice.length > view.hitDice.available) return { problem: 'Not enough hit dice left' };
        const amount = dice.reduce((a, b) => a + b, 0);
        const before = now.health;
        const after = Math.min(max('health'), before + amount);
        now = { ...now, health: after };
        hitDiceSpent += dice.length;
        touchedPools = true;
        summary.push(
          `Spent ${dice.length} hit ${dice.length === 1 ? 'die' : 'dice'} (${dice.join(', ')}): healed ${amount}, Health ${before} → ${after}`,
        );
        break;
      }
      case 'freeCast': {
        const spell = feature.freeCastSpells.find((s) => s.id === input.spellId);
        if (!spell) return { problem: 'Pick a spell' };
        summary.push(`Cast ${spell.name} without magicka${r.overcharged ? ', overcharged' : ''}`);
        break;
      }
      case 'spendUse': {
        const other = view.features.find((f) => f.id === r.feature);
        if (!other?.uses) return { problem: 'Nothing to spend' };
        const used = next.powerUses[other.key] ?? 0;
        if (used >= other.uses.max) return { problem: `No ${other.name} uses left` };
        next = { ...next, powerUses: { ...next.powerUses, [other.key]: used + 1 } };
        summary.push(`${other.name}: ${other.uses.max - used - 1} of ${other.uses.max} left`);
        break;
      }
      case 'dc': {
        const dc = feature.dcs.find((d) => d.label === r.dc.label);
        if (dc) summary.push(`${dc.label}: DC ${dc.value}`);
        break;
      }
      case 'spellAttack':
        summary.push(`${r.label}: roll the spell attack, then ${r.dice} on a hit`);
        break;
      default:
        // Not carried out yet (later batches): the player applies it by hand.
        break;
    }
  }
  if (touchedPools || hitDiceSpent !== (state.resources?.hitDiceSpent ?? 0)) {
    next = withPools(next, view, now, hitDiceSpent);
  }
  return { state: next, summary };
}

function usesText(feature: FeatureView, used: number): string {
  if (!feature.uses) return '';
  const reset = feature.uses.reset === 'short' ? 'short rest' : 'long rest';
  return ` (${feature.uses.max - used} of ${feature.uses.max} left until your next ${reset})`;
}

/**
 * Uses a power or reaction, or turns a toggle on: checks it can be used now, pays its
 * cost, spends a use, carries out its results, and writes one journal line.
 */
export function useFeature(
  state: SheetState,
  view: SheetView,
  key: string,
  input: FeatureInput = {},
): FeatureResultAction {
  const feature = view.features.find((f) => f.key === key);
  if (!feature) return { problem: 'You don’t have that feature' };
  if (feature.kind === 'passive' || feature.kind === 'inPlay') {
    return { problem: `${feature.name} is always on` };
  }
  if (feature.problem) return { problem: feature.problem };
  if (feature.kind === 'toggle' && feature.on) return { problem: `${feature.name} is already on` };

  // Costs first (never below 0: the problem check refused costs that can't be paid).
  let next: SheetState = state;
  const spent: string[] = [];
  if (feature.cost.fatigue || feature.cost.magicka) {
    const now = pools(state, view);
    const after = {
      ...now,
      fatigue: now.fatigue - (feature.cost.fatigue ?? 0),
      magicka: now.magicka - (feature.cost.magicka ?? 0),
    };
    next = withPools(state, view, after);
    if (feature.cost.fatigue) spent.push(`${feature.cost.fatigue} fatigue`);
    if (feature.cost.magicka) spent.push(`${feature.cost.magicka} magicka`);
  }

  // A use is spent even when the effects aren't automated (the counter still works).
  const used = (state.powerUses[key] ?? 0) + 1;
  if (feature.uses) next = { ...next, powerUses: { ...next.powerUses, [key]: used } };

  const isToggle = feature.kind === 'toggle' && feature.automated;
  if (isToggle) {
    if (feature.choiceKind === 'attribute' && !input.choice) {
      return { problem: 'Pick an attribute' };
    }
    next = { ...next, activeFeatures: { ...next.activeFeatures, [key]: input.choice ?? '' } };
    // Fortify Health / Fatigue from the toggle raise the current value with the maximum
    // (as a Fortify effect does); a full character (resources null) stays full.
    if (next.resources) {
      const now = pools(next, view);
      const raise = { health: 0, fatigue: 0 };
      for (const a of feature.fortifies) raise[a.target] += a.amount;
      if (raise.health || raise.fatigue) {
        next = withPools(next, view, {
          ...now,
          health: now.health + raise.health,
          fatigue: now.fatigue + raise.fatigue,
        });
      }
    }
  }

  const ran = feature.automated
    ? runResults(next, view, feature, feature.results, input)
    : { state: next, summary: [] as string[] };
  if ('problem' in ran) return ran;

  const verb = isToggle ? 'Turned on' : 'Used';
  const choice =
    isToggle && input.choice
      ? ` (${ATTRIBUTE_NAMES[input.choice as AttributeId] ?? input.choice})`
      : '';
  const paid = spent.length ? `, spent ${spent.join(' and ')}` : '';
  const summary = [
    ...ran.summary,
    ...(feature.automated ? [] : ['Apply its effect by hand (not automated yet).']),
  ];
  return {
    state: ran.state,
    log: line(
      `${verb} ${feature.name}${choice}${paid}${usesText(feature, used)}`,
      summary.length ? summary.join('; ').slice(0, 500) : null,
    ),
    summary,
  };
}

/** Ends a toggle (End button, or its duration is over): its modifiers stop. */
export function endFeature(state: SheetState, view: SheetView, key: string): FeatureResultAction {
  const feature = view.features.find((f) => f.key === key);
  if (!feature || !(key in (state.activeFeatures ?? {}))) {
    return { problem: 'That isn’t on' };
  }
  const activeFeatures = { ...state.activeFeatures };
  delete activeFeatures[key];
  const ran = runResults({ ...state, activeFeatures }, view, feature, feature.onEnd, {});
  if ('problem' in ran) return ran;
  return {
    state: ran.state,
    log: line(`${feature.name} ended`, ran.summary.join('; ') || null),
    summary: ran.summary,
  };
}

/** For the sheet store, which takes plain action results. */
export function asAction(result: FeatureResultAction): ActionResult {
  return 'problem' in result ? result : { state: result.state, log: result.log };
}
