import { CarryEffect, PlayEffect } from '../../../models';
import { addCarry, addEffect, removeEffect, takeLongRest } from './actions';
import { useCharge, useItem } from './armory-actions';
import { deriveSheet, SheetState } from './derive';
import {
  addGains,
  EffectTools,
  gainsOfPotion,
  gainsOfSpells,
  gainsOfUse,
  withItemGains,
} from './spell-effects';
import { fullCatalog, item, sheetData, stateOf, testCharacter } from './testing';

let ids = 0;
const tools: EffectTools = { roll: () => 3, newId: () => `e${++ids}` };
const spell = (id: string) => sheetData.spells.spells.find((s) => s.id === id)!;
const character = testCharacter({ raceId: 'imperial', birthsignId: 'the-lady' });
const base = stateOf(character);
const view = (state: SheetState, items = [] as ReturnType<typeof item>[]) =>
  deriveSheet(character, state, items, sheetData, fullCatalog);

function state(result: { state: SheetState } | { problem: string }): SheetState {
  if ('problem' in result) throw new Error(result.problem);
  return result.state;
}

describe('Feather and Burden on the sheet', () => {
  const strength = view(base).attributes.find((a) => a.id === 'strength')!.current;
  // Enough lead to sit exactly on the Burdened border: 50% of the capacity.
  const burden = Math.ceil(strength * 25 * 0.55);

  it('a Burden changes the tier and everything after it; removing it leaves nothing', () => {
    const before = view(base);
    const on = state(
      addCarry(base, { id: 'b', kind: 'burden', amount: burden, source: 'Ogre', duration: ' ' }),
    );
    const heavy = view(on);
    expect(before.encumbrance.tier).toBe('Light');
    expect(heavy.encumbrance).toMatchObject({ weight: 0, load: burden, tier: 'Heavy' });
    // Heavy: -1 on Agility rolls and in the AC.
    const agility = (v: typeof before) =>
      v.attributes.find((a) => a.id === 'agility')!.check.reduce((n, p) => n + p.value, 0);
    expect(agility(heavy)).toBe(agility(before) - 1);
    expect(on.effects[0]).toMatchObject({ duration: null, source: 'Ogre' });
    const off = state(removeEffect(on, heavy, 'b'));
    expect(off).toEqual(base);
    expect(view(off)).toEqual(before);
  });

  it('Feather + Burden together, and Overloaded halves movement until Feather is added', () => {
    let s = state(
      addCarry(base, { id: 'b', kind: 'burden', amount: strength * 20, source: 'Curse' }),
    );
    const full = view(base).movement;
    expect(view(s).encumbrance.tier).toBe('Overloaded');
    expect(view(s).movement).toBeLessThan(full);
    s = state(addCarry(s, { id: 'f', kind: 'feather', amount: strength * 60, source: 'Scroll' }));
    expect(view(s).encumbrance.tier).toBe('Light');
    expect(view(s).movement).toBe(full);
  });

  it('refuses a missing source or amount, and a 51st effect', () => {
    const add = (amount: number, source: string, from = base) =>
      addCarry(from, { id: 'x', kind: 'burden', amount, source });
    expect(add(5, ' ')).toHaveProperty('problem');
    expect(add(1.5, 'Ogre')).toHaveProperty('problem');
    const effects: PlayEffect[] = Array.from({ length: 50 }, (_, i) => ({
      id: `${i}`,
      source: 's',
      target: 'health',
      amount: 1,
    }));
    const full = { ...base, effects };
    expect(add(5, 'Ogre', full)).toHaveProperty('problem');
    expect(
      addEffect(full, view(full), { id: 'x', source: 's', target: 'health', amount: 1 }),
    ).toHaveProperty('problem');
    expect(addGains(full, gainsOfSpells([spell('feather')]), tools)).toHaveProperty('problem');
  });

  it('a long rest leaves it, like Fortify effects', () => {
    const s = state(addCarry(base, { id: 'f', kind: 'feather', amount: 5, source: 'Scroll' }));
    expect(state(takeLongRest(s, view(s))).effects).toEqual(s.effects);
  });

  it('a potion and an item add it in the same write, with the journal line', () => {
    const feather = fullCatalog.get('quality-feather')!;
    const drunk = withItemGains(
      useItem(feather, [item('quality-feather')], 'Manami'),
      base,
      gainsOfPotion(feather),
      tools,
    );
    if ('problem' in drunk) throw new Error(drunk.problem);
    expect(drunk.commit.remove).toHaveLength(1);
    expect(drunk.commit.effects).toMatchObject([
      { kind: 'feather', amount: 15, source: 'Quality Feather', duration: '7 rounds' },
    ]);
    expect(drunk.commit.log.text).toContain('Feather +15 lb, 7 rounds');

    const ring = fullCatalog.get('juicedaw-feather-ring')!;
    const used = withItemGains(
      useCharge(ring, item(ring.id, { equipped: true }), 'Manami'),
      { ...base, effects: drunk.commit.effects! },
      gainsOfUse(ring),
      tools,
    );
    if ('problem' in used) throw new Error(used.problem);
    expect((used.commit.effects as CarryEffect[]).map((e) => e.amount)).toEqual([15, 50]);
  });

  it('rolls an amount given as dice', () => {
    const added = addGains(
      base,
      [{ kind: 'burden', amount: '1d4', source: 'Brew', duration: null, origin: 'potion' }],
      tools,
    );
    expect(added).toMatchObject({ effects: [{ amount: 3 }], text: 'Burden 3 lb (1d4)' });
  });
});
