import birthsignsJson from '../../../public/data/birthsigns.json';
import racesJson from '../../../public/data/races.json';
import { BirthsignsData, RacesData } from '../models';
import { baseMagicka, magickaPercent, maxMagicka } from './magicka';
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
  it('High Elf + The Mage: base 20 becomes 60 (Basic Rules example)', () => {
    const modifiers = [...race('high-elf'), ...sign('the-mage')];
    expect(magickaPercent(modifiers)).toBe(200);
    expect(maxMagicka(20, modifiers)).toBe(60);
  });

  it('applies the percentages once, not one after another: Breton + The Atronach', () => {
    // +50% + 200% = ×3.5, not ×1.5 then ×3.
    expect(maxMagicka(20, [...race('breton'), ...sign('the-atronach')])).toBe(70);
  });

  it('leaves the base alone without bonuses, and rounds down', () => {
    expect(maxMagicka(13, race('nord'))).toBe(13);
    expect(maxMagicka(13, race('breton'))).toBe(19); // 19.5
  });
});

describe('baseMagicka per level', () => {
  it('adds Int + Int mod for every level', () => {
    expect(baseMagicka([16, 16, 16, 16, 16])).toBe(5 * 19);
  });

  it('an Intelligence increase at level 8 (16 -> 18) counts from level 8 only', () => {
    // Levels 1-7: 16 + 3 = 19 each; level 8: 18 + 4 = 22. Not 8 × 22 = 176.
    const ints = [16, 16, 16, 16, 16, 16, 16, 18];
    expect(baseMagicka(ints)).toBe(7 * 19 + 22);
    expect(baseMagicka(ints)).toBe(155);
    expect(baseMagicka(ints.slice(0, 7))).toBe(133);
  });

  it('every level is at least 1', () => {
    expect(baseMagicka([1, 1, 3])).toBe(1 + 1 + 1);
  });

  it('Arcane Devotion: 2 × level more in the base pool, so percentages apply to it', () => {
    // Int 16 at level 3: 3 × 19 + 2 × 3 = 63; High Elf + The Mage (+200%) → 189.
    expect(baseMagicka([16, 16, 16], 2)).toBe(63);
    expect(
      maxMagicka(baseMagicka([16, 16, 16], 2), [...race('high-elf'), ...sign('the-mage')]),
    ).toBe(189);
  });
});
