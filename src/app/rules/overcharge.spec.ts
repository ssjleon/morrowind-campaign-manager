import armorJson from '../../../public/data/armor.json';
import itemsJson from '../../../public/data/items.json';
import weaponsJson from '../../../public/data/weapons.json';
import { ArmorData, ItemsData, WeaponsData } from '../models';
import { buildCatalog, indexCatalog } from './catalog';
import { parseDice, rollDamage } from './dice-expression';
import { diceTwice, hasSave, overchargedDC, overchargeText, usedOf } from './overcharge';

const catalog = indexCatalog(
  buildCatalog(
    weaponsJson as WeaponsData,
    armorJson as ArmorData,
    itemsJson as unknown as ItemsData,
  ),
);
const get = (id: string) => catalog.get(id)!;

describe('Overcharge Item (Classes, Enchanter 11)', () => {
  it('rolls the dice twice: 1d8 + 2 becomes 2d8 + 2 (modifiers once)', () => {
    const formula = { dice: parseDice('1d8+2'), parts: [{ label: 'Str', value: 1 }] };
    expect(diceTwice(formula)).toEqual({
      dice: { count: 2, sides: 8, modifier: 2 },
      parts: [{ label: 'Str', value: 1 }],
    });
  });

  it('stacks with a critical hit: an overcharged 1d8 rolls 4d8 on a critical', () => {
    const roll = rollDamage(diceTwice({ dice: parseDice('1d8'), parts: [] }), () => 0, true);
    expect(roll.dice).toEqual([1, 1, 1, 1]);
    expect(roll.detail).toBe('Critical: 4d8 (1, 1, 1, 1) = 4');
  });

  it('raises the DC by 2 only when that is chosen', () => {
    expect(overchargedDC(12, 'dc')).toBe(14);
    expect(overchargedDC(12, 'dice')).toBe(12);
    expect(overchargedDC(12, null)).toBe(12);
    expect(overchargedDC(null, 'dc')).toBeNull();
  });

  it('says what the overcharge did', () => {
    expect(overchargeText('dice', 12)).toBe('its dice rolled twice');
    expect(overchargeText('dc', 12)).toBe('DC 14 (12 + 2)');
    expect(overchargeText('dc', null)).toBe('its DC +2');
  });
});

describe('usedOf', () => {
  it('rolls a healing item straight away, with no attack and no save', () => {
    const used = usedOf(get('life-belt'))!;
    expect(used.rolls).toEqual([
      {
        label: '1d10 Health regained',
        formula: { dice: { count: 1, sides: 10, modifier: 0 }, parts: [] },
        onHit: false,
      },
    ]);
    expect(used.hitParts).toBeNull();
    expect(used.saveDC).toBeNull();
  });

  it('makes the spell attack with the item bonus, its damage on a hit', () => {
    const used = usedOf(get('stormkiss'))!;
    expect(used.hitParts).toEqual([{ label: 'Enchantment', value: 7 }]);
    expect(used.rolls).toEqual([expect.objectContaining({ label: '2d8 shock', onHit: true })]);
  });

  it('overcharged for dice: 2d8 becomes 4d8, labelled', () => {
    const used = usedOf(get('stormkiss'), 'dice')!;
    expect(used.rolls[0].label).toBe('2d8 shock, rolled twice (Overcharge)');
    expect(used.rolls[0].formula.dice.count).toBe(4);
  });

  it('overcharged for DC: the save DC 12 becomes 14, the dice stay', () => {
    expect(usedOf(get('ring-of-fireball'))!.saveDC).toBe(12);
    const used = usedOf(get('ring-of-fireball'), 'dc')!;
    expect(used.saveDC).toBe(14);
    expect(used.rolls[0].formula.dice.count).toBe(2);
  });

  it('is null for anything but a Used enchantment', () => {
    expect(usedOf(get('firebite-club'))).toBeNull();
    expect(usedOf(get('iron-longsword'))).toBeNull();
  });

  it('reads a save from the text', () => {
    expect(hasSave('makes a DC 12 Agility save')).toBe(true);
    expect(hasSave('advantage on saves against fire')).toBe(false);
    expect(hasSave('regain 1d8 Health')).toBe(false);
  });
});
