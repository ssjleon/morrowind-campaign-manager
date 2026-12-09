import armorJson from '../../../public/data/armor.json';
import itemsJson from '../../../public/data/items.json';
import spellsJson from '../../../public/data/spells.json';
import weaponsJson from '../../../public/data/weapons.json';
import { ArmorData, ItemsData, SpellsData, WeaponsData } from './index';

const items = (itemsJson as unknown as ItemsData).items;
const weapons = weaponsJson as WeaponsData;
const armor = armorJson as ArmorData;
const spellIds = new Set((spellsJson as unknown as SpellsData).spells.map((s) => s.id));
const plainIds = new Set([
  ...weapons.weapons.map((w) => w.id),
  ...weapons.ammunition.map((a) => a.id),
  ...armor.shields.map((s) => s.id),
  ...armor.armorSets.flatMap((s) => s.pieces.map((p) => `${s.id}:${p.slot}`)),
]);

describe('items.json', () => {
  it('has unique ids', () => {
    expect(new Set(items.map((i) => i.id)).size).toBe(items.length);
  });

  it('points every weapon, ammunition, armor and shield baseItem at a catalog id', () => {
    const missing = items.flatMap((i) => {
      if (i.category === 'clothing' || !('baseItem' in i) || !i.baseItem) return [];
      return plainIds.has(i.baseItem) ? [] : [`${i.id} → ${i.baseItem}`];
    });
    expect(missing).toEqual([]);
  });

  it('points every scroll at a spell in spells.json', () => {
    const missing = items.flatMap((i) =>
      i.category === 'scroll' && !spellIds.has(i.spellId) ? [i.id] : [],
    );
    expect(missing).toEqual([]);
  });

  it('gives every scroll the book values: DC 13 / +5 and a read DC from 10 to 18', () => {
    const scrolls = items.filter((i) => i.category === 'scroll');
    expect(scrolls.length).toBeGreaterThan(0);
    for (const s of scrolls) {
      expect([s.saveDC, s.spellAttack]).toEqual([13, 5]);
      expect(s.readDC).toBeGreaterThanOrEqual(10);
      expect(s.readDC).toBeLessThanOrEqual(18);
    }
  });
});
