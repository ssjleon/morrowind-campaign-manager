import armorJson from '../../../public/data/armor.json';
import itemsJson from '../../../public/data/items.json';
import weaponsJson from '../../../public/data/weapons.json';
import { ArmorData, ItemsData, WeaponsData } from '../models';
import { buildCatalog, indexCatalog } from './catalog';
import { capacityFromMaterial, capacityFromQuality, capacityFromRating } from './enchant-capacity';

const weapons = weaponsJson as WeaponsData;
const catalog = indexCatalog(
  buildCatalog(weapons, armorJson as ArmorData, itemsJson as unknown as ItemsData),
);
const get = (id: string) => catalog.get(id)!;

describe('enchant capacity (Armory, Enchanting step 2)', () => {
  it("follows the book's weapon table with each material's damage bonus", () => {
    const book: Record<string, number> = {
      Chitin: 1,
      Iron: 1,
      Wood: 1,
      Steel: 2,
      Imperial: 2,
      Nordic: 2,
      Silver: 2,
      Bonemold: 2,
      Dwarven: 3,
      Orcish: 3,
      Dreugh: 3,
      Glass: 4,
      Ebony: 4,
      Daedric: 5,
    };
    for (const [material, rank] of Object.entries(book)) {
      expect(capacityFromMaterial(material, weapons.materials)).toBe(rank);
    }
  });

  it('applies the same rule to materials the table leaves out', () => {
    const at = (m: string) => capacityFromMaterial(m, weapons.materials);
    expect([at('Goblin'), at('Riekling'), at('Huntsman')]).toEqual([2, 2, 2]);
    expect([at('Nordic Silver'), at('Adamantium')]).toEqual([3, 3]);
    expect(at('Stalhrim')).toBe(5);
    expect(at('Corkbulb')).toBe(1);
  });

  it('uses the armor rating for armor and shields', () => {
    expect([1, 2, 3, 4, 5, 6, 7, 8].map(capacityFromRating)).toEqual([1, 1, 2, 3, 4, 4, 4, 5]);
    expect(get('iron:cuirass').enchantCapacity).toBe(2);
    expect(get('iron:cuirass').armorRating).toBe(3);
    expect(get('daedric:helm').enchantCapacity).toBe(5);
  });

  it('uses clothing quality: Common Novice ... Exquisite Expert', () => {
    expect(['Common', 'Expensive', 'Extravagant', 'Exquisite'].map(capacityFromQuality)).toEqual([
      1, 2, 3, 4,
    ]);
    expect(get('expensive-ring').enchantCapacity).toBe(2);
  });

  it('lets Blank Parchment hold any level, and refuses enchanted items', () => {
    expect(get('blank-parchment').enchantCapacity).toBe(5);
    expect(get('firebite-club').enchantCapacity).toBeNull();
    expect(get('chest-of-fire').enchantCapacity).toBeNull();
    expect(get('petty-soul-gem').enchantCapacity).toBeNull();
  });

  it('sets weapon and ammunition capacity in the catalog', () => {
    expect(get('steel-arrow').enchantCapacity).toBe(2);
    expect(catalog.get('chitin-club')!.enchantCapacity).toBe(1);
  });
});
