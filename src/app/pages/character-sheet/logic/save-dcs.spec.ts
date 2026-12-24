import { Character, LevelEntry, WithId } from '../../../models';
import { dcBreakdown, dcSentence } from '../../../rules/roll-parts';
import { FeatureDCView, SheetView } from './derive';
import { deriveSheet } from './derive';
import { spendDamageOptions, useFeature } from './feature-actions';
import { fullCatalog, item, sheetData, stateOf, testOf } from './testing';

type Items = Parameters<typeof deriveSheet>[2];

function viewOf(character: WithId<Character>, items: Items = [], on: string[] = []): SheetView {
  const state = {
    ...stateOf(character),
    activeFeatures: Object.fromEntries(on.map((id) => [`feature:${id}`, ''])),
  };
  return deriveSheet(character, state, items, sheetData, fullCatalog);
}
const specialty = (subclassId: string): Record<number, Partial<LevelEntry>> => ({
  3: { subclassId },
});
const monk = (level: number, subclassId = 'clawdancer', race = 'khajiit') =>
  testOf('monk', race, level, specialty(subclassId));

const feature = (view: SheetView, id: string) => view.features.find((f) => f.id === id)!;
const unarmed = (view: SheetView) => view.attacks.find((a) => a.itemId === 'unarmed')!;
const option = (view: SheetView, text: string) =>
  unarmed(view).damageOptions.find((o) => o.label.includes(text))!;
/** 8 + Prof + the mod, worked out from the view. */
const expected = (view: SheetView, attribute: keyof SheetView['mods']) =>
  8 + view.proficiencyBonus + view.mods[attribute];

describe('save DCs on the sheet', () => {
  it.each<[string, string, string, number, string, string, keyof SheetView['mods']]>([
    ['Stunning Strike', 'monk', 'clawdancer', 5, 'extra-attack', 'Endurance', 'agility'],
    ['Rending Claws', 'monk', 'clawdancer', 3, 'rending-claws', 'Endurance', 'agility'],
    ['Pounce', 'monk', 'clawdancer', 9, 'pounce', 'Strength', 'agility'],
    ['Telekinetic Palm', 'monk', 'psijic-mystic', 6, 'telekinetic-palm', 'Strength', 'agility'],
    [
      'Green Pact Taming',
      'archer',
      'beastmaster',
      3,
      'green-pact-taming',
      'Willpower',
      'willpower',
    ],
    ['Hunt as One', 'archer', 'beastmaster', 19, 'hunt-as-one', 'Strength', 'willpower'],
    ['Pinning Shot', 'archer', 'beastmaster', 10, 'pinning-shot', 'Strength', 'agility'],
    ['Spell Breaker', 'archer', 'witchhunter', 11, 'spell-breaker', 'Willpower', 'intelligence'],
    ['Trip', 'thief', 'rogue', 9, 'dirty-fighting', 'Strength', 'speed'],
    ['Death Strike', 'assassin', 'nightblade', 18, 'death-strike', 'Endurance', 'speed'],
    ['Shoulder Charge', 'barbarian', 'ironclad', 6, 'shoulder-charge', 'Strength', 'strength'],
  ])('%s: its feature shows the DC with its parts', (_, cls, sub, level, id, save, attribute) => {
    const view = viewOf(testOf(cls, 'nord', level, specialty(sub)));
    const dcs = feature(view, id).dcs;
    expect(dcs.length).toBeGreaterThan(0);
    for (const dc of dcs) {
      expect(dc.label).toContain(`${save} save`);
      expect(dc.value).toBe(expected(view, attribute));
      expect(dcBreakdown(dc.parts)).toMatch(/^8 \+ Prof \d \+ [A-Z][a-z]{2} -?\d = \d+$/);
    }
  });

  it('Telekinetic Palm shows both saves: the pull and the push', () => {
    const palm = feature(viewOf(monk(6, 'psijic-mystic', 'nord')), 'telekinetic-palm');
    expect(palm.dcs.map((d) => d.label)).toEqual([
      'Strength save (pulled up to 20 ft)',
      'Strength save (pushed)',
    ]);
  });

  it('a school DC includes everything the spells of that school have', () => {
    const view = viewOf(testOf('mage', 'khajiit', 1));
    const eye = feature(view, 'eye-of-fear').dcs[0];
    expect(eye.value).toBe(expected(view, 'personality'));
  });

  it('Attacks show the saves a hit with that weapon can call for', () => {
    const labels = (dcs: FeatureDCView[]) => dcs.map((d) => d.label.split(/[:(]/)[0].trim());
    const attack = (view: SheetView, name: RegExp) =>
      view.attacks.find((a) => name.test(a.weapon.name))!;

    const claws = viewOf(monk(9));
    expect(labels(unarmed(claws).dcs)).toEqual(['Pounce']);

    // Only bows and crossbows pin.
    const bow = item('steel-longbow', { equipped: true });
    const archer = viewOf(testOf('archer', 'nord', 11, specialty('witchhunter')), [bow]);
    expect(labels(attack(archer, /bow/i).dcs)).toEqual(['Pinning Shot', 'Spell Breaker']);
    expect(labels(unarmed(archer).dcs)).toEqual(['Spell Breaker']);
  });

  it('Disarming Strike follows each blade: Strength for a long one, Speed for a short one', () => {
    const character = testOf('warrior', 'nord', 11, specialty('blademaster'), {
      attributeDamage: { speed: 6 },
    });
    const view = viewOf(character, [
      item('steel-longsword', { equipped: true }),
      item('steel-dagger', { equipped: true }),
    ]);
    const dcOf = (name: RegExp) => view.attacks.find((a) => name.test(a.weapon.name))!.dcs[0].value;
    expect(view.mods.strength).not.toBe(view.mods.speed);
    expect(dcOf(/longsword/i)).toBe(expected(view, 'strength'));
    expect(dcOf(/dagger/i)).toBe(expected(view, 'speed'));
    expect(unarmed(view).dcs).toEqual([]);
  });

  it('a shout and Lock show their DC too', () => {
    const tongue = viewOf(
      testOf('barbarian', 'nord', 3, {
        3: { subclassId: 'tongue', choices: { 'tongue-thuum': ['fire-breath', 'cyclone'] } },
      }),
    );
    expect(tongue.shouts.filter((x) => x.dc).length).toBeGreaterThan(0);
    for (const s of tongue.shouts.filter((x) => x.dc)) {
      expect(s.dc!.value).toBe(expected(tongue, 'endurance'));
    }
    const mage = testOf(
      'mage',
      'nord',
      1,
      {},
      {
        knownSpells: [{ spellId: 'lock', source: 'starting' }],
      },
    );
    const lock = viewOf(mage).spells[0];
    expect(lock.spell.save).toBeNull();
    expect(lock.saveDC).toBe(8 + 2 + lock.saveDCParts!.at(-1)!.value);
  });

  it('words a DC with its parts', () => {
    const parts = [
      { label: 'Base', value: 8 },
      { label: 'Prof', value: 3 },
      { label: 'Agi', value: -1 },
    ];
    expect(dcBreakdown(parts)).toBe('8 + Prof 3 + Agi -1 = 10');
    expect(dcSentence({ label: 'Strength save', value: 10, parts })).toBe(
      'Strength save: DC 10 (8 + Prof 3 + Agi -1)',
    );
  });
});

describe('later levels change the numbers of earlier features', () => {
  it('Thousand Cuts: the bleeding is 1d6 instead of 1d4, up to three at once', () => {
    const before = viewOf(monk(16));
    expect(option(before, 'Rending Claws').label).toContain('bleeds 1d4 ');
    expect(before.laterDamage[0].rolls.map((r) => r.dice)).toEqual(['1d4']);
    const after = viewOf(monk(17));
    expect(option(after, 'Rending Claws').label).toMatch(/bleeds 1d6 .* stacks up to 3 times$/);
    expect(after.laterDamage[0].rolls.map((r) => r.dice)).toEqual(['1d6', '2d6', '3d6']);
    expect(feature(after, 'rending-claws').laterDamage).toEqual(after.laterDamage);
  });

  it('the bleeding is never part of the hit', () => {
    const character = monk(17);
    const view = viewOf(character);
    const claws = option(view, 'Rending Claws');
    expect(claws.dice).toBe('');
    const result = spendDamageOptions(stateOf(character), view, unarmed(view), [claws.key]);
    if ('problem' in result) throw new Error(result.problem);
    expect(result.options).toEqual([]);
  });

  it('Clawmaster: Stunning Strike costs 2 fatigue and also starts the bleeding', () => {
    expect(option(viewOf(monk(18)), 'Stunning Strike')).toMatchObject({
      cost: { fatigue: 3 },
      also: null,
    });
    const character = monk(19);
    const view = viewOf(character);
    const stun = option(view, 'Stunning Strike');
    expect(stun.cost).toEqual({ fatigue: 2 });
    expect(stun.also).toMatchObject({ name: 'Clawmaster', dc: { value: stun.dc!.value } });
    expect(stun.also!.label).toContain('bleeds 1d6');
    const spent = spendDamageOptions(stateOf(character), view, unarmed(view), [stun.key]);
    if ('problem' in spent) throw new Error(spent.problem);
    expect(spent.state.resources!.fatigue).toBe(view.pools.fatigue.max - 2);
    // Rending Claws itself still costs 1.
    expect(option(view, 'Rending Claws').cost).toEqual({ fatigue: 1 });
  });

  it('Soul Grip and Master of the Isle: Mystic Strike works on 1–5, the push is free', () => {
    const at = (level: number) => viewOf(monk(level, 'psijic-mystic', 'nord'));
    expect(option(at(10), 'Mystic Strike').label).toContain('1–3');
    expect(option(at(11), 'Mystic Strike').label).toContain('1–5');
    expect(option(at(18), 'Telekinetic Palm').cost).toEqual({ fatigue: 1 });
    expect(option(at(19), 'Telekinetic Palm').cost).toEqual({});
    expect(option(at(19), 'Stunning Strike').cost).toEqual({ fatigue: 3 });
  });

  it('Drunken Fist: three strikes under Liquid Courage (17), which lasts 10 minutes (19)', () => {
    const at = (level: number, on: string[] = []) =>
      viewOf(monk(level, 'drunken-fist', 'nord'), [], on);
    const flurry = (view: SheetView) => {
      const r = feature(view, 'disciplined-breath').results.find((x) => x.type === 'techniques');
      return r?.type === 'techniques' ? r.options[0] : null;
    };
    expect(flurry(at(17))!.text).toContain('Two unarmed strikes');
    expect(flurry(at(17, ['liquid-courage']))).toMatchObject({ fatigue: 2 });
    expect(flurry(at(17, ['liquid-courage']))!.text).toContain('Three unarmed strikes');
    expect(flurry(at(16, ['liquid-courage']))!.text).toContain('Two unarmed strikes');
    expect(feature(at(18), 'liquid-courage').duration).toMatch(/^1 minute/);
    expect(feature(at(19), 'liquid-courage').duration).toMatch(/^10 minutes/);
  });

  it('Whirling Steps: a Flurry of Blows for 1 fatigue after moving 20 ft', () => {
    const character = monk(11);
    const view = viewOf(character);
    const label = 'Flurry of Blows (moved 20 ft this turn)';
    const used = useFeature(stateOf(character), view, 'feature:disciplined-breath', {
      rolls: [],
      choice: label,
    });
    if ('problem' in used) throw new Error(used.problem);
    expect(used.state.resources!.fatigue).toBe(view.pools.fatigue.max - 1);
    const early = monk(10);
    expect(
      useFeature(stateOf(early), viewOf(early), 'feature:disciplined-breath', {
        rolls: [],
        choice: label,
      }),
    ).toHaveProperty('problem');
  });

  it('Dragon Aspect: +2d6 on Fire Breath and Frost Breath while it is on', () => {
    const character = testOf('barbarian', 'nord', 19, specialty('tongue'));
    const withShouts = (on: string[]) => {
      const view = viewOf(character, [], on);
      return Object.fromEntries(view.shouts.map((s) => [s.shout.id, s.options.at(-1)!]));
    };
    // The shouts are picked on the level pages.
    const features = sheetData.classes
      .find((c) => c.id === 'barbarian')!
      .subclasses.find((s) => s.id === 'tongue')!
      .features.filter((f) => f.level === 3 && f.choices?.some((c) => c.kind === 'shout'));
    character.levelHistory['3'].choices = {
      [features[0].choices![0].id]: ['fire-breath', 'frost-breath'],
    };
    expect(withShouts([])['fire-breath']).toMatchObject({ dice: '8d6', bonus: null });
    const on = withShouts(['dragon-aspect']);
    expect(on['fire-breath']).toMatchObject({ dice: '10d6', bonus: '+2d6 (Dragon Aspect)' });
    expect(on['frost-breath'].dice).toBe('9d6');
    expect(on['call-of-valor'].dice).toBeNull();
  });

  it('Battle Magus: Destruction touch spells up to Expert land without a hit roll', () => {
    const spells = (level: number) =>
      viewOf(
        testOf('sorcerer', 'nord', level, specialty('spellsword'), {
          knownSpells: ['heartbite', 'deadly-poison', 'flamebolt', 'gods-frost'].map((spellId) => ({
            spellId,
            source: 'added' as const,
          })),
        }),
      ).spells;
    const auto = (level: number) =>
      spells(level)
        .filter((s) => s.autoHit)
        .map((s) => s.spell.id);
    expect(auto(16)).toEqual([]);
    expect(auto(17)).toEqual(['heartbite', 'deadly-poison']);
    const notes = (level: number, id: string) =>
      spells(level)
        .find((s) => s.spell.id === id)!
        .notes.join();
    expect(notes(17, 'gods-frost')).not.toContain('hit roll');
    expect(notes(9, 'heartbite')).toContain('Spellstrike');
    expect(notes(9, 'deadly-poison')).not.toContain('Spellstrike');
  });
});
