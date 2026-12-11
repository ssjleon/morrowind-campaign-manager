import { Character, InventoryItem } from '../../../models';
import { damagePool, takeLongRest, takeShortRest } from './actions';
import { meditationItemChange, meditationItems } from './armory-actions';
import { deriveSheet, SheetState, SheetView } from './derive';
import { endFeature, useFeature } from './feature-actions';
import { inventoryPatch } from './inventory-write';
import { fullCatalog, historyTo, item, sheetData, stateOf, testCharacter } from './testing';

const view = (c: Character, state: SheetState): SheetView => deriveSheet(c, state, [], sheetData);

function ok<T extends object>(result: T | { problem: string }): T {
  if ('problem' in result) throw new Error(`Unexpected problem: ${result.problem}`);
  return result;
}

describe('Meditation (Mage 2)', () => {
  const mage4 = testCharacter({}, { level: 4, levelHistory: historyTo(4) });
  const low: SheetState = {
    ...stateOf(mage4),
    resources: { health: 5, magicka: 10, fatigue: 1, hitDiceSpent: 0 },
  };
  const v = view(mage4, low);

  it('is a power gained at level 2, once per long rest, during a short rest', () => {
    const meditation = v.features.find((f) => f.id === 'meditation')!;
    expect(meditation).toMatchObject({
      key: 'feature:meditation',
      kind: 'power',
      action: 'shortRest',
      uses: { max: 1, used: 0, left: 1, reset: 'long' },
    });
    const level1 = testCharacter();
    expect(view(level1, stateOf(level1)).features.some((f) => f.id === 'meditation')).toBe(false);
  });

  it('is refused outside a short rest', () => {
    expect(useFeature(low, v, 'feature:meditation')).toHaveProperty('problem');
  });

  it('level 4: a short rest with it gives 20 magicka (5 × level) and uses it', () => {
    const rest = ok(takeShortRest(low, v, [], { meditate: true }));
    expect(rest.state.resources!.magicka).toBe(30);
    expect(rest.state.powerUses['feature:meditation']).toBe(1);
    expect(rest.log.text).toContain('Meditation: Magicka 10 → 30');
  });

  it('never goes above the maximum', () => {
    const max = v.pools.magicka.max;
    const almost = { ...low, resources: { ...low.resources!, magicka: max - 3 } };
    const rest = ok(takeShortRest(almost, view(mage4, almost), [], { meditate: true }));
    expect(rest.state.resources!.magicka).toBe(max);
  });

  it('is refused a second time until a long rest', () => {
    const rest = ok(takeShortRest(low, v, [], { meditate: true }));
    const after = view(mage4, rest.state);
    expect(takeShortRest(rest.state, after, [], { meditate: true })).toEqual({
      problem: 'Meditation is used until your next long rest',
    });
    // A short rest does not bring it back; a long rest does.
    const again = ok(takeShortRest(rest.state, after, []));
    expect(again.state.powerUses['feature:meditation']).toBe(1);
    const long = ok(takeLongRest(rest.state, after));
    expect(long.state.powerUses['feature:meditation']).toBeUndefined();
  });

  it('The Atronach: no magicka, but the use is still spent', () => {
    const atronach = testCharacter(
      { birthsignId: 'the-atronach' },
      { level: 4, levelHistory: historyTo(4) },
    );
    const state = { ...stateOf(atronach), resources: low.resources };
    const rest = ok(takeShortRest(state, view(atronach, state), [], { meditate: true }));
    expect(rest.state.resources!.magicka).toBe(10);
    expect(rest.log.text).toContain('Meditation: no magicka (The Atronach)');
  });

  it('gives one carried enchanted item 1 use back, in the same batch as the rest', () => {
    const club = item('firebite-club', { charge: 7 });
    const full = item('firebite-dagger');
    const entryOf = (i: InventoryItem) => fullCatalog.get(i.catalogId);
    expect(meditationItems([club, full], entryOf).map((i) => i.item.id)).toEqual([club.id]);
    expect(meditationItemChange(club, entryOf(club))).toEqual({
      id: club.id,
      change: { charge: 8, usesSpent: 0 },
    });
    expect(meditationItemChange(full, entryOf(full))).toHaveProperty('problem');

    const rest = ok(takeShortRest(low, v, [], { meditate: true }));
    const patch = inventoryPatch({ update: [], state: rest.state, log: rest.log });
    expect(patch.resources!.magicka).toBe(30);
    expect(patch.powerUses!['feature:meditation']).toBe(1);
  });
});

describe('toggles', () => {
  const redguard = testCharacter({ raceId: 'redguard' });
  const state: SheetState = {
    ...stateOf(redguard),
    resources: { health: 4, magicka: 10, fatigue: 5, hitDiceSpent: 0 },
  };
  const before = view(redguard, state);

  it('Adrenaline Rush: on adds its Fortify effects and raises current Health with the max', () => {
    const on = ok(useFeature(state, before, 'race:Adrenaline Rush'));
    expect(on.state.activeFeatures).toEqual({ 'race:Adrenaline Rush': '' });
    expect(on.state.powerUses['race:Adrenaline Rush']).toBe(1);
    const after = view(redguard, on.state);
    const end = (v: SheetView) => v.attributes.find((a) => a.id === 'endurance')!;
    expect(end(after).fortify).toBe(end(before).fortify + 5);
    expect(after.pools.health.max).toBeGreaterThanOrEqual(before.pools.health.max + 20);
    expect(after.pools.health.current).toBe(24);
    expect(after.features.find((f) => f.key === 'race:Adrenaline Rush')!.on).toBe(true);
  });

  it('End removes the effects; a long rest ends every toggle', () => {
    const on = ok(useFeature(state, before, 'race:Adrenaline Rush'));
    const onView = view(redguard, on.state);
    const off = ok(endFeature(on.state, onView, 'race:Adrenaline Rush'));
    expect(off.state.activeFeatures).toEqual({});
    expect(view(redguard, off.state).pools.health.max).toBe(before.pools.health.max);
    expect(ok(takeLongRest(on.state, onView)).state.activeFeatures).toEqual({});
  });

  it('is refused once used until a long rest', () => {
    const on = ok(useFeature(state, before, 'race:Adrenaline Rush'));
    const off = ok(endFeature(on.state, view(redguard, on.state), 'race:Adrenaline Rush'));
    expect(useFeature(off.state, view(redguard, off.state), 'race:Adrenaline Rush')).toEqual({
      problem: 'Used up until your next long rest',
    });
  });

  it('Woad: +2 AC while on', () => {
    const nord = testCharacter({ raceId: 'nord' });
    const s = stateOf(nord);
    const v = view(nord, s);
    const on = ok(useFeature(s, v, 'race:Woad'));
    const after = view(nord, on.state);
    expect(after.ac.total).toBe(v.ac.total + 2);
    expect(after.ac.parts).toContainEqual({ label: 'Woad', value: 2 });
  });
});

describe('powers and temporary Health', () => {
  it("Mara's Gift: Health back to full, once per long rest", () => {
    const c = testCharacter({ birthsignId: 'the-ritual' });
    const s: SheetState = {
      ...stateOf(c),
      resources: { health: 1, magicka: 10, fatigue: 5, hitDiceSpent: 0 },
    };
    const v = view(c, s);
    const used = ok(useFeature(s, v, "birthsign:Mara's Gift"));
    expect(view(c, used.state).pools.health.current).toBe(v.pools.health.max);
  });

  it("Lover's Kiss: lose half your current fatigue, rounded up", () => {
    const c = testCharacter({ birthsignId: 'the-lover' });
    const s: SheetState = {
      ...stateOf(c),
      resources: { health: 5, magicka: 10, fatigue: 5, hitDiceSpent: 0 },
    };
    const v = view(c, s);
    const key = v.features.find((f) => f.id === 'lovers-kiss')!.key;
    const used = ok(useFeature(s, v, key));
    expect(used.state.resources!.fatigue).toBe(2);
  });

  it('damage takes temporary Health first; a long rest clears it', () => {
    const c = testCharacter();
    const s: SheetState = {
      ...stateOf(c),
      resources: { health: 9, magicka: 10, fatigue: 5, hitDiceSpent: 0 },
      tempHealth: 5,
    };
    const v = view(c, s);
    const hit = ok(damagePool(s, v, 'health', 8));
    expect(hit.state.tempHealth).toBe(0);
    expect(hit.state.resources!.health).toBe(6);
    expect(hit.log.detail).toContain('temporary Health took 5');
    expect(ok(takeLongRest(s, v)).state.tempHealth).toBe(0);
  });

  it('applies resistances by damage type (Dark Elf: fire resistance, half rounded down)', () => {
    const c = testCharacter({ raceId: 'dark-elf' });
    const s: SheetState = {
      ...stateOf(c),
      resources: { health: 9, magicka: 10, fatigue: 5, hitDiceSpent: 0 },
    };
    const v = view(c, s);
    const fire = ok(damagePool(s, v, 'health', 5, 'fire'));
    expect(fire.state.resources!.health).toBe(7);
    expect(ok(damagePool(s, v, 'health', 5, 'frost')).state.resources!.health).toBe(4);
  });
});
