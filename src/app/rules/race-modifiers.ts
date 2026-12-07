import { Modifier, Race, Sex } from '../models';

/**
 * Converts a race's bonuses into the same Modifier list birthsigns use, so the rest of
 * the rules engine reads one shape. Includes the attribute bonuses for the given sex,
 * every skill bonus, the magicka percentage (left out when it is 0), and the race's
 * immunities, resistances and weaknesses, in that order.
 */
export function raceModifiers(race: Race, sex: Sex): Modifier[] {
  const modifiers: Modifier[] = [];

  for (const bonus of race.attributeBonuses[sex]) {
    modifiers.push({ type: 'attribute', attribute: bonus.attribute, value: bonus.value });
  }
  for (const bonus of race.skillBonuses) {
    modifiers.push({ type: 'skill', skill: bonus.skill, value: bonus.value });
  }
  if (race.magickaPercent !== 0) {
    modifiers.push({ type: 'magickaPercent', value: race.magickaPercent });
  }
  for (const to of race.immunities) {
    modifiers.push({ type: 'immunity', to });
  }
  for (const to of race.resistances) {
    modifiers.push({ type: 'resistance', to });
  }
  for (const to of race.weaknesses) {
    modifiers.push({ type: 'weakness', to });
  }

  return modifiers;
}
