import birthsignsJson from '../../../public/data/birthsigns.json';
import itemsJson from '../../../public/data/items.json';
import racesJson from '../../../public/data/races.json';
import spellsJson from '../../../public/data/spells.json';
import { ItemsData, SpellsData } from '../models';
import {
  damageTaken,
  Defense,
  defenseDamageType,
  DefenseKind,
  netDefense,
  netDefenseReason,
  netDefenseTitle,
  SPELL_DEFENSES,
} from './defenses';

const d = (defense: DefenseKind, source: string, resistEffect = false): Defense => ({
  defense,
  to: 'fire',
  source,
  resistEffect,
});
const DARK_ELF = d('resistance', 'Dark Elf');
const WEAK = d('weakness', 'Weakness to Fire');
const RING = d('resistance', "Fathasa's Ring");
const RESIST = d('resistance', 'Resist Fire spell', true);
const IMMUNE = d('immunity', 'Flameguard');
const TROLLKIN = { value: 3, label: 'Trollkin' };
const fire = (...defenses: Defense[]) => netDefense('fire', defenses).multiplier;

describe('netDefense', () => {
  it('weaknesses minus resistances decide the multiplier', () => {
    expect(fire()).toBe(1);
    expect(fire(DARK_ELF)).toBe(0.5);
    expect(fire(DARK_ELF, WEAK)).toBe(1);
    expect(fire(DARK_ELF, WEAK, WEAK)).toBe(2);
    expect(fire(DARK_ELF, RING, WEAK)).toBe(0.5);
    expect(fire(WEAK)).toBe(2);
    expect(fire(WEAK, WEAK)).toBe(3);
    expect(fire(WEAK, WEAK, WEAK)).toBe(3);
  });

  it('any immunity wins', () => {
    expect(fire(IMMUNE, WEAK, WEAK, WEAK)).toBe(0);
  });

  it('race, sign and item resistances do not stack', () => {
    expect(fire(DARK_ELF, RING)).toBe(0.5);
  });

  it('a Resist spell or potion on a resistant character is an immunity (Resist Fire)', () => {
    expect(fire(RESIST)).toBe(0.5);
    expect(fire(RESIST, WEAK)).toBe(1);
    expect(fire(DARK_ELF, RESIST)).toBe(0);
    expect(fire(DARK_ELF, RESIST, WEAK, WEAK)).toBe(0);
  });

  it('only counts defenses against the type', () => {
    expect(netDefense('frost', [DARK_ELF, WEAK]).multiplier).toBe(1);
    expect(defenseDamageType('common disease')).toBeNull();
    expect(defenseDamageType('magicka (not fire, frost, shock or poison)')).toBe('magic');
  });
});

describe('Trollkin (The Lord): fire damage + half the level', () => {
  it.each<[string, Defense[], number, number]>([
    ['no fire defense', [], 1, 3],
    ['Dark Elf', [DARK_ELF], 1, 0],
    ['Dark Elf + one weakness', [DARK_ELF, WEAK], 1, 3],
    ['Dark Elf + two weaknesses', [DARK_ELF, WEAK, WEAK], 2, 3],
    ['two resistances', [DARK_ELF, RING], 0.5, 0],
    ['two resistances + one weakness', [DARK_ELF, RING, WEAK], 1, 0],
    ['two weaknesses', [WEAK, WEAK], 3, 3],
    ['immune', [IMMUNE], 0, 0],
    ['Dark Elf + Resist Fire', [DARK_ELF, RESIST], 0, 0],
  ])('%s', (_, defenses, multiplier, bonus) => {
    expect(netDefense('fire', defenses, TROLLKIN)).toMatchObject({ multiplier, bonus });
  });

  it('adds nothing to other damage', () => {
    expect(damageTaken(8, 'frost', [], TROLLKIN)).toEqual({ amount: 8, parts: [] });
  });
});

describe('damageTaken', () => {
  it('uses netDefense: halves round down, the Trollkin bonus comes after the multiplier', () => {
    expect(damageTaken(9, 'fire', [DARK_ELF]).amount).toBe(4);
    expect(damageTaken(9, 'fire', [WEAK]).amount).toBe(18);
    expect(damageTaken(9, 'fire', [IMMUNE]).amount).toBe(0);
    expect(damageTaken(8, 'fire', [], TROLLKIN).amount).toBe(11);
    expect(damageTaken(8, 'fire', [DARK_ELF], TROLLKIN).amount).toBe(8);
    expect(damageTaken(5, 'fire', [DARK_ELF, WEAK, WEAK], TROLLKIN).amount).toBe(13);
  });

  it('changes nothing without a damage type', () => {
    expect(damageTaken(10, null, [IMMUNE])).toEqual({ amount: 10, parts: [] });
  });

  it('explains the result with every source', () => {
    const net = netDefense('fire', [DARK_ELF, WEAK], TROLLKIN);
    expect(netDefenseTitle('fire', net)).toBe('Fire ×1 + 3 (normal)');
    expect(netDefenseReason(net)).toBe(
      'resistance: Dark Elf; weakness: Weakness to Fire; Trollkin +3',
    );
    expect(damageTaken(9, 'fire', [DARK_ELF]).parts).toEqual([
      'Fire ×½ (resistant): resistance: Dark Elf',
    ]);
  });
});

describe('defenses in the data', () => {
  it('High Elves and the Apprentice are weak to magic, never to poison', () => {
    const elf = racesJson.races.find((r) => r.id === 'high-elf')!;
    const apprentice = birthsignsJson.birthsigns.find((b) => b.id === 'the-apprentice')!;
    const signDefenses = (apprentice.modifiers as { type: string; to?: string }[]).filter(
      (m) => m.type === 'weakness',
    );
    const types = [...elf.weaknesses, ...signDefenses.map((m) => m.to!)].map(defenseDamageType);
    expect(types).toEqual(['fire', 'frost', 'shock', 'magic', 'magic']);
    expect([...elf.resistances, ...elf.immunities]).toEqual([]);
  });

  it('the texts name fire, frost, shock and poison, not "non-elemental" (but Thick Skin)', () => {
    // The Basic Rules still say "a non-elemental spell" for the Orc's Thick Skin.
    const races = racesJson.races.map((r) => ({
      ...r,
      traits: r.traits.filter((t) => t.id !== 'thick-skin'),
    }));
    for (const json of [races, birthsignsJson, spellsJson, itemsJson]) {
      expect(JSON.stringify(json)).not.toMatch(/non-?elemental|poison spells/i);
    }
  });

  const spells = (spellsJson as unknown as SpellsData).spells;

  it('every SPELL_DEFENSES spell exists and its text says so', () => {
    for (const [id, defense] of Object.entries(SPELL_DEFENSES)) {
      const spell = spells.find((s) => s.id === id);
      expect(spell, id).toBeDefined();
      expect(spell!.description.toLowerCase(), id).toMatch(
        defense.defense === 'immunity' ? /immun/ : /resist/,
      );
    }
  });

  it("the items' defenses match their text", () => {
    const json = JSON.stringify(itemsJson);
    expect(json.match(/"defenses":/g)).toHaveLength(3);
    const all = Object.values(itemsJson as unknown as ItemsData).flatMap((v) =>
      Array.isArray(v) ? (v as { id?: string; enchantment?: unknown }[]) : [],
    );
    const withDefenses = all.filter((i) => JSON.stringify(i).includes('"defenses":'));
    expect(withDefenses.map((i) => i.id).sort()).toEqual([
      'dragonbone-cuirass',
      'ebony-mail',
      'fathasas-ring',
    ]);
    for (const i of withDefenses) {
      const text = JSON.stringify(i).toLowerCase();
      expect(text, i.id).toContain('fire');
    }
  });
});
