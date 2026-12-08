import { AttributeId, CreationChoices, Modifier } from '../../../models';
import { armorClass } from '../../../rules/armor-class';
import { attributeModifier } from '../../../rules/attribute-modifier';
import { maxFatigue } from '../../../rules/fatigue';
import { attributeBonus, FAVORED_BONUS, finalAttribute } from '../../../rules/final-attributes';
import { startingHealth } from '../../../rules/health';
import { baseMagicka, maxMagicka } from '../../../rules/magicka';
import { movement } from '../../../rules/movement';
import { proficiencyBonus } from '../../../rules/proficiency';
import { raceModifiers } from '../../../rules/race-modifiers';
import { isValidRoll } from '../../../rules/rolls';
import { CreationData, findBirthsign, findClass, findRace } from './creation-data';

/** One attribute row: where the final score comes from. */
export interface AttributeRow {
  id: AttributeId;
  name: string;
  abbr: string;
  /** The rolled or typed score; null while unassigned or not a valid 3-18 score. */
  base: number | null;
  race: number;
  birthsign: number;
  favored: number;
  final: number | null;
  mod: number | null;
}

/** Everything the live summary shows; null where a needed choice is still missing. */
export interface CreationSummary {
  attributes: AttributeRow[];
  health: number | null;
  magicka: number | null;
  fatigue: number | null;
  /** Without armor or shield, including class unarmored defense and Fighting Style. */
  unarmoredAc: number | null;
  movement: number | null;
  proficiencyBonus: number;
}

/** Race (for the chosen sex) and birthsign modifiers together. */
export function creationModifiers(choices: CreationChoices, data: CreationData): Modifier[] {
  const race = findRace(data, choices.raceId);
  const sign = findBirthsign(data, choices.birthsignId);
  return [
    ...(race && choices.sex ? raceModifiers(race, choices.sex) : []),
    ...(sign?.modifiers ?? []),
  ];
}

/** Works out the summary with the rules functions from the choices made so far. */
export function summarize(choices: CreationChoices, data: CreationData): CreationSummary {
  const race = findRace(data, choices.raceId);
  const sign = findBirthsign(data, choices.birthsignId);
  const cls = findClass(data, choices.classId);
  const raceMods = race && choices.sex ? raceModifiers(race, choices.sex) : [];
  const signMods = sign?.modifiers ?? [];
  const modifiers = [...raceMods, ...signMods];
  const favored = cls?.favoredAttributes ?? [];

  const attributes = data.skills.attributes.map((info): AttributeRow => {
    const score = choices.baseAttributes[info.id];
    const base = score && isValidRoll('attribute', score.value) ? score.value : null;
    const final = base === null ? null : finalAttribute(base, info.id, modifiers, favored);
    return {
      id: info.id,
      name: info.name,
      abbr: info.abbr,
      base,
      race: attributeBonus(raceMods, info.id),
      birthsign: attributeBonus(signMods, info.id),
      favored: favored.includes(info.id) ? FAVORED_BONUS : 0,
      final,
      mod: final === null ? null : attributeModifier(final),
    };
  });

  const mod = (id: AttributeId) => attributes.find((a) => a.id === id)!.mod;
  const finalScore = (id: AttributeId) => attributes.find((a) => a.id === id)!.final;
  const all = <T>(values: (T | null)[]): values is T[] => values.every((v) => v !== null);

  const healthMods = [mod('endurance'), mod('strength')];
  const fatigueMods = [mod('strength'), mod('endurance'), mod('agility'), mod('willpower')];
  const intelligence = finalScore('intelligence');

  // Unarmored AC needs every mod it might read: Speed, plus the class defense attribute.
  let unarmoredAc: number | null = null;
  const defense = cls?.unarmoredDefense;
  const acNeeds = [mod('speed'), ...(defense ? [mod(defense.attribute)] : [])];
  if (all(acNeeds)) {
    const style =
      cls?.levelOneChoice?.kind === 'fightingStyle'
        ? cls.levelOneChoice.options.find((s) => s.name === choices.fightingStyle)
        : undefined;
    unarmoredAc = armorClass({
      pieces: [],
      attributeMods: Object.fromEntries(attributes.map((a) => [a.id, a.mod ?? 0])) as Record<
        AttributeId,
        number
      >,
      modifiers,
      unarmoredDefense: defense,
      fightingStyle: style,
    });
  }

  const speedMod = mod('speed');
  return {
    attributes,
    health:
      cls && all(healthMods) ? startingHealth(cls.hitDie, healthMods[0], healthMods[1]) : null,
    magicka: intelligence === null ? null : maxMagicka(baseMagicka(intelligence), modifiers),
    fatigue: all(fatigueMods)
      ? maxFatigue(fatigueMods[0], fatigueMods[1], fatigueMods[2], fatigueMods[3])
      : null,
    unarmoredAc,
    movement: speedMod === null ? null : movement(speedMod),
    proficiencyBonus: proficiencyBonus(1),
  };
}
