import spellsJson from '../../../../public/data/spells.json';
import { Spell } from '../../models';
import { factText, schoolClass, spellFacts } from './spell-facts';

const spells = (spellsJson as unknown as { spells: Spell[] }).spells;
const byName = (name: string) => spells.find((s) => s.name === name)!;

describe('spellFacts', () => {
  const attack = spells.find((s) => s.attack === 'ranged' && !s.save)!;
  const saved = spells.find((s) => s.save && !s.attack)!;

  it('lists level and cast time first, then the damage it is given', () => {
    const facts = spellFacts(attack, ['1d12 fire']);
    expect(facts.slice(0, 2)).toEqual([attack.level, attack.castTime]);
    expect(facts.at(-1)).toBe('1d12 fire');
  });

  it('names the attack and the save in the Spellbook', () => {
    expect(spellFacts(attack, [])).toContain('Ranged spell attack');
    const save = saved.save!;
    expect(spellFacts(saved, [])).toContain(`${save[0].toUpperCase()}${save.slice(1)} save`);
  });

  it("uses the caster's hit bonus and save DC on the sheet", () => {
    expect(spellFacts(attack, [], { hitBonus: 5 })).toContain('Hit +5');
    expect(spellFacts(attack, [], { hitBonus: -1 })).toContain('Hit -1');
    expect(
      spellFacts(saved, [], { saveDC: 13 }).some((f) => factText(f).endsWith('save DC 13')),
    ).toBe(true);
  });

  it('adds the duration in rounds', () => {
    const lasting = spells.find((s) => s.durationTurns && s.durationTurns > 1)!;
    expect(spellFacts(lasting, [])).toContain(`${lasting.durationTurns} rounds`);
  });

  it('makes a class per school', () => {
    expect(schoolClass(byName('Fleabite').school)).toBe('school-destruction');
  });
});
