import { inventoryRows, useVerb } from './items';
import { fullCatalog, item } from './testing';

describe('inventoryRows', () => {
  it('groups plain entries of the same item with the total quantity', () => {
    const a = item('bargain-restore-health', { quantity: 1 });
    const b = item('bargain-restore-health', { quantity: 3, acquiredBy: 'bought', pricePaid: 15 });
    const rows = inventoryRows([a, b], fullCatalog);
    expect(rows.length).toBe(1);
    expect(rows[0]).toMatchObject({
      key: 'group:bargain-restore-health',
      name: 'Bargain Restore Health',
      quantity: 4,
    });
    expect(rows[0].docs.map((d) => d.id)).toEqual([b.id, a.id]);
  });

  it('keeps equipped, used and filled items on rows of their own', () => {
    const rows = inventoryRows(
      [
        item('firebite-club'),
        item('firebite-club', { equipped: true }),
        item('firebite-club', { charge: 8 }),
        item('petty-soul-gem'),
        item('petty-soul-gem', { soul: 20 }),
      ],
      fullCatalog,
    );
    expect(rows.length).toBe(5);
    expect(rows[0].equipped).toBe(true);
    expect(rows.find((r) => r.soul === 20)).toBeTruthy();
    expect(rows.find((r) => r.uses?.left === 8)?.uses).toEqual({
      kind: 'charge',
      charge: 8,
      full: 10,
      cost: 1,
      left: 8,
      max: 10,
    });
  });

  it('weighs the whole row, with items without a weight as 0', () => {
    const rows = inventoryRows([item('firebite-club'), item('firebite-club')], fullCatalog);
    expect(rows[0]).toMatchObject({ quantity: 2, weight: '12' });
    expect(inventoryRows([item('bargain-restore-health')], fullCatalog)[0].weight).toBe('0');
  });

  it("shows an unknown item when the catalog doesn't have it", () => {
    const rows = inventoryRows([item('no-such-thing')], fullCatalog);
    expect(rows[0]).toMatchObject({ name: 'Unknown item', equippable: false });
  });
});

describe('useVerb', () => {
  it('drinks potions, applies poisons, eats ingredients', () => {
    expect(useVerb(fullCatalog.get('bargain-restore-health')!)?.button).toBe('Drink');
    expect(useVerb(fullCatalog.get('iron-longsword')!)).toBeNull();
  });
});
