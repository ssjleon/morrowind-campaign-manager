import { CreatureView } from '../../../campaigns/creatures';
import {
  groupOf,
  moveTo,
  placeByValue,
  playerAddPlan,
  sortedEntries,
} from '../../../campaigns/initiative-order';
import { editEntry } from '../../../campaigns/encounter-actions';
import { InitiativeEntry, WithId } from '../../../models';
import { planCreatures } from './creature-order';

type Entry = WithId<InitiativeEntry>;
const owner = { id: 'a', ownerId: 'alice', name: 'Manami' };
const person = (id: string, value: number, order: number): Entry => ({
  id,
  kind: 'character',
  characterId: id,
  ownerId: id,
  name: id,
  value,
  order,
  dmSet: false,
  updatedAt: null,
});
const pet = (
  id: string,
  value: number,
  order: number,
  bar = 100,
  mark: { collapsed?: boolean } = {},
): Entry => ({
  ...mark,
  id: `a~${id}`,
  kind: 'creature',
  characterId: 'a',
  ownerId: 'alice',
  creature: 'Scamp',
  name: 'Scamp (Manami)',
  bar,
  color: 'daedra',
  value,
  order,
  updatedAt: null,
});
const view = (id: string, bar = 100, collapsed = false): CreatureView =>
  ({
    effect: { id, name: 'Scamp', color: 'daedra' },
    name: 'Scamp (Manami)',
    stats: { bar, pools: { collapsed } },
  }) as unknown as CreatureView;
const apply = (list: Entry[], orders: Record<string, number>) =>
  sortedEntries(list.map((e) => (e.id in orders ? { ...e, order: orders[e.id] } : e))).map(
    (e) => e.id,
  );
const NONE = { add: [], bars: [], remove: [] };

describe('planCreatures', () => {
  it('adds a creature right after its owner when it appears, with the owner’s number', () => {
    const list = [person('b', 20, 1), person('a', 12, 2), person('c', 5, 3)];
    const first = planCreatures(list, owner, [], null);
    expect(first.writes).toEqual(NONE);
    const { writes } = planCreatures(list, owner, [view('x')], first.memory);
    expect(writes.add).toEqual([
      {
        id: 'a~x',
        characterId: 'a',
        ownerId: 'alice',
        creature: 'Scamp',
        name: 'Scamp (Manami)',
        bar: 100,
        color: 'daedra',
        value: 12,
        order: 2.5,
      },
    ]);
  });

  it('a second one goes after the first', () => {
    const list = [person('a', 12, 2), pet('x', 12, 2.5), person('c', 5, 3)];
    const { memory } = planCreatures(list, owner, [view('x')], null);
    const { writes } = planCreatures(list, owner, [view('x'), view('y')], memory);
    expect(writes.add.map((a) => [a.id, a.order])).toEqual([['a~y', 2.75]]);
  });

  it('joins with its owner, and again after the owner left and came back', () => {
    const out = planCreatures([person('c', 5, 3)], owner, [view('x')], null);
    expect(out.writes).toEqual(NONE);
    const joined = planCreatures([person('a', 12, 2)], owner, [view('x')], out.memory);
    expect(joined.writes.add).toHaveLength(1);
    const left = planCreatures([], owner, [view('x')], joined.memory);
    const back = planCreatures([person('a', 9, 2)], owner, [view('x')], left.memory);
    expect(back.writes.add).toHaveLength(1);
  });

  it('one the DM removed is not added again, also after a Health change', () => {
    const list = [person('a', 12, 2), pet('x', 12, 2.5)];
    const { memory } = planCreatures(list, owner, [view('x')], null);
    const gone = planCreatures([person('a', 12, 2)], owner, [view('x')], memory);
    expect(gone.writes).toEqual(NONE);
    const hurt = planCreatures([person('a', 12, 2)], owner, [view('x', 40)], gone.memory);
    expect(hurt.writes).toEqual(NONE);
    // Nor when the sheet is opened later.
    expect(planCreatures([person('a', 12, 2)], owner, [view('x')], null).writes).toEqual(NONE);
  });

  it('waits for the stat block before adding', () => {
    const list = [person('a', 12, 2)];
    const { memory } = planCreatures(list, owner, [], null);
    const waiting = { ...view('x'), stats: null };
    const wait = planCreatures(list, owner, [waiting], memory);
    expect(wait.writes).toEqual(NONE);
    expect(planCreatures(list, owner, [view('x')], wait.memory).writes.add).toHaveLength(1);
  });

  it('updates the bar once; an older second sheet does not write it back', () => {
    const list = [person('a', 12, 2), pet('x', 12, 2.5)];
    const { memory } = planCreatures(list, owner, [view('x')], null);
    const hurt = planCreatures(list, owner, [view('x', 40)], memory);
    expect(hurt.writes.bars).toEqual([{ id: 'a~x', bar: 40 }]);
    // The other tab still thinks 100, and sees the new bar arrive.
    const other = [person('a', 12, 2), pet('x', 12, 2.5, 40)];
    expect(planCreatures(other, owner, [view('x')], memory).writes).toEqual(NONE);
  });

  it('writes the Collapsed mark when it changes, and only then', () => {
    const list = [person('a', 12, 2), pet('x', 12, 2.5)];
    const { memory } = planCreatures(list, owner, [view('x')], null);
    const down = planCreatures(list, owner, [view('x', 100, true)], memory);
    expect(down.writes.bars).toEqual([{ id: 'a~x', bar: 100, collapsed: true }]);
    // Sent once, also before the order shows it.
    expect(planCreatures(list, owner, [view('x', 100, true)], down.memory).writes).toEqual(NONE);
    const marked = [person('a', 12, 2), pet('x', 12, 2.5, 100, { collapsed: true })];
    // Hurt while Collapsed: the mark isn't written again.
    const hurt = planCreatures(marked, owner, [view('x', 40, true)], down.memory);
    expect(hurt.writes.bars).toEqual([{ id: 'a~x', bar: 40 }]);
    const up = planCreatures(marked, owner, [view('x')], down.memory);
    expect(up.writes.bars).toEqual([{ id: 'a~x', bar: 100, collapsed: false }]);
    // A second sheet that hasn't heard of it doesn't write it back.
    expect(planCreatures(marked, owner, [view('x')], memory).writes).toEqual(NONE);
  });

  it('a creature that joins while Collapsed comes with the mark', () => {
    const { memory } = planCreatures([person('a', 12, 2)], owner, [], null);
    const { writes } = planCreatures([person('a', 12, 2)], owner, [view('x', 100, true)], memory);
    expect(writes.add).toMatchObject([{ id: 'a~x', collapsed: true }]);
  });

  it('removes what this sheet dismissed and orphans, never another tab’s new creature', () => {
    const list = [person('a', 12, 2), pet('x', 12, 2.5)];
    const { memory } = planCreatures(list, owner, [view('x')], null);
    expect(planCreatures(list, owner, [], memory).writes.remove).toEqual(['a~x']);
    expect(planCreatures(list, owner, [], null).writes.remove).toEqual(['a~x']);
    const empty = planCreatures([person('a', 12, 2)], owner, [], null);
    expect(planCreatures(list, owner, [], empty.memory).writes).toEqual(NONE);
  });
});

describe('creatures move with their owner', () => {
  const list = [
    person('b', 20, 1),
    person('a', 12, 2),
    pet('x', 12, 2.5),
    person('c', 5, 3),
    person('d', 1, 4),
  ];

  it('only those directly behind it', () => {
    expect(groupOf(list, 'a')).toEqual(['a', 'a~x']);
    expect(groupOf(list, 'a~x')).toEqual(['a~x']);
    const apart = list.map((e) => (e.id === 'a~x' ? { ...e, order: 9 } : e));
    expect(groupOf(apart, 'a')).toEqual(['a']);
  });

  it('up, down (past its own creature) and by dragging', () => {
    expect(apply(list, moveTo(list, 'a', 0))).toEqual(['a', 'a~x', 'b', 'c', 'd']);
    expect(apply(list, moveTo(list, 'a', 2))).toEqual(['b', 'c', 'a', 'a~x', 'd']);
    expect(apply(list, moveTo(list, 'a', 4))).toEqual(['b', 'c', 'd', 'a', 'a~x']);
    // Alone: the DM may put a creature anywhere.
    expect(apply(list, moveTo(list, 'a~x', 0))).toEqual(['a~x', 'b', 'a', 'c', 'd']);
  });

  it('moving past another character passes its creatures too', () => {
    // Down past a: not between a and its creature. Up from below: above a.
    expect(apply(list, moveTo(list, 'b', 1))).toEqual(['a', 'a~x', 'b', 'c', 'd']);
    expect(apply(list, moveTo(list, 'c', 2))).toEqual(['b', 'c', 'a', 'a~x', 'd']);
    // A character with a creature of its own.
    const other = { ...pet('y', 5, 3.5), id: 'c~y', characterId: 'c', ownerId: 'c' } as Entry;
    const two = [...list, other];
    expect(apply(two, moveTo(two, 'a', 2))).toEqual(['b', 'c', 'c~y', 'a', 'a~x', 'd']);
    expect(apply(two, moveTo(two, 'c', 2))).toEqual(['b', 'c', 'c~y', 'a', 'a~x', 'd']);
    // Between two creatures of a: only its own creatures.
    const pair = [...list, pet('z', 12, 2.7)];
    expect(apply(pair, moveTo(pair, 'a~z', 2))).toEqual(['b', 'a', 'a~z', 'a~x', 'c', 'd']);
    expect(apply(pair, moveTo(pair, 'd', 3))).toEqual(['b', 'd', 'a', 'a~x', 'a~z', 'c']);
  });

  it('nothing below: moving down does nothing', () => {
    const end = list.slice(0, 3);
    expect(moveTo(end, 'a', 2)).toEqual({});
  });

  it('renumbers everyone when the gap is used up', () => {
    const tight = [person('b', 9, 1), person('c', 8, 1 + 1e-7), person('a', 5, 2), pet('x', 5, 3)];
    expect(apply(tight, moveTo(tight, 'a', 1))).toEqual(['b', 'a', 'a~x', 'c']);
  });

  it('a new number moves both and gives the creature the number', () => {
    const changes = editEntry(list, 'a', { value: 25 });
    expect(apply(list, placeByValue(list, 'a', 25))).toEqual(['a', 'a~x', 'b', 'c', 'd']);
    const x = changes
      .filter((c) => c.id === 'a~x')
      .reduce((all, c) => ({ ...all, ...c.entry }), {});
    expect(x).toMatchObject({ value: 25 });
  });

  it('the player rolling again takes them along', () => {
    const plan = playerAddPlan(list, 'a', 3);
    if (plan.kind !== 'replace') throw new Error(plan.kind);
    const orders = { a: plan.order, 'a~x': plan.creatures![0].order };
    expect(apply(list, orders)).toEqual(['b', 'c', 'a', 'a~x', 'd']);
  });
});
