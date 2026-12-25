import { EncumbranceTierName, FatigueBandName } from '../models';
import rules from '../../../public/data/rules.json';
import {
  fatigueBand,
  fatigueBandModifier,
  fatigueRecovery,
  fatigueRegen,
  maxFatigue,
  withRegen,
} from './fatigue';
import { sumParts } from './roll-parts';

describe('maxFatigue', () => {
  it('is 8 with all mods at 0', () => {
    expect(maxFatigue(0, 0, 0, 0)).toBe(8);
  });

  it('adds the four mods (book example max 12: +1 +2 +1 +0)', () => {
    expect(maxFatigue(1, 2, 1, 0)).toBe(rules.fatigue.bandExample.maxFatigue);
  });

  it('subtracts negative mods', () => {
    expect(maxFatigue(-1, -1, 0, -2)).toBe(4);
  });

  it('never goes below 1', () => {
    expect(maxFatigue(-2, -2, -2, -1)).toBe(1); // exactly 1
    expect(maxFatigue(-2, -2, -2, -2)).toBe(1); // would be 0
    expect(maxFatigue(-4, -4, -4, -4)).toBe(1); // would be -8
  });
});

describe('fatigueRegen', () => {
  it.each([
    [0, 1],
    [2, 3],
    [-1, 1], // 1 - 1 = 0, raised to the minimum 1
    [-3, 1],
  ])('Endurance mod %i regains %i per round when Light', (endMod, regen) => {
    expect(fatigueRegen(endMod, 'Light')).toBe(regen);
  });

  it.each([
    ['Light', 4],
    ['Burdened', 3],
    ['Heavy', 2],
    ['Overloaded', 0],
  ] as const)('Endurance mod +3 regains %s → %i', (tier, regen) => {
    expect(fatigueRegen(3, tier)).toBe(regen);
  });

  it('applies the penalty after the minimum of 1, and never goes below 0', () => {
    expect(fatigueRegen(-2, 'Burdened')).toBe(0); // max(1, -1) - 1
    expect(fatigueRegen(-2, 'Heavy')).toBe(0); // max(1, -1) - 2 = -1, raised to 0
  });

  it.each(['Light', 'Burdened', 'Heavy', 'Overloaded'] as EncumbranceTierName[])(
    'the %s penalty matches rules.json',
    (tier) => {
      const fromData = rules.encumbrance.find((t) => t.tier === tier)!.fatigueRegen;
      const base = 5; // Endurance mod +4
      expect(fatigueRegen(4, tier)).toBe(fromData === null ? 0 : base + fromData);
    },
  );
});

describe('fatigueRecovery', () => {
  const tiers: EncumbranceTierName[] = ['Light', 'Burdened', 'Heavy', 'Overloaded'];

  it('always agrees with fatigueRegen, and its parts add up to it', () => {
    for (let end = -5; end <= 10; end++) {
      for (const tier of tiers) {
        const r = fatigueRecovery(end, tier);
        expect(r.amount, `${end} ${tier}`).toBe(fatigueRegen(end, tier));
        expect(sumParts(r.parts)).toBe(r.amount);
        expect(r.problem === null).toBe(r.amount > 0);
      }
    }
  });

  it('names every part: End +2, Burdened', () => {
    expect(fatigueRecovery(2, 'Burdened').parts).toEqual([
      { label: 'Base', value: 1 },
      { label: 'End', value: 2 },
      { label: 'Burdened', value: -1 },
    ]);
  });

  it('says why nothing is regained', () => {
    expect(fatigueRecovery(4, 'Overloaded').problem).toBe('Overloaded: you regain no fatigue');
    expect(fatigueRecovery(0, 'Heavy').problem).toBe('Heavy load: you regain no fatigue');
  });

  it('adds items, but not when Overloaded', () => {
    const ring = [{ label: 'Ring of Azura', value: 1 }];
    expect(fatigueRecovery(1, 'Light', ring).amount).toBe(3);
    expect(fatigueRecovery(0, 'Burdened', ring).amount).toBe(1);
    expect(fatigueRecovery(5, 'Overloaded', ring).amount).toBe(0);
  });

  it('the same item again only starts again', () => {
    const helm = {
      id: 'a',
      source: 'Merisan Helm',
      target: 'fatigueRegen',
      amount: 1,
      duration: '3 rounds',
    } as const;
    expect(withRegen([helm], { ...helm, id: 'b' })).toEqual([{ ...helm, id: 'b' }]);
    expect(withRegen([helm], { ...helm, id: 'b', source: 'Amulet of Rest' })).toHaveLength(2);
  });
});

const BANDS: FatigueBandName[] = ['Fresh', 'Steady', 'Winded', 'Weary', 'Collapsed'];

describe('fatigueBand', () => {
  // rules.json fatigue.bandExample: max 12, with the [low, high] points of every band.
  const example = rules.fatigue.bandExample;

  describe.each(BANDS)(`the book example (max ${example.maxFatigue}): %s`, (band) => {
    const [low, high] = example[band];
    it(`covers ${low} to ${high}`, () => {
      for (let current = low; current <= high; current++) {
        expect(fatigueBand(current, example.maxFatigue)).toBe(band);
      }
    });
  });

  it('puts the exact boundaries in the right band (max 100)', () => {
    expect(fatigueBand(100, 100)).toBe('Fresh');
    expect(fatigueBand(76, 100)).toBe('Fresh');
    expect(fatigueBand(75, 100)).toBe('Steady');
    expect(fatigueBand(50, 100)).toBe('Steady');
    expect(fatigueBand(49, 100)).toBe('Winded');
    expect(fatigueBand(25, 100)).toBe('Winded');
    expect(fatigueBand(24, 100)).toBe('Weary');
    expect(fatigueBand(1, 100)).toBe('Weary');
    expect(fatigueBand(0, 100)).toBe('Collapsed');
  });

  it('fills the gaps between whole percentages (max 200)', () => {
    expect(fatigueBand(99, 200)).toBe('Winded'); // 49.5%
    expect(fatigueBand(49, 200)).toBe('Weary'); // 24.5%
  });

  it('treats above max as Fresh and below 0 as Collapsed', () => {
    expect(fatigueBand(15, 12)).toBe('Fresh');
    expect(fatigueBand(-3, 12)).toBe('Collapsed');
  });
});

describe('fatigueBandModifier', () => {
  it.each(BANDS)('%s matches rules.json', (band) => {
    const fromData = rules.fatigue.bands.find((b) => b.name === band)!;
    expect(fatigueBandModifier(band)).toBe(fromData.modifier);
  });
});
