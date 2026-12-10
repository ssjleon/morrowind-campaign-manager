/**
 * The Proficiencies block's groups, from the sheet's proficiency sources (so it can never
 * disagree with the rest of the sheet). Pure.
 */
import { WeaponProficiency } from '../../../models';
import { Sourced, skillId } from '../../../rules/proficiencies';
import { SheetView } from './derive';

export interface ProficiencyEntry {
  label: string;
  /** "E" for expertise. */
  mark: string | null;
  /** "Warrior (class), Orc (race)". */
  sources: string;
}

export interface ProficiencyGroup {
  id: 'armor' | 'weapons' | 'magic' | 'saves' | 'skills';
  title: string;
  entries: ProficiencyEntry[];
  /** A line under the entries ("Other schools: Novice only..."). */
  note: string | null;
  /** Shown when there are no entries. */
  empty: string;
}

const ONLY: Record<NonNullable<WeaponProficiency['only']>, string> = {
  oneHanded: 'one-handed only',
  thrown: 'thrown only',
};

const entry = (
  label: string,
  e: Sourced<unknown>,
  mark: string | null = null,
): ProficiencyEntry => ({
  label,
  mark,
  sources: e.sources.join(', '),
});

export function proficiencyGroups(view: SheetView): ProficiencyGroup[] {
  const p = view.proficiencySources;
  const expertise = new Set(p.expertise.map((e) => e.value));
  const skillName = new Map(view.skills.map((s) => [s.skill.id, s.skill.name]));

  const armor = [
    ...p.armor.map((a) => entry(`${a.value} armor`, a)),
    ...(p.block ? [entry('Shields (Block)', p.block, expertise.has('block') ? 'E' : null)] : []),
    ...(p.unarmored ? [entry('Unarmored', p.unarmored)] : []),
  ];
  const weapons = p.weapons.map((w) =>
    entry(
      w.value.only ? `${w.value.skill} (${ONLY[w.value.only]})` : w.value.skill,
      w,
      expertise.has(skillId(w.value.skill)) ? 'E' : null,
    ),
  );
  const magic = view.magicAccess.map((m) => ({
    label: `${m.school}: ${m.track} track, ${m.maxLevel ? `up to ${m.maxLevel}` : 'no spell level yet'}`,
    mark: expertise.has(skillId(m.school)) ? 'E' : null,
    sources: m.source,
  }));
  const saves = p.saves.map((s) =>
    entry(view.attributes.find((a) => a.id === s.value)?.name ?? s.value, s),
  );
  // Weapon, armor and school skills are listed in their own groups above.
  const shown = new Set([
    ...p.weapons.map((w) => skillId(w.value.skill)),
    ...p.armor.map((a) => `${skillId(a.value)}-armor`),
    ...p.schools.map((s) => skillId(s.value)),
    'block',
    'unarmored',
  ]);
  const skills = p.skills
    .filter((s) => !shown.has(s.value))
    .map((s) => entry(skillName.get(s.value) ?? s.value, s, expertise.has(s.value) ? 'E' : null));
  // Expertise in a skill that isn't otherwise proficient still shows.
  for (const e of p.expertise) {
    if (!shown.has(e.value) && !p.skills.some((s) => s.value === e.value)) {
      skills.push(entry(skillName.get(e.value) ?? e.value, e, 'E'));
    }
  }

  return [
    { id: 'armor', title: 'Armor', entries: armor, note: null, empty: 'No armor proficiency' },
    {
      id: 'weapons',
      title: 'Weapons',
      entries: weapons,
      note: null,
      empty: 'No weapon proficiency',
    },
    {
      id: 'magic',
      title: 'Magic',
      entries: magic,
      note: magic.length ? 'Other schools: Novice only, no proficiency bonus' : null,
      empty: 'Every school: Novice only, no proficiency bonus',
    },
    { id: 'saves', title: 'Saving throws', entries: saves, note: null, empty: 'None' },
    { id: 'skills', title: 'Skills', entries: skills, note: null, empty: 'None' },
  ];
}
