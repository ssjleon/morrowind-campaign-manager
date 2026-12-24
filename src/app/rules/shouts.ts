/**
 * Dragon shouts (Classes, "Shout rules"): a shout costs no magicka and Silence can't stop it;
 * after it the Voice recovers depending on the words spoken: one word = you can't shout on
 * your next turn, two words = 1d4 rounds, three words = until you finish a short rest. A few
 * shouts can be used only once per long rest.
 *
 * The Voice's state is kept in the play state's `powerUses` (no new field): `shout:voice` =
 * the words of the last shout while the Voice recovers (absent = ready), and `shout:<id>` = 1
 * for a once-per-long-rest shout that was used. A short rest clears the Voice; a long rest
 * clears every counter. The app never counts rounds, so the player marks the Voice ready when
 * the turns have passed; after three words only a short rest (or Kynareth's Breath, Dragon
 * Aspect) frees it.
 */
import { Shout } from '../models';

export const VOICE_KEY = 'shout:voice';

/**
 * 0 = ready; 1, 2, 3 = recovering after a shout of that many words (3 = locked until a short
 * rest); 4 = back at the start of your next turn whatever the words (Dragon Aspect, Throw Voice
 * with three words).
 */
export type VoiceState = 0 | 1 | 2 | 3 | 4;
export type ShoutWords = 1 | 2 | 3;

/** Why the player can't mark the Voice ready after three words. */
export const VOICE_LOCKED = 'Recovers on a short rest';

export function voiceState(powerUses: Readonly<Record<string, number>>): VoiceState {
  const value = powerUses[VOICE_KEY] ?? 0;
  return (value >= 1 && value <= 4 ? value : 0) as VoiceState;
}

/** "Ready", "Recovering: you can't shout on your next turn", ... */
export const VOICE_TEXT: Record<VoiceState, string> = {
  0: 'Ready',
  1: 'Recovering: you can’t shout on your next turn',
  2: 'Recovering for 1d4 rounds',
  3: 'Recovering until you finish a short rest',
  4: 'Recovering: ready at the start of your next turn',
};

/** The key of a once-per-long-rest shout's counter. */
export function shoutKey(shoutId: string): string {
  return `shout:${shoutId}`;
}

/** Storm Call and Call of Valor: "Once per long rest" in the shout's note. */
export function oncePerLongRest(shout: Pick<Shout, 'note'>): boolean {
  return /once per long rest/i.test(shout.note ?? '');
}

/** The first dice in an effect's text ("4d6 fire damage in a 30 ft cone" -> "4d6"), or null. */
export function shoutDice(text: string): string | null {
  return /\b(\d+d\d+)\b/.exec(text)?.[1] ?? null;
}

export function shoutText(shout: Shout, words: 1 | 2 | 3): string {
  return words === 1
    ? shout.effects.oneWord
    : words === 2
      ? shout.effects.twoWords
      : shout.effects.threeWords;
}

/** Throw Voice, three words: "your Voice recovers at the start of your next turn". */
function recoversNextTurn(text: string): boolean {
  return /voice recovers at the start of your next turn/i.test(text);
}

/** The Voice after a shout of `words` (`eachTurn`: Dragon Aspect is on). */
export function voiceAfterShout(shout: Shout, words: ShoutWords, eachTurn: boolean): VoiceState {
  return eachTurn || recoversNextTurn(shoutText(shout, words)) ? 4 : words;
}

/**
 * Kynareth's Breath: one step faster. Three words become the normal recovery (1d4 rounds,
 * which the player ends); 1d4 rounds or a one-word wait become ready at the start of your next
 * turn. Null when there is nothing to speed up: ready now, or at the start of your next turn.
 */
export function voiceStepped(state: VoiceState): VoiceState | null {
  return state === 0 || state === 4 ? null : state === 3 ? 2 : 4;
}
