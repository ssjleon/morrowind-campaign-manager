import creaturesJson from '../../../public/data/creatures.json';
import { CreaturesData } from '../models';
import { fullCatalog } from '../pages/character-sheet/logic/testing';
import { bestiaryEntries } from './bestiary';
import { LootEntry, lootIndex, lootText, matchLoot, readLoot, splitLoot } from './loot';
import { statBlockOf } from './stat-block';

const data = creaturesJson as unknown as CreaturesData;
const index = lootIndex([...fullCatalog.values()]);
const one = (text: string) => matchLoot(text, index);

describe('reading loot', () => {
  it('splits on commas, semicolons and "and", never inside brackets', () => {
    expect(splitLoot('Iron Dagger, robe (worn, torn) and 5 gold; 2 potions')).toEqual([
      'Iron Dagger',
      'robe (worn, torn)',
      '5 gold',
      '2 potions',
    ]);
  });

  it('only matches exact Armory names, after the count, a plural and "potion"', () => {
    expect(one('Iron Dagger')).toMatchObject({ kind: 'item', name: 'Iron Dagger', count: 1 });
    // Not guessed: nothing in the Armory is called this.
    expect(one('Wolf Pelt')).toMatchObject({ kind: 'form', name: 'Wolf Pelt', entries: [] });
    expect(one('Dwemer Scrap Metal').kind).toBe('form');
    expect(one('2 restore health potions')).toMatchObject({
      kind: 'form',
      name: 'Restore health potion',
      search: 'restore health',
      count: 2,
    });
  });

  it('keeps gold and unclear loot as text', () => {
    expect(one('2d10 gold').kind).toBe('gold');
    for (const t of ['random loot', '1d4 potions', 'an iron weapon', 'nothing'])
      expect(one(t).kind, t).toBe('text');
  });

  it('lists the pieces of an armor set', () => {
    const set = one('bonemold armor');
    expect(set.kind).toBe('set');
    expect(set.entries.length).toBeGreaterThan(4);
    expect(new Set(set.entries.map((e) => e.material))).toEqual(new Set(['Bonemold']));
  });

  it('sorts the whole Bestiary into these groups', () => {
    const groups: Record<string, Record<LootEntry['kind'], number>> = {};
    const forms = new Set<string>();
    let without = 0;
    for (const e of bestiaryEntries(data)) {
      const text = lootText(statBlockOf(data, e.key)!);
      const from = e.key.split(':')[0];
      groups[from] ??= { item: 0, set: 0, form: 0, gold: 0, text: 0 };
      if (!text) {
        without++;
        continue;
      }
      for (const l of readLoot(text, index)) {
        groups[from][l.kind]++;
        if (l.kind === 'form') forms.add(l.name);
      }
    }
    expect({ groups, without }).toMatchInlineSnapshot(`
      {
        "groups": {
          "creature": {
            "form": 28,
            "gold": 0,
            "item": 46,
            "set": 0,
            "text": 19,
          },
          "named": {
            "form": 19,
            "gold": 0,
            "item": 20,
            "set": 4,
            "text": 6,
          },
          "npc": {
            "form": 90,
            "gold": 12,
            "item": 86,
            "set": 38,
            "text": 28,
          },
        },
        "without": 13,
      }
    `);
    // Every unmatched entry, so a change in the data or the matching shows up here.
    expect([...forms].sort().join(', ')).toMatchInlineSnapshot(
      `"Amulet of Sanguine Enterprise, Armun-An bonemold armor, Arrow, Bear Pelt, Bolt, Book of sagas, Bottle of mazte, Bottles of sujamma, Bristleback Leather, Common clothes, Crossbow, Cure disease potion, Dart, Dreugh Shell, Duke's Guard silver cuirass, Durzog Meat, Dwarven longsword, Dwemer Scrap Metal, Empty soul gem, Expensive clothes, Exquisite Temple robes, Exquisite clothes, Extended clothes, Forged identity, Furs, Gauntlets, Goblin Shield, Grahl Eyeball, Gravetar, Greaves, Guard shield, Health potion, Holy amulet, Horker Tusk, Hulking Fabricant Elixir, Lockpick, Lute, Netch robes, Newtscale armor, Pauldrons, Pilgrim's guide, Plantation keys, Rags, Redoran bonemold armor, Restore health potion, Restore magicka potion, Riekling Lance, Robe, Robes, Scroll of Hellfire, Signet ring, Silver mace, Skooma pipe, Slaughterfish Scales, Snow Bear Pelt, Snow Wolf Pelt, Studded leather armor, Telvanni bonemold armor, Throwing knife, Throwing star, Verminous Fabricant Elixir, Walking staff, Wolf Pelt, Work clothes, Writ, Yagrum's Key"`,
    );
  });
});
