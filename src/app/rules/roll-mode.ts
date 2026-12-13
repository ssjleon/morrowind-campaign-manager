/**
 * Advantage and disadvantage (Basic Rules, Combat): roll two d20 and use the higher
 * (advantage) or the lower (disadvantage); having both cancels out to one d20. Pure.
 *
 * Two groups: what always applies to the roll (Battle Fury on, Prone) pre-selects the mode;
 * what depends on something the sheet can't see ("against spells") is only a hint the player
 * clicks when it applies. The player can always pick another mode.
 */
import { ConditionId } from '../models';

export type RollMode = 'normal' | 'advantage' | 'disadvantage';

export const ROLL_MODES: readonly RollMode[] = ['normal', 'advantage', 'disadvantage'];

export const ROLL_MODE_LABEL: Record<RollMode, string> = {
  normal: 'Normal',
  advantage: 'Advantage',
  disadvantage: 'Disadvantage',
};

/** Something that gives a roll advantage or disadvantage. */
export interface ModeSource {
  mode: 'advantage' | 'disadvantage';
  /** "Battle Fury", "Prone". */
  source: string;
  /** Null: always applies. Else a hint: the situation it needs, "against spells". */
  situation: string | null;
}

/** The player's decision for one roll: the mode, and the dice if they rolled their own. */
export interface D20Choice {
  mode: RollMode;
  /** Typed d20 values: one, or two with advantage or disadvantage. */
  dice?: readonly number[];
  /** The hint the player clicked: it applies to this roll. */
  hint?: ModeSource;
}

const sourceText = (s: ModeSource) => (s.situation ? `${s.source} (${s.situation})` : s.source);

/** The sources that need the player to say whether they apply. */
export function hintsOf(sources: readonly ModeSource[]): ModeSource[] {
  return sources.filter((s) => s.situation !== null);
}

/** "Advantage against spells (Arcane Resilience)". */
export function hintText(hint: ModeSource): string {
  return `${ROLL_MODE_LABEL[hint.mode]} ${hint.situation} (${hint.source})`;
}

/** What applies to the roll: the sources without a situation, and the hint clicked. */
function applying(sources: readonly ModeSource[], hint?: ModeSource): ModeSource[] {
  return [...sources.filter((s) => s.situation === null), ...(hint ? [hint] : [])];
}

function sourcesText(sources: readonly ModeSource[], mode: RollMode): string {
  return sources
    .filter((s) => s.mode === mode)
    .map(sourceText)
    .join(', ');
}

/**
 * The mode to select, and why: "Advantage: Battle Fury". Only what always applies counts,
 * plus the `hint` the player clicked. Both kinds cancel out.
 */
export function suggestMode(
  sources: readonly ModeSource[],
  hint?: ModeSource,
): {
  mode: RollMode;
  reason: string | null;
} {
  const now = applying(sources, hint);
  const advantage = sourcesText(now, 'advantage');
  const disadvantage = sourcesText(now, 'disadvantage');
  if (advantage && disadvantage) {
    return {
      mode: 'normal',
      reason: `They cancel out. Advantage: ${advantage}. Disadvantage: ${disadvantage}`,
    };
  }
  if (advantage) return { mode: 'advantage', reason: `Advantage: ${advantage}` };
  if (disadvantage) return { mode: 'disadvantage', reason: `Disadvantage: ${disadvantage}` };
  return { mode: 'normal', reason: null };
}

/**
 * How a chosen mode reads in the journal: " with advantage (Battle Fury)". Nothing for a
 * normal roll; no names when the player chose a mode without a known reason or a hint.
 */
export function modeText(
  { mode, hint }: Pick<D20Choice, 'mode' | 'hint'>,
  sources: readonly ModeSource[],
): string {
  if (mode === 'normal') return '';
  const names = [
    ...new Set(
      applying(sources, hint)
        .filter((s) => s.mode === mode)
        .map((s) => s.source),
    ),
  ];
  return ` with ${mode}${names.length ? ` (${names.join(', ')})` : ''}`;
}

/** How many d20 a mode rolls. */
export function diceNeeded(mode: RollMode): 1 | 2 {
  return mode === 'normal' ? 1 : 2;
}

/** Why typed dice can't be used, or null: the right number of whole values from 1 to 20. */
export function ownDiceProblem(mode: RollMode, dice: readonly (number | null)[]): string | null {
  const needed = diceNeeded(mode);
  const ok =
    dice.length === needed &&
    dice.every((d) => d !== null && Number.isInteger(d) && d >= 1 && d <= 20);
  if (ok) return null;
  return needed === 1
    ? 'Enter your d20: a whole number from 1 to 20'
    : 'Enter both d20: whole numbers from 1 to 20';
}

const FEAR = 'while you can see the source of your fear';

/** What conditions do to the character's own attack rolls (Basic Rules, Conditions). */
export function conditionAttackModes(ids: readonly ConditionId[]): ModeSource[] {
  const sources: ModeSource[] = [];
  if (ids.includes('blinded')) {
    sources.push({ mode: 'disadvantage', source: 'Blinded', situation: null });
  }
  if (ids.includes('prone')) {
    sources.push({ mode: 'disadvantage', source: 'Prone', situation: null });
  }
  if (ids.includes('frightened')) {
    sources.push({ mode: 'disadvantage', source: 'Frightened', situation: FEAR });
  }
  if (ids.includes('invisible')) {
    sources.push({ mode: 'advantage', source: 'Invisible', situation: null });
  }
  return sources;
}

/** What conditions do to checks (saving throws aren't affected). */
export function conditionCheckModes(ids: readonly ConditionId[]): ModeSource[] {
  return ids.includes('frightened')
    ? [{ mode: 'disadvantage', source: 'Frightened', situation: FEAR }]
    : [];
}
