import { emptyChoices } from './creation-data';
import { summarize } from './summary';
import { completeChoices, testData } from './testing';

describe('summarize', () => {
  it('shows only dashes (null) before anything is chosen, but always proficiency +2', () => {
    const s = summarize(emptyChoices(), testData);
    expect(s.health).toBeNull();
    expect(s.magicka).toBeNull();
    expect(s.fatigue).toBeNull();
    expect(s.unarmoredAc).toBeNull();
    expect(s.movement).toBeNull();
    expect(s.proficiencyBonus).toBe(2);
    expect(s.attributes.every((a) => a.final === null)).toBe(true);
  });

  it('High Elf male Mage with The Mage, all scores 12', () => {
    const s = summarize(completeChoices(), testData);
    const row = (id: string) => s.attributes.find((a) => a.id === id)!;

    expect(row('intelligence')).toMatchObject({
      base: 12,
      race: 1,
      birthsign: 0,
      favored: 1,
      final: 14,
      mod: 2,
    });
    expect(row('strength')).toMatchObject({ race: -1, final: 11, mod: 0 });
    expect(row('speed')).toMatchObject({ race: -1, final: 11, mod: 0 });

    expect(s.health).toBe(8 + 1 + 0); // d8 max + End mod (12 → +1) + Str mod (11 → 0)
    // Base 14 + 2 = 16; High Elf +150% and The Mage +50% → ×3.
    expect(s.magicka).toBe(48);
    // 8 + Str 0 (11) + End 1 (12) + Agi 1 (12) + Wil 1 (12 + 1 favored = 13).
    expect(s.fatigue).toBe(11);
    expect(s.unarmoredAc).toBe(10 + 0);
    expect(s.movement).toBe(30);
  });

  it('works out each number as soon as its own inputs exist', () => {
    const s = summarize(
      { ...emptyChoices(), baseAttributes: { speed: { method: 'manual', value: 14 } } },
      testData,
    );
    expect(s.movement).toBe(50);
    expect(s.unarmoredAc).toBe(12);
    expect(s.health).toBeNull();
  });

  it('ignores typed scores outside 3-18', () => {
    const s = summarize(
      { ...emptyChoices(), baseAttributes: { speed: { method: 'manual', value: 25 } } },
      testData,
    );
    expect(s.attributes.find((a) => a.id === 'speed')!.base).toBeNull();
    expect(s.movement).toBeNull();
  });

  it('includes Monk Unarmored Defense in unarmored AC', () => {
    const s = summarize(completeChoices({ classId: 'monk' }), testData);
    // The Monk favors Agility and Speed. Speed 12 - 1 race + 1 = 12 (+1), Agility 13 (+1).
    expect(s.unarmoredAc).toBe(10 + 1 + 1);
  });

  it('includes the Skirmisher style for an Archer', () => {
    const archer = completeChoices({ classId: 'archer', fightingStyle: 'Skirmisher' });
    const marksman = completeChoices({ classId: 'archer', fightingStyle: 'Marksman' });
    expect(summarize(archer, testData).unarmoredAc).toBe(
      summarize(marksman, testData).unarmoredAc! + 1,
    );
  });

  it('applies birthsign attribute bonuses (The Steed +2 Speed)', () => {
    const s = summarize(completeChoices({ birthsignId: 'the-steed' }), testData);
    expect(s.attributes.find((a) => a.id === 'speed')).toMatchObject({ birthsign: 2, final: 13 });
    expect(s.movement).toBe(40);
  });
});
