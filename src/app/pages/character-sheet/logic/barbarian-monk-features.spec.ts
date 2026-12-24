import { Character, InventoryItem, LevelEntry, WithId } from '../../../models';
import { notesFor } from '../../../rules/features';
import { VOICE_KEY } from '../../../rules/shouts';
import { takeLongRest, takeShortRest } from './actions';
import { deriveSheet, SheetState, SheetView } from './derive';
import { initiativeTriggers, markVoiceReady, shout, useFeature } from './feature-actions';
import { fullCatalog, historyTo, item, sheetData, stateOf, testCharacter } from './testing';

/** Barbarian, Berserker, Ironclad, Tongue, Monk and its specialties (batch 4). */

function ok<T extends object>(result: T | { problem: string }): T {
  if ('problem' in result) throw new Error(`Unexpected problem: ${result.problem}`);
  return result;
}

/** A level `level` character of the class and race, with `picks` in the level history. */
function of(
  classId: string,
  level: number,
  raceId = 'nord',
  picks: Record<number, Partial<LevelEntry>> = {},
  overrides: Partial<Character> = {},
): WithId<Character> {
  const cls = sheetData.classes.find((c) => c.id === classId)!;
  const { choose, options } = cls.skillProficiencies;
  return testCharacter(
    {
      raceId,
      classId,
      chosenSkillProficiencies: options.slice(0, choose),
      fightingStyle:
        cls.levelOneChoice?.kind === 'fightingStyle' ? cls.levelOneChoice.options[0].name : null,
      expertiseSkillIds: [],
    },
    { level, levelHistory: historyTo(level, picks), ...overrides },
  );
}

const viewOf = (
  c: Character,
  items: WithId<InventoryItem>[] = [],
  state: SheetState = stateOf(c),
): SheetView => deriveSheet(c, state, items, sheetData, fullCatalog);

const unarmed = (v: SheetView) => v.attacks.find((a) => a.itemId === 'unarmed')!;
const key = (id: string) => `feature:${id}`;
const longsword = () => [item('iron-longsword', { equipped: true })];

/** The state with `resources` set (current pools), the rest as saved. */
function withPools(c: Character, health: number, fatigue: number): SheetState {
  return { ...stateOf(c), resources: { health, magicka: 10, fatigue, hitDiceSpent: 0 } };
}

describe('unarmed strikes', () => {
  it('anyone: 1 + the higher of Str and Spd mod; Prof only with Hand-to-hand', () => {
    const warrior = viewOf(of('warrior', 1));
    const strike = unarmed(warrior);
    const attr = warrior.mods.speed > warrior.mods.strength ? 'Spd' : 'Str';
    expect(strike.weapon.name).toBe('Unarmed strike');
    expect(strike.damage.dice.count).toBe(0);
    expect(strike.damage.parts[0]).toEqual({ label: 'Unarmed', value: 1 });
    expect(strike.damage.parts[1].label).toBe(attr);
    expect(strike.damageText).toBe(String(1 + Math.max(warrior.mods.strength, warrior.mods.speed)));
    expect(strike.hitParts.map((p) => p.label)).toContain('Prof');
    // A Mage isn't proficient in Hand-to-hand.
    expect(unarmed(viewOf(of('mage', 1))).hitParts.map((p) => p.label)).not.toContain('Prof');
  });

  it('Martial Arts: 1d4, 1d6 at 5, 1d8 at 11, 1d10 at 17', () => {
    const dice = [1, 5, 11, 17].map((l) => unarmed(viewOf(of('monk', l))).damage.dice.sides);
    expect(dice).toEqual([4, 6, 8, 10]);
    expect(unarmed(viewOf(of('monk', 1))).weapon.name).toBe('Unarmed strike (Martial Arts)');
  });

  it('Argonian Bite (1d6 + Str) and Khajiit Claws (2d6 + Spd)', () => {
    const bite = viewOf(of('warrior', 1, 'argonian')).attacks.find((a) => a.weapon.name === 'Bite');
    expect(bite!.damage.dice).toEqual({ count: 1, sides: 6, modifier: 0 });
    expect(bite!.damage.parts.map((p) => p.label)).toEqual(['Str']);
    const claws = viewOf(of('warrior', 1, 'khajiit')).attacks.find(
      (a) => a.weapon.name === 'Claws',
    );
    expect(claws!.damage.dice).toEqual({ count: 2, sides: 6, modifier: 0 });
    expect(claws!.damage.parts.map((p) => p.label)).toEqual(['Spd']);
  });

  it('Liquid Courage adds +1d4 to unarmed strikes only', () => {
    const c = of('monk', 3, 'nord', { 3: { subclassId: 'drunken-fist' } });
    const on = { ...stateOf(c), activeFeatures: { [key('liquid-courage')]: '' } };
    expect(unarmed(viewOf(c, [], on)).extraDamage.map((d) => d.label)).toEqual(['Liquid Courage']);
    expect(unarmed(viewOf(c)).extraDamage).toEqual([]);
  });
});

describe('Barbarian', () => {
  it('Battle Fury: 2 uses; +2 Strength melee damage (+3 at 10), physical resistance, no casting', () => {
    const c = of('barbarian', 1);
    const used = ok(useFeature(stateOf(c), viewOf(c, longsword()), key('battle-fury')));
    const on = viewOf(c, longsword(), used.state);
    expect(on.features.find((f) => f.id === 'battle-fury')!.uses!.left).toBe(1);
    expect(on.attacks[0].damage.parts).toContainEqual({ label: 'Battle Fury', value: 2 });
    expect(on.attacks[0].powerAttack.cost).toBe(0);
    expect(on.defenses.some((d) => d.defense === 'resistance' && d.to === 'physical')).toBe(true);

    const c10 = of('barbarian', 10);
    const fury10 = { ...stateOf(c10), activeFeatures: { [key('battle-fury')]: '' } };
    const parts = viewOf(c10, longsword(), fury10).attacks[0].damage.parts;
    expect(parts).toContainEqual({ label: 'Fury of the Clans', value: 1 });
  });

  it('Brutal Critical (13): melee weapons roll one extra die on a critical', () => {
    expect(viewOf(of('barbarian', 12), longsword()).attacks[0].critExtraDie).toBeNull();
    expect(viewOf(of('barbarian', 13), longsword()).attacks[0].critExtraDie).toBe(
      'Brutal Critical',
    );
  });

  it('Relentless Fury: only while furious; End save DC 10, then 15; success sets Health 1', () => {
    const c = of('barbarian', 15);
    const off = viewOf(c, [], withPools(c, 0, 5));
    expect(off.features.find((f) => f.id === 'relentless-fury')!.problem).toBe(
      'Only while Battle Fury is on',
    );
    const furious: SheetState = {
      ...withPools(c, 0, 5),
      activeFeatures: { [key('battle-fury')]: '' },
    };
    const view = viewOf(c, [], furious);
    const first = ok(useFeature(furious, view, key('relentless-fury'), { rolls: [10] }));
    expect(first.summary[0]).toContain('vs DC 10: success');
    expect(first.log.kind).toBe('roll');
    expect(first.log.detail).toContain('vs DC 10: success');
    expect(first.state.resources!.health).toBe(1);
    // A second try the same day: DC 15; a 1 fails.
    const again = ok(useFeature(furious, view, key('relentless-fury'), { rolls: [1] }));
    const second = ok(
      useFeature(again.state, viewOf(c, [], again.state), key('relentless-fury'), { rolls: [1] }),
    );
    expect(second.summary[0]).toContain('vs DC 15: failure');
    // A long rest starts again at DC 10.
    const rested = ok(takeLongRest(second.state, viewOf(c, [], second.state)));
    expect(rested.state.powerUses[key('relentless-fury')]).toBeUndefined();
  });

  it('Battle Fury is refused in heavy armor without Iron Hide', () => {
    // It can't be equipped without the grant, but an Ironclad levelled down still has it on.
    const c = of('barbarian', 2);
    const state = stateOf(c);
    const view = viewOf(c, [item('iron:cuirass', { equipped: true })], state);
    expect(view.features.find((f) => f.id === 'battle-fury')!.problem).toBe('Not in heavy armor');
    expect(useFeature(state, view, key('battle-fury'))).toEqual({ problem: 'Not in heavy armor' });
    expect(viewOf(c).features.find((f) => f.id === 'battle-fury')!.problem).toBeNull();
  });

  it('Iron Hide lets an Ironclad rage in heavy armor, with no heavy-armor fatigue', () => {
    const c = of('barbarian', 3, 'nord', { 3: { subclassId: 'ironclad' } });
    const gear = [item('iron:cuirass', { equipped: true })];
    const view = viewOf(c, gear);
    expect(view.features.find((f) => f.id === 'battle-fury')!.problem).toBeNull();
    const on = ok(useFeature(stateOf(c), view, key('battle-fury')));
    expect(viewOf(c, gear, on.state).heavyArmorFatigue).toEqual({ cost: 0, source: 'Iron Hide' });
  });
});

describe('Monk', () => {
  it('Disciplined Breath: Flurry of Blows costs 2 fatigue; refused without it', () => {
    const c = of('monk', 2);
    const state = withPools(c, 10, 5);
    const used = ok(
      useFeature(state, viewOf(c, [], state), key('disciplined-breath'), {
        choice: 'Flurry of Blows',
      }),
    );
    expect(used.state.resources!.fatigue).toBe(3);
    expect(used.log.text).toBe('Used Disciplined Breath: Flurry of Blows');
    const tired = withPools(c, 10, 1);
    expect(
      useFeature(tired, viewOf(c, [], tired), key('disciplined-breath'), {
        choice: 'Flurry of Blows',
      }),
    ).toEqual({ problem: 'Not enough fatigue for Flurry of Blows (needs 2, you have 1)' });
  });

  it('Stunning Strike (5) is a damage option on unarmed strikes for 3 fatigue', () => {
    const stun = unarmed(viewOf(of('monk', 5))).damageOptions.find((o) =>
      o.label.startsWith('Stunning Strike'),
    );
    expect(stun!.cost).toEqual({ fatigue: 3 });
  });

  it('Second Breath (15): initiative below 4 fatigue regains 4', () => {
    const c = of('monk', 15);
    const low = withPools(c, 10, 2);
    const result = initiativeTriggers(low, viewOf(c, [], low))!;
    expect(result.state.resources!.fatigue).toBe(6);
    expect(result.summary).toEqual(['Second Breath: Fatigue 2 → 6']);
    const fine = withPools(c, 10, 4);
    expect(initiativeTriggers(fine, viewOf(c, [], fine))).toBeNull();
  });
});

describe('shouts', () => {
  const tongue = (level: number) =>
    of('barbarian', level, 'nord', {
      3: { subclassId: 'tongue', choices: { 'tongue-thuum': ['fire-breath', 'storm-call'] } },
    });

  it('a shout sets the Voice recovering; Voice DC 8 + Prof + End', () => {
    const c = tongue(3);
    const view = viewOf(c);
    const fire = view.shouts.find((s) => s.shout.id === 'fire-breath')!;
    expect(fire.options.map((o) => o.words)).toEqual([1]);
    expect(fire.options[0].dice).toBe('2d6');
    expect(fire.dc!.value).toBe(8 + view.proficiencyBonus + view.mods.endurance);
    const done = ok(shout(stateOf(c), view, 'fire-breath', 1));
    expect(done.state.powerUses[VOICE_KEY]).toBe(1);
    expect(done.log.text).toBe('Shouted Fire Breath (1 word: Yol)');
    const after = viewOf(c, [], done.state);
    expect(after.voice.text).toBe('Recovering: you can’t shout on your next turn');
    expect(shout(done.state, after, 'fire-breath', 1)).toEqual({
      problem: 'Your Voice is recovering: you can’t shout on your next turn',
    });
    // Marked ready by the player, or by a short rest.
    expect(ok(markVoiceReady(done.state)).state.powerUses[VOICE_KEY]).toBeUndefined();
    const rested = ok(takeShortRest(done.state, after, []));
    expect(rested.state.powerUses[VOICE_KEY]).toBeUndefined();
  });

  it('words up to the limit (2 at 9); Storm Call once per long rest', () => {
    const c = tongue(9);
    const view = viewOf(c);
    expect(shout(stateOf(c), view, 'fire-breath', 3)).toEqual({
      problem: 'You can speak up to 2 words',
    });
    const storm = ok(shout(stateOf(c), view, 'storm-call', 2));
    const ready = ok(markVoiceReady(storm.state));
    expect(
      viewOf(c, [], ready.state).shouts.find((s) => s.shout.id === 'storm-call')!.problem,
    ).toBe('Used: again after a long rest');
  });

  it("Kynareth's Breath: three words become 1d4 rounds", () => {
    const c = of('monk', 14, 'nord', {
      3: {
        subclassId: 'graybeard',
        choices: { 'graybeard-way-of-the-voice': ['unrelenting-force', 'cyclone'] },
      },
    });
    const state = { ...withPools(c, 10, 10), powerUses: { [VOICE_KEY]: 3 } };
    const used = ok(useFeature(state, viewOf(c, [], state), key('kynareths-breath')));
    expect(used.state.powerUses[VOICE_KEY]).toBe(2);
    expect(used.state.resources!.fatigue).toBe(7);
    // Two words, one word: ready at the start of the next turn, and then nothing to speed up.
    for (const words of [1, 2]) {
      const now = { ...state, powerUses: { [VOICE_KEY]: words } };
      const quick = ok(useFeature(now, viewOf(c, [], now), key('kynareths-breath')));
      expect(quick.state.powerUses[VOICE_KEY]).toBe(4);
      expect(useFeature(quick.state, viewOf(c, [], quick.state), key('kynareths-breath'))).toEqual({
        problem: 'Recovering: ready at the start of your next turn',
      });
    }
  });

  it("War Cry's note is only about one-word shouts", () => {
    const c = tongue(14);
    const furious = { ...stateOf(c), activeFeatures: { [key('battle-fury')]: '' } };
    const { applied } = viewOf(c, [], furious);
    const about = (words: number) =>
      notesFor(applied, 'shout', { words }).filter((n) => /bonus action/i.test(n)).length;
    expect([1, 2, 3].map(about)).toEqual([1, 0, 0]);
  });

  it('three words lock the Voice until a short rest', () => {
    const c = tongue(14);
    const done = ok(shout(stateOf(c), viewOf(c), 'fire-breath', 3));
    expect(done.state.powerUses[VOICE_KEY]).toBe(3);
    expect(markVoiceReady(done.state)).toEqual({ problem: 'Recovers on a short rest' });
    const rested = ok(takeShortRest(done.state, viewOf(c, [], done.state), []));
    expect(rested.state.powerUses[VOICE_KEY]).toBeUndefined();
  });

  it('Master of the Way: three words without recovery, once per long rest', () => {
    const c = of('monk', 19, 'nord', {
      3: {
        subclassId: 'graybeard',
        choices: { 'graybeard-way-of-the-voice': ['unrelenting-force', 'cyclone'] },
      },
    });
    const view = viewOf(c);
    expect(view.voiceKeeper!.name).toBe('Master of the Way');
    expect('problem' in shout(stateOf(c), view, 'cyclone', 2, true)).toBe(true);
    const kept = ok(shout(stateOf(c), view, 'cyclone', 3, true));
    expect(kept.state.powerUses[VOICE_KEY]).toBeUndefined();
    expect(kept.state.powerUses[key('master-of-the-way')]).toBe(1);
    const after = viewOf(c, [], kept.state);
    expect(after.voiceKeeper).toBeNull();
    expect('problem' in shout(kept.state, after, 'cyclone', 3, true)).toBe(true);
    // Without it, the same shout locks the Voice.
    expect(ok(shout(kept.state, after, 'cyclone', 3)).state.powerUses[VOICE_KEY]).toBe(3);
  });

  it('Dragon Aspect: releases a locked Voice, then every shout is back next turn', () => {
    const c = tongue(19);
    const locked = { ...stateOf(c), powerUses: { [VOICE_KEY]: 3 } };
    const on = ok(useFeature(locked, viewOf(c, [], locked), key('dragon-aspect')));
    expect(on.state.powerUses[VOICE_KEY]).toBe(4);
    const ready = ok(markVoiceReady(on.state)).state;
    const again = ok(shout(ready, viewOf(c, [], ready), 'fire-breath', 3));
    expect(again.state.powerUses[VOICE_KEY]).toBe(4);
    // Storm Call stays once per long rest.
    const storm = ok(shout(ready, viewOf(c, [], ready), 'storm-call', 3));
    const free = ok(markVoiceReady(storm.state)).state;
    expect(viewOf(c, [], free).shouts.find((s) => s.shout.id === 'storm-call')!.problem).toBe(
      'Used: again after a long rest',
    );
  });
});
