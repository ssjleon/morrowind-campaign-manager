import { levelMagicka } from '../../../rules/magicka';
import { ConditionId, FortifyEffect } from '../../../models';
import { deriveSheet } from './derive';
import {
  fullCatalog,
  historyTo,
  item,
  sheetData,
  stateOf,
  testCharacter,
  testWarrior,
} from './testing';

// The fixtures (every attribute 12):
// - High Elf male Mage, The Mage: Int 14 (+2), Wil 13 (+1), Str 11, Spd 11, others 12 (+1).
// - Nord male Warrior, The Warrior (Warwyrd 3): Str 14 (+2), End 14 (+2), Int/Agi/Per 11,
//   Wil/Spd/Lck 12 (+1).

const effect = (target: FortifyEffect['target'], amount: number): FortifyEffect => ({
  id: `${target}-${amount}`,
  source: 'Test',
  target,
  amount,
});

const added = (id: ConditionId) => ({ id, source: null, duration: null });

describe('deriveSheet', () => {
  describe('a new High Elf Mage', () => {
    const mage = testCharacter();
    const view = deriveSheet(mage, stateOf(mage), [], sheetData);

    it('shows the first effect of each ingredient to a Mage not proficient in Alchemy', () => {
      expect(view.alchemy.knownCount).toBe(view.alchemy.proficient ? 2 : 1);
      expect(view.alchemy.checkParts[0].label).toBe('Int');
    });

    it('works out the maximums from the rules', () => {
      // Health: d8 max 8 + End 1 + Str 0. Magicka: (Int 14 + 2) × (100 + 150 + 50)%.
      // Fatigue: 8 + Str 0 + End 1 + Agi 1 + Wil 1.
      expect(view.pools.health).toMatchObject({ current: 9, max: 9 });
      expect(view.pools.magicka).toMatchObject({ current: 48, max: 48 });
      expect(view.pools.fatigue).toMatchObject({ current: 11, max: 11 });
    });

    it('starts full (resources null), Fresh, unarmored and unencumbered', () => {
      expect(view.fatigueBand).toBe('Fresh');
      expect(view.fatigueMod).toBe(1);
      expect(view.ac.total).toBe(10);
      expect(view.ac.parts).toEqual([
        { label: 'Base', value: 10 },
        { label: 'Spd', value: 0 },
      ]);
      expect(view.encumbrance).toMatchObject({ weight: 0, capacity: 275, tier: 'Light' });
      expect(view.movement).toBe(30);
      expect(view.proficiencyBonus).toBe(2);
      expect(view.actProblem).toBeNull();
    });

    it('rolls Firebite to hit with Wil + Prof + High Elf Destruction +2 + Fresh', () => {
      const firebite = view.spells.find((s) => s.spell.id === 'firebite')!;
      expect(firebite.hitParts).toEqual([
        { label: 'Wil', value: 1 },
        { label: 'Prof', value: 2 },
        { label: 'Racial', value: 2 },
        { label: 'Fatigue', value: 1 },
      ]);
      expect(firebite.hitBonus).toBe(6);
      expect(firebite.saveDC).toBeNull();
      expect(firebite.damage.map((d) => d.text)).toEqual(['1d12']);
      expect(firebite.castProblem).toBeNull();
    });

    it('marks the Mage saving throws (Int, Wil) as proficient', () => {
      const int = view.attributes.find((a) => a.id === 'intelligence')!;
      expect(int).toMatchObject({ normal: 14, current: 14, mod: 2, saveProficient: true });
      expect(int.save).toEqual([
        { label: 'Int', value: 2 },
        { label: 'Prof', value: 2 },
        { label: 'Fatigue', value: 1 },
      ]);
    });

    it('lists the class features up to level 1 and the race traits', () => {
      const names = view.features.map((f) => f.name);
      expect(names).toContain('Spellcasting');
      expect(names).toContain('Highborn');
      expect(names).not.toContain('Meditation'); // level 2
    });

    it('initiative is d20 + Agility mod', () => {
      expect(view.initiative).toEqual({ parts: [{ label: 'Agi', value: 1 }], bonus: 1, modes: [] });
    });
  });

  describe('a Nord Warrior with gear', () => {
    const warrior = testWarrior();
    const items = [
      item('iron-longsword', { equipped: true }),
      item('iron:cuirass', { equipped: true }),
      item('iron:pauldron', { equipped: true }),
      item('iron:pauldron', { equipped: true }),
      item('netch-leather-shield', { equipped: true }),
      item('iron-dagger'),
    ];
    const view = deriveSheet(warrior, stateOf(warrior), items, sheetData);

    it('works out AC from the equipped armor, shield, Nord Heavy Armor and Sword and Board', () => {
      // 10 + End 2 + armor 15 points → 1 + shield 1 + Nord Heavy Armor 1 + Sword and Board 1.
      expect(view.ac.total).toBe(16);
      expect(view.ac.parts).toEqual([
        { label: 'Base', value: 10 },
        { label: 'End', value: 2 },
        { label: 'Heavy armor', value: 1 },
        { label: 'Shield', value: 1 },
        { label: 'Racial', value: 1 },
        { label: 'Fighting style', value: 1 },
      ]);
    });

    it('lists only equipped weapons as attacks, with the Warwyrd on melee hits', () => {
      // The sword, then the unarmed strike everyone has.
      expect(view.attacks.map((a) => a.weapon.skill)).toEqual(['Long Blade', 'Hand-to-hand']);
      const sword = view.attacks[0];
      expect(sword.hitParts).toEqual([
        { label: 'Str', value: 2 },
        { label: 'Prof', value: 2 },
        { label: 'Racial', value: 1 },
        { label: 'Fatigue', value: 1 },
        { label: 'Warwyrd', value: 3 },
      ]);
      expect(sword.hitBonus).toBe(9);
      expect(sword.damageText).toBe('1d8 + 2');
      expect(sword.critMin).toBe(20);
    });

    it('attacks with an enchanted weapon at its base weapon stats, noting the enchantment', () => {
      const club = deriveSheet(
        warrior,
        stateOf(warrior),
        [item('firebite-club', { equipped: true })],
        sheetData,
        fullCatalog,
      ).attacks[0];
      expect(club.weapon).toMatchObject({ name: 'Firebite Club', damageDie: '1d4', hands: 1 });
      expect(club.damageText).toBe('1d4 + 2');
      expect(club.enchantment).toBe('+1d4 fire damage.');
    });

    it('lists the worn pieces, their armor points and the armor bonus for the AC breakdown', () => {
      expect(view.ac.pieces).toMatchObject([
        { name: 'Iron Cuirass', points: 9 },
        { name: 'Iron Pauldron', points: 3 },
        { name: 'Iron Pauldron', points: 3 },
      ]);
      expect([view.ac.armorPoints, view.ac.armorBonus]).toEqual([15, 1]);
    });

    it('gives a Strikes weapon its strike and a melee weapon its poison', () => {
      const doc = item('firebite-club', { equipped: true });
      const poison = { name: 'Standard Paralyze', effects: [], dc: 12 };
      const club = deriveSheet(
        warrior,
        { ...stateOf(warrior), weaponPoisons: { [doc.id]: poison } },
        [doc],
        sheetData,
        fullCatalog,
      ).attacks[0];
      expect(club.strike?.rolls.map((r) => r.label)).toEqual(['1d4 fire']);
      expect(club.coatable).toBe(true);
      expect(club.poison).toEqual(poison);
      expect(club.ammoKind).toBeNull();
    });

    it('carries everything, worn or not', () => {
      // Longsword 20, cuirass 30, two pauldrons 10 each, netch shield 6, dagger 3.
      const dagger = sheetData.weapons.weapons.find((w) => w.id === 'iron-dagger')!.weight;
      expect(view.encumbrance.weight).toBe(20 + 30 + 10 + 10 + 6 + dagger);
      expect(view.encumbrance.capacity).toBe(350);
    });

    it('counts the Nord powers', () => {
      const powers = view.features.filter((f) => f.origin === 'race' && f.uses);
      expect(powers.map((p) => [p.key, p.kind, p.uses?.max, p.uses?.used])).toEqual([
        ['race:North Wind', 'toggle', 1, 0],
        ['race:Woad', 'toggle', 1, 0],
      ]);
    });
  });

  describe('play state', () => {
    it('lowers everything derived from a damaged attribute', () => {
      const mage = testCharacter();
      const view = deriveSheet(
        mage,
        { ...stateOf(mage), attributeDamage: { endurance: 4 } },
        [],
        sheetData,
      );
      // End 12 → 8: mod +1 → -1, so health 9 → 7 and fatigue 11 → 9.
      const end = view.attributes.find((a) => a.id === 'endurance')!;
      expect(end).toMatchObject({ normal: 12, damage: 4, current: 8, mod: -1 });
      expect(view.pools.health.max).toBe(7);
      expect(view.pools.fatigue.max).toBe(9);
    });

    it('adds Fortify Magicka after the percentages, and Fortify Strength to the score', () => {
      const mage = testCharacter();
      const effects = [effect('magicka', 10), effect('strength', 5)];
      const view = deriveSheet(mage, { ...stateOf(mage), effects }, [], sheetData);
      expect(view.pools.magicka).toMatchObject({ baseMax: 48, max: 58, fortify: 10 });
      expect(view.attributes.find((a) => a.id === 'strength')).toMatchObject({
        normal: 11,
        fortify: 5,
        current: 16,
        mod: 3,
      });
    });

    it('adds Fortify AC effects to the AC', () => {
      const mage = testCharacter();
      const view = deriveSheet(
        mage,
        { ...stateOf(mage), effects: [effect('armorClass', 4)] },
        [],
        sheetData,
      );
      expect(view.ac.total).toBe(14);
      expect(view.ac.parts).toContainEqual({ label: 'Effects', value: 4 });
    });

    it('shows saved current values, never above the maximum', () => {
      const mage = testCharacter();
      const resources = { health: 50, magicka: 10, fatigue: 2, hitDiceSpent: 1 };
      const view = deriveSheet(mage, { ...stateOf(mage), resources }, [], sheetData);
      expect(view.pools.health.current).toBe(9);
      expect(view.pools.magicka.current).toBe(10);
      expect(view.fatigueBand).toBe('Weary');
      expect(view.hitDice).toEqual({ die: 'd8', available: 0, total: 1 });
    });

    it('blocks acting and casting while collapsed, but not saves', () => {
      const mage = testCharacter();
      const resources = { health: 9, magicka: 48, fatigue: 0, hitDiceSpent: 0 };
      const view = deriveSheet(mage, { ...stateOf(mage), resources }, [], sheetData);
      expect(view.actProblem).toBe("Collapsed: you can't act");
      expect(view.spells[0].castProblem).toBe("Collapsed: you can't cast");
      expect(view.attributes[0].save.map((p) => p.label)).not.toContain('Fatigue');
    });

    it('disables Cast without enough magicka', () => {
      const mage = testCharacter();
      const resources = { health: 9, magicka: 4, fatigue: 11, hitDiceSpent: 0 };
      const view = deriveSheet(mage, { ...stateOf(mage), resources }, [], sheetData);
      const firebite = view.spells.find((s) => s.spell.id === 'firebite')!;
      // Firebite 6 - Efficient Casting 1 = 5.
      expect(firebite.castProblem).toBe('Not enough magicka (needs 5, you have 4)');
    });
  });
});

describe('deriveSheet: proficiencies, passives and conditions', () => {
  it('marks the class weapon and armor skills proficient (Warrior: Long Blade, Block)', () => {
    const warrior = testWarrior();
    const view = deriveSheet(warrior, stateOf(warrior), [], sheetData);
    const skill = (id: string) => view.skills.find((s) => s.skill.id === id)!;
    expect(skill('long-blade').proficient).toBe(true);
    expect(skill('block').proficient).toBe(true);
    expect(skill('destruction').proficient).toBe(false);
  });

  it('works out Passive Perception and Bargaining without the fatigue band', () => {
    // The Mage: Lck 12 (+1), Per 12 (+1), neither skill proficient, Fresh (+1 not added).
    const mage = testCharacter();
    const view = deriveSheet(mage, stateOf(mage), [], sheetData);
    expect(view.passives.map((p) => [p.name, p.total])).toEqual([
      ['Passive Perception', 11],
      ['Bargaining', 11],
    ]);
  });

  it('adds attribute score improvements to the score and the modifier', () => {
    const mage = testCharacter(
      {},
      {
        level: 4,
        levelHistory: historyTo(4, { 4: { asi: { kind: 'single', attribute: 'luck' } } }),
      },
    );
    const view = deriveSheet(mage, stateOf(mage), [], sheetData);
    const luck = view.attributes.find((a) => a.id === 'luck')!;
    expect([luck.current, luck.mod]).toEqual([14, 2]);
  });

  it("ignores equipped gear the class can't use: a Mage's iron cuirass gives no AC", () => {
    const mage = testCharacter();
    const items = [
      item('iron:cuirass', { equipped: true }),
      item('iron-war-axe', { equipped: true }),
    ];
    const view = deriveSheet(mage, stateOf(mage), items, sheetData);
    expect(view.ac.total).toBe(10);
    expect(view.attacks.map((a) => a.itemId)).toEqual(['unarmed']);
  });

  it('lists conditions and blocks acting while Stunned; Str and Agi saves fail', () => {
    const mage = testCharacter();
    const view = deriveSheet(
      mage,
      { ...stateOf(mage), conditions: [added('stunned')] },
      [],
      sheetData,
    );
    expect(view.conditions).toEqual([
      expect.objectContaining({ id: 'stunned', name: 'Stunned', source: 'player' }),
    ]);
    expect(view.actProblem).toBe("Stunned: you can't act");
    expect(view.spells[0].castProblem).toBe("Stunned: you can't act");
    const save = (id: string) => view.attributes.find((a) => a.id === id)!.saveAutoFail;
    expect(save('strength')).toBe('Stunned: Strength saving throws fail automatically');
    expect(save('willpower')).toBeNull();
  });

  it('Silenced stops casting but not acting', () => {
    const mage = testCharacter();
    const view = deriveSheet(
      mage,
      { ...stateOf(mage), conditions: [added('silenced')] },
      [],
      sheetData,
    );
    expect(view.actProblem).toBeNull();
    expect(view.spells[0].castProblem).toBe("Silenced: you can't cast spells");
  });

  it('adds Unconscious, Paralyzed and Prone at Health 0, and gives attacks disadvantage', () => {
    const mage = testCharacter();
    const resources = { health: 0, magicka: 48, fatigue: 11, hitDiceSpent: 0 };
    const view = deriveSheet(mage, { ...stateOf(mage), resources }, [], sheetData);
    expect(view.conditions.map((c) => [c.id, c.source])).toEqual([
      ['paralyzed', 'health'],
      ['prone', 'health'],
      ['unconscious', 'health'],
    ]);
    expect(view.actProblem).toBe("Unconscious: you can't act");
    expect(view.attackModes).toEqual([{ mode: 'disadvantage', source: 'Prone', situation: null }]);
  });
});

describe('deriveSheet: everything follows the level history', () => {
  const battlemage = historyTo(5, {
    3: { subclassId: 'battlemage' },
    4: { asi: { kind: 'single', attribute: 'endurance' } },
  });
  const at = (level: number) => {
    const c = testCharacter({}, { level, levelHistory: battlemage });
    return deriveSheet(c, stateOf(c), [], sheetData);
  };

  it('level 5 Battlemage: specialty, grants, ASI, health rolls, magicka, features, hit dice', () => {
    const one = at(1);
    const five = at(5);
    expect(five.subclass?.id).toBe('battlemage');
    expect(five.proficiencies.armor).toEqual(['Heavy']);
    expect(five.proficiencies.expertise.has('destruction')).toBe(true);
    expect(five.proficiencyBonus).toBe(3);
    const end = (v: typeof five) => v.attributes.find((a) => a.id === 'endurance')!.normal;
    expect(end(five)).toBe(end(one) + 2);
    // Levels 2-3 add 5 + the level 1 End mod, levels 4-5 5 + the mod after the ASI.
    const endBefore = one.mods.endurance;
    const endAfter = five.mods.endurance;
    expect(endAfter).toBe(endBefore + 1);
    const first = Math.max(1, 8 + endBefore + five.mods.strength);
    expect(five.healthByLevel).toEqual([
      first,
      5 + endBefore,
      5 + endBefore,
      5 + endAfter,
      5 + endAfter,
    ]);
    expect(five.pools.health.max).toBe(first + 2 * (5 + endBefore) + 2 * (5 + endAfter));
    // Level 1 Int + mod, levels 2-5 half Int + mod each (Int unchanged by the ASI).
    const int = one.attributes.find((a) => a.id === 'intelligence')!.normal;
    expect(five.magickaByLevel).toEqual([
      levelMagicka(int, 1),
      ...Array(4).fill(levelMagicka(int, 2)),
    ]);
    expect(five.pools.magicka.max).toBeGreaterThan(one.pools.magicka.max * 2);
    expect(five.features.map((f) => f.name)).toContain('War Wizard');
    expect(five.features.map((f) => f.name)).toContain('School Focus');
    expect(five.hitDice.total).toBe(5);
  });

  it('an Endurance ASI at level 4 changes the health of levels 4 and up only', () => {
    expect(at(4).healthByLevel.slice(0, 3)).toEqual(at(3).healthByLevel);
    expect(at(4).healthByLevel[3]).toBe(at(3).healthByLevel[2] + 1);
    expect(at(5).pools.health.max - at(4).pools.health.max).toBe(at(4).healthByLevel[3]);
  });

  it('an Intelligence ASI at level 8 changes magicka from level 8 on only', () => {
    const history = historyTo(8, { 8: { asi: { kind: 'single', attribute: 'intelligence' } } });
    const view = (level: number) => {
      const c = testCharacter({}, { level, levelHistory: history });
      return deriveSheet(c, stateOf(c), [], sheetData);
    };
    const one = view(1);
    const seven = view(7);
    const eight = view(8);
    const int = one.attributes.find((a) => a.id === 'intelligence')!.normal;
    expect(eight.attributes.find((a) => a.id === 'intelligence')!.normal).toBe(int + 2);
    const percent = one.pools.magicka.baseMax / levelMagicka(int, 1);
    const later = levelMagicka(int, 2);
    expect(seven.magickaByLevel).toEqual([levelMagicka(int, 1), ...Array(6).fill(later)]);
    expect(eight.magickaByLevel[7]).toBe(levelMagicka(int + 2, 8));
    expect(seven.pools.magicka.baseMax).toBe(
      Math.floor((levelMagicka(int, 1) + 6 * later) * percent),
    );
    expect(eight.pools.magicka.baseMax).toBe(
      Math.floor((levelMagicka(int, 1) + 6 * later + levelMagicka(int + 2, 8)) * percent),
    );
    // Not 7 × the new score's share.
    expect(eight.pools.magicka.baseMax).toBeLessThan(
      Math.floor((levelMagicka(int + 2, 1) + 7 * levelMagicka(int + 2, 8)) * percent),
    );
  });

  it('attribute damage shifts every level by the same amount (Spellbook: recalculated)', () => {
    const c = testCharacter({}, { level: 5, levelHistory: battlemage });
    const plain = deriveSheet(c, stateOf(c), [], sheetData);
    // Endurance −4 is −2 on every level's mod: −2 × 5 levels.
    const hurt = deriveSheet(
      c,
      { ...stateOf(c), attributeDamage: { endurance: 4 } },
      [],
      sheetData,
    );
    expect(hurt.healthByLevel.slice(1)).toEqual(plain.healthByLevel.slice(1).map((h) => h - 2));
    expect(hurt.pools.health.baseMax).toBe(plain.pools.health.baseMax - 10);
  });

  it('the same history read at level 2 has none of it (as after levelling down)', () => {
    const two = at(2);
    expect(two.subclass).toBeNull();
    expect(two.proficiencies.armor).toEqual([]);
    expect(two.proficiencies.expertise.has('destruction')).toBe(false);
    expect(two.features.map((f) => f.name)).not.toContain('War Wizard');
    expect(two.attributes.find((a) => a.id === 'endurance')!.normal).toBe(
      at(1).attributes.find((a) => a.id === 'endurance')!.normal,
    );
  });

  it('school expertise doubles Prof on spells; School Focus adds +1', () => {
    const c = testCharacter(
      {},
      {
        level: 5,
        levelHistory: historyTo(5, {
          3: { subclassId: 'battlemage' },
          5: { choices: { 'school-focus': ['Destruction'] } },
        }),
      },
    );
    const view = deriveSheet(c, stateOf(c), [], sheetData);
    const firebite = view.spells.find((s) => s.spell.id === 'firebite')!;
    expect(firebite.hitParts!.find((p) => p.label === 'Expertise')!.value).toBe(6);
    expect(firebite.hitParts!.find((p) => p.label === 'School Focus')!.value).toBe(1);
  });

  it('Spell Mastery: the Apprentice spell costs nothing, the Journeyman one is free once', () => {
    const apprentice = sheetData.spells.spells.find(
      (s) => s.school === 'Destruction' && s.levelRank === 2,
    )!;
    const journeyman = sheetData.spells.spells.find(
      (s) => s.school === 'Destruction' && s.levelRank === 3,
    )!;
    const c = testCharacter(
      {},
      {
        level: 17,
        levelHistory: historyTo(17, {
          3: { subclassId: 'wizard', choices: { 'arcane-devotion': ['Destruction', 'Illusion'] } },
          5: { choices: { 'school-focus': ['Destruction'] } },
          13: { choices: { 'school-focus-2': ['Destruction'] } },
          17: { choices: { 'spell-mastery': [apprentice.id, journeyman.id] } },
        }),
      },
    );
    c.knownSpells = [
      ...c.knownSpells,
      { spellId: apprentice.id, source: 'added' },
      { spellId: journeyman.id, source: 'added' },
    ];
    const view = deriveSheet(c, stateOf(c), [], sheetData);
    const a = view.spells.find((s) => s.spell.id === apprentice.id)!;
    const j = view.spells.find((s) => s.spell.id === journeyman.id)!;
    expect([a.mastery, a.cost]).toEqual(['free', 0]);
    expect([j.mastery, j.cost, j.freeCasts.map((f) => [f.name, f.problem])]).toEqual([
      'shortRest',
      // Arcane Resilience (Mage 15): Journeyman spells -4.
      journeyman.magicka - 4,
      [['Spell Mastery', null]],
    ]);
    const used = deriveSheet(
      c,
      { ...stateOf(c), powerUses: { 'feature:spell-mastery': 1 } },
      [],
      sheetData,
    );
    expect(used.spells.find((s) => s.spell.id === journeyman.id)!.freeCasts[0].problem).toBe(
      'Used: free again after a short or long rest',
    );
    // School Focus (2) on Destruction: +2.
    expect(view.levels.schoolFocus).toEqual({ Destruction: 2 });
    // Arcane Devotion: picks shown on the feature.
    expect(view.features.find((f) => f.name === 'Arcane Devotion')!.picks).toEqual([
      'Destruction, Illusion',
    ]);
  });

  it('Tongue shouts are listed with the words of power', () => {
    const c = testCharacter(
      { classId: 'barbarian', chosenSkillProficiencies: ['acrobatics', 'armorer'] },
      {
        level: 9,
        levelHistory: historyTo(9, {
          3: { subclassId: 'tongue', choices: { 'tongue-thuum': ['fire-breath', 'cyclone'] } },
          6: { choices: { 'tongue-war-cry': ['storm-call'] } },
          9: { choices: { 'tongue-two-words': ['disarm'] } },
        }),
      },
    );
    const view = deriveSheet(c, stateOf(c), [], sheetData);
    expect(view.shouts.map((s) => s.shout.id)).toEqual([
      'fire-breath',
      'cyclone',
      'storm-call',
      'disarm',
    ]);
    expect(view.levels.shoutWords).toBe(2);
  });
});
