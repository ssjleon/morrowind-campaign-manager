import { Character, InventoryItem, LevelEntry, WithId } from '../../../models';
import { deriveSheet, SheetState, SheetView } from './derive';
import { spendDamageOptions, spendExertion, useFeature, useFollowUp } from './feature-actions';
import { fullCatalog, historyTo, item, sheetData, stateOf, testWarrior } from './testing';

/** Warrior features, fighting styles, Knight, Crusader and Blademaster (batch 2). */

const viewOf = (
  c: Character,
  items: WithId<InventoryItem>[] = [],
  state: SheetState = stateOf(c),
): SheetView => deriveSheet(c, state, items, sheetData, fullCatalog);

function ok<T extends object>(result: T | { problem: string }): T {
  if ('problem' in result) throw new Error(`Unexpected problem: ${result.problem}`);
  return result;
}

function warrior(
  level: number,
  overrides: Partial<Character> = {},
  picks: Record<number, Partial<LevelEntry>> = {},
  style = 'Sword and Board',
): WithId<Character> {
  const c = testWarrior({ level, levelHistory: historyTo(level, picks), ...overrides });
  return { ...c, fightingStyle: style };
}

const specialty = (id: string) => ({ 3: { subclassId: id } });
const tired = (c: Character, fatigue = 10, magicka = 10): SheetState => ({
  ...stateOf(c),
  resources: { health: 5, magicka, fatigue, hitDiceSpent: 0 },
});

describe('Warrior', () => {
  it('Second Wind: heals 1d10 + level and 2 fatigue, once per short rest', () => {
    const c = warrior(4);
    const state = tired(c, 3);
    const view = viewOf(c, [], state);
    const used = ok(useFeature(state, view, 'feature:second-wind', { rolls: [6] }));
    // 1d10 (6) + level 4 = 10: Health 5 -> 15 (capped at max).
    expect(used.state.resources!.health).toBe(Math.min(view.pools.health.max, 15));
    expect(used.state.resources!.fatigue).toBe(5);
    const after = viewOf(c, [], used.state);
    expect(after.features.find((f) => f.id === 'second-wind')!.uses).toMatchObject({ left: 0 });
  });

  it('Extra Attack: 2 attacks at 5, 3 at 15', () => {
    expect(viewOf(warrior(4)).attacksPerAction).toBe(1);
    expect(viewOf(warrior(5)).attacksPerAction).toBe(2);
    expect(viewOf(warrior(15)).attacksPerAction).toBe(3);
  });

  it('Armor Training: +1 AC while wearing armor (level 10)', () => {
    const armor = [item('iron:cuirass', { equipped: true })];
    const at10 = viewOf(warrior(10), armor);
    expect(at10.ac.parts).toContainEqual({ label: 'Armor Training', value: 1 });
    expect(viewOf(warrior(9), armor).ac.total).toBe(at10.ac.total - 1);
    expect(viewOf(warrior(10)).ac.parts.map((p) => p.label)).not.toContain('Armor Training');
  });

  it('Guild Champion (18): Second Wind, Battle Surge and Indomitable get 2 uses', () => {
    const view = viewOf(warrior(18));
    for (const id of ['second-wind', 'battle-surge', 'indomitable']) {
      expect(view.features.find((f) => f.id === id)!.uses!.max).toBe(2);
    }
  });

  it('Indomitable: a reroll on a save result spends a use', () => {
    const c = warrior(13);
    const view = viewOf(c);
    const indomitable = view.features.find((f) => f.id === 'indomitable')!;
    expect(indomitable.followUp).toEqual(['save']);
    expect(indomitable.problem).toBe('Use it from a save result');
    const used = ok(useFollowUp(stateOf(c), view, indomitable.key, 'rerolled'));
    expect(used.state.powerUses[indomitable.key]).toBe(1);
    expect(useFollowUp(used.state, viewOf(c, [], used.state), indomitable.key, 'x')).toEqual({
      problem: 'Indomitable is used up until your next long rest',
    });
  });

  it('Conditioned (7): power attacks cost 1 less, Block costs 0, no heavy armor fatigue', () => {
    const gear = [
      item('iron-longsword', { equipped: true }),
      item('netch-leather-shield', { equipped: true }),
      item('iron:cuirass', { equipped: true }),
    ];
    const before = viewOf(warrior(6), gear);
    const after = viewOf(warrior(7), gear);
    expect(before.attacks[0].powerAttack.cost).toBe(2);
    expect(after.attacks[0].powerAttack.cost).toBe(1);
    expect(before.exertions.find((e) => e.id === 'block')!.cost).toBe(1);
    expect(after.exertions.find((e) => e.id === 'block')!.cost).toBe(0);
    expect(before.heavyArmorFatigue).toEqual({ cost: 1, source: 'Heavy armor' });
    expect(after.heavyArmorFatigue).toEqual({ cost: 0, source: 'Conditioned' });
  });
});

describe('exertions', () => {
  const c = warrior(1);
  const sword = [item('iron-longsword', { equipped: true })];

  it('a power attack pays its fatigue first', () => {
    const state = tired(c, 5);
    const view = viewOf(c, sword, state);
    const paid = ok(spendExertion(state, view, view.attacks[0].powerAttack, 'Power attack'));
    expect(paid.state.resources!.fatigue).toBe(3);
    expect(paid.log.text).toBe('Power attack (2 fatigue): Fatigue 5 → 3');
  });

  it('is refused while Weary', () => {
    const state = tired(c, 1);
    const view = viewOf(c, sword, state);
    expect(view.fatigueBand).toBe('Weary');
    expect(view.attacks[0].powerAttack.problem).toBe(
      'Weary: power attacks, sprints, leaps, shield bashes and blocks are unavailable',
    );
    expect(view.exertions.find((e) => e.id === 'sprint')!.problem).not.toBeNull();
  });

  it('follow the load at every tier, Feather and Burden included', () => {
    const gear = [item('iron-shield', { equipped: true }), item('iron-dagger', { equipped: true })];
    // The Burden that takes the load to this share of what the character can carry.
    const at = (percent: number, feather = 0): SheetView => {
      const { weight, capacity } = viewOf(c, gear).encumbrance;
      const carry = (kind: 'feather' | 'burden', amount: number) => ({
        id: kind,
        source: kind,
        target: 'carry' as const,
        kind,
        amount,
        duration: null,
      });
      return viewOf(c, gear, {
        ...tired(c, 10),
        effects: [
          carry('burden', Math.floor((capacity * percent) / 100 - weight)),
          ...(feather ? [carry('feather', feather)] : []),
        ],
      });
    };
    const cost = (v: SheetView, id: string) => v.exertions.find((e) => e.id === id)!.cost;
    const refused = (v: SheetView) => [
      ...v.exertions.filter((e) => e.problem).map((e) => e.id),
      ...(v.attacks.every((a) => a.powerAttack.problem) ? ['powerAttack'] : []),
    ];
    const seen = [20, 45, 70, 90].map((p) => {
      const v = at(p);
      return [v.encumbrance.tier, cost(v, 'sprint'), refused(v)];
    });
    expect(seen).toEqual([
      ['Light', 2, []],
      ['Burdened', 3, []],
      ['Heavy', 2, ['sprint', 'leap']],
      ['Overloaded', 2, ['sprint', 'leap', 'block', 'shieldBash', 'powerAttack']],
    ]);
    // A Feather takes it back down.
    expect(at(45, 1000).encumbrance.tier).toBe('Light');
    expect(cost(at(45, 1000), 'sprint')).toBe(2);
    // Paying takes the Burdened cost.
    const v = at(45);
    const sprint = v.exertions.find((e) => e.id === 'sprint')!;
    const paid = ok(spendExertion(tired(c, 10), v, sprint, 'Sprint'));
    expect(paid.state.resources!.fatigue).toBe(7);
  });

  it('with a shield: Block (the Block skill roll) and Shield bash (1d4 + Str, light shield)', () => {
    const view = viewOf(c, [item('netch-leather-shield', { equipped: true })]);
    expect(view.exertions.map((e) => e.id)).toEqual(['sprint', 'leap', 'block', 'shieldBash']);
    expect(view.block!.bash!.dice).toEqual({ count: 1, sides: 4, modifier: 0 });
    expect(view.block!.parts).toEqual(view.skills.find((s) => s.skill.id === 'block')!.parts);
  });
});

describe('fighting styles', () => {
  it('Marksman: +2 to hit with Marksman weapons only', () => {
    const c = warrior(1, {}, {}, 'Marksman');
    const view = viewOf(c, [
      item('iron-throwing-knife', { equipped: true }),
      item('iron-longsword', { equipped: true }),
    ]);
    const knife = view.attacks.find((a) => a.weapon.skill === 'Marksman')!;
    const sword = view.attacks.find((a) => a.weapon.skill === 'Long Blade')!;
    expect(knife.hitParts).toContainEqual({ label: 'Fighting Style: Marksman', value: 2 });
    expect(sword.hitParts.map((p) => p.label)).not.toContain('Fighting Style: Marksman');
  });

  it('Duelist: +2 damage with one one-handed melee weapon and nothing else in hand', () => {
    const c = warrior(1, {}, {}, 'Duelist');
    const alone = viewOf(c, [item('iron-broadsword', { equipped: true })]);
    expect(alone.attacks[0].damage.parts).toContainEqual({
      label: 'Fighting Style: Duelist',
      value: 2,
    });
    const shielded = viewOf(c, [
      item('iron-broadsword', { equipped: true }),
      item('netch-leather-shield', { equipped: true }),
    ]);
    expect(shielded.attacks[0].damage.parts.map((p) => p.label)).not.toContain(
      'Fighting Style: Duelist',
    );
  });

  it('Two-Handed: two-handed weapon dice of 1-2 are rerolled', () => {
    const c = warrior(1, {}, {}, 'Two-Handed');
    const view = viewOf(c, [item('iron-claymore', { equipped: true })]);
    expect(view.attacks[0].damage.rerollLow).toEqual({
      max: 2,
      label: 'Fighting Style: Two-Handed',
    });
  });

  it('dual wielding: the second Light weapon is the off-hand, without the attribute mod', () => {
    const daggers = [
      item('iron-dagger', { equipped: true }),
      item('iron-tanto', { equipped: true }),
    ];
    const plain = viewOf(warrior(1, {}, {}, 'Duelist'), daggers);
    expect(plain.attacks.map((a) => a.offHand)).toEqual([false, true, false]);
    const labels = (v: SheetView, i: number) => v.attacks[i].damage.parts.map((p) => p.label);
    // Short blades use Speed.
    expect(labels(plain, 0)).toContain('Spd');
    expect(labels(plain, 1)).not.toContain('Spd');
    // Twin Blades adds the mod to the off-hand attack too.
    const twin = viewOf(warrior(1, {}, {}, 'Twin Blades'), daggers);
    expect(labels(twin, 1)).toContain('Spd');
    // A dual-wielding power attack costs 3.
    expect(plain.attacks[0].powerAttack).toMatchObject({ id: 'dualPowerAttack', cost: 3 });
  });

  it('two non-Light one-handed weapons are not dual wielding', () => {
    const view = viewOf(warrior(1), [
      item('iron-broadsword', { equipped: true }),
      item('iron-mace', { equipped: true }),
    ]);
    expect(view.attacks.map((a) => a.offHand)).toEqual([false, false, false]);
  });
});

describe('Knight', () => {
  const sword = [item('iron-longsword', { equipped: true })];

  it('Charged Steel (11): a damage option with Prof uses per long rest; Paragon makes it 2d8', () => {
    const c = warrior(11, {}, specialty('knight'));
    const view = viewOf(c, sword);
    const option = view.attacks[0].damageOptions.find(
      (o) => o.featureKey === 'feature:charged-steel',
    )!;
    expect(option).toMatchObject({ dice: '1d8', spendsUse: true, note: '4 of 4 left' });
    const spent = ok(spendDamageOptions(stateOf(c), view, view.attacks[0], [option.key]));
    expect(spent.state.powerUses['feature:charged-steel']).toBe(1);
    expect(spent.options).toHaveLength(1);
    const paragon = viewOf(warrior(19, {}, specialty('knight')), sword);
    expect(
      paragon.attacks[0].damageOptions.find((o) => o.featureKey === 'feature:charged-steel')!.dice,
    ).toBe('2d8');
  });

  it('Rallying Banner (9): temporary Health equal to the level', () => {
    const c = warrior(9, {}, specialty('knight'));
    const used = ok(useFeature(stateOf(c), viewOf(c), 'feature:rallying-banner'));
    expect(used.state.tempHealth).toBe(9);
  });

  it('Potent Draughts (6): potions restore + Prof', () => {
    expect(viewOf(warrior(6, {}, specialty('knight'))).potionBonus).toEqual({
      value: 3,
      label: 'Potent Draughts',
    });
    expect(viewOf(warrior(5, {}, specialty('knight'))).potionBonus).toBeNull();
  });
});

describe('Crusader', () => {
  const mace = [item('iron-mace', { equipped: true })];

  it('Holy Strike (6): 5 magicka for +1d8 (2d8 vs undead); 2d8 / 3d8 at 17', () => {
    const c = warrior(6, {}, specialty('crusader'));
    const view = viewOf(c, mace, tired(c, 10, 20));
    const options = view.attacks[0].damageOptions;
    expect(options.map((o) => [o.label, o.dice, o.note])).toEqual([
      ['Holy Strike', '1d8', '5 magicka'],
      ['Holy Strike vs undead or Daedra', '2d8', '5 magicka'],
    ]);
    const spent = ok(spendDamageOptions(tired(c, 10, 20), view, view.attacks[0], [options[0].key]));
    expect(spent.state.resources!.magicka).toBe(15);
    const at17 = viewOf(warrior(17, {}, specialty('crusader')), mace);
    expect(at17.attacks[0].damageOptions.map((o) => o.dice)).toEqual(['2d8', '3d8']);
  });

  it('refuses Holy Strike without the magicka', () => {
    const c = warrior(6, {}, specialty('crusader'));
    const view = viewOf(c, mace, tired(c, 10, 3));
    expect(view.attacks[0].damageOptions[0].problem).toBe(
      'Not enough magicka for Holy Strike (needs 5, you have 3)',
    );
  });

  it('Aura of Faith (11): +1 to saves while conscious', () => {
    const view = viewOf(warrior(11, {}, specialty('crusader')));
    expect(view.attributes[0].save).toContainEqual({ label: 'Aura of Faith', value: 1 });
  });

  it('Champion of the Faith (19): Holy Strike costs nothing while it is on', () => {
    const c = warrior(19, {}, specialty('crusader'));
    const on = ok(useFeature(stateOf(c), viewOf(c), 'feature:champion-of-the-faith'));
    const view = viewOf(c, mace, on.state);
    expect(view.attacks[0].damageOptions[0].cost).toEqual({});
  });
});

describe('Blademaster', () => {
  const blade = [item('iron-broadsword', { equipped: true })];

  it('Blade Discipline (3): +1 hit and crit 19-20 with one blade and an empty hand', () => {
    const view = viewOf(warrior(3, {}, specialty('blademaster')), blade);
    expect(view.attacks[0].hitParts).toContainEqual({ label: 'Blade Discipline', value: 1 });
    expect(view.attacks[0].critMin).toBe(19);
    const withShield = viewOf(warrior(3, {}, specialty('blademaster')), [
      ...blade,
      item('netch-leather-shield', { equipped: true }),
    ]);
    expect(withShield.attacks[0].critMin).toBe(20);
  });

  it("Master's Precision (17): crit 18-20, Parry and Riposte costs no fatigue", () => {
    const view = viewOf(warrior(17, {}, specialty('blademaster')), blade);
    expect(view.attacks[0].critMin).toBe(18);
    expect(view.features.find((f) => f.id === 'parry-and-riposte')!.cost).toEqual({});
  });

  it('Feint (9): turned on, its +1d8 is a damage option that ends it', () => {
    const c = warrior(9, {}, specialty('blademaster'));
    const state = tired(c, 10);
    const on = ok(useFeature(state, viewOf(c, blade, state), 'feature:feint'));
    expect(on.state.resources!.fatigue).toBe(9);
    const view = viewOf(c, blade, on.state);
    const feint = view.attacks[0].damageOptions.find((o) => o.label === 'Feint')!;
    expect(feint).toMatchObject({ dice: '1d8', endsToggle: true });
    const used = ok(spendDamageOptions(on.state, view, view.attacks[0], [feint.key]));
    expect(used.state.activeFeatures).toEqual({});
  });

  it('Disarming Strike (11): its DC uses the weapon attribute', () => {
    const view = viewOf(warrior(11, {}, specialty('blademaster')), blade);
    const disarm = view.features.find((f) => f.id === 'disarming-strike')!;
    expect(disarm.dcs[0].value).toBe(8 + view.proficiencyBonus + view.mods.strength);
  });
});
