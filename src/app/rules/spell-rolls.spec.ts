import racesJson from '../../../public/data/races.json';
import spellsJson from '../../../public/data/spells.json';
import { AttributeId, RacesData, SpellsData } from '../models';
import { RollContext } from './checks';
import { formatDamage } from './dice-expression';
import { raceModifiers } from './race-modifiers';
import { sumParts } from './roll-parts';
import {
  castProblem,
  schoolAttribute,
  spellDamage,
  spellHealing,
  spellHitParts,
  spellSaveDCParts,
} from './spell-rolls';

const data = spellsJson as SpellsData;
const spell = (id: string) => data.spells.find((s) => s.id === id)!;
const darkElf = (racesJson as RacesData).races.find((r) => r.id === 'dark-elf')!;

const mods = (values: Partial<Record<AttributeId, number>>) =>
  ({
    strength: 0,
    intelligence: 0,
    willpower: 0,
    agility: 0,
    speed: 0,
    endurance: 0,
    personality: 0,
    luck: 0,
    ...values,
  }) as Record<AttributeId, number>;

describe('schoolAttribute', () => {
  it('reads the school attribute: Destruction Willpower, Illusion Personality', () => {
    expect(schoolAttribute(spell('firebite'), data.schools)).toBe('willpower');
    expect(schoolAttribute(spell('sanctuary'), data.schools)).toBe('personality');
    expect(schoolAttribute(spell('detect-creature'), data.schools)).toBe('intelligence');
  });
});

describe('spellHitParts', () => {
  const ctx: RollContext = {
    mods: mods({ willpower: 3 }),
    proficiencyBonus: 2,
    fatigueMod: -1,
    encumbrance: 'Light',
    modifiers: raceModifiers(darkElf, 'male'),
  };

  it('is d20 + school attribute + Prof + racial school bonus + Fatigue', () => {
    // Dark Elf: Destruction +2.
    expect(spellHitParts(spell('firebite'), 'willpower', ctx, true)).toEqual([
      { label: 'Wil', value: 3 },
      { label: 'Prof', value: 2 },
      { label: 'Racial', value: 2 },
      { label: 'Fatigue', value: -1 },
    ]);
  });

  it('leaves out proficiency outside the class schools', () => {
    const parts = spellHitParts(spell('firebite'), 'willpower', ctx, false);
    expect(parts.map((p) => p.label)).not.toContain('Prof');
  });
});

describe('spellSaveDCParts', () => {
  it('is 8 + Prof + school attribute mod, racial bonus left out', () => {
    const parts = spellSaveDCParts('willpower', 3, 2, true);
    expect(parts).toEqual([
      { label: 'Base', value: 8 },
      { label: 'Prof', value: 2 },
      { label: 'Wil', value: 3 },
    ]);
    expect(sumParts(parts)).toBe(13);
    expect(sumParts(spellSaveDCParts('willpower', 3, 2, false))).toBe(11);
  });
});

describe('spellDamage', () => {
  it('rolls the dice from spells.json', () => {
    expect(formatDamage(spellDamage(spell('firebite').damage[0]))).toBe('1d12');
    expect(formatDamage(spellDamage(spell('fire-storm').damage[0]))).toBe('4d8');
  });

  it('keeps the minimum of attribute damage', () => {
    expect(spellDamage(spell('stumble').damage[0])).toMatchObject({ minimum: 1 });
  });
});

describe('castProblem', () => {
  it('lets a spell be cast with enough magicka', () => {
    expect(castProblem(6, 6, 'Steady')).toBeNull();
  });

  it('refuses with too little magicka, saying how much is needed', () => {
    expect(castProblem(5, 6, 'Fresh')).toBe('Not enough magicka (needs 6, you have 5)');
  });

  it('refuses while collapsed', () => {
    expect(castProblem(50, 6, 'Collapsed')).toBe("Collapsed: you can't cast");
  });
});

describe('school expertise and School Focus', () => {
  const ctx: RollContext = {
    mods: mods({ willpower: 3 }),
    proficiencyBonus: 3,
    fatigueMod: null,
    encumbrance: 'Light',
    modifiers: [],
  };

  it('expertise doubles Prof on the hit roll and the Save DC; Focus adds its bonus', () => {
    const hit = spellHitParts(spell('firebite'), 'willpower', ctx, true, {
      expertise: true,
      focus: 1,
    });
    expect(hit).toEqual([
      { label: 'Wil', value: 3 },
      { label: 'Expertise', value: 6 },
      { label: 'School Focus', value: 1 },
    ]);
    const dc = spellSaveDCParts('willpower', 3, 3, true, { expertise: true, focus: 2 });
    expect(sumParts(dc)).toBe(8 + 6 + 3 + 2);
  });

  it('expertise needs proficiency in the school', () => {
    const hit = spellHitParts(spell('firebite'), 'willpower', ctx, false, { expertise: true });
    expect(hit.map((p) => p.label)).toEqual(['Wil']);
  });
});

describe('spellHealing', () => {
  it('covers every spell whose text restores Health or gives temporary Health', () => {
    const byText = data.spells.filter((s) =>
      /restores health|heals? (the target|for)|is healed by|fortify your health/.test(s.description),
    );
    expect(byText).toHaveLength(8);
    expect(data.spells.filter((s) => spellHealing(s)).map((s) => s.id)).toEqual(
      byText.map((s) => s.id),
    );
    const text = (id: string) => formatDamage(spellHealing(spell(id))!.formula);
    expect(text('balynas-soothing-balm')).toBe('1d12');
    expect(text('vitality')).toBe('1d6');
    expect(spellHealing(spell('vitality'))!.temporary).toBe(true);
    expect(spellHealing(spell('heal-companion'))!.self).toBe(false);
  });
});
