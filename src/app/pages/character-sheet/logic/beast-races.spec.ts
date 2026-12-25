import racesJson from '../../../../../public/data/races.json';
import { Character, CustomItem, RacesData, WithId } from '../../../models';
import { equipProblem, usableProblem } from '../../../rules/equipment';
import { proficiencies } from '../../../rules/proficiencies';
import { withCustomEntries } from '../../../rules/custom-items';
import { deriveSheet, SheetState } from './derive';
import { inventoryRows } from './items';
import { fullCatalog, item, sheetData, stateOf, testOf, testWarrior } from './testing';

/** Argonians and Khajiit (Basic Rules): no boots, shoes or closed helmets. */

const warriorClass = sheetData.classes.find((c) => c.id === 'warrior')!;
const profsOf = (beast: boolean) =>
  proficiencies({
    cls: warriorClass,
    subclass: null,
    level: 1,
    chosenSkills: [],
    expertiseSkills: [],
    modifiers: [],
    beast,
  });
const beast = profsOf(true);
const entry = (id: string) => fullCatalog.get(id)!;
const all = [...fullCatalog.values()];
const view = (
  c: WithId<Character>,
  items: ReturnType<typeof item>[],
  state: SheetState = stateOf(c),
  catalog = fullCatalog,
) => deriveSheet(c, state, items, sheetData, catalog);
const worn = (id: string) => ({ ...item(id, { equipped: true }), id });

/** Every open helmet: the base ones, then the enchanted and unique ones. */
const OPEN = [
  'adamantium:helm',
  'bear:helm',
  'dreugh:helm',
  'glass:helm',
  'imperial-chain:helm',
  'imperial-dragonscale:helm',
  'imperial-newtscale:helm',
  'imperial-silver:helm',
  'imperial-steel:helm',
  'imperial-studded-leather:helm',
  'imperial-templar:helm',
  'netch-leather:helm',
  'nordic-fur:helm',
  'nordic-mail:helm',
  'nordic-ringmail:helm',
  'nordic-trollbone:helm',
  'stalhrim-ice:helm',
  'wolf:helm',
  'bloodworm-helm', // Nordic Trollbone
  'helm-of-graff-the-white', // Imperial Steel
  'helm-of-holy-fire', // Dreugh
  'helm-of-oreyn-bearclaw',
  'the-icecap', // Nordic Fur
];
const CLOSED = [
  'boiled-netch-leather:helm',
  'bonemold:helm',
  'chitin:helm',
  'daedric:helm',
  'dark-brotherhood:helm',
  'dwemer:helm',
  'ebony:helm',
  'her-hands:helm',
  'indoril:helm',
  'iron:helm',
  'nordic-iron:helm',
  'orcish:helm',
  'royal-guard:helm',
  'steel:helm',
  'demon-cephalopod',
  'demon-helm',
  'demon-mole-crab',
  'devil-cephalopod-helm',
  'devil-helm',
  'devil-mole-crab-helm',
  'fiend-helm',
  'gothrens-cephalopod-helm',
  'helm-of-wounding', // Dwemer
  'masque-of-clavicus-vile',
  'merisan-helm', // Chitin
  'sarano-ebony-helm', // Ebony
  'storm-helm', // Bonemold
  'velothian-helm', // Chitin
];

describe('Argonians and Khajiit', () => {
  it('are the only races with the restriction, as their text says', () => {
    const races = (racesJson as unknown as RacesData).races;
    expect(races.filter((r) => r.beast).map((r) => r.id)).toEqual(['argonian', 'khajiit']);
    for (const r of races) expect(r.restrictions.length > 0).toBe(!!r.beast);
  });

  it('pins every open and closed helmet', () => {
    const helms = all.filter((e) => e.armor?.slot === 'helm');
    const ids = (open: boolean) => helms.filter((e) => e.armor!.open === open).map((e) => e.id);
    expect(ids(true).sort()).toEqual([...OPEN].sort());
    expect(ids(false).sort()).toEqual([...CLOSED].sort());
  });

  it('refuses closed helmets, and allows open ones the class can wear', () => {
    for (const e of all.filter((x) => x.armor?.slot === 'helm')) {
      const refused = usableProblem(e, beast) === "Argonians and Khajiit can't wear closed helmets";
      expect(refused, e.id).toBe(!e.armor!.open);
      expect(usableProblem(e, profsOf(false)) ?? '', e.id).not.toContain('Argonians');
    }
  });

  it('refuses all boots and shoes, enchanted and unique ones too, and nothing else', () => {
    const feet = all.filter((e) => e.armor?.slot === 'boots' || e.clothingSlot === 'shoes');
    expect(feet.map((e) => e.id)).toEqual(
      expect.arrayContaining([
        'boots-of-blinding-speed',
        'boots-of-the-apostle',
        'ten-pace-boots',
        'shoes-of-st-rilms',
        'common-shoes',
      ]),
    );
    for (const e of feet) {
      expect(usableProblem(e, beast), e.id).toMatch(
        /^Argonians and Khajiit can't wear (boots|shoes)$/,
      );
    }
    for (const e of all) {
      if (feet.includes(e) || e.armor?.slot === 'helm') continue;
      expect(usableProblem(e, beast), e.id).toBe(usableProblem(e, profsOf(false)));
    }
  });

  it('gives the reason when equipping', () => {
    expect(equipProblem([], item('iron:boots'), fullCatalog, beast)).toBe(
      "Argonians and Khajiit can't wear boots",
    );
    expect(equipProblem([], item('nordic-fur:helm'), fullCatalog, beast)).toBeNull();
  });

  it('ignores what is already equipped, enchantments too, and says why', () => {
    const c = testWarrior({ raceId: 'argonian' });
    const items = ['iron:boots', 'iron:helm', 'boots-of-blinding-speed'].map(worn);
    const bare = view(c, []);
    const v = view(c, items);
    expect(v.ac.armorPoints).toBe(0);
    expect(v.mods.speed).toBe(bare.mods.speed);
    expect(v.wornEnchantments).toEqual([]);
    const rows = inventoryRows(items, fullCatalog, beast);
    expect(rows.every((r) => r.unusable?.startsWith('Argonians and Khajiit'))).toBe(true);
    // Everyone else wears them.
    expect(view(testWarrior({ raceId: 'imperial' }), items).ac.armorPoints).toBeGreaterThan(0);
  });

  it('keep the full Bound Armor (Spellbook: any character can wear it)', () => {
    const c = testWarrior({ raceId: 'khajiit' });
    const state = {
      ...stateOf(c),
      effects: [
        {
          id: 'b',
          target: 'bound' as const,
          bound: 'armor' as const,
          source: 'Bound Armor',
          duration: '',
        },
      ],
    };
    expect(view(c, [], state).ac.armorPoints).toBe(80);
  });

  it('custom helmets: open only when the DM says so; older ones count as closed', () => {
    const helm = (open?: boolean): CustomItem => ({
      name: 'Hood of Scales',
      category: 'armor',
      description: '',
      weight: 1,
      price: null,
      enchantment: null,
      stats: {
        slot: 'helm',
        type: 'Light',
        armorPoints: 10,
        material: null,
        rating: null,
        durability: null,
        ...(open === undefined ? {} : { open }),
      },
    });
    const c = testWarrior({ raceId: 'argonian' });
    const points = (open?: boolean) => {
      const items = [item('custom-item', { equipped: true, custom: helm(open) })];
      const catalog = withCustomEntries(fullCatalog, items, new Map());
      return view(c, items, stateOf(c), catalog).ac.armorPoints;
    };
    expect([points(true), points(false), points()]).toEqual([10, 0, 0]);
  });
});

describe('the Block reaction', () => {
  const block = (v: ReturnType<typeof view>) => v.exertions.find((e) => e.id === 'block');

  it('needs a shield the character can use; a bound one works for anyone', () => {
    const mage = testOf('mage', 'imperial', 1);
    expect(block(view(testWarrior(), [worn('netch-leather-shield')]))).toMatchObject({
      label: 'Block',
      cost: 1,
    });
    expect(block(view(mage, [worn('netch-leather-shield')]))).toBeUndefined();
    const state = {
      ...stateOf(mage),
      effects: [
        {
          id: 'b',
          target: 'bound' as const,
          bound: 'shield' as const,
          source: 'Bound Shield',
          duration: '',
        },
      ],
    };
    const v = view(mage, [], state);
    expect(block(v)?.label).toBe('Block');
    expect(v.block!.parts[0]).toEqual({ label: 'Agi', value: v.mods.agility });
  });
});
