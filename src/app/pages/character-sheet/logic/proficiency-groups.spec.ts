import { deriveSheet } from './derive';
import { proficiencyGroups } from './proficiency-groups';
import { sheetData, stateOf, testCharacter, testWarrior } from './testing';

const view = (c: ReturnType<typeof testCharacter>) => deriveSheet(c, stateOf(c), [], sheetData);

describe('proficiencyGroups', () => {
  it('lists a Mage: no armor but Unarmored, its schools with the Full track, Int/Wil saves', () => {
    const groups = proficiencyGroups(view(testCharacter()));
    const by = (id: string) => groups.find((g) => g.id === id)!;
    expect(by('armor').entries.map((e) => e.label)).toEqual(['Unarmored']);
    const magic = by('magic');
    expect(magic.entries.find((e) => e.label.startsWith('Destruction'))?.label).toBe(
      'Destruction: Full track, up to Novice',
    );
    expect(magic.note).toBe('Other schools: Novice only, no proficiency bonus');
    expect(by('saves').entries.every((e) => e.sources === 'Mage (class)')).toBe(true);
  });

  it('lists a Warrior: every armor type and Shields with their source, no schools', () => {
    const groups = proficiencyGroups(view(testWarrior()));
    const armor = groups.find((g) => g.id === 'armor')!;
    expect(armor.entries.map((e) => e.label)).toEqual([
      'Light armor',
      'Medium armor',
      'Heavy armor',
      'Shields (Block)',
    ]);
    expect(armor.entries[0].sources).toBe('Warrior (class)');
    const magic = groups.find((g) => g.id === 'magic')!;
    expect(magic.entries).toEqual([]);
    expect(magic.empty).toBe('Every school: Novice only, no proficiency bonus');
    const skills = groups.find((g) => g.id === 'skills')!;
    expect(skills.entries.map((e) => e.label)).toContain('Lore');
    // Weapon skills are under Weapons, not repeated under Skills.
    expect(skills.entries.map((e) => e.label)).not.toContain('Long Blade');
  });
});
