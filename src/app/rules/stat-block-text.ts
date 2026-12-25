/**
 * Changing the numbers printed in a stat block's texts, pure: "+5 to hit", "8 (1d8 + 4) physical
 * damage", "DC 14". Summons and companions (campaigns/creatures.ts) and NPC races
 * (campaigns/npc-race.ts) both change the text itself, so what is shown and what is rolled
 * (stat-block-rolls.ts reads the text) always agree.
 */
import { parseDice } from './dice-expression';
import { formatBonus } from './roll-parts';

const DICE = String.raw`\d+d\d+(?:\s*[+\-\u2212]\s*\d+)?`;
const ATTACK =
  /\b((?:(?:melee|ranged)(?: or ranged)? )?(?:spell |weapon )?attack:? )([+\-\u2212]\d+)/gi;
/** "6 (1d8 + 2) physical damage", or the two-handed "9 (1d10 + 4) with two hands". */
const FIRST_DAMAGE = new RegExp(String.raw`(?:(\d+) \()?(${DICE})(\))?(?= (?:\w+ )?damage)`, 'i');
const TWO_HANDS = new RegExp(String.raw`(\d+) \((${DICE})\)(?= with two hands)`, 'i');

/** "−1" or "-1" or "+3" as a number. */
export const printedNumber = (text: string) => Number(text.replace('\u2212', '-'));

/** Whether the text is an attack with a hit bonus. */
export function isAttackText(text: string): boolean {
  return new RegExp(ATTACK.source, 'i').test(text);
}

/** Every hit bonus in the text changed. */
export function changeHit(text: string, change: (bonus: number) => number): string {
  return text.replace(
    ATTACK,
    (_m, label: string, bonus: string) => label + formatBonus(change(printedNumber(bonus))),
  );
}

/** "1d8 + 2" and 3 -> "1d8 + 5". */
export function addToDice(dice: string, bonus: number): string {
  const d = parseDice(dice.replace('\u2212', '-').replace(/\s+/g, ''));
  const modifier = d.modifier + bonus;
  const tail = modifier ? ` ${modifier < 0 ? '-' : '+'} ${Math.abs(modifier)}` : '';
  return `${d.count}d${d.sides}${tail}`;
}

/** The first damage roll of an attack or ability with the bonus added, its average too. */
export function addDamage(text: string, bonus: number): string {
  if (!bonus) return text;
  return text
    .replace(FIRST_DAMAGE, (_m, average: string | undefined, dice: string, close = '') =>
      average === undefined
        ? addToDice(dice, bonus) + close
        : `${Math.max(0, Number(average) + bonus)} (${addToDice(dice, bonus)}${close}`,
    )
    .replace(
      TWO_HANDS,
      (_m, average: string, dice: string) =>
        `${Number(average) + bonus} (${addToDice(dice, bonus)})`,
    );
}

/** Every "DC 14" with the bonus added. */
export function addToDC(text: string, bonus: number): string {
  return text.replace(/\bDC (\d+)/g, (_m, dc: string) => `DC ${Number(dc) + bonus}`);
}
