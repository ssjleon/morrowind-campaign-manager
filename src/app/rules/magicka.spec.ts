import { Modifier, Race } from '../models';
import { baseMagicka, magickaPercentTotal, maxMagicka } from './magicka';
import { raceModifiers } from './race-modifiers';

// Race and birthsign data copied from public/data/ (Basic Rules), trimmed to the fields used.
const highElf: Race = {
  id: 'high-elf',
  name: 'High Elf',
  description: '',
  skillBonuses: [],
  attributeBonuses: { male: [{ attribute: 'intelligence', value: 1 }], female: [] },
  magickaPercent: 150,
  immunities: [],
  resistances: [],
  weaknesses: ['fire'],
  restrictions: [],
  traits: [],
};
const breton: Race = { ...highElf, id: 'breton', name: 'Breton', magickaPercent: 50 };
const nord: Race = { ...highElf, id: 'nord', name: 'Nord', magickaPercent: 0 };

const theMage: Modifier[] = [{ type: 'magickaPercent', value: 50 }];
const theAtronach: Modifier[] = [
  { type: 'magickaPercent', value: 200 },
  { type: 'noRestMagickaRecovery' },
];
const theWarrior: Modifier[] = [{ type: 'meleeHitBonus', roll: 'highest of 3d4', note: '' }];

const modifiersFor = (race: Race, birthsign: Modifier[]) => [
  ...raceModifiers(race, 'male'),
  ...birthsign,
];

describe('baseMagicka', () => {
  describe('level 1: Intelligence score + Intelligence mod', () => {
    it('Int 17 (+3): 17 + 3 = 20', () => {
      expect(baseMagicka([17])).toBe(20);
    });

    it('Int 10 (0): 10', () => {
      expect(baseMagicka([10])).toBe(10);
    });

    it('Int 8 (-1): 8 - 1 = 7 (the mod has no minimum at level 1)', () => {
      expect(baseMagicka([8])).toBe(7);
    });

    it('is at least 0: Int 3 (-4) gives 3 - 4 = -1, so 0', () => {
      expect(baseMagicka([3])).toBe(0);
    });

    it('Int 4 (-3): 4 - 3 = 1, above the minimum so unchanged', () => {
      expect(baseMagicka([4])).toBe(1);
    });

    it('adds later levels to a level 1 pool of 0: Int 3 at level 2 = 0 + (3 + 1) = 4', () => {
      expect(baseMagicka([3, 3])).toBe(4);
    });
  });

  describe('each level after: add Intelligence score + Intelligence mod (minimum 1)', () => {
    it('Int 14 (+2) at level 3: 16 per level = 48', () => {
      expect(baseMagicka([14, 14, 14])).toBe(48);
    });

    it('counts a mod of 0 as 1 after level 1: Int 10 at level 2 = 10 + 11 = 21', () => {
      expect(baseMagicka([10, 10])).toBe(21);
    });

    it('counts a negative mod as 1 after level 1: Int 8 at level 2 = 7 + 9 = 16', () => {
      expect(baseMagicka([8, 8])).toBe(16);
    });

    it('uses the Intelligence score each level had: an ASI at level 4 does not change levels 1-3', () => {
      // Int 15 (+2) for levels 1-3: 17 each. Raised to 16 (+3) at level 4: 19.
      // 17 × 3 + 19 = 70 (it would be 76 if 16 counted for every level).
      expect(baseMagicka([15, 15, 15, 16])).toBe(70);
    });
  });

  it('throws when there are no levels', () => {
    expect(() => baseMagicka([])).toThrow(RangeError);
  });
});

describe('magickaPercentTotal', () => {
  it('adds the race and birthsign percentages: High Elf 150 + The Mage 50 = 200', () => {
    expect(magickaPercentTotal(modifiersFor(highElf, theMage))).toBe(200);
  });

  it('is 0 when nothing gives a magicka bonus', () => {
    expect(magickaPercentTotal(modifiersFor(nord, theWarrior))).toBe(0);
  });
});

describe('maxMagicka', () => {
  it('High Elf (+150%) with The Mage (+50%): base 20 becomes 60', () => {
    expect(maxMagicka(20, modifiersFor(highElf, theMage))).toBe(60);
  });

  it('adds the percentages once instead of multiplying them (60, not 20 × 2.5 × 1.5 = 75)', () => {
    expect(maxMagicka(20, modifiersFor(highElf, theMage))).not.toBe(75);
  });

  it('High Elf from Int 17 at level 1 with The Mage: base 17 + 3 = 20, max 60', () => {
    expect(maxMagicka(baseMagicka([17]), modifiersFor(highElf, theMage))).toBe(60);
  });

  it('High Elf (+150%) with The Atronach (+200%): base 20 × 4.5 = 90', () => {
    expect(maxMagicka(20, modifiersFor(highElf, theAtronach))).toBe(90);
  });

  it('keeps the base pool when there are no percentage bonuses (Nord, The Warrior)', () => {
    expect(maxMagicka(20, modifiersFor(nord, theWarrior))).toBe(20);
  });

  it('rounds down: Breton (+50%) on base 21 = 31.5, so 31', () => {
    expect(maxMagicka(21, modifiersFor(breton, []))).toBe(31);
  });

  it('applies the percentages to permanent class bonuses too, as part of the base pool', () => {
    // A class feature adding 2 × level at level 1: base 20 + 2 = 22, × 3 = 66.
    expect(maxMagicka(baseMagicka([17]) + 2, modifiersFor(highElf, theMage))).toBe(66);
  });
});
