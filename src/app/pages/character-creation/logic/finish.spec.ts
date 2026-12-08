import { assignPooled } from './attribute-pool';
import { buildCharacter } from './finish';
import { completeChoices, testData, testPool } from './testing';

describe('buildCharacter', () => {
  it('makes an active level 1 character with no gear, 0 gold and full resources', () => {
    const character = buildCharacter(completeChoices(), 'alice-uid', testData);
    expect(character).toMatchObject({
      status: 'active',
      ownerId: 'alice-uid',
      campaignId: null,
      name: 'Fargoth the Bold',
      level: 1,
      gold: 0,
      resources: null,
      subclassId: null,
      healthRolls: [],
      attributeScoreImprovements: [],
      attributeDamage: {},
      effects: [],
      powerUses: {},
      notes: '',
    });
  });

  it('gives the free starting spells for the class schools', () => {
    const mage = buildCharacter(completeChoices(), 'u', testData);
    expect(mage.knownSpells).toHaveLength(9);
    expect(mage.knownSpells.every((s) => s.source === 'starting')).toBe(true);
    const bard = completeChoices({
      classId: 'bard',
      chosenSkillProficiencies: ['lore', 'insight'],
    });
    expect(buildCharacter(bard, 'u', testData).knownSpells).toEqual([
      { spellId: 'sanctuary', source: 'starting' },
      { spellId: 'chameleon', source: 'starting' },
    ]);
  });

  it('keeps how each attribute was rolled, without pool indexes', () => {
    const pool = testPool();
    const choices = completeChoices({
      attributePool: pool,
      baseAttributes: {
        ...completeChoices().baseAttributes,
        ...assignPooled({}, pool, 'strength', 0),
      },
    });
    const character = buildCharacter(choices, 'u', testData);
    expect(character.baseAttributes.strength).toEqual({ method: 'rolled', value: 15 });
    expect(character.baseAttributes.luck).toEqual({ method: 'manual', value: 12 });
  });

  it('stores choices only: no draft fields and no worked-out numbers', () => {
    const character = buildCharacter(
      completeChoices({ attributePool: testPool(), warwyrdDice: null }),
      'u',
      testData,
    );
    for (const key of ['currentStep', 'furthestStep', 'attributePool', 'warwyrdDice']) {
      expect(character).not.toHaveProperty(key);
    }
    for (const key of ['maxHealth', 'maxMagicka', 'health', 'magicka', 'ac']) {
      expect(character).not.toHaveProperty(key);
    }
  });

  it('trims the name', () => {
    expect(buildCharacter(completeChoices({ name: '  Vivec  ' }), 'u', testData).name).toBe(
      'Vivec',
    );
  });

  it('drops a Fighting Style or Expertise the class does not have', () => {
    const character = buildCharacter(
      completeChoices({ fightingStyle: 'Duelist', expertiseSkillIds: ['lore'] }),
      'u',
      testData,
    );
    expect(character.fightingStyle).toBeNull();
    expect(character.expertiseSkillIds).toEqual([]);
  });

  it('refuses incomplete choices', () => {
    expect(() => buildCharacter(completeChoices({ name: '' }), 'u', testData)).toThrow();
  });
});
