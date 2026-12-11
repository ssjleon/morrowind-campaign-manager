import itemsJson from '../../../public/data/items.json';
import { ItemsData } from '../models';
import {
  addToAmount,
  apparatusOf,
  bestApparatus,
  brewPotion,
  brewQuality,
  eatenEffect,
  effectSource,
  effectStrength,
  effectSuggestions,
  hasKnownEffect,
  isHarmful,
  knownEffectNames,
  knownEffects,
  learnAfterBrew,
  learnByEating,
  potionEffectText,
  potionTable,
  QUALITY_ROUNDS,
  sharedEffects,
  suggestedPotionName,
  trainingKnownCount,
  visibleSharedEffects,
} from './alchemy';

const items = itemsJson as unknown as ItemsData;
const table = potionTable(items);
const ingredient = (id: string) => {
  const found = items.items.find((i) => i.id === id);
  if (found?.category !== 'ingredient') throw new Error(id);
  return { id, effects: found.effects };
};
const grade = (name: string, g: string) => apparatusOf(name, g)!;

describe('knowing an ingredient', () => {
  it('shows the first effect to anyone, more with Alchemy proficiency by level', () => {
    expect(trainingKnownCount(false, 20)).toBe(1);
    expect(trainingKnownCount(true, 1)).toBe(2);
    expect(trainingKnownCount(true, 8)).toBe(2);
    expect(trainingKnownCount(true, 9)).toBe(3);
    expect(trainingKnownCount(true, 12)).toBe(3);
    expect(trainingKnownCount(true, 13)).toBe(4);
  });

  it('hides the effects beyond the training as null ("???")', () => {
    const alit = ingredient('alit-hide');
    expect(knownEffects(alit.id, alit.effects, 1, {}).map((k) => k.name)).toEqual([
      'Drain Intelligence',
      null,
      null,
      null,
    ]);
  });

  it('adds learned effects beyond the training', () => {
    const alit = ingredient('alit-hide');
    const known = knownEffects(alit.id, alit.effects, 1, { 'alit-hide': [3] });
    expect(known.map((k) => k.name)).toEqual(['Drain Intelligence', null, null, 'Detect Animal']);
  });

  it('eating teaches the first effect, once', () => {
    const once = learnByEating({}, 'bittergreen-petals');
    expect(once).toEqual({ 'bittergreen-petals': [0] });
    expect(learnByEating(once, 'bittergreen-petals')).toBe(once);
  });

  it('eating gives the first effect at Bargain strength', () => {
    const petals = ingredient('bittergreen-petals');
    expect(eatenEffect(petals.effects[0], table)).toEqual({
      effect: 'Restore Intelligence',
      quality: 'Bargain',
      strength: '1',
      durationRounds: null,
      harmful: false,
    });
  });
});

describe('searching ingredients by effect', () => {
  const alit = ingredient('alit-hide');
  // Drain Intelligence known by training, Detect Animal learned; the middle two hidden.
  const known = knownEffects(alit.id, alit.effects, 1, { 'alit-hide': [3] });
  const hidden = alit.effects[1];

  it('finds a known effect, whole or in part, accents and case ignored', () => {
    expect(hasKnownEffect(known, 'Drain Intelligence')).toBe(true);
    expect(hasKnownEffect(known, 'drain')).toBe(true);
    expect(hasKnownEffect(known, '  intelligence  DRAIN ')).toBe(true);
    expect(hasKnownEffect(known, 'détect')).toBe(true);
  });

  it('finds a learned effect beyond the training', () => {
    expect(hasKnownEffect(known, 'Detect Animal')).toBe(true);
    expect(hasKnownEffect(knownEffects(alit.id, alit.effects, 1, {}), 'Detect Animal')).toBe(false);
  });

  it('never finds an effect hidden as ???', () => {
    expect(known[1].name).toBeNull();
    expect(hasKnownEffect(known, hidden)).toBe(false);
    expect(hasKnownEffect(knownEffects(alit.id, alit.effects, 4, {}), hidden)).toBe(true);
  });

  it('matches everything when the search is empty', () => {
    expect(hasKnownEffect(known, '')).toBe(true);
    expect(hasKnownEffect(known, '   ')).toBe(true);
  });

  it('suggests only known effects, once each, sorted', () => {
    expect(knownEffectNames(known)).toEqual(['Drain Intelligence', 'Detect Animal']);
    const suggestions = effectSuggestions([known, known]);
    expect(suggestions).toEqual(['Detect Animal', 'Drain Intelligence']);
    expect(suggestions).not.toContain(hidden);
  });
});

describe('the potion tables', () => {
  it('maps every ingredient effect in items.json to a table row', () => {
    const effects = new Set(
      items.items.flatMap((i) => (i.category === 'ingredient' ? i.effects : [])),
    );
    const missing = [...effects].filter((e) => effectSource(e, table) === null);
    expect(missing).toEqual([]);
    for (const e of effects) {
      expect(effectStrength(e, 'Standard', table), e).not.toBeNull();
    }
  });

  it('uses the book aliases: Restore Speed is a Restore potion, Detect Animal is Detect Creatures', () => {
    expect(effectSource('Restore Speed', table)).toEqual({ kind: 'table', row: 'Restore Speed' });
    expect(effectSource('Detect Animal', table)).toEqual({
      kind: 'single',
      row: 'Detect Creatures',
    });
    expect(effectSource('Resist Common Disease', table)).toEqual({
      kind: 'table',
      row: 'Disease Resistance',
    });
    expect(effectSource('Drain Strength', table)).toEqual({
      kind: 'brewed',
      row: 'Drain an attribute',
    });
    expect(effectSource('Frost Shield', table)).toEqual({ kind: 'table', row: 'Frost Shield' });
  });

  it('reads strengths and durations by quality', () => {
    expect(effectStrength('Restore Health', 'Standard', table)).toEqual({
      strength: '3d6',
      durationRounds: null,
    });
    expect(effectStrength('Fortify Speed', 'Quality', table)).toEqual({
      strength: '+3',
      durationRounds: 7,
    });
    expect(effectStrength('Poison', 'Exclusive', table)).toEqual({
      strength: '5d6',
      durationRounds: null,
    });
    expect(effectStrength('Drain Agility', 'Cheap', table)).toEqual({
      strength: '-1',
      durationRounds: 2,
    });
  });

  it('uses the brewed table for Fortify Attack at every quality (potions exist only at Exclusive)', () => {
    expect(effectStrength('Fortify Attack', 'Bargain', table)?.strength).toBe('+1');
    expect(effectStrength('Fortify Attack', 'Quality', table)?.strength).toBe('+2');
  });

  it('falls back to the next weaker quality where the book has none (Feather Standard)', () => {
    expect(effectStrength('Feather', 'Standard', table)).toEqual({
      strength: '8',
      durationRounds: 5,
    });
  });

  it('gives single-strength effects the Standard potion with the quality duration', () => {
    expect(effectStrength('Water Walking', 'Quality', table)).toEqual({
      strength: null,
      durationRounds: 7,
    });
    expect(effectStrength('Cure Poison', 'Quality', table)).toEqual({
      strength: null,
      durationRounds: null,
    });
  });

  it('has the book durations 1/2/5/7/10 in items.json', () => {
    const fortify = table.rows.get('Fortify Strength')!;
    for (const [q, rounds] of Object.entries(QUALITY_ROUNDS)) {
      expect(fortify[q as keyof typeof fortify]?.durationRounds).toBe(rounds);
    }
  });
});

describe('brewing', () => {
  it('shares every effect at least two ingredients have, good and bad', () => {
    const shared = sharedEffects([
      ingredient('alit-hide'), // Drain Intelligence, Resist Poison, Telekinesis, Detect Animal
      ingredient('ampoule-pod'), // Water Walking, Paralyze, Detect Animal, Drain Willpower
    ]);
    expect(shared).toEqual(['Detect Animal']);
  });

  it('counts an effect listed twice on one ingredient once (Ash Salts)', () => {
    expect(sharedEffects([ingredient('ash-salts')])).toEqual([]);
  });

  it('finds nothing when no effect is shared', () => {
    expect(sharedEffects([ingredient('alit-hide'), ingredient('ash-yam')])).toEqual([]);
    expect(brewPotion({ shared: [], quality: 'Standard', apparatus: {}, table })).toBeNull();
  });

  it('shows only the shared effects the character can see', () => {
    const a = [
      { index: 0, name: 'Restore Health' },
      { index: 1, name: null },
    ];
    const b = [
      { index: 0, name: 'Restore Health' },
      { index: 1, name: 'Paralyze' },
    ];
    expect(visibleSharedEffects([a, b])).toEqual(['Restore Health']);
  });

  it('turns the check into a quality (book table)', () => {
    expect(brewQuality(9, true)).toBeNull();
    expect(brewQuality(10, true)).toBe('Bargain');
    expect(brewQuality(13, true)).toBe('Bargain');
    expect(brewQuality(14, true)).toBe('Cheap');
    expect(brewQuality(18, true)).toBe('Standard');
    expect(brewQuality(22, true)).toBe('Quality');
    expect(brewQuality(26, true)).toBe('Exclusive');
    expect(brewQuality(40, true)).toBe('Exclusive');
  });

  it('caps a character not proficient in Alchemy at Cheap', () => {
    expect(brewQuality(26, false)).toBe('Cheap');
    expect(brewQuality(12, false)).toBe('Bargain');
    expect(brewQuality(8, false)).toBeNull();
  });

  it('makes a potion with every shared effect at the rolled quality', () => {
    const potion = brewPotion({
      shared: ['Restore Health', 'Drain Strength'],
      quality: 'Standard',
      apparatus: {},
      table,
    })!;
    expect(potion.poison).toBe(false);
    expect(potion.effects).toEqual([
      {
        effect: 'Restore Health',
        quality: 'Standard',
        strength: '3d6',
        durationRounds: null,
        harmful: false,
      },
      {
        effect: 'Drain Strength',
        quality: 'Standard',
        strength: '-2',
        durationRounds: 5,
        harmful: true,
      },
    ]);
    expect(suggestedPotionName(potion)).toBe('Standard Restore Health');
  });

  it('is a poison when every effect is harmful', () => {
    const potion = brewPotion({
      shared: ['Paralyze', 'Poison'],
      quality: 'Cheap',
      apparatus: {},
      table,
    })!;
    expect(potion.poison).toBe(true);
    expect(suggestedPotionName(potion)).toBe('Cheap Paralyze');
  });

  it('is not a poison with Vampirism ("it doesn\'t work as a poison")', () => {
    const potion = brewPotion({ shared: ['Vampirism'], quality: 'Cheap', apparatus: {}, table })!;
    expect(potion.poison).toBe(false);
  });

  it('reads apparatus grades and keeps the best of each', () => {
    expect(grade("Journeyman's Mortar and Pestle", 'Journeyman')).toEqual({
      kind: 'mortar',
      grade: 'Journeyman',
      rank: 2,
      bonus: 1,
    });
    expect(grade("Apprentice's Calcinator", 'Apprentice').bonus).toBe(1);
    const best = bestApparatus([
      grade("Apprentice's Calcinator", 'Apprentice'),
      grade("Master's Calcinator", 'Master'),
      null,
    ]);
    expect(best.calcinator?.bonus).toBe(3);
  });

  it('Calcinator adds to amounts of Health, magicka, fatigue or damage, not other bonuses', () => {
    expect(addToAmount('3d6', 2)).toBe('3d6 + 2');
    expect(addToAmount('+10', 2)).toBe('+12');
    expect(addToAmount('all of it', 2)).toBe('all of it');
    const calcinator = grade("Journeyman's Calcinator", 'Journeyman');
    const potion = brewPotion({
      shared: ['Restore Health', 'Fortify Speed', 'Fortify Magicka'],
      quality: 'Standard',
      apparatus: { calcinator },
      table,
    })!;
    expect(potion.effects.map((e) => e.strength)).toEqual(['3d6 + 2', '+2', '+12']);
  });

  it('Alembic makes harmful side effects one quality weaker, and a Bargain one disappears', () => {
    const alembic = grade("Apprentice's Alembic", 'Apprentice');
    const standard = brewPotion({
      shared: ['Restore Health', 'Drain Strength'],
      quality: 'Standard',
      apparatus: { alembic },
      table,
    })!;
    expect(standard.effects[1]).toMatchObject({
      quality: 'Cheap',
      strength: '-1',
      durationRounds: 2,
    });
    const bargain = brewPotion({
      shared: ['Restore Health', 'Drain Strength'],
      quality: 'Bargain',
      apparatus: { alembic },
      table,
    })!;
    expect(bargain.effects.map((e) => e.effect)).toEqual(['Restore Health']);
  });

  it('Alembic has no effect on a poison', () => {
    const alembic = grade("Apprentice's Alembic", 'Apprentice');
    const potion = brewPotion({
      shared: ['Paralyze'],
      quality: 'Bargain',
      apparatus: { alembic },
      table,
    })!;
    expect(potion.effects).toHaveLength(1);
    expect(potion.effects[0].quality).toBe('Bargain');
  });

  it('Retort makes helpful effects last as long as the next quality up (Exclusive 12)', () => {
    const retort = grade("Apprentice's Retort", 'Apprentice');
    const potion = brewPotion({
      shared: ['Fortify Speed', 'Drain Strength', 'Restore Health'],
      quality: 'Standard',
      apparatus: { retort },
      table,
    })!;
    expect(potion.effects.map((e) => e.durationRounds)).toEqual([7, 5, null]);
    const exclusive = brewPotion({
      shared: ['Fortify Speed'],
      quality: 'Exclusive',
      apparatus: { retort },
      table,
    })!;
    expect(exclusive.effects[0].durationRounds).toBe(12);
  });

  it('teaches every effect in the potion for every ingredient that has it', () => {
    const alit = ingredient('alit-hide');
    const pod = ingredient('ampoule-pod');
    const learned = learnAfterBrew({ 'alit-hide': [0] }, [alit, pod], ['Detect Animal']);
    expect(learned).toEqual({ 'alit-hide': [0, 3], 'ampoule-pod': [2] });
  });

  it('teaches nothing when nothing ends up in the potion', () => {
    const learned = { x: [0] };
    expect(learnAfterBrew(learned, [ingredient('alit-hide')], [])).toBe(learned);
  });
});

describe('describing effects', () => {
  it('knows which effects are harmful', () => {
    expect(
      ['Paralyze', 'Burden', 'Drain Health', 'Damage Intelligence', 'Poison'].every(isHarmful),
    ).toBe(true);
    expect(['Restore Health', 'Fortify Attack', 'Cure Poison'].some(isHarmful)).toBe(false);
  });

  it('writes an effect with its strength and duration', () => {
    expect(
      potionEffectText({
        effect: 'Paralyze',
        quality: 'Standard',
        strength: 'yes',
        durationRounds: 5,
        harmful: true,
      }),
    ).toBe('Paralyze for 5 rounds');
    expect(
      potionEffectText({
        effect: 'Restore Health',
        quality: 'Standard',
        strength: '3d6',
        durationRounds: null,
        harmful: false,
      }),
    ).toBe('Restore Health 3d6 (at once)');
  });
});
