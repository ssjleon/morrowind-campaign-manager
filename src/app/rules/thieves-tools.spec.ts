import { InventoryItem, WithId } from '../models';
import { fullCatalog } from '../pages/character-sheet/logic/testing';
import { toolUses } from './durability';
import {
  dcOfSource,
  LEVELS_OF_TRAPS,
  lockDC,
  spendPick,
  thiefJob,
  thiefOutcome,
  trapDC,
} from './thieves-tools';

const get = (id: string) => fullCatalog.get(id)!;
const doc = (usesSpent: number, quantity = 1) =>
  ({ id: 'p', quantity, usesSpent }) as WithId<InventoryItem>;

describe('DCs (Armory, Thieves’ Tools)', () => {
  it('a lock: 5 + level ÷ 5, rounded down, as the book’s table', () => {
    // Simple 1-20: 5-9, Average 21-40: 9 (10)-13, Good 41-60: 13-17, Strong -21, Masterwork -25.
    expect([1, 4, 5, 20, 40, 60, 80, 99, 100].map(lockDC)).toEqual([
      5, 5, 6, 9, 13, 17, 21, 24, 25,
    ]);
  });

  it('a trap: by its spell, Novice 10 to Master 18', () => {
    expect(LEVELS_OF_TRAPS.map(trapDC)).toEqual([10, 12, 14, 16, 18]);
  });

  it('checks what was typed', () => {
    expect(dcOfSource({ from: 'none' })).toEqual({ dc: null });
    expect(dcOfSource({ from: 'typed', dc: 14 })).toEqual({ dc: 14 });
    expect(dcOfSource({ from: 'lock', level: 50 })).toEqual({ dc: 15 });
    expect(dcOfSource({ from: 'trap', level: 'Expert' })).toEqual({ dc: 16 });
    for (const n of [NaN, 0, 101, 1.5])
      expect(dcOfSource({ from: 'lock', level: n })).toHaveProperty('problem');
    for (const n of [NaN, 0, 41, 1.5])
      expect(dcOfSource({ from: 'typed', dc: n })).toHaveProperty('problem');
  });
});

it('meeting the DC succeeds; only a trap failed by 5 or more goes off', () => {
  expect(thiefOutcome('trap', 14, 14)).toEqual({ success: true, goesOff: false });
  expect(thiefOutcome('trap', 10, 14)).toEqual({ success: false, goesOff: false });
  expect(thiefOutcome('trap', 9, 14)).toEqual({ success: false, goesOff: true });
  expect(thiefOutcome('lock', 1, 14)).toEqual({ success: false, goesOff: false });
  expect(thiefOutcome('trap', 1, null)).toEqual({ success: null, goesOff: false });
});

describe('the tools', () => {
  it('lockpicks open locks, probes disarm traps', () => {
    expect(thiefJob(get('masters-lockpick'))).toBe('lock');
    expect(thiefJob(get('grandmasters-pick'))).toBe('lock');
    expect(thiefJob(get('bent-probe'))).toBe('trap');
    expect(thiefJob(get('journeymans-armorers-hammer'))).toBeNull();
  });

  it('the Skeleton Key: 50 uses, 1,000 gold, always succeeds', () => {
    expect(get('skeleton-key')).toMatchObject({
      price: 1000,
      rarity: 'artifact',
      pick: { uses: 50, always: true },
    });
    expect([...fullCatalog.values()].filter((e) => e.pick?.always)).toHaveLength(1);
  });

  it('each try is a use; the last one breaks it; Light Fingers keeps it', () => {
    const pick = get('apprentices-lockpick');
    expect(toolUses(pick, doc(3))).toEqual({ left: 22, max: 25 });
    expect(spendPick(pick, doc(0), false)).toMatchObject({
      update: [{ id: 'p', change: { usesSpent: 1 } }],
      text: '24 of 25 uses left',
    });
    expect(spendPick(pick, doc(24), false)).toMatchObject({
      remove: ['p'],
      text: "the Apprentice's Lockpick breaks",
    });
    expect(spendPick(pick, doc(24, 3), false).update).toEqual([
      { id: 'p', change: { quantity: 2, usesSpent: 0 } },
    ]);
    expect(spendPick(pick, doc(3), true)).toMatchObject({ update: [], remove: [] });
  });
});
