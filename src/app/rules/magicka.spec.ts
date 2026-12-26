import birthsignsJson from '../../../public/data/birthsigns.json';
import racesJson from '../../../public/data/races.json';
import { BirthsignsData, RacesData } from '../models';
import { baseMagicka, levelMagicka, magickaByLevel, magickaPercent, maxMagicka } from './magicka';
import { raceModifiers } from './race-modifiers';

const races = (racesJson as RacesData).races;
const birthsigns = (birthsignsJson as BirthsignsData).birthsigns;
const race = (id: string) =>
  raceModifiers(
    races.find((r) => r.id === id)!,
    'male',
  );
const sign = (id: string) => birthsigns.find((b) => b.id === id)!.modifiers;

describe('baseMagicka', () => {
  it('is Intelligence score + Intelligence mod', () => {
    expect(baseMagicka(16)).toBe(16 + 3);
    expect(baseMagicka(10)).toBe(10);
    expect(baseMagicka(9)).toBe(9 - 1);
  });

  it('is at least 1', () => {
    expect(baseMagicka(1)).toBe(1);
  });
});

describe('maxMagicka', () => {
  it('High Elf + The Mage: base 20 becomes 40 (Basic Rules example)', () => {
    const modifiers = [...race('high-elf'), ...sign('the-mage')];
    expect(magickaPercent(modifiers)).toBe(100);
    expect(maxMagicka(20, modifiers)).toBe(40);
  });

  it('applies the percentages once, not one after another: Breton + The Atronach', () => {
    // +25% + 100% = ×2.25, not ×1.25 then ×2 (×2.5).
    const modifiers = [...race('breton'), ...sign('the-atronach')];
    expect(maxMagicka(20, modifiers)).toBe(45);
    expect(maxMagicka(320, modifiers)).toBe(720);
  });

  it('leaves the base alone without bonuses, and rounds down', () => {
    expect(maxMagicka(13, race('nord'))).toBe(13);
    expect(maxMagicka(13, race('breton'))).toBe(16); // 16.25
  });

  it('The Apprentice is +75%: base 20 becomes 35', () => {
    expect(maxMagicka(20, sign('the-apprentice'))).toBe(35);
  });
});

describe('baseMagicka per level', () => {
  it('level 1 is Int + Int mod; every later level half Int (rounded down) + Int mod', () => {
    expect(levelMagicka(16, 1)).toBe(19);
    expect(levelMagicka(16, 2)).toBe(8 + 3);
    expect(levelMagicka(17, 2)).toBe(8 + 3); // 8.5 rounds down
    expect(levelMagicka(9, 5)).toBe(4 - 1);
  });

  it('Int 16 (+3): level 1 = 19, level 5 = 63, level 10 = 118', () => {
    expect(baseMagicka([16])).toBe(19);
    expect(baseMagicka(Array(5).fill(16))).toBe(63);
    expect(baseMagicka(Array(10).fill(16))).toBe(118);
  });

  it('High Elf + The Mage (x2), Int 16: level 10 = 236', () => {
    const modifiers = [...race('high-elf'), ...sign('the-mage')];
    expect(maxMagicka(baseMagicka(Array(10).fill(16)), modifiers)).toBe(236);
  });

  it('lists what each level adds', () => {
    expect(magickaByLevel([16, 16, 18])).toEqual([19, 11, 13]);
    expect(magickaByLevel([16, 16], 2)).toEqual([21, 13]);
  });

  it('an Intelligence increase at level 8 (16 -> 18) counts from level 8 only', () => {
    // Level 1: 19; levels 2-7: 8 + 3 = 11 each; level 8: 9 + 4 = 13. Not 7 × 13 + 22.
    const ints = [16, 16, 16, 16, 16, 16, 16, 18];
    expect(baseMagicka(ints)).toBe(19 + 6 * 11 + 13);
    expect(baseMagicka(ints)).toBe(98);
    expect(baseMagicka(ints.slice(0, 7))).toBe(85);
  });

  it('every level is at least 1', () => {
    expect(baseMagicka([1, 1, 3])).toBe(1 + 1 + 1);
    expect(levelMagicka(3, 2)).toBe(1); // 1 - 4 → 1
  });

  it('Arcane Devotion: 2 × level more in the base pool, so percentages apply to it', () => {
    // Int 16 at level 3: 19 + 11 + 11 + 2 × 3 = 47; High Elf + The Mage (+100%) → 94.
    expect(baseMagicka([16, 16, 16], 2)).toBe(47);
    expect(
      maxMagicka(baseMagicka([16, 16, 16], 2), [...race('high-elf'), ...sign('the-mage')]),
    ).toBe(94);
  });
});
