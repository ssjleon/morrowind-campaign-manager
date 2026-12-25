import { Character, CustomEnchantment, ItemEffect, WithId } from '../../../models';
import { boundEntries } from '../../../rules/bound';
import { constantAmount, constantSpellEffects } from '../../../rules/constant-items';
import { SPELL_DEFENSES } from '../../../rules/defenses';
import { withCustomEntries } from '../../../rules/custom-items';
import { hintsOf, hintText, suggestMode } from '../../../rules/roll-mode';
import { sumParts } from '../../../rules/roll-parts';
import { deriveSheet, SheetState, SheetView } from './derive';
import { fortifyText } from './fortify-text';
import { itemsAfter, keepCurrent } from './maximums';
import {
  fullCatalog,
  item,
  itemsData,
  sheetData,
  stateOf,
  testCharacter,
  testWarrior,
} from './testing';

type Items = ReturnType<typeof item>[];
const warrior = testWarrior({ raceId: 'imperial', birthsignId: 'the-lady' });
const breton = testCharacter({ raceId: 'breton', birthsignId: 'the-lady' });
const worn = (id: string, docId = id) => ({ ...item(id, { equipped: true }), id: docId });
const view = (
  items: Items = [],
  state: Partial<SheetState> = {},
  who: WithId<Character> = warrior,
): SheetView => deriveSheet(who, { ...stateOf(who), ...state }, items, sheetData, fullCatalog);
const spell = (id: string) => sheetData.spells.spells.find((s) => s.id === id)!;
const attr = (v: SheetView, id: string) => v.attributes.find((a) => a.id === id)!;
const skill = (v: SheetView, id: string) => v.skills.find((s) => s.skill.id === id)!.bonus;
const hints = (v: SheetView) => hintsOf(v.attributes[0].saveModes).map(hintText);

const constants = itemsData.items.flatMap((i) =>
  'enchantment' in i && i.enchantment?.kind === 'constant'
    ? [{ id: i.id, name: i.name, enchantment: i.enchantment }]
    : [],
);

/** The effects without the text ones: what the plan calls automatic. */
const automatic = (id: string): ItemEffect[] =>
  constants.find((c) => c.id === id)!.enchantment.effects!.filter((e) => e.type !== 'text');

describe('Constant items: the data', () => {
  it('has effects for all 43', () => {
    expect(constants).toHaveLength(43);
    for (const { id, enchantment } of constants) {
      expect(enchantment.effects, id).toBeDefined();
      expect(enchantment.effects!.length + (enchantment.defenses ?? []).length, id).toBeGreaterThan(
        0,
      );
    }
  });

  it.each(constants)('$name: every signed number of the text is an effect, and back', (c) => {
    const text = c.enchantment.text.replaceAll('−', '-');
    const said = [...text.matchAll(/(?<![\d\w])([+-]\d+)/g)].map((m) => Number(m[1]));
    // "drops by 200" has no sign.
    if (c.id === 'fork-of-horripilation') said.push(-200);
    const given = c.enchantment.effects!.flatMap((e) =>
      'amount' in e && e.type !== 'fatigueRegen' ? [e.amount] : [],
    );
    expect([...given].sort((a, b) => a - b)).toEqual([...said].sort((a, b) => a - b));
  });

  it.each(constants)('$name: rules the sheet can’t apply are kept as text', (c) => {
    const kept = c.enchantment
      .effects!.flatMap((e) => (e.type === 'text' ? [e.text] : []))
      .join(' ')
      .toLowerCase();
    const text = c.enchantment.text.toLowerCase();
    // Fatigue regained each turn is applied (Regain, by Fatigue); anything else regained isn't.
    const regen = c.enchantment.effects!.some((e) => e.type === 'fatigueRegen');
    expect(regen, c.id).toBe(text.includes('regain 1 fatigue at the start of each'));
    for (const word of [
      'darkvision',
      'rebounds',
      'absorbed',
      'normal weapon',
      'mortal wound',
      'nerevarine',
    ]) {
      expect(kept.includes(word), `${c.id}: ${word}`).toBe(text.includes(word));
    }
    // Advantage is a hint, resistance and immunity a defense.
    const advantage = c.enchantment.effects!.some((e) => e.type === 'saveAdvantage');
    expect(advantage).toBe(
      /(?<!cancels .*)advantage on sav/.test(text) && !text.includes('blinded'),
    );
    if (/^(immunity|resistance) to fire| resistance to fire/.test(text)) {
      expect(c.enchantment.defenses).toHaveLength(1);
    }
  });

  it('names real skills', () => {
    const ids = new Set(sheetData.skills.skills.map((s) => s.id));
    for (const c of constants) {
      for (const e of c.enchantment.effects!)
        if (e.type === 'skill') expect(ids).toContain(e.skill);
    }
  });
});

describe('Constant items: every one on the sheet', () => {
  it.each(constants)('$name', ({ id, name }) => {
    const before = view([{ ...worn(id), equipped: false }]);
    const after = view([worn(id)]);
    const sum = (type: ItemEffect['type'], test: (e: ItemEffect) => boolean = () => true) =>
      automatic(id)
        .filter((e) => e.type === type && test(e))
        .reduce((n, e) => n + ('amount' in e ? e.amount : 0), 0);

    for (const a of after.attributes) {
      const amount = sum('attribute', (e) => 'attribute' in e && e.attribute === a.id);
      const set = automatic(id).find((e) => e.type === 'setAttribute');
      const expected =
        set?.type === 'setAttribute' && set.attribute === a.id
          ? set.value
          : Math.min(30, attr(before, a.id).current + amount);
      expect(a.current, a.id).toBe(expected);
    }
    for (const p of ['health', 'magicka', 'fatigue'] as const) {
      const amount = sum('pool', (e) => e.type === 'pool' && e.pool === p);
      const floor = p === 'magicka' ? 0 : 1;
      const base = after.pools[p].baseMax;
      expect(after.pools[p].max, p).toBe(Math.max(floor, base + amount));
      if (amount) expect(fortifyText(after.pools[p]).join()).toContain(name);
    }
    expect(sumParts(after.ac.parts.filter((x) => x.label === name))).toBe(sum('ac'));
    expect(sumParts(after.encumbrance.capacityParts.filter((x) => x.label === name))).toBe(
      sum('capacity'),
    );
    for (const s of ['acrobatics', 'speechcraft']) {
      const part = after.skills
        .find((x) => x.skill.id === s)!
        .parts.filter((x) => x.label === name);
      expect(sumParts(part)).toBe(sum('skill', (e) => e.type === 'skill' && e.skill === s));
    }
    const advantages = automatic(id).filter((e) => e.type === 'saveAdvantage').length;
    expect(hints(after).filter((h) => h.includes(name))).toHaveLength(advantages);

    // It is listed, with something to say.
    expect(after.wornEnchantments).toHaveLength(1);
    const row = after.wornEnchantments[0];
    expect(row.name).toBe(name);
    expect(row.applied.length + row.byHand.length).toBeGreaterThan(0);
    // Unequipped, broken or not proficient: nothing.
    expect(before.wornEnchantments).toEqual([]);
  });

  it('Sunder and Keening: +3 only with themselves', () => {
    const v = view([worn('keening'), worn('iron-dagger')]);
    const hit = (n: string) => v.attacks.find((a) => a.weapon.name === n)!.hitParts;
    expect(hit('Keening')).toContainEqual({ label: 'Keening', value: 3 });
    expect(hit('Iron Dagger').some((p) => p.label === 'Keening')).toBe(false);
  });

  it('Fury: +2 with it, -2 on every attack roll, spells and unarmed too', () => {
    const v = view([worn('fury')], {
      knownSpells: [{ spellId: spell('fleabite').id, source: 'added' }],
    });
    const parts = v.attacks[0].hitParts.filter((p) => p.label === 'Fury').map((p) => p.value);
    expect(parts).toEqual([2, -2]);
    const unarmed = v.attacks.find((a) => a.itemId === 'unarmed')!;
    expect(unarmed.hitParts).toContainEqual({ label: 'Fury', value: -2 });
    const attackSpell = sheetData.spells.spells.find((s) => s.attack)!;
    const cast = view([worn('fury')], {
      knownSpells: [{ spellId: attackSpell.id, source: 'added' }],
    }).spells[0];
    expect(cast.hitParts).toContainEqual({ label: 'Fury', value: -2 });
  });

  it('Illkurok: +1 with every spear, not with other weapons', () => {
    const v = view([worn('illkurok')]);
    expect(v.attacks[0].hitParts).toContainEqual({ label: 'Illkurok', value: 1 });
    expect(v.attacks.find((a) => a.itemId === 'unarmed')!.hitParts).not.toContainEqual(
      expect.objectContaining({ label: 'Illkurok' }),
    );
  });

  it('Skull Crusher is one-handed: a shield fits', () => {
    expect(fullCatalog.get('skull-crusher')!.weapon!.hands).toBe(1);
    expect(view([worn('skull-crusher')]).wornEnchantments[0].applied).toContain('one-handed');
  });

  it('attributes stop at 30, and derived numbers follow', () => {
    const v = view([
      worn('ring-of-the-wind'),
      worn('helm-of-oreyn-bearclaw'),
      worn('fists-of-randagulf-pair'),
    ]);
    expect(attr(v, 'agility').current).toBeLessThanOrEqual(30);
    // Three sources, each named.
    const from = attr(v, 'agility').items;
    expect(from.map((p) => p.value).sort()).toEqual([4, 6, 8]);
    expect(new Set(from.map((p) => p.label)).size).toBe(3);
    const high = view([worn('ring-of-the-wind')], {
      effects: [{ id: 'f', source: 'Potion', target: 'agility', amount: 25 }],
    });
    expect(attr(high, 'agility').current).toBe(30);
  });

  it('different pieces add up, Feather and Burden too', () => {
    const v = view([worn('daedric-cuirass-theranas'), worn('daedric-greaves-theranas')], {
      effects: [
        {
          id: 'a',
          source: 'Feather',
          target: 'carry',
          kind: 'feather',
          amount: 20,
          duration: null,
        },
        { id: 'b', source: 'Curse', target: 'carry', kind: 'burden', amount: 5, duration: null },
      ],
    });
    expect(v.encumbrance.capacity).toBe(attr(v, 'strength').current * 25 + 120);
    expect(v.encumbrance.loadParts).toContainEqual({ label: 'Curse', value: 5 });
  });

  it('Boots of Blinding Speed: Speed is 30 whatever else is on, and you are Blinded', () => {
    const v = view([worn('boots-of-blinding-speed')], {
      attributeDamage: { speed: 3 },
      effects: [{ id: 'f', source: 'Potion', target: 'speed', amount: 4 }],
    });
    expect(attr(v, 'speed').current).toBe(30);
    expect(v.conditions).toContainEqual(
      expect.objectContaining({ id: 'blinded', source: 'item', from: 'Boots of Blinding Speed' }),
    );
    expect(suggestMode(v.attackModes).mode).toBe('disadvantage');
  });

  it('... unless you resist magic: a Breton, Mara’s Blouse, a Resist Magicka effect', () => {
    const boots = worn('boots-of-blinding-speed');
    const blind = (v: SheetView) => v.conditions.some((c) => c.id === 'blinded');
    expect(blind(view([boots], {}, breton))).toBe(false);
    const blouse = view([boots, worn('maras-blouse')]);
    expect(blind(blouse)).toBe(false);
    expect(blouse.wornEnchantments[0].applied.join()).toContain('cancelled by Mara');
    expect(
      blind(
        view([boots], {
          addedDefenses: [
            {
              id: 'd',
              defense: 'resistance',
              type: 'magic',
              source: null,
              duration: null,
              resistEffect: true,
            },
          ],
        }),
      ),
    ).toBe(false);
    // Resisting one element isn't enough (Ring of the Icecap kind of items).
    expect(blind(view([boots, worn('denstagmers-ring')]))).toBe(true);
    // Blinded by something else stays Blinded.
    expect(
      blind(
        view([boots], { conditions: [{ id: 'blinded', source: null, duration: null }] }, breton),
      ),
    ).toBe(true);
  });

  it('gives nothing when the character can’t use it or a bound item replaces it', () => {
    const mage = testCharacter({ raceId: 'imperial', birthsignId: 'the-lady' });
    expect(view([worn('daedric-cuirass-theranas')], {}, mage).wornEnchantments).toEqual([]);
    const bound = view([worn('ebony-mail')], {
      effects: [
        { id: 'b', source: 'Bound Armor', target: 'bound', bound: 'armor', duration: null },
      ],
    });
    expect(bound.wornEnchantments).toEqual([]);
    expect(boundEntries('armor', fullCatalog).length).toBeGreaterThan(0);
  });

  it('a character without Constant items has the same numbers as before', () => {
    const v = view([worn('iron-longsword'), worn('iron:cuirass')]);
    expect(v.wornEnchantments).toEqual([]);
    expect(v.applied.every((a) => a.feature.origin !== 'item')).toBe(true);
    for (const p of Object.values(v.pools)) expect(p).toMatchObject({ fortify: 0, items: [] });
  });
});

describe('homemade Constant items', () => {
  const spellsById = new Map(sheetData.spells.spells.map((s) => [s.id, s]));
  const made = (spells: CustomEnchantment['spells']) => {
    const ring = {
      ...item('common-ring', { equipped: true }),
      id: 'made',
      customName: 'My Ring',
      customEnchantment: {
        kind: 'constant',
        spells,
        fullCharge: 400,
        costPerUse: 1,
        saveDC: 12,
        spellAttack: 4,
      },
    } as ReturnType<typeof item>;
    const catalog = withCustomEntries(fullCatalog, [ring], spellsById);
    return deriveSheet(warrior, stateOf(warrior), [ring], sheetData, catalog);
  };

  it('dice count as their average, rounded down', () => {
    expect(
      ['vitality', 'blood-gift', 'daedric-health', 'vigor'].map((id) =>
        constantAmount(spell(id).magnitude),
      ),
    ).toEqual([3, 9, 19, 4]);
    expect(constantAmount({ dice: '1d4' })).toBe(2);
  });

  it('every spell that can be Constant does something: numbers, a defense or a text', () => {
    const constant = sheetData.spells.spells.filter((s) => s.constant);
    expect(constant.length).toBeGreaterThan(30);
    for (const s of constant) {
      const effects = constantSpellEffects(s);
      expect(effects.length || SPELL_DEFENSES[s.id], s.id).toBeTruthy();
      // The curated text, not the spell's own with its duration.
      for (const e of effects)
        if (e.type === 'text') expect(e.text, s.id).not.toMatch(/rounds|Cast on/);
    }
  });

  it('counts at the strength it was bound with', () => {
    const v = made([
      { spellId: 'strong-feather', magnitude: 30, duration: null },
      { spellId: 'blood-gift', magnitude: '1d8', duration: null },
    ]);
    expect(v.encumbrance.capacityParts).toContainEqual({ label: 'My Ring', value: 30 });
    expect(v.pools.health.items).toEqual([{ label: 'My Ring', value: 4 }]);
    const shield = made([{ spellId: 'third-barrier', magnitude: 2, duration: null }]);
    expect(shield.ac.parts).toContainEqual({ label: 'My Ring', value: 2 });
    const fire = made([{ spellId: 'fire-shield', magnitude: '1d4', duration: null }]);
    expect(fire.netDefenses.map((d) => d.type)).toEqual(['fire']);
    expect(fire.wornEnchantments[0]).toMatchObject({
      applied: ['resistance to fire'],
      byHand: ['Enemies that end their turn within 5 ft of you take 1d4 fire damage.'],
    });
  });
});

describe('maximums never heal', () => {
  const state = stateOf(warrior);
  const put = (s: SheetState, from: Items, to: Items): SheetState => {
    const kept = keepCurrent(s, view(from, s), view(to, s));
    return kept ? { ...s, resources: kept.resources } : s;
  };
  const on = [worn('keening')];
  const off = [{ ...worn('keening'), equipped: false }];

  it('equip then unequip leaves the character exactly as it was', () => {
    const wounded = { ...state, resources: { health: 5, magicka: 2, fatigue: 7, hitDiceSpent: 0 } };
    for (const s of [state, wounded]) expect(put(put(s, off, on), on, off)).toEqual(s);
  });

  it('a full character keeps the old numbers under the new maximums', () => {
    const before = view(off).pools;
    const after = view(on, put(state, off, on)).pools;
    expect(after.health).toMatchObject({ current: before.health.max, max: before.health.max + 15 });
    expect(after.magicka.current).toBe(before.magicka.max);
  });

  it('taking it off lowers current values to the maximum', () => {
    const s = { ...state, resources: { health: 999, magicka: 999, fatigue: 1, hitDiceSpent: 0 } };
    const now = put(s, on, off);
    expect(now.resources!.health).toBe(view(off).pools.health.max);
    expect(now.resources!.fatigue).toBe(1);
  });

  it('an item that lowers a maximum: what is lost doesn’t come back', () => {
    const fork = [worn('fork-of-horripilation')];
    const holding = put(state, [], fork);
    expect(view(fork, holding).pools.magicka).toMatchObject({ current: 0, max: 0 });
    const after = view([], put(holding, fork, [])).pools.magicka;
    expect(after.current).toBe(0);
    expect(after.max).toBeGreaterThan(0);
  });

  it('a long rest that ends a bound spell stays a full rest', () => {
    const s = { ...state, resources: { ...view(off).pools, hitDiceSpent: 0 } as never };
    const v = view(off);
    const full = {
      ...s,
      resources: {
        health: v.pools.health.max,
        magicka: v.pools.magicka.max,
        fatigue: v.pools.fatigue.max,
        hitDiceSpent: 0,
      },
    };
    expect(keepCurrent(full, view(off, full), view(on, full), true)!.resources).toBeNull();
  });

  it('itemsAfter applies the batch', () => {
    const items = [worn('keening'), worn('iron-dagger')];
    const after = itemsAfter(items, {
      update: [{ id: 'keening', change: { equipped: false } }],
      remove: ['iron-dagger'],
    });
    expect(after.map((i) => [i.id, i.equipped])).toEqual([['keening', false]]);
  });
});
