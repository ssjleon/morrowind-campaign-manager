import itemsJson from '../../../public/data/items.json';
import spellsJson from '../../../public/data/spells.json';
import { CarryEffect, Item, PlayEffect, Spell } from '../models';
import { carryOfPotion, carryOfSpell, readStrength, withCarry } from './carry';
import { carryLoad } from './encumbrance';

const spells = spellsJson.spells as unknown as Spell[];
const items = itemsJson.items as unknown as Item[];

const effect = (overrides: Partial<CarryEffect>): CarryEffect => ({
  id: 'c1',
  target: 'carry',
  kind: 'feather',
  amount: 20,
  source: 'Feather',
  duration: '10 rounds',
  ...overrides,
});

describe('carryLoad', () => {
  it('is the plain rule without effects: Strength × 25', () => {
    expect(carryLoad(80.5, 12, [])).toMatchObject({ load: 80.5, capacity: 300, tier: 'Burdened' });
  });

  it('Feather raises the capacity, Burden the load, several at once', () => {
    const effects: PlayEffect[] = [
      effect({ id: 'a' }),
      effect({ id: 'b', source: 'Feather Ring', amount: 80 }),
      effect({ id: 'c', kind: 'burden', source: 'Ogre', amount: 40 }),
      { id: 'f', source: 'Potion', target: 'strength', amount: 9 },
    ];
    const carry = carryLoad(160, 12, effects);
    expect(carry.capacityParts).toEqual([
      { label: 'Strength (12 × 25)', value: 300 },
      { label: 'Feather', value: 20 },
      { label: 'Feather Ring', value: 80 },
    ]);
    expect(carry.loadParts).toEqual([
      { label: 'Carried', value: 160 },
      { label: 'Ogre', value: 40 },
    ]);
    // 200 of 400 is still Burdened; without the Feathers it would be Heavy.
    expect(carry).toMatchObject({ load: 200, capacity: 400, tier: 'Burdened' });
    expect(carryLoad(160, 12, [effects[2]]).tier).toBe('Heavy');
  });
});

describe('what gives Feather and Burden', () => {
  it('the three Feather spells on yourself, never a Burden spell', () => {
    const found = spells.flatMap((s) => carryOfSpell(s, s.name) ?? []);
    expect(found.map((g) => [g.source, g.amount, g.duration])).toEqual([
      ['Feather', 20, '10 rounds'],
      ['Strong Feather', 50, '10 rounds'],
      ['Great Feather', 100, '10 rounds'],
    ]);
    expect(
      carryOfSpell(
        spells.find((s) => s.id === 'feather')!,
        'x',
        2,
      )!.duration,
    ).toBe('20 rounds');
  });

  it('every Used item whose text gives carrying capacity has the same numbers as data', () => {
    const used = items.flatMap((i) =>
      'enchantment' in i && i.enchantment?.kind === 'used' ? [{ i, e: i.enchantment }] : [],
    );
    const fromText = used.flatMap(({ i, e }) => {
      const m = /\+(\d+)(?: lb)? carrying capacity for (\d+) round/.exec(e.text);
      return m ? [[i.id, Number(m[1]), Number(m[2])]] : [];
    });
    expect(fromText).toHaveLength(5);
    expect(
      used.flatMap(({ i, e }) => (e.carry ? [[i.id, e.carry.amount, e.carry.rounds]] : [])),
    ).toEqual(fromText);
  });

  it('potions and brews: fixed amounts, dice, and nothing for a strength it cannot read', () => {
    const potion = (effectName: string, strength: string | null) => ({
      effect: effectName,
      quality: 'Cheap' as const,
      strength,
      durationRounds: 2,
      harmful: false,
    });
    expect(
      carryOfPotion([potion('Feather', '8'), potion('Burden', '1d4'), potion('Restore', '5')], 'P'),
    ).toEqual([
      { kind: 'feather', amount: 8, source: 'P', duration: '2 rounds', origin: 'potion' },
      { kind: 'burden', amount: '1d4', source: 'P', duration: '2 rounds', origin: 'potion' },
    ]);
    expect(carryOfPotion([potion('Feather', 'a lot'), potion('Feather', null)], 'P')).toEqual([]);
    expect(['20 lb', ' 1d4 + 2 ', '0', '3 swords'].map(readStrength)).toEqual([
      20,
      '1d4 + 2',
      null,
      null,
    ]);
  });
});

describe('withCarry', () => {
  it('the same spell again starts again; another source adds up', () => {
    const first = effect({ origin: 'cast' });
    expect(withCarry([first], effect({ id: 'c2', origin: 'cast' }))).toEqual([first]);
    expect(
      withCarry([first], effect({ id: 'c2', origin: 'cast', source: 'Great Feather' })),
    ).toHaveLength(2);
  });

  it('potions do not stack: the stronger one applies', () => {
    const quality = effect({ origin: 'potion', source: 'Quality Feather', amount: 15 });
    const cheap = effect({ id: 'c2', origin: 'potion', source: 'Cheap Feather', amount: 8 });
    expect(withCarry([quality], cheap)).toEqual([quality]);
    expect(withCarry([cheap], quality)).toEqual([{ ...quality, id: 'c2' }]);
  });

  it('never touches an effect the player typed', () => {
    const typed = effect({});
    expect(withCarry([typed], effect({ id: 'c2', origin: 'cast' }))).toHaveLength(2);
  });
});
