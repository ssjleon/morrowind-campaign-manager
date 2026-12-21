import { Character, InventoryItem, WithId } from '../../../models';
import { withCustomEntries } from '../../../rules/custom-items';
import { InventoryCommit, InventoryResult, longRestCharges } from './armory-actions';
import { deriveSheet, RepairView, SheetState } from './derive';
import { damageItem, paySmith, repairItem, smithPrice } from './durability-actions';
import { inventoryRows } from './items';
import {
  fullCatalog,
  historyTo,
  item,
  sheetData,
  stateOf,
  testBarbarian,
  testWarrior,
} from './testing';

const NONE: RepairView = {
  neverFails: null,
  freeOnShortRest: null,
  bonusAction: null,
  armorFloor: null,
};
const HAMMER = 'journeymans-armorers-hammer';
const entry = (id: string) => fullCatalog.get(id)!;
const view = (
  character: WithId<Character>,
  items: WithId<InventoryItem>[] = [],
  state: Partial<SheetState> = {},
) => deriveSheet(character, { ...stateOf(character), ...state }, items, sheetData, fullCatalog);

function commitOf(result: InventoryResult | ReturnType<typeof repairItem>): InventoryCommit {
  if ('problem' in result) throw new Error(result.problem);
  return result.commit;
}

const damage = (
  doc: WithId<InventoryItem>,
  amount: number,
  more: Partial<Parameters<typeof damageItem>[0]> = {},
) =>
  damageItem({
    entry: entry(doc.catalogId),
    item: doc,
    amount,
    source: null,
    repair: NONE,
    poisons: {},
    characterName: 'Manami',
    ...more,
  });

const repair = (
  doc: WithId<InventoryItem>,
  check: number,
  more: Partial<Parameters<typeof repairItem>[0]> = {},
) =>
  repairItem({
    entry: entry(doc.catalogId),
    item: doc,
    tool: entry(HAMMER),
    toolDoc: item(HAMMER),
    check,
    shortRest: false,
    repair: NONE,
    characterName: 'Manami',
    ...more,
  });

describe('damageItem', () => {
  it('lowers the durability and names the source', () => {
    const c = commitOf(damage(item('steel:cuirass'), 100, { source: 'Armor Eater' }));
    expect(c.update![0].change).toEqual({ durability: 350 });
    expect(c.log.text).toBe("Manami's Steel Cuirass lost 100 durability (Armor Eater): 350/450");
  });

  it('breaking unequips it and wipes its poison, and leaves the charge alone', () => {
    const axe = item('shockbite-war-axe', { equipped: true, charge: 4, durability: 50 });
    const poison = { name: 'Bargain Poison', effects: [], dc: 10 };
    const c = commitOf(damage(axe, 100, { poisons: { [axe.id]: poison, other: poison } }));
    expect(c.update![0].change).toEqual({ durability: 0, equipped: false });
    expect(c.poisons).toEqual({ other: poison });
    expect(c.log.text).toContain('lost 50 durability: it broke and is unequipped');
    expect(c.log.text).toContain('Bargain Poison on it is wiped off');
  });

  it('refuses a bad amount, a broken item and one without durability', () => {
    expect(damage(item('steel:cuirass'), 0)).toHaveProperty('problem');
    expect(damage(item('steel:cuirass'), 1.5)).toHaveProperty('problem');
    expect(damage(item('steel:cuirass', { durability: 0 }), 5)).toHaveProperty('problem');
    expect(damage(item('goldbrand'), 100)).toEqual({ problem: 'Goldbrand has no durability' });
  });
});

describe('a broken item on the sheet', () => {
  it('gives no AC and no attack; a damaged one works normally', () => {
    const warrior = testWarrior();
    const gear = (durability: number) => [
      item('steel:cuirass', { equipped: true, durability }),
      item('iron-longsword', { equipped: true, durability }),
      item('steel-shield', { equipped: true, durability }),
    ];
    const full = view(warrior, gear(300));
    expect(full.attacks[0].durability).toEqual({ current: 300, full: 800, broken: false });
    expect(full.ac.pieces[0].durability?.current).toBe(300);
    expect(full.ac.shield?.durability?.current).toBe(300);
    const broken = view(warrior, gear(0));
    expect(broken.ac.pieces).toEqual([]);
    expect(broken.ac.shield).toBeNull();
    expect(broken.ac.total).toBe(view(warrior).ac.total);
    expect(broken.attacks.map((a) => a.weapon.name)).not.toContain('Iron Longsword');
  });

  it('damaged items and opened tools are rows of their own', () => {
    const rows = inventoryRows(
      [
        item('iron-longsword'),
        item('iron-longsword'),
        item('iron-longsword', { durability: 10 }),
        item(HAMMER, { quantity: 2 }),
        item(HAMMER, { usesSpent: 5 }),
      ],
      fullCatalog,
    );
    expect(rows.filter((r) => r.name === 'Iron Longsword').map((r) => r.quantity)).toEqual([2, 1]);
    expect(rows.flatMap((r) => (r.toolUses ? [r.toolUses.left] : []))).toEqual([20, 15]);
  });

  it('a long rest does not give tool uses back', () => {
    const tool = item(HAMMER, { usesSpent: 5 });
    expect(longRestCharges([tool], (i) => fullCatalog.get(i.catalogId), true)).toBeNull();
  });

  it('homemade items have the durability of their base item', () => {
    const sword = item('iron-longsword', {
      customName: 'Ember',
      durability: 200,
      customEnchantment: {
        kind: 'strikes',
        spells: [{ spellId: 'firebite', magnitude: null, duration: null }],
        fullCharge: 100,
        costPerUse: 10,
        saveDC: 12,
        spellAttack: 4,
      },
    });
    const spells = new Map(sheetData.spells.spells.map((s) => [s.id, s]));
    const [row] = inventoryRows([sword], withCustomEntries(fullCatalog, [sword], spells));
    expect(row.name).toBe('Ember');
    expect(row.durability).toEqual({ current: 200, full: 800, broken: false });
  });
});

describe('repairItem', () => {
  const cuirass = () => item('steel:cuirass', { durability: 350 });

  it("the book's example: 13 + 4 = 17 × 10 = 170, back to full, 19 uses left", () => {
    const tool = item(HAMMER);
    const result = repair(cuirass(), 17, { toolDoc: tool });
    const c = commitOf(result);
    expect(result).toMatchObject({ restored: 100 });
    expect(c.update!.map((u) => u.change)).toEqual([{ durability: null }, { usesSpent: 1 }]);
    expect(c.log.text).toBe(
      "Manami repaired Steel Cuirass with Journeyman's Armorer's Hammer: 17 × 10 = 170, durability 350 → 450/450 (19 of 20 uses left)",
    );
  });

  it('a proficient character with Str +2 has +4 before fatigue', () => {
    const warrior = testWarrior();
    const parts = view(warrior).skills.find((s) => s.skill.id === 'armorer')!.parts;
    const value = (label: string) => parts.find((p) => p.label === label)?.value;
    expect(value('Prof')).toBe(2);
    expect(value('Str')).toBe(view(warrior).mods.strength);
  });

  it('9 or less restores nothing but spends the use; the last use removes the tool', () => {
    const tool = item(HAMMER, { usesSpent: 19 });
    const c = commitOf(repair(cuirass(), 9, { toolDoc: tool }));
    expect(c.update).toEqual([]);
    expect(c.remove).toEqual([tool.id]);
    expect(c.log.text).toContain('failed to repair Steel Cuirass');
    expect(c.log.text).toContain('is used up');
  });

  it('refuses an undamaged item', () => {
    expect(repair(item('steel:cuirass'), 17)).toEqual({ problem: "Steel Cuirass isn't damaged" });
  });

  it('Armor Training (Warrior 10): never fails, and a short rest spends no use', () => {
    const at = (level: number) =>
      view(testWarrior({ level, levelHistory: historyTo(level) })).repair;
    expect(at(9)).toEqual(NONE);
    const training = at(10);
    expect(training).toMatchObject({
      neverFails: 'Armor Training',
      freeOnShortRest: 'Armor Training',
    });
    const low = commitOf(repair(cuirass(), 5, { repair: training }));
    expect(low.update!.map((u) => u.change)).toEqual([{ durability: 400 }, { usesSpent: 1 }]);
    const rest = commitOf(repair(cuirass(), 5, { repair: training, shortRest: true }));
    expect(rest.update!.map((u) => u.change)).toEqual([{ durability: 400 }]);
    expect(rest.remove).toEqual([]);
    expect(rest.log.text).toContain('no use spent, Armor Training');
    // Without the feature the short rest option changes nothing.
    expect(commitOf(repair(cuirass(), 5, { shortRest: true })).update).toHaveLength(1);
  });
});

describe('Stronghold Smith (Ironclad 9)', () => {
  const ironclad = (level: number) =>
    testBarbarian(level, { levelHistory: historyTo(level, { 3: { subclassId: 'ironclad' } }) });

  it('armor stops at 1 while conscious; weapons and shields still break', () => {
    const smith = view(ironclad(9)).repair;
    expect(view(ironclad(8)).repair).toEqual(NONE);
    expect(smith).toMatchObject({
      bonusAction: 'Stronghold Smith',
      armorFloor: { value: 1, label: 'Stronghold Smith' },
    });
    const armor = item('steel:cuirass', { equipped: true, durability: 50 });
    const c = commitOf(damage(armor, 100, { repair: smith }));
    expect(c.update![0].change).toEqual({ durability: 1 });
    expect(c.log.text).toContain('held there by Stronghold Smith');
    expect(damage(item('steel:cuirass', { durability: 1 }), 100, { repair: smith })).toEqual({
      problem: 'Stronghold Smith: Steel Cuirass stays at 1 durability',
    });
    for (const id of ['iron-longsword', 'steel-shield']) {
      const broke = commitOf(damage(item(id, { durability: 50 }), 100, { repair: smith }));
      expect(broke.update![0].change, id).toEqual({ durability: 0 });
    }
  });

  it('does not protect at 0 Health', () => {
    const resources = { health: 0, magicka: 0, fatigue: 5, hitDiceSpent: 0 };
    const down = view(ironclad(9), [], { resources }).repair;
    expect(down.armorFloor).toBeNull();
    expect(down.bonusAction).toBe('Stronghold Smith');
    const c = commitOf(damage(item('steel:cuirass', { durability: 50 }), 100, { repair: down }));
    expect(c.update![0].change).toEqual({ durability: 0 });
  });
});

describe('paySmith', () => {
  it('restores to full and takes the gold', () => {
    const doc = item('iron-longsword', { durability: 0 });
    expect(smithPrice(entry('iron-longsword'), doc, 40)).toBe(10);
    const input = { entry: entry('iron-longsword'), item: doc, price: 40, characterName: 'Manami' };
    const c = commitOf(paySmith({ ...input, gold: 12 }));
    expect(c.gold).toBe(2);
    expect(c.update![0].change).toEqual({ durability: null });
    expect(c.log.text).toBe(
      'Manami paid a smith 10 gold to repair Iron Longsword: durability 0 → 800/800',
    );
    expect(paySmith({ ...input, gold: 9 })).toEqual({
      problem: 'Not enough gold: costs 10, you have 9',
    });
  });
});
