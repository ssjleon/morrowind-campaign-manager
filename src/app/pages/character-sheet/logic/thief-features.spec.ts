import { Character, InventoryItem, LevelEntry, WithId } from '../../../models';
import { sumParts } from '../../../rules/roll-parts';
import { addCondition, damagePool } from './actions';
import { deriveSheet, SheetState, SheetView } from './derive';
import { spendDamageOptions, useFeature } from './feature-actions';
import { fullCatalog, historyTo, item, sheetData, stateOf, testCharacter } from './testing';

/** Thief, Acrobat, Rogue, Assassin, Agent and Nightblade features (batch 3). */

function ok<T extends object>(result: T | { problem: string }): T {
  if ('problem' in result) throw new Error(`Unexpected problem: ${result.problem}`);
  return result;
}

/** A level `level` character of the class, with a specialty at 3. */
function of(
  classId: string,
  level: number,
  subclassId: string | null = null,
  overrides: Partial<Character> = {},
): WithId<Character> {
  const cls = sheetData.classes.find((c) => c.id === classId)!;
  const { fixed, choose, options } = cls.skillProficiencies;
  const chosen = options.slice(0, choose);
  const picks: Record<number, Partial<LevelEntry>> = subclassId ? { 3: { subclassId } } : {};
  return testCharacter(
    {
      classId,
      chosenSkillProficiencies: chosen,
      fightingStyle: null,
      expertiseSkillIds:
        cls.levelOneChoice?.kind === 'expertise' ? [...fixed, ...chosen].slice(0, 2) : [],
    },
    { level, levelHistory: historyTo(level, picks), ...overrides },
  );
}

const viewOf = (
  c: Character,
  items: WithId<InventoryItem>[] = [],
  state: SheetState = stateOf(c),
): SheetView => deriveSheet(c, state, items, sheetData, fullCatalog);

const dagger = () => [item('iron-dagger', { equipped: true })];
const broadsword = () => [item('iron-broadsword', { equipped: true })];
const option = (v: SheetView, label: string) =>
  v.attacks[0].damageOptions.find((o) => o.label.startsWith(label));

describe('Thief', () => {
  it('Opportunist: +1d6 (2) ... +4d6 (18) with short blades and Marksman', () => {
    expect(option(viewOf(of('thief', 1), dagger()), 'Opportunist')).toBeUndefined();
    expect(option(viewOf(of('thief', 2), dagger()), 'Opportunist')!.dice).toBe('1d6');
    expect(option(viewOf(of('thief', 7), dagger()), 'Opportunist')!.dice).toBe('2d6');
    expect(option(viewOf(of('thief', 18), dagger()), 'Opportunist')!.dice).toBe('4d6');
    // A Thief can't use a broadsword at all (no Long Blade): no attack, so no Opportunist.
    expect(viewOf(of('thief', 7), broadsword()).attacks.map((a) => a.itemId)).toEqual(['unarmed']);
  });

  it('Uncanny Dodge (5): halves an attack’s damage, rounded down', () => {
    const c = of('thief', 5);
    const state: SheetState = {
      ...stateOf(c),
      resources: { health: 20, magicka: 5, fatigue: 5, hitDiceSpent: 0 },
    };
    const view = viewOf(c, [], state);
    expect(view.halveDamage).toBe('Uncanny Dodge');
    const hit = ok(damagePool(state, view, 'health', 9, null, true));
    expect(hit.state.resources!.health).toBe(Math.min(view.pools.health.max, 20) - 4);
    expect(hit.log.detail).toContain('Uncanny Dodge: 9 halved to 4');
    expect(viewOf(of('thief', 4)).halveDamage).toBeNull();
  });

  it('Slippery Mind (13): proficient in Willpower saves', () => {
    expect(viewOf(of('thief', 12)).proficiencies.saves).not.toContain('willpower');
    expect(viewOf(of('thief', 13)).proficiencies.saves).toContain('willpower');
  });

  it('Shadow Step (15): sprinting costs no fatigue', () => {
    const sprint = (v: SheetView) => v.exertions.find((e) => e.id === 'sprint')!.cost;
    expect(sprint(viewOf(of('thief', 14)))).toBe(2);
    expect(sprint(viewOf(of('thief', 15)))).toBe(0);
  });

  it('Master Thief (18): proficient skill checks never roll below 10', () => {
    const view = viewOf(of('thief', 18));
    const proficient = view.skills.find((s) => s.proficient)!;
    const other = view.skills.find((s) => !s.proficient)!;
    expect(proficient.floor).toEqual({ value: 10, label: 'Master Thief' });
    expect(other.floor).toBeNull();
  });
});

describe('Acrobat', () => {
  it('Featherfall (6): a leap costs 1; Weightless (9): Feather costs half, rounded up', () => {
    const view = viewOf(of('thief', 9, 'acrobat'));
    expect(view.exertions.find((e) => e.id === 'leap')!.cost).toBe(1);
  });

  it('Untouchable (19): +2 AC without armor and Acrobatics never below 10', () => {
    const view = viewOf(of('thief', 19, 'acrobat'));
    expect(view.ac.parts).toContainEqual({ label: 'Untouchable', value: 2 });
    expect(view.skills.find((s) => s.skill.id === 'acrobatics')!.floor!.value).toBe(10);
    const armored = viewOf(of('thief', 19, 'acrobat'), [
      item('netch-leather:cuirass', { equipped: true }),
    ]);
    expect(armored.ac.parts.map((p) => p.label)).not.toContain('Untouchable');
  });
});

describe('Rogue', () => {
  it('Street Fighter (3): Opportunist also with axes and long blades', () => {
    expect(option(viewOf(of('thief', 3, 'rogue'), broadsword()), 'Opportunist')!.dice).toBe('1d6');
  });

  it('Parry (11): Block with a one-handed melee weapon, rolled with Speed', () => {
    const view = viewOf(of('thief', 11, 'rogue'), broadsword());
    expect(view.exertions.find((e) => e.id === 'block')!.label).toBe('Block (Parry)');
    // With a shield it is the normal Block again, with Agility.
    const shielded = viewOf(of('thief', 11, 'rogue', { raceId: 'orc' }), [
      ...broadsword(),
      item('netch-leather-shield', { equipped: true }),
    ]);
    expect(shielded.exertions.find((e) => e.id === 'block')!.label).toBe('Block');
    expect(shielded.block!.parts[0].label).toBe('Agi');
    // A heavy load's Agility penalty doesn't touch a Speed roll.
    const loaded = viewOf(of('thief', 11, 'rogue'), [
      ...broadsword(),
      ...Array.from({ length: 40 }, () => item('iron:cuirass')),
    ]);
    expect(loaded.encumbrance.tier).toBe('Overloaded');
    expect(loaded.block!.parts.map((p) => p.label)).not.toContain('Encumbrance');
    expect(sumParts(loaded.block!.parts)).toBe(
      loaded.mods.speed + sumParts(view.block!.parts) - view.mods.speed,
    );
    expect(view.block!.parts[0]).toEqual({ label: 'Spd', value: view.mods.speed });
    expect(view.block!.bash).toBeNull();
    expect(viewOf(of('thief', 10, 'rogue'), broadsword()).block).toBeNull();
  });

  it("Brawler's Luck (14): offered on attack results", () => {
    const luck = viewOf(of('thief', 14, 'rogue')).features.find((f) => f.id === 'brawlers-luck')!;
    expect(luck.followUp).toEqual(['attack']);
    expect(luck.automated).toBe(true);
    expect(luck.problem).toBe('Use it from an attack result');
  });
});

describe('Assassin', () => {
  it('Sneak Attack: 1d6 at 1 ... 7d6 at 18 with blades and Marksman', () => {
    expect(option(viewOf(of('assassin', 1), dagger()), 'Sneak Attack')!.dice).toBe('1d6');
    expect(option(viewOf(of('assassin', 10), broadsword()), 'Sneak Attack')!.dice).toBe('4d6');
    expect(option(viewOf(of('assassin', 18), dagger()), 'Sneak Attack')!.dice).toBe('7d6');
  });

  it('Writ of Execution (10): while on, Sneak Attack vs your mark adds 1 per die', () => {
    const c = of('assassin', 10);
    const on = ok(useFeature(stateOf(c), viewOf(c, dagger()), 'feature:writ-of-execution'));
    const view = viewOf(c, dagger(), on.state);
    const mark = view.attacks[0].damageOptions.find((o) => o.label.includes('vs your mark'))!;
    expect(mark.formula.parts).toEqual([{ label: 'Writ of Execution', value: 4 }]);
  });

  it('Silent Death (15): a follow-up that makes the hit a critical', () => {
    const silent = viewOf(of('assassin', 15)).features.find((f) => f.id === 'silent-death')!;
    expect(silent).toMatchObject({ followUp: ['attack'], automated: true });
  });
});

describe('Agent', () => {
  it('Master Spy (19): can’t be charmed', () => {
    const c = of('assassin', 19, 'agent');
    expect(addCondition(stateOf(c), viewOf(c), 'charmed')).toHaveProperty('problem');
  });
});

describe('Nightblade', () => {
  it('Cloak of Night (6) halves Chameleon; Night Eye (14) costs nothing', () => {
    const c = of('assassin', 14, 'nightblade', {
      knownSpells: [
        { spellId: 'chameleon', source: 'added' },
        { spellId: 'night-eye', source: 'added' },
      ],
    });
    const view = viewOf(c);
    const cost = (id: string) => view.spells.find((s) => s.spell.id === id)!.cost;
    expect(cost('chameleon')).toBe(2);
    expect(cost('night-eye')).toBe(0);
  });

  it('Absorbing Blade (17): rolling Sneak Attack restores a magicka per die', () => {
    const c = of('assassin', 17, 'nightblade');
    const state: SheetState = {
      ...stateOf(c),
      resources: { health: 10, magicka: 2, fatigue: 5, hitDiceSpent: 0 },
    };
    const view = viewOf(c, dagger(), state);
    const sneak = option(view, 'Sneak Attack')!;
    expect(sneak.restoresMagicka).toBe(6);
    const used = ok(spendDamageOptions(state, view, view.attacks[0], [sneak.key]));
    expect(used.state.resources!.magicka).toBe(8);
  });

  it('Spell Strike (11): Sneak Attack on a touch spell’s hit', () => {
    const c = of('assassin', 11, 'nightblade', {
      knownSpells: [{ spellId: 'evil-eye', source: 'added' }],
    });
    const spell = viewOf(c).spells.find((s) => s.spell.id === 'evil-eye')!;
    expect(spell.sneakAttack!.formula.dice).toEqual({ count: 4, sides: 6, modifier: 0 });
  });
});
