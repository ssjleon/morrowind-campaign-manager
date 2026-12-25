import { useFeature } from './feature-actions';
import { SheetState, SPELL_MASTERY_KEY, deriveSheet } from './derive';
import {
  ActionResult,
  addCondition,
  addDefense,
  addEffect,
  castFree,
  castSpell,
  changeGold,
  damageAttribute,
  damagePool,
  deathSaveRoll,
  removeCondition,
  removeDefense,
  removeEffect,
  resetDeathSaves,
  restoreAttribute,
  restorePool,
  settle,
  takeLongRest,
  takeShortRest,
  tickDeathSaves,
} from './actions';
import { MASSIVE_DAMAGE, noDeathSaves } from '../../../rules/death-saves';
import { inventoryWrite } from './inventory-write';
import { levelWrite } from './level-write';
import { historyTo, sheetData, stateOf, testCharacter, testWarrior } from './testing';

// Mage fixture maximums: Health 9, Magicka 48, Fatigue 11 (see derive.spec.ts).
const mage = testCharacter();
const fresh = stateOf(mage);
const viewOf = (state: SheetState, character = mage) =>
  deriveSheet(character, state, [], sheetData);

function ok(result: ActionResult) {
  if ('problem' in result) throw new Error(`Unexpected problem: ${result.problem}`);
  return result;
}

describe('health, magicka and fatigue', () => {
  it('takes damage, never below 0', () => {
    const hit = ok(damagePool(fresh, viewOf(fresh), 'health', 4));
    expect(hit.state.resources).toEqual({ health: 5, magicka: 48, fatigue: 11, hitDiceSpent: 0 });
    expect(hit.log).toEqual({
      kind: 'damage',
      text: 'Took 4 damage: Health 9 → 5',
      detail: null,
      flag: null,
    });
    const dead = ok(damagePool(fresh, viewOf(fresh), 'health', 40));
    expect(dead.state.resources!.health).toBe(0);
  });

  it('restores, never above the maximum', () => {
    const hurt = ok(damagePool(fresh, viewOf(fresh), 'fatigue', 6)).state;
    const back = ok(restorePool(hurt, viewOf(hurt), 'fatigue', 20));
    expect(back.state.resources!.fatigue).toBe(11);
    expect(back.log.text).toBe('Restored 6 fatigue: Fatigue 5 → 11');
  });

  it('says so when a pool is already full', () => {
    expect(restorePool(fresh, viewOf(fresh), 'magicka', 5)).toEqual({
      problem: 'Magicka is already full',
    });
  });

  it('only takes whole numbers above 0', () => {
    for (const amount of [0, -3, 1.5, NaN]) {
      expect(damagePool(fresh, viewOf(fresh), 'health', amount)).toEqual({
        problem: 'Enter a whole number above 0',
      });
    }
  });
});

describe('death saves', () => {
  const down = (successes = 0, failures = 0, extra: Partial<SheetState> = {}): SheetState => ({
    ...fresh,
    resources: { health: 0, magicka: 48, fatigue: 11, hitDiceSpent: 0 },
    deathSaves: { successes, failures, massive: false },
    ...extra,
  });

  it('damage at 0 Health is a failure, two on a critical hit', () => {
    const hit = ok(damagePool(down(1, 0), viewOf(down()), 'health', 3));
    expect(hit.state.deathSaves).toEqual({ successes: 1, failures: 1, massive: false });
    expect(hit.log.text).toBe('Took 3 damage: Health 0 → 0. 1 failed death save (1/3)');
    const crit = ok(damagePool(down(), viewOf(down()), 'health', 3, null, false, true));
    expect(crit.state.deathSaves.failures).toBe(2);
    expect(crit.log.text).toContain('Critical hit: 2 failed death saves (2/3)');
  });

  it('is no failure when temporary Health or an immunity takes it all', () => {
    const temp = down(0, 0, { tempHealth: 5 });
    expect(ok(damagePool(temp, viewOf(temp), 'health', 5)).state.deathSaves.failures).toBe(0);
    expect(ok(damagePool(temp, viewOf(temp), 'health', 6)).state.deathSaves.failures).toBe(1);
    const immune = down(0, 0, {
      addedDefenses: [
        { id: 'i', defense: 'immunity', type: 'fire', source: null, duration: null, resistEffect: false },
      ],
    });
    expect(
      ok(damagePool(immune, viewOf(immune), 'health', 9, 'fire')).state.deathSaves.failures,
    ).toBe(0);
  });

  it('dropping to 0 starts with no saves; a critical hit adds none', () => {
    const stale = { ...fresh, deathSaves: { successes: 2, failures: 2, massive: false } };
    const hit = ok(damagePool(stale, viewOf(stale), 'health', 9, null, false, true));
    expect(hit.state.deathSaves).toEqual(noDeathSaves());
  });

  it('warns about massive damage when the leftover reaches the maximum Health', () => {
    const hit = ok(damagePool(fresh, viewOf(fresh), 'health', 18)); // 9 + 9 left over
    expect(hit.state.deathSaves).toEqual({ successes: 0, failures: 0, massive: true });
    expect(hit.log.text).toBe(`Took 18 damage: Health 9 → 0. ${MASSIVE_DAMAGE}`);
    const less = ok(damagePool(fresh, viewOf(fresh), 'health', 17));
    expect(less.state.deathSaves.massive).toBe(false);
    const temp = { ...fresh, tempHealth: 1 };
    expect(ok(damagePool(temp, viewOf(temp), 'health', 18)).state.deathSaves.massive).toBe(false);
  });

  it('ticks by hand, logged, and says Stable or Dead', () => {
    const one = ok(tickDeathSaves(down(), viewOf(down()), 'successes', 1));
    expect(one.log).toMatchObject({
      kind: 'condition',
      text: 'Death saves ticked by hand (1/3 successes, 0/3 failures)',
    });
    expect(ok(tickDeathSaves(down(2, 0), viewOf(down()), 'successes', 3)).log.text).toMatch(/: Stable$/);
    expect(ok(tickDeathSaves(down(0, 2), viewOf(down()), 'failures', 3)).log.text).toMatch(/: Dead$/);
    // Nothing is locked: a dead character's boxes can be unticked.
    const back = ok(tickDeathSaves(down(0, 3), viewOf(down()), 'failures', 2));
    expect(back.state.deathSaves.failures).toBe(2);
    expect(back.log.text).toContain('unticked');
    expect(tickDeathSaves(fresh, viewOf(fresh), 'failures', 1)).toHaveProperty('problem');
  });

  it('rolls: a natural 20 is back with 1 Health, a natural 1 two failures', () => {
    const up = ok(deathSaveRoll(down(2, 2), viewOf(down()), 20));
    expect(up.state.resources).toMatchObject({ health: 1, magicka: 48 });
    expect(up.state.deathSaves).toEqual(noDeathSaves());
    const one = ok(deathSaveRoll(down(), viewOf(down()), 1));
    expect(one.log).toMatchObject({
      kind: 'roll',
      text: 'Death save: 1, natural 1, two failures (0/3 successes, 2/3 failures)',
    });
    expect(deathSaveRoll(down(3, 0), viewOf(down()), 12)).toEqual({
      problem: 'Stable: no more death saves to roll',
    });
  });

  it('any healing above 0 clears them and says so, on every write path', () => {
    const state = down(1, 2);
    const healed = ok(restorePool(state, viewOf(state), 'health', 4));
    const reset = resetDeathSaves(healed.state, healed.log);
    expect(reset.state.deathSaves).toEqual(noDeathSaves());
    expect(reset.log.text).toBe('Restored 4 health: Health 0 → 4; death saves reset');
    // Other changes at 0 Health keep them.
    expect(resetDeathSaves(state, healed.log).state.deathSaves).toEqual(state.deathSaves);

    const character = { ...mage, id: 'c1' };
    const batch = inventoryWrite(character, state, { state: healed.state, log: healed.log }, 'u');
    expect(batch.batch.playState!.deathSaves).toEqual(noDeathSaves());
    expect(batch.log.entry.text).toContain('death saves reset');
    const level = levelWrite(
      character,
      state,
      { level: 2, levelHistory: {}, rememberedLevels: {}, state: healed.state, log: healed.log },
      'u',
    );
    expect(level.save.playState.deathSaves).toEqual(noDeathSaves());
    expect(level.log.entry.text).toContain('death saves reset');
  });
});

describe('attributes', () => {
  it('never goes below 1', () => {
    const view = viewOf(fresh);
    const damaged = ok(damageAttribute(fresh, view, 'strength', 30));
    expect(damaged.state.attributeDamage).toEqual({ strength: 10 });
    expect(damaged.log.text).toBe('Strength damaged by 10: 11 → 1');
    expect(damageAttribute(damaged.state, viewOf(damaged.state), 'strength', 1)).toEqual({
      problem: "Strength can't go any lower",
    });
  });

  it('shows 1 for an older character damaged to 0, and restores from there', () => {
    const old = { ...fresh, attributeDamage: { strength: 11 } };
    const row = (s: typeof fresh) => viewOf(s).attributes.find((a) => a.id === 'strength')!;
    expect(row(old)).toMatchObject({ current: 1, damage: 10, mod: -5 });
    expect(damageAttribute(old, viewOf(old), 'strength', 1)).toEqual({
      problem: "Strength can't go any lower",
    });
    const restored = ok(restoreAttribute(old, viewOf(old), 'strength', 1));
    expect(restored.log.text).toBe('Strength restored by 1: 1 → 2');
    expect(row(restored.state).current).toBe(2);
  });

  it('is never restored above its own normal score', () => {
    const damaged = ok(damageAttribute(fresh, viewOf(fresh), 'agility', 3)).state;
    const restored = ok(restoreAttribute(damaged, viewOf(damaged), 'agility', 10));
    expect(restored.state.attributeDamage).toEqual({});
    expect(restored.log.text).toBe('Agility restored by 3: 9 → 12');
    expect(restoreAttribute(fresh, viewOf(fresh), 'agility', 1)).toEqual({
      problem: "Agility isn't damaged",
    });
  });

  it('keeps a Fortify effect while the score is restored only to its normal value', () => {
    const fortified = ok(
      addEffect(fresh, viewOf(fresh), { id: 's', source: 'Potion', target: 'strength', amount: 5 }),
    ).state;
    const view = viewOf(fortified);
    expect(view.attributes.find((a) => a.id === 'strength')!.current).toBe(16);
    expect(restoreAttribute(fortified, view, 'strength', 1)).toEqual({
      problem: "Strength isn't damaged",
    });
  });
});

describe('fortify effects', () => {
  it('raise the maximum and the current value; removing clamps the current value', () => {
    const hurt = ok(damagePool(fresh, viewOf(fresh), 'health', 2)).state; // 7 of 9
    const rush = ok(
      addEffect(hurt, viewOf(hurt), {
        id: 'r',
        source: ' Adrenaline Rush ',
        target: 'health',
        amount: 20,
      }),
    );
    expect(rush.log.text).toBe('Fortify Health +20 (Adrenaline Rush)');
    expect(rush.state.effects).toEqual([
      { id: 'r', source: 'Adrenaline Rush', target: 'health', amount: 20 },
    ]);
    const view = viewOf(rush.state);
    expect(view.pools.health).toMatchObject({ current: 27, max: 29 });

    const removed = ok(removeEffect(rush.state, view, 'r'));
    expect(removed.log.text).toBe('Fortify Health +20 ended (Adrenaline Rush)');
    const settled = settle(removed.state, viewOf(removed.state));
    expect(settled.resources!.health).toBe(9);
  });

  it('clamps health when a Fortify Endurance ends', () => {
    const tough = ok(
      addEffect(fresh, viewOf(fresh), {
        id: 'e',
        source: 'Potion',
        target: 'endurance',
        amount: 4,
      }),
    ).state;
    // End 12 → 16: mod +3, health max 9 → 11.
    const full = ok(
      restorePool(
        ok(damagePool(tough, viewOf(tough), 'health', 1)).state,
        viewOf(tough),
        'health',
        5,
      ),
    ).state;
    expect(full.resources!.health).toBe(11);
    const ended = ok(removeEffect(full, viewOf(full), 'e')).state;
    expect(settle(ended, viewOf(ended)).resources!.health).toBe(9);
  });

  it('need a source and a whole amount', () => {
    const view = viewOf(fresh);
    expect(addEffect(fresh, view, { id: 'x', source: '  ', target: 'health', amount: 3 })).toEqual({
      problem: 'Name the source, e.g. "Fortify Strength potion"',
    });
    expect(
      addEffect(fresh, view, { id: 'x', source: 'Potion', target: 'health', amount: 0 }),
    ).toEqual({
      problem: 'Enter a whole number above 0',
    });
  });
});

describe('castSpell', () => {
  it('pays the magicka cost', () => {
    const view = viewOf(fresh);
    const firebite = view.spells.find((s) => s.spell.id === 'firebite')!;
    // Firebite 6 - Efficient Casting 1 (Mage, Novice spells) = 5.
    const cast = ok(castSpell(fresh, view, firebite));
    expect(cast.state.resources!.magicka).toBe(43);
    expect(cast.log).toMatchObject({
      kind: 'cast',
      text: 'Cast Firebite (5 magicka): Magicka 48 → 43',
      detail: 'Magicka 6 + Efficient Casting -1',
    });
  });

  it('refuses with too little magicka, and spends nothing', () => {
    const low: SheetState = {
      ...fresh,
      resources: { health: 9, magicka: 4, fatigue: 11, hitDiceSpent: 0 },
    };
    const view = viewOf(low);
    const firebite = view.spells.find((s) => s.spell.id === 'firebite')!;
    expect(castSpell(low, view, firebite)).toEqual({
      problem: 'Not enough magicka (needs 5, you have 4)',
    });
  });
});

describe('rests and powers', () => {
  const warrior = testWarrior();
  const tired: SheetState = {
    ...stateOf(warrior),
    resources: { health: 3, magicka: 1, fatigue: 2, hitDiceSpent: 0 },
    powerUses: { 'race:Woad': 1 },
  };
  const view = deriveSheet(warrior, tired, [], sheetData);

  it('turns a racial power on once per long rest', () => {
    const used = useFeature(tired, view, 'race:North Wind');
    if ('problem' in used) throw new Error(used.problem);
    expect(used.state.powerUses).toEqual({ 'race:Woad': 1, 'race:North Wind': 1 });
    expect(used.state.activeFeatures).toEqual({ 'race:North Wind': '' });
    expect(used.log.text).toContain('Turned on North Wind');
    expect(useFeature(tired, view, 'race:Woad')).toEqual({
      problem: 'Used up until your next long rest',
    });
  });

  it('short rest: fatigue back, a hit die heals roll + End, magicka and powers stay', () => {
    const rest = ok(takeShortRest(tired, view, [7]));
    // d12 roll 7 + End 2 = 9: health 3 → 12. Fatigue max 8 + 2 + 2 + 0 + 1 = 13.
    expect(rest.state.resources).toEqual({ health: 12, magicka: 1, fatigue: 13, hitDiceSpent: 1 });
    expect(rest.state.powerUses).toEqual({ 'race:Woad': 1 });
    expect(rest.log.text).toBe(
      'Short rest: spent 1 hit die, healed 9 (Health 3 → 12); fatigue restored',
    );
    expect(rest.log.detail).toBe('d12 (7) + End 2 = 9');
    const after = deriveSheet(warrior, rest.state, [], sheetData);
    expect(takeShortRest(rest.state, after, [5])).toEqual({ problem: 'Not enough hit dice left' });
  });

  it('long rest: everything back, power uses reset', () => {
    const rest = ok(takeLongRest(tired, view));
    expect(rest.state.resources).toEqual({
      health: 16,
      magicka: view.pools.magicka.max,
      fatigue: 13,
      hitDiceSpent: 0,
    });
    expect(rest.state.powerUses).toEqual({});
  });

  it('long rest: The Atronach gets no magicka back', () => {
    const atronach = testCharacter({ birthsignId: 'the-atronach' });
    const low: SheetState = {
      ...stateOf(atronach),
      resources: { health: 1, magicka: 3, fatigue: 1, hitDiceSpent: 1 },
    };
    const rest = ok(takeLongRest(low, deriveSheet(atronach, low, [], sheetData)));
    expect(rest.state.resources!.magicka).toBe(3);
    expect(rest.log.text).toContain('no magicka');
  });
});

describe('changeGold', () => {
  it('adds and spends, never below 0', () => {
    const rich = ok(changeGold({ ...fresh, gold: 30 }, 20));
    expect(rich.state.gold).toBe(50);
    expect(rich.log.text).toBe('Added 20 gold: 30 → 50');
    expect(ok(changeGold(rich.state, -50)).state.gold).toBe(0);
    expect(changeGold({ ...fresh, gold: 10 }, -11)).toEqual({ problem: 'You only have 10 gold' });
  });
});

const BLINDED = { id: 'blinded' as const, source: null, duration: null };

describe('conditions', () => {
  const mage = testCharacter();
  const state = stateOf(mage);
  const view = deriveSheet(mage, state, [], sheetData);

  it('adds a condition and logs it', () => {
    const result = addCondition(state, view, 'blinded');
    expect('state' in result && result.state.conditions).toEqual([
      { id: 'blinded', source: null, duration: null },
    ]);
    expect('log' in result && result.log.text).toBe('Gained a condition: Blinded');
  });

  it('keeps an optional source and duration as text, trimmed', () => {
    const label = { source: ' Blind spell ', duration: '10 rounds' };
    const result = ok(addCondition(state, view, 'blinded', label));
    expect(result.state.conditions).toEqual([
      { id: 'blinded', source: 'Blind spell', duration: '10 rounds' },
    ]);
    expect(result.log.text).toContain('Blind spell');
    expect(result.log.text).toContain('10 rounds');
  });

  it("Collapsed can't be added by hand", () => {
    expect(addCondition(state, view, 'collapsed')).toEqual({
      problem: 'Collapsed comes by itself at Fatigue 0',
    });
  });

  it("doesn't add one twice, or one that applies on its own", () => {
    const blinded = { ...state, conditions: [BLINDED] };
    const blindView = deriveSheet(mage, blinded, [], sheetData);
    expect(addCondition(blinded, blindView, 'blinded')).toEqual({ problem: 'Already Blinded' });
    const resources = { health: 9, magicka: 48, fatigue: 0, hitDiceSpent: 0 };
    const collapsed = { ...state, resources };
    expect(addCondition(collapsed, deriveSheet(mage, collapsed, [], sheetData), 'prone')).toEqual({
      problem: 'Prone already applies',
    });
  });

  it('removes a condition and logs it', () => {
    const blinded = { ...state, conditions: [BLINDED] };
    const result = removeCondition(blinded, view, 'blinded');
    expect('state' in result && result.state.conditions).toEqual([]);
    expect('log' in result && result.log.text).toBe('Condition ended: Blinded');
    expect(removeCondition(state, view, 'blinded')).toEqual({
      problem: 'That condition is already gone',
    });
  });
});

describe('added weaknesses, resistances and immunities', () => {
  const mage = testCharacter(); // High Elf
  const state = stateOf(mage);
  const weak = (id: string) => ({
    id,
    defense: 'weakness' as const,
    type: 'frost' as const,
    resistEffect: true,
  });

  it('adds a weakness with its source, logs it, and it changes the damage taken', () => {
    const added = ok(addDefense(state, weak('a'), { source: 'Weakness to Frost spell' }));
    expect(added.state.addedDefenses).toEqual([
      {
        id: 'a',
        defense: 'weakness',
        type: 'frost',
        source: 'Weakness to Frost spell',
        duration: null,
        resistEffect: false,
      },
    ]);
    expect(added.log.text).toContain('Gained Weakness to Frost');
    const before = deriveSheet(mage, state, [], sheetData);
    const after = deriveSheet(mage, added.state, [], sheetData);
    const frost = (v: typeof after) => v.netDefenses.find((d) => d.type === 'frost');
    expect(frost(before)).not.toEqual(frost(after));
    expect(frost(after)!.net.sources.map((s) => s.source)).toContain('Weakness to Frost spell');
    const hit = ok(damagePool(added.state, after, 'health', 2, 'frost'));
    expect(hit.state.resources!.health).toBeLessThan(
      ok(damagePool(state, before, 'health', 2, 'frost')).state.resources!.health,
    );
  });

  it('takes the same weakness twice, at most 20 in all, and removes one', () => {
    let now = state;
    for (let i = 0; i < 20; i++) now = ok(addDefense(now, weak('d' + i))).state;
    expect(now.addedDefenses).toHaveLength(20);
    expect(addDefense(now, weak('one more'))).toEqual({ problem: 'At most 20: remove one first' });
    const removed = ok(removeDefense(now, 'd3'));
    expect(removed.state.addedDefenses.map((d) => d.id)).not.toContain('d3');
    expect(removed.log.text).toContain('Weakness to Frost ended');
    expect(removeDefense(state, 'd3')).toEqual({ problem: 'That effect is already gone' });
  });

  it('rests do not clear afflictions', () => {
    const sick = { ...ok(addDefense(state, weak('a'))).state, conditions: [BLINDED] };
    const rested = ok(takeLongRest(sick, deriveSheet(mage, sick, [], sheetData))).state;
    expect(rested.conditions).toEqual([BLINDED]);
    expect(rested.addedDefenses).toHaveLength(1);
  });
});

describe('Spell Mastery casts', () => {
  const apprentice = sheetData.spells.spells.find(
    (s) => s.school === 'Destruction' && s.levelRank === 2,
  )!;
  const journeyman = sheetData.spells.spells.find(
    (s) => s.school === 'Destruction' && s.levelRank === 3,
  )!;
  const wizard = testCharacter(
    {},
    {
      level: 17,
      levelHistory: historyTo(17, {
        3: { subclassId: 'wizard', choices: { 'arcane-devotion': ['Destruction', 'Illusion'] } },
        5: { choices: { 'school-focus': ['Destruction'] } },
        13: { choices: { 'school-focus-2': ['Illusion'] } },
        17: { choices: { 'spell-mastery': [apprentice.id, journeyman.id] } },
      }),
    },
  );
  wizard.knownSpells = [
    ...wizard.knownSpells,
    { spellId: apprentice.id, source: 'added' },
    { spellId: journeyman.id, source: 'added' },
  ];
  const state = {
    ...stateOf(wizard),
    resources: { health: 10, magicka: 50, fatigue: 5, hitDiceSpent: 0 },
  };
  const view = deriveSheet(wizard, state, [], sheetData);
  const spell = (id: string) => view.spells.find((s) => s.spell.id === id)!;

  it('the Apprentice spell is cast without magicka', () => {
    const result = castSpell(state, view, spell(apprentice.id));
    if (!('state' in result)) throw new Error(result.problem);
    expect(result.state.resources!.magicka).toBe(50);
    expect(result.log.text).toBe(`Cast ${apprentice.name} (Spell Mastery: no magicka)`);
  });

  it('the Journeyman spell: free once, then again after a short rest', () => {
    const first = castFree(state, spell(journeyman.id), SPELL_MASTERY_KEY);
    if (!('state' in first)) throw new Error(first.problem);
    expect(first.log.text).toBe(
      `Cast ${journeyman.name} (Spell Mastery: no magicka; 0 of 1 left until your next short rest)`,
    );
    expect(first.state.resources!.magicka).toBe(50);
    const used = deriveSheet(wizard, first.state, [], sheetData);
    const again = castFree(
      first.state,
      used.spells.find((s) => s.spell.id === journeyman.id)!,
      SPELL_MASTERY_KEY,
    );
    expect(again).toEqual({ problem: 'Used: free again after a short or long rest' });
    const rest = takeShortRest(first.state, used, []);
    if (!('state' in rest)) throw new Error(rest.problem);
    expect(rest.state.powerUses['feature:spell-mastery']).toBeUndefined();
  });

  it('other spells have no free cast', () => {
    expect(castFree(state, spell('firebite'), SPELL_MASTERY_KEY)).toEqual({
      problem: 'Firebite has no free cast',
    });
  });
});
