/**
 * Using class features, racial and birthsign powers on the sheet: powers, reactions and
 * toggles (rules/features.ts). Pure: the caller rolls the dice first (`diceFor`) and passes
 * the totals in, so the result can be tested without randomness.
 */
import { AttributeId, checkLine, FeatureResult, LogLine } from '../../../models';
import { POOL_LABEL, pools, withPools, ActionResult } from './actions';
import { AttackView, ExertionView, FeatureView, SheetState, SheetView } from './derive';
import { DamageFormula } from '../../../rules/dice-expression';
import { summonsOf, withCreature } from '../../../rules/creatures';
import { diseaseEffects } from '../../../rules/diseases';
import { dcSentence, formatParts } from '../../../rules/roll-parts';
import {
  shoutKey,
  VOICE_KEY,
  VOICE_LOCKED,
  VOICE_TEXT,
  VoiceState,
  voiceState,
  voiceStepped,
} from '../../../rules/shouts';

/** What the player gave or the dice gave for one use. */
export interface FeatureInput {
  /** Dice totals, one per entry of `diceFor(feature)`, in that order. */
  rolls?: number[];
  /** How an escalating save's d20 reads with its mode: "17 / 6 → 17 with advantage". */
  d20Text?: string;
  /** The typed amount (Arcane Barrier, Temple's Mercy, Star of the West). */
  amount?: number;
  /** The option picked (Seven Graces: an attribute id). */
  choice?: string;
  /** Histskin: the hit dice rolled, one per die spent. */
  hitDice?: number[];
  /** Scroll Hoard: the spell id. */
  spellId?: string;
  /** Cleansing Touch: the disease (its effect id) it ends; missing when it is for something else. */
  diseaseId?: string;
  /** Master Conjurer: the summon (its effect id) that stays. */
  creatureId?: string;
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
        : r.type === 'escalatingSave'
          ? ['1d20']
          : [],
  );
}

export type FeatureNeed = 'amount' | 'hitDice' | 'spell' | 'technique';

/** Monk techniques (Disciplined Breath): the options to pick from. */
export function techniquesOf(
  feature: Pick<FeatureView, 'results'>,
): { label: string; fatigue: number; text: string }[] {
  return feature.results.flatMap((r) => (r.type === 'techniques' ? r.options : []));
}

/** The input a use needs before it can run: an amount, an attribute, hit dice, a spell. */
export function inputNeeded(
  feature: Pick<FeatureView, 'results' | 'kind'> & { choiceKind?: 'attribute' | null },
): FeatureNeed[] {
  const needs: FeatureNeed[] = [];
  if (feature.results.some((r) => r.type === 'amount')) needs.push('amount');
  if (feature.results.some((r) => r.type === 'hitDiceHeal')) needs.push('hitDice');
  if (feature.results.some((r) => r.type === 'freeCast' || r.type === 'freeScroll')) {
    needs.push('spell');
  }
  if (feature.results.some((r) => r.type === 'techniques')) needs.push('technique');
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
        if (!next.conditions.some((c) => c.id === r.condition)) {
          const added = { id: r.condition, source: feature.name, duration: feature.duration };
          next = { ...next, conditions: [...next.conditions, added] };
        }
        const name = view.conditionRules.find((c) => c.id === r.condition)?.name ?? r.condition;
        summary.push(`Condition: ${name}`);
        break;
      }
      case 'removeCondition': {
        const removed = next.conditions.filter((c) => r.conditions.includes(c.id));
        next = { ...next, conditions: next.conditions.filter((c) => !r.conditions.includes(c.id)) };
        summary.push(
          removed.length
            ? `Ended: ${removed.map((c) => view.conditionRules.find((x) => x.id === c.id)?.name ?? c.id).join(', ')}`
            : 'No such condition on you',
        );
        break;
      }
      case 'cureDisease': {
        // Cleansing Touch: without a disease it was for someone else, or for a poison.
        if (!input.diseaseId) break;
        const cured = diseaseEffects(next.effects).find((d) => d.id === input.diseaseId);
        if (!cured) return { problem: 'That disease is already gone' };
        if (cured.kind === 'corprus') return { problem: "Corprus can't be cured this way" };
        next = { ...next, effects: next.effects.filter((e) => e.id !== cured.id) };
        summary.push(`Cured of ${cured.source}`);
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
      case 'freeCast':
        // A real cast (castFree in actions.ts, through SpellCaster), never only a use spent.
        return { problem: 'Pick a spell and cast it' };
      case 'freeScroll': {
        // The scroll itself is created in the same batch by the caller (FeatureRunner).
        const spell = feature.freeCastSpells.find((s) => s.id === input.spellId);
        if (!spell) return { problem: 'Pick a spell' };
        summary.push(`Wrote a free scroll of ${spell.name}: it fades at your next long rest`);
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
      case 'techniques': {
        const technique = r.options.find((o) => o.label === input.choice);
        if (!technique) return { problem: 'Pick a technique' };
        if (now.fatigue < technique.fatigue) {
          return {
            problem: `Not enough fatigue for ${technique.label} (needs ${technique.fatigue}, you have ${now.fatigue})`,
          };
        }
        const before = now.fatigue;
        now = { ...now, fatigue: before - technique.fatigue };
        touchedPools = true;
        summary.push(
          `${technique.label}: ${technique.text} (${technique.fatigue} fatigue: ${before} → ${now.fatigue})`,
        );
        break;
      }
      case 'escalatingSave': {
        // Relentless Fury: DC 10, +5 for each earlier try since the last long rest (counted
        // in powerUses even though the feature has no use limit).
        const tries = next.powerUses[feature.key] ?? 0;
        const dc = r.dc + r.step * tries;
        next = { ...next, powerUses: { ...next.powerUses, [feature.key]: tries + 1 } };
        const save = view.attributes.find((a) => a.id === r.attribute);
        const bonus = save ? save.save.reduce((sum, p) => sum + p.value, 0) : 0;
        const rolled = rolls.shift() ?? 0;
        const total = rolled + bonus;
        const name = ATTRIBUTE_NAMES[r.attribute];
        if (total >= dc) {
          const before = now.health;
          now = { ...now, health: Math.max(1, Math.min(max('health'), before === 0 ? 1 : before)) };
          touchedPools = true;
          summary.push(
            `${name} save ${total} (d20 ${input.d20Text ?? rolled} + ${bonus}) vs DC ${dc}: success, Health ${before} → ${now.health}`,
          );
        } else {
          summary.push(
            `${name} save ${total} (d20 ${input.d20Text ?? rolled} + ${bonus}) vs DC ${dc}: failure, you stay at 0 Health`,
          );
        }
        break;
      }
      case 'voiceStep': {
        const voice = voiceState(next.powerUses);
        const stepped = voiceStepped(voice);
        if (stepped === null) {
          return { problem: voice ? VOICE_TEXT[voice] : 'Your Voice is ready' };
        }
        next = { ...next, powerUses: withVoice(next.powerUses, stepped) };
        summary.push(`Voice: ${VOICE_TEXT[voice].toLowerCase()} → ${VOICE_TEXT[stepped].toLowerCase()}`);
        break;
      }
      case 'longSummon': {
        const summons = summonsOf(next.effects);
        const picked = summons.find((c) => c.id === input.creatureId) ?? summons[0];
        if (!picked) return { problem: 'You have no summoned creature' };
        next = {
          ...next,
          effects: withCreature(next.effects, picked.id, { duration: r.duration }),
        };
        summary.push(`${picked.name} stays for ${r.duration}`);
        break;
      }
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

/** The powerUses with the Voice in this state (ready = no key). */
function withVoice(powerUses: Record<string, number>, voice: VoiceState): Record<string, number> {
  const next = { ...powerUses };
  if (voice) next[VOICE_KEY] = voice;
  else delete next[VOICE_KEY];
  return next;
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
    // Dragon Aspect: a recovering (or locked) Voice is back at the start of the next turn.
    if (feature.freesVoice && voiceState(next.powerUses)) {
      next = { ...next, powerUses: withVoice(next.powerUses, 4) };
    }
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
  const technique = techniquesOf(feature).find((t) => t.label === input.choice);
  const choice = technique
    ? `: ${technique.label}`
    : isToggle && input.choice
      ? ` (${ATTRIBUTE_NAMES[input.choice as AttributeId] ?? input.choice})`
      : '';
  const paid = spent.length ? `, spent ${spent.join(' and ')}` : '';
  const summary = [
    ...ran.summary,
    ...(feature.automated ? [] : ['Apply its effect by hand (not automated yet).']),
  ];
  // Relentless Fury rolls a save: a 'roll' entry, like every other save.
  const logLine = feature.results.some((r) => r.type === 'escalatingSave') ? checkLine : line;
  return {
    state: ran.state,
    log: logLine(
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

/** Spends an exertion's fatigue (a power attack, a sprint...), logged. */
export function spendExertion(
  state: SheetState,
  view: SheetView,
  exertion: ExertionView,
  what: string,
): ActionResult {
  if (exertion.problem) return { problem: exertion.problem };
  const now = pools(state, view);
  const after = now.fatigue - exertion.cost;
  const parts = exertion.costParts.length > 1 ? formatParts(exertion.costParts) : null;
  return {
    state: exertion.cost ? withPools(state, view, { ...now, fatigue: after }) : state,
    log: line(
      exertion.cost
        ? `${what} (${exertion.cost} fatigue): Fatigue ${now.fatigue} → ${after}`
        : `${what} (no fatigue)`,
      parts,
    ),
  };
}

/**
 * The damage options picked for a hit (Charged Steel, Holy Strike, Feint): each spends its
 * use or cost, a Feint-like toggle ends, one log line. Returns the extra damage to roll.
 */
export function spendDamageOptions(
  state: SheetState,
  view: SheetView,
  attack: AttackView,
  keys: readonly string[],
):
  | { state: SheetState; log: LogLine; options: { label: string; formula: DamageFormula }[] }
  | { problem: string } {
  const picked = attack.damageOptions.filter((o) => keys.includes(o.key));
  const problem = picked.find((o) => o.problem)?.problem;
  if (problem) return { problem };
  let next = state;
  const spent: string[] = [];
  for (const o of picked) {
    if (o.spendsUse) {
      next = {
        ...next,
        powerUses: { ...next.powerUses, [o.featureKey]: (next.powerUses[o.featureKey] ?? 0) + 1 },
      };
    }
    const now = pools(next, view);
    const fatigue = o.cost.fatigue ?? 0;
    const magicka = o.cost.magicka ?? 0;
    if (fatigue > now.fatigue || magicka > now.magicka) {
      return { problem: `Not enough fatigue or magicka for ${o.label}` };
    }
    if (fatigue || magicka) {
      next = withPools(next, view, {
        ...now,
        fatigue: now.fatigue - fatigue,
        magicka: now.magicka - magicka,
      });
    }
    if (o.restoresMagicka) {
      // Absorbing Blade: one magicka per Sneak Attack die, never above the maximum.
      const pool = pools(next, view);
      next = withPools(next, view, {
        ...pool,
        magicka: Math.min(view.pools.magicka.max, pool.magicka + o.restoresMagicka),
      });
    }
    if (o.endsToggle && o.featureKey in next.activeFeatures) {
      const activeFeatures = { ...next.activeFeatures };
      delete activeFeatures[o.featureKey];
      next = { ...next, activeFeatures };
    }
    const paid = [
      ...(o.spendsUse ? ['1 use'] : []),
      ...(magicka ? [`${magicka} magicka`] : []),
      ...(fatigue ? [`${fatigue} fatigue`] : []),
    ];
    const gained = o.restoresMagicka ? `, +${o.restoresMagicka} magicka` : '';
    spent.push(`${o.label}${o.dice ? ` +${o.dice}` : ''}${paid.length ? ` (${paid.join(', ')})` : ''}${gained}`);
  }
  return {
    state: next,
    log: line(`${attack.weapon.name}: ${spent.join('; ')}`),
    // Options without dice aren't rolled (their effect is in the log line and the notes).
    options: picked
      .filter((o) => o.formula.dice.count > 0)
      .map((o) => ({ label: o.label, formula: o.formula })),
  };
}

/** A save or check follow-up (Indomitable, Voice of the Emperor): spends a use, logged. */
export function useFollowUp(
  state: SheetState,
  view: SheetView,
  key: string,
  what: string,
): ActionResult {
  const feature = view.features.find((f) => f.key === key);
  if (!feature) return { problem: 'You don’t have that feature' };
  if (feature.uses && feature.uses.left <= 0) {
    return {
      problem: `${feature.name} is used up until your next ${feature.uses.reset === 'short' ? 'short or long' : 'long'} rest`,
    };
  }
  const used = (state.powerUses[key] ?? 0) + 1;
  return {
    state: feature.uses ? { ...state, powerUses: { ...state.powerUses, [key]: used } } : state,
    log: line(`${feature.name}: ${what}${usesText(feature, used)}`),
  };
}

/**
 * Shouts (Classes, "Shout rules"): with 1-3 words, up to what the character can speak. The
 * Voice then recovers (`shout:voice`); a once-per-long-rest shout is counted.
 * The summary has the effect for the words and the Voice DC; damage dice are rolled from the
 * result.
 */
export function shout(
  state: SheetState,
  view: SheetView,
  shoutId: string,
  words: 1 | 2 | 3,
  /** Master of the Way: the Voice stays ready after these three words (spends its use). */
  keepVoice = false,
): FeatureResultAction {
  const found = view.shouts.find((s) => s.shout.id === shoutId);
  if (!found) return { problem: 'You don’t know that shout' };
  if (found.problem) return { problem: found.problem };
  const option = found.options.find((o) => o.words === words);
  if (!option) return { problem: `You can speak up to ${view.levels.shoutWords} words` };
  const keeper = keepVoice ? view.voiceKeeper : null;
  if (keepVoice && words !== 3) return { problem: 'Only a three-word shout' };
  if (keepVoice && !keeper) return { problem: 'Used up until your next long rest' };
  const voice = keeper ? 0 : option.voice;
  const powerUses = withVoice(
    {
      ...state.powerUses,
      ...(found.oncePerLongRest ? { [shoutKey(shoutId)]: 1 } : {}),
      ...(keeper ? { [keeper.key]: (state.powerUses[keeper.key] ?? 0) + 1 } : {}),
    },
    voice,
  );
  const spoken = found.shout.words.split(' (')[0].split(' ').slice(0, words).join(' ');
  const summary = [
    option.text.replace(/\.$/, ''),
    ...(found.dc ? [dcSentence(found.dc)] : []),
    `Voice: ${VOICE_TEXT[voice].toLowerCase()}${keeper ? ` (${keeper.name})` : ''}`,
  ];
  return {
    state: { ...state, powerUses },
    log: line(
      `Shouted ${found.shout.name} (${words} ${words === 1 ? 'word' : 'words'}: ${spoken})`,
      summary.join('; ').slice(0, 500),
    ),
    summary,
  };
}

/** The player marks the Voice ready again (its turns or rounds have passed). */
export function markVoiceReady(state: SheetState): ActionResult {
  const voice = voiceState(state.powerUses);
  if (!voice) return { problem: 'Your Voice is ready' };
  if (voice === 3) return { problem: VOICE_LOCKED };
  return { state: { ...state, powerUses: withVoice(state.powerUses, 0) }, log: line('Voice ready again') };
}

/**
 * What rolling initiative sets off (Monk Second Breath: below 4 fatigue, regain 4; Bard Living
 * Legend: no Bardic Tale uses left, regain 2). Null when nothing happens.
 */
export function initiativeTriggers(
  state: SheetState,
  view: SheetView,
): { state: SheetState; log: LogLine; summary: string[] } | null {
  let next = state;
  const summary: string[] = [];
  for (const a of view.applied) {
    const m = a.modifier;
    if (m.type === 'initiativeFatigue') {
      const now = pools(next, view);
      if (now.fatigue < m.below) {
        const after = Math.min(view.pools.fatigue.max, now.fatigue + m.amount);
        next = withPools(next, view, { ...now, fatigue: after });
        summary.push(`${a.feature.name}: Fatigue ${now.fatigue} → ${after}`);
      }
    } else if (m.type === 'initiativeRegain') {
      const other = view.features.find((f) => f.id === m.feature);
      if (other?.uses && other.uses.left === 0) {
        const used = Math.max(0, (next.powerUses[other.key] ?? 0) - m.count);
        next = { ...next, powerUses: { ...next.powerUses, [other.key]: used } };
        summary.push(`${a.feature.name}: ${other.name} ${other.uses.max - used} of ${other.uses.max} left`);
      }
    }
  }
  if (!summary.length) return null;
  return { state: next, log: line(summary.join('; ')), summary };
}
