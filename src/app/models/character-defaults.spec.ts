import { normalizeCharacter } from './character-defaults';

describe('normalizeCharacter', () => {
  it('turns an older knownSpellIds list into starting known spells and adds the play state', () => {
    const old = { status: 'active', name: 'Fargoth', knownSpellIds: ['firebite', 'sanctuary'] };
    expect(normalizeCharacter(old)).toEqual({
      status: 'active',
      name: 'Fargoth',
      knownSpells: [
        { spellId: 'firebite', source: 'starting' },
        { spellId: 'sanctuary', source: 'starting' },
      ],
      attributeDamage: {},
      effects: [],
      conditions: [],
      addedDefenses: [],
      powerUses: {},
      notes: '',
      learnedIngredientEffects: {},
      weaponPoisons: {},
      activeFeatures: {},
      tempHealth: 0,
      deathSaves: { successes: 0, failures: 0, massive: false },
      levelHistory: {},
      rememberedLevels: {},
    });
  });

  it('drops the level fields from before levelling and adds an empty level history', () => {
    const old = {
      status: 'active',
      level: 1,
      subclassId: null,
      bardTales: [],
      attributeScoreImprovements: [],
      healthRolls: [],
      knownSpells: [],
    };
    const result = normalizeCharacter(old);
    expect(Object.keys(result)).not.toContain('subclassId');
    expect(Object.keys(result)).not.toContain('bardTales');
    expect(Object.keys(result)).not.toContain('attributeScoreImprovements');
    expect(Object.keys(result)).not.toContain('healthRolls');
    expect(result).toMatchObject({ level: 1, levelHistory: {}, rememberedLevels: {} });
  });

  it('keeps a current document as it is', () => {
    const current = {
      status: 'active',
      knownSpells: [{ spellId: 'fireball', source: 'bought', pricePaid: 70 }],
      attributeDamage: { strength: 2 },
      effects: [{ id: 'e1', source: 'Potion', target: 'health', amount: 5 }],
      conditions: [{ id: 'prone', source: 'Trip', duration: null }],
      addedDefenses: [
        {
          id: 'd1',
          defense: 'weakness',
          type: 'fire',
          source: null,
          duration: '10 rounds',
          resistEffect: false,
        },
      ],
      powerUses: { 'race:Adrenaline Rush': 1 },
      notes: 'Owes Caius 20 gold',
      learnedIngredientEffects: { 'alit-hide': [0, 3] },
      weaponPoisons: {},
      activeFeatures: { 'race:Woad': '' },
      tempHealth: 4,
      deathSaves: { successes: 1, failures: 2, massive: true },
      levelHistory: {},
      rememberedLevels: {},
    };
    expect(normalizeCharacter(current)).toEqual(current);
  });

  it('turns conditions saved as plain ids into entries with a source and duration', () => {
    const old = { status: 'active', knownSpells: [], conditions: ['prone', 'silenced'] };
    expect(normalizeCharacter(old)).toMatchObject({
      conditions: [
        { id: 'prone', source: null, duration: null },
        { id: 'silenced', source: null, duration: null },
      ],
    });
  });

  it('leaves drafts alone', () => {
    const draft = { status: 'draft', name: '' };
    expect(normalizeCharacter(draft)).toBe(draft);
  });
});
