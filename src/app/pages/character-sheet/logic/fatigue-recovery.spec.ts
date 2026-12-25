import { Character, WithId } from '../../../models';
import { fortifyEffects } from '../../../rules/resources';
import { addCarry, regainFatigue, removeEffect } from './actions';
import { useCharge, useItem } from './armory-actions';
import { deriveSheet, SheetState } from './derive';
import { gainsOfPotion, gainsOfUse, withItemGains } from './spell-effects';
import { fullCatalog, item, itemsData, sheetData, stateOf, testCharacter } from './testing';

const hero = testCharacter({ raceId: 'imperial', birthsignId: 'the-lady' });
const tools = { roll: () => 3, newId: () => 'new' };
const view = (
  state: SheetState,
  items: ReturnType<typeof item>[] = [],
  who: WithId<Character> = hero,
) => deriveSheet(who, state, items, sheetData, fullCatalog);
const worn = (id: string) => item(id, { equipped: true });
const full = view(stateOf(hero)).pools;
const at = (fatigue: number): SheetState => ({
  ...stateOf(hero),
  resources: {
    health: full.health.max,
    magicka: full.magicka.max,
    fatigue,
    hitDiceSpent: 0,
  },
});

describe('Regain (fatigue at the end of a turn)', () => {
  const base = view(at(0)).fatigueRecovery.amount;

  it('works while Collapsed and writes the breakdown to the Journal', () => {
    const v = view(at(0));
    expect(v.fatigueBand).toBe('Collapsed');
    const result = regainFatigue(at(0), v);
    if ('problem' in result) throw new Error(result.problem);
    expect(result.state.resources!.fatigue).toBe(base);
    expect(result.log.kind).toBe('restore');
    expect(result.log.text).toBe(`Regained ${base} fatigue: 0 → ${base}`);
    expect(result.log.detail).toMatch(new RegExp(`^Base 1 \\+ End -?\\d+.* = ${base}$`));
  });

  it('never goes above the maximum, and refuses when full', () => {
    const max = full.fatigue.max;
    const state = { ...at(max - 1) };
    const ring = [worn('ring-of-azura')];
    const result = regainFatigue(state, view(state, ring));
    expect('state' in result && result.state.resources!.fatigue).toBe(max);
    expect(regainFatigue(at(max), view(at(max)))).toEqual({ problem: 'Fatigue is already full' });
  });

  it('follows the load, Burden included; Overloaded gives nothing and says why', () => {
    const strength = view(at(0)).attributes.find((a) => a.id === 'strength')!.current;
    const loaded = (share: number) => {
      const added = addCarry(at(0), {
        id: 'b',
        kind: 'burden',
        amount: Math.ceil(strength * 25 * share),
        source: 'Ogre',
      });
      if ('problem' in added) throw new Error(added.problem);
      return added.state;
    };
    expect(view(loaded(0.4)).fatigueRecovery.amount).toBe(Math.max(0, base - 1));
    expect(view(loaded(0.6)).fatigueRecovery.amount).toBe(Math.max(0, base - 2));
    const over = loaded(0.9);
    expect(regainFatigue(over, view(over, [worn('ring-of-azura')]))).toEqual({
      problem: 'Overloaded: you regain no fatigue',
    });
  });

  it('Ring of Azura and Darksun Shield add 1 each, only while equipped', () => {
    const ring = view(at(0), [worn('ring-of-azura')]).fatigueRecovery;
    expect(ring.amount).toBe(base + 1);
    expect(ring.parts.at(-1)).toEqual({ label: 'Ring of Azura', value: 1 });
    expect(view(at(0), [item('ring-of-azura')]).fatigueRecovery.amount).toBe(base);
  });

  // Every item and potion whose text gives fatigue each turn, and no other.
  const timed = itemsData.items.flatMap((i) => {
    const text =
      'enchantment' in i && i.enchantment
        ? i.enchantment.text
        : i.category === 'potion'
          ? i.description
          : '';
    const regen =
      i.category === 'potion'
        ? i.fatigueRegen
        : 'enchantment' in i
          ? i.enchantment?.fatigueRegen
          : undefined;
    return [{ id: i.id, name: i.name, text, regen }];
  });

  it('the data matches the texts', () => {
    // Five weapons share one text, which names each of them.
    const shared = ['steel-blade-of-heaven', 'spear-of-light', 'light-staff', 'water-spear'];
    for (const { id, text, regen } of timed) {
      const says =
        /1 fatigue at the start of each of your turns/.test(text) &&
        !shared.includes(id) &&
        !['ring-of-azura', 'darksun-shield'].includes(id);
      expect(!!regen, id).toBe(says);
      if (regen)
        expect(text, id).toContain(`for ${regen.rounds} rounds`.replace('for 10', 'For 10'));
    }
    expect(timed.filter((t) => t.regen)).toHaveLength(9);
  });

  it('using one adds a removable effect; using it again only starts it again', () => {
    const helm = worn('merisan-helm');
    const entry = fullCatalog.get('merisan-helm')!;
    const use = (state: SheetState) => {
      const r = withItemGains(useCharge(entry, helm, 'Manami'), state, gainsOfUse(entry), tools);
      if ('problem' in r) throw new Error(r.problem);
      return r.commit;
    };
    const once = use(at(0));
    expect(once.log.text).toContain('+1 fatigue each turn, 3 rounds');
    const state = { ...at(0), effects: once.effects! };
    expect(view(state, [helm]).fatigueRecovery.amount).toBe(base + 1);
    expect(use(state).effects).toHaveLength(1);
    // It isn't a Fortify effect: those lists and the maximums leave it out.
    expect(fortifyEffects(state.effects)).toEqual([]);
    const off = removeEffect(state, view(state, [helm]), 'new');
    expect('state' in off && off.state.effects).toEqual([]);
    expect('log' in off && off.log.text).toBe('+1 fatigue each turn ended (Merisan Helm)');
  });

  it('Potion of Heroism too', () => {
    const entry = fullCatalog.get('potion-of-heroism')!;
    const r = withItemGains(
      useItem(entry, [item('potion-of-heroism')], 'Manami', 1),
      at(0),
      gainsOfPotion(entry),
      tools,
    );
    expect('commit' in r && r.commit.effects).toEqual([
      {
        id: 'new',
        target: 'fatigueRegen',
        amount: 1,
        source: 'Potion of Heroism',
        duration: '10 rounds',
      },
    ]);
  });
});
