/**
 * Join codes: 6 characters a DM reads out or sends, without look-alikes (no 0/O, 1/I/L).
 * Pure: the random function is passed in (DICE_RANDOM in the app, a fixed one in tests).
 */

/** The letters and digits a code is made of. */
export const JOIN_CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const JOIN_CODE_LENGTH = 6;

/** A new random code. */
export function newJoinCode(random: () => number): string {
  let code = '';
  for (let i = 0; i < JOIN_CODE_LENGTH; i++) {
    code += JOIN_CODE_ALPHABET[Math.floor(random() * JOIN_CODE_ALPHABET.length)];
  }
  return code;
}

/** What the player typed, as a code: upper case, without spaces and dashes. */
export function normalizeJoinCode(text: string): string {
  return text.toUpperCase().replace(/[\s-]/g, '');
}

/** Why a (normalized) code can't be right, or null. */
export function joinCodeProblem(code: string): string | null {
  if (!code) return 'Enter the join code your DM gave you.';
  if (code.length !== JOIN_CODE_LENGTH) {
    return `A join code has ${JOIN_CODE_LENGTH} characters.`;
  }
  if ([...code].some((c) => !JOIN_CODE_ALPHABET.includes(c))) {
    return 'A join code has only letters and digits 2-9 (no 0, O, 1, I or L).';
  }
  return null;
}

/** "ABC DEF": easier to read out. */
export function spacedJoinCode(code: string): string {
  return `${code.slice(0, 3)} ${code.slice(3)}`;
}

/** The invite link for a code. */
export function inviteLink(origin: string, code: string): string {
  return `${origin}/join/${code}`;
}

/**
 * A code no campaign uses yet (`taken` asks Firestore). After `tries` taken codes in a row
 * (practically never: there are about 887 million) it gives up.
 */
export async function freeJoinCode(
  taken: (code: string) => Promise<boolean>,
  random: () => number,
  tries = 10,
): Promise<string> {
  for (let i = 0; i < tries; i++) {
    const code = newJoinCode(random);
    if (!(await taken(code))) return code;
  }
  throw new Error('No free join code found');
}
