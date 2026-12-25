import {
  AttributeId,
  DiseaseEffect,
  DiseaseId,
  FortifyEffect,
  InventoryItem,
  WithId,
} from '../../../models';
import {
  curesOfPotion,
  curesOfSpell,
  DISEASES,
  diseaseSaveModes,
  diseaseSaveParts,
  diseaseView,
} from '../../../rules/diseases';
import { suggestMode } from '../../../rules/roll-mode';
import { scaledSpell } from '../../../rules/enchanting';
import {
  ActionResult,
  catchDisease,
  damageAttribute,
  DiseaseInput,
  markCured,
  removeEffect,
  restoreAttribute,
  takeLongRest,
} from './actions';
import { afflictionBadges } from './affliction-badges';
import { deriveSheet, SheetState } from './derive';
import { useFeature } from './feature-actions';
import { gearChanged, keepCurrent } from './maximums';
import {
  addGains,
  EffectGain,
  EffectTools,
  gainsOfEating,
  gainsOfPotion,
  gainsOfSpells,
} from './spell-effects';
import { fullCatalog, item, sheetData, stateOf, testCharacter, testOf } from './testing';

const imperial = testCharacter({ raceId: 'imperial', birthsignId: 'the-lady' });
const base = stateOf(imperial);
const viewOf = (state: SheetState, c = imperial, items: WithId<InventoryItem>[] = []) =>
  deriveSheet(c, state, items, sheetData, fullCatalog);
const score = (state: SheetState, a: AttributeId, c = imperial) =>
  viewOf(state, c).attributes.find((x) => x.id === a)!;

function ok(result: ActionResult) {
  if ('problem' in result) throw new Error(result.problem);
  return result;
}
let ids = 0;
const caught = (
  disease: DiseaseId,
  state = base,
  c = imperial,
  input: Partial<DiseaseInput> = {},
) => ok(catchDisease(state, viewOf(state, c), { disease, attributes: [], ...input }, `d${++ids}`));
const rest = (state: SheetState, roll = 3, c = imperial) =>
  ok(takeLongRest(state, viewOf(state, c), () => roll));
const only = (state: SheetState) => state.effects[0] as DiseaseEffect;
const tools: EffectTools = { roll: () => 3, newId: () => `g${++ids}` };
const spell = (id: string) => sheetData.spells.spells.find((s) => s.id === id)!;
const names = (state: SheetState) => state.effects.map((e) => e.source);
function cured(state: SheetState, gains: EffectGain[]) {
  const result = addGains(state, gains, tools);
  if ('problem' in result) throw new Error(result.problem);
  return { names: result.effects.map((e) => e.source), text: result.text };
}

describe('catching a disease and its symptoms', () => {
  it.each([
    ['witbane', 'Witbane', 'intelligence'],
    ['rotbone', 'Rotbone', 'strength'],
    ['brown-rot', 'Brown Rot', 'endurance'],
  ] as const)('%s drains its attribute by 1d4, once', (id, name, attribute) => {
    const sick = caught(id);
    expect(sick.log).toMatchObject({ kind: 'condition' });
    expect(sick.log.text).toContain(`Caught ${name}`);
    expect(viewOf(sick.state).diseases[0].text).toContain('Caught, no symptoms yet');
    expect(score(sick.state, attribute).current).toBe(score(base, attribute).current);

    const first = rest(sick.state);
    expect(first.log.text).toContain(`${name}: `);
    expect(first.log.detail).toContain('1d4 (3)');
    const row = score(first.state, attribute);
    expect(row.current).toBe(score(base, attribute).current - 3);
    expect(row.items).toContainEqual({ label: name, value: -3 });
    // Never rolled again.
    expect(only(rest(first.state, 4).state).drain).toEqual({ [attribute]: 3 });
  });

  it.each(['ash-woe', 'black-heart', 'ash-chancre', 'chantrax'] as const)(
    '%s drains two attributes and gives disadvantage on Endurance checks only',
    (id) => {
      const attributes: AttributeId[] = ['luck', 'willpower'];
      const sick = caught(id, base, imperial, { attributes }).state;
      expect(score(sick, 'endurance').checkModes).toEqual([]);
      const on = rest(sick, 2).state;
      for (const a of attributes) expect(score(on, a).current).toBe(score(base, a).current - 2);
      const endurance = score(on, 'endurance');
      expect(suggestMode(endurance.checkModes).mode).toBe('disadvantage');
      expect(endurance.saveModes).toEqual([]);
      expect(score(on, 'strength').checkModes).toEqual([]);
    },
  );

  it('another disease needs a name and its own attributes', () => {
    const view = viewOf(base);
    const add = (input: DiseaseInput) => catchDisease(base, view, input, 'x');
    const other = { disease: 'other-common', attributes: ['luck'] } as const;
    expect(add({ ...other, name: ' ' })).toHaveProperty('problem');
    expect(add({ ...other, name: 'Swamp Fever', attributes: [] })).toHaveProperty('problem');
    expect(add({ disease: 'ash-woe', attributes: ['luck', 'luck'] })).toHaveProperty('problem');
    expect(only(ok(add({ ...other, name: ' Swamp Fever ' })).state)).toMatchObject({
      source: 'Swamp Fever',
      kind: 'common',
      attributes: ['luck'],
    });
    const blight = { disease: 'other-blight', name: 'Red Lung', attributes: ['luck', 'speed'] };
    expect(only(ok(add(blight as DiseaseInput)).state).kind).toBe('blight');
  });

  it('Corprus: +2 once, 2 more points lost every long rest, no other disease', () => {
    const first = rest(caught('corprus').state).state;
    const second = rest(first).state;
    for (const [state, lost] of [
      [first, 2],
      [second, 4],
    ] as const) {
      for (const a of ['strength', 'endurance'] as const) {
        expect(score(state, a).current).toBe(score(base, a).current + 2);
      }
      for (const a of ['intelligence', 'agility', 'speed', 'personality'] as const) {
        expect(score(state, a).current).toBe(score(base, a).current - lost);
      }
    }
    expect(catchDisease(first, viewOf(first), { disease: 'witbane', attributes: [] }, 'x')).toEqual(
      { problem: "You have Corprus: you can't catch other diseases" },
    );
  });

  it('Sanies Lupinus is text only: the three days, no drain', () => {
    const sick = caught('sanies-lupinus').state;
    expect(viewOf(sick).diseases[0].text).toContain('within three days');
    expect(rest(sick).state.effects).toEqual(sick.effects);
  });

  it('a drain stops at 1 and Corprus at 30, also when other damage changes later', () => {
    const luck: DiseaseInput = { disease: 'other-common', name: 'Fever', attributes: ['luck'] };
    const normal = score(base, 'luck').normal;
    const low = { ...base, attributeDamage: { luck: normal - 2 } };
    const sick = rest(ok(catchDisease(low, viewOf(low), luck, 'x')).state, 4).state;
    expect(only(sick).drain).toEqual({ luck: 1 });
    expect(score(sick, 'luck').current).toBe(1);
    // Attribute damage stops at 1 too, counting what the disease drained.
    const lower = { problem: "Luck can't go any lower" };
    expect(damageAttribute(sick, viewOf(sick), 'luck', 30)).toEqual(lower);
    const fever = rest(caught('other-common', base, imperial, luck).state, 4).state;
    const hurt = ok(damageAttribute(fever, viewOf(fever), 'luck', 30)).state;
    expect(hurt.attributeDamage).toEqual({ luck: normal - 5 });
    expect(score(hurt, 'luck').current).toBe(1);
    // Drained first, damaged afterwards: the drain gives way at 1.
    const drained = rest(caught('other-common', base, imperial, luck).state, 4).state;
    const both = { ...drained, attributeDamage: { luck: normal - 3 } };
    expect(score(both, 'luck').current).toBe(1);

    let corprus = caught('corprus').state;
    for (let i = 0; i < 20; i++) corprus = rest(corprus).state;
    expect(score(corprus, 'speed').current).toBe(1);
    const strength = score(base, 'strength').normal;
    const fortify = (amount: number): FortifyEffect => ({
      id: 'f',
      source: 'Potion',
      target: 'strength',
      amount,
    });
    const strong = { ...corprus, effects: [...corprus.effects, fortify(29 - strength)] };
    expect(score(strong, 'strength').current).toBe(30);
    expect(score(strong, 'strength').items).toEqual([{ label: 'Corprus', value: 1 }]);
  });

  it('refuses the same disease twice, a 51st effect, and the × of other effects', () => {
    const sick = caught('witbane').state;
    const again = { disease: 'witbane', attributes: [] } as const;
    expect(catchDisease(sick, viewOf(sick), again, 'x')).toHaveProperty('problem');
    const full = {
      ...base,
      effects: Array.from({ length: 50 }, (_, i) => ({
        id: `${i}`,
        source: 's',
        target: 'health' as const,
        amount: 1,
      })),
    };
    expect(catchDisease(full, viewOf(full), again, 'x')).toHaveProperty('problem');
    expect(removeEffect(sick, viewOf(sick), only(sick).id)).toHaveProperty('problem');
  });

  it('a long rest with symptoms due needs the dice', () => {
    const sick = caught('witbane').state;
    expect(takeLongRest(sick, viewOf(sick))).toHaveProperty('problem');
  });

  it('shows on the badges (strip, party card)', () => {
    const sick = caught('witbane').state;
    expect(afflictionBadges(viewOf(sick), sick)).toMatchObject([
      { name: 'Witbane', duration: 'no symptoms yet', tone: 'bad' },
    ]);
    const on = rest(sick).state;
    expect(afflictionBadges(viewOf(on), on)[0].duration).toBe('Intelligence −3');
  });
});

describe('restoring and the maximums', () => {
  it('Restore gives damage back first, then the drain; the disease stays', () => {
    const on = rest(caught('witbane').state).state;
    const hurt = { ...on, attributeDamage: { intelligence: 2 } };
    const normal = score(base, 'intelligence').current;
    const one = ok(restoreAttribute(hurt, viewOf(hurt), 'intelligence', 3));
    expect(one.log.text).toContain(`restored by 3: ${normal - 5} → ${normal - 2}`);
    expect(one.state.attributeDamage).toEqual({});
    expect(only(one.state).drain).toEqual({ intelligence: 2 });
    const all = ok(restoreAttribute(one.state, viewOf(one.state), 'intelligence', 9)).state;
    expect(score(all, 'intelligence').current).toBe(normal);
    expect(viewOf(all).diseases[0].short).toBe('drain restored');
    expect(restoreAttribute(all, viewOf(all), 'intelligence', 1)).toHaveProperty('problem');
  });

  it('a drain lowers the maximums, a rested character stays full, a cure never heals', () => {
    const sick = caught('brown-rot').state;
    const rested = rest(sick, 4).state;
    const before = viewOf({ ...rested, effects: sick.effects });
    const after = viewOf(rested);
    expect(after.pools.health.max).toBeLessThan(before.pools.health.max);
    expect(
      gearChanged({ items: [], effects: sick.effects }, { items: [], effects: rested.effects }),
    ).toBe(true);
    const kept = keepCurrent(rested, before, after, true)!;
    expect(viewOf({ ...rested, resources: kept.resources }).pools.health.current).toBe(
      after.pools.health.max,
    );
    const well = ok(
      markCured({ ...rested, resources: kept.resources }, only(rested).id, 'A temple'),
    );
    expect(well.log.text).toBe('Cured of Brown Rot (A temple)');
    const settled = keepCurrent(well.state, after, viewOf(well.state))!;
    expect(settled.resources!.health).toBe(after.pools.health.max);
    expect(viewOf(well.state).pools.health.max).toBe(before.pools.health.max);
    // Catching alone changes nothing that is in use.
    expect(gearChanged({ items: [], effects: [] }, { items: [], effects: sick.effects })).toBe(
      false,
    );
  });
});

describe('immunity and the save', () => {
  const monk = testOf('monk', 'imperial', 10);

  it('Purity of Body keeps off common diseases and Sanies Lupinus, not blights or Corprus', () => {
    const state = stateOf(monk);
    const add = (d: (typeof DISEASES)[number]) =>
      catchDisease(
        state,
        viewOf(state, monk),
        {
          disease: d.id,
          name: 'Fever',
          attributes: ['luck', 'speed'].slice(0, d.kind === 'blight' ? 2 : 1) as AttributeId[],
        },
        'x',
      );
    for (const d of DISEASES) {
      const immune = d.kind === 'common' || d.kind === 'lycanthropy';
      const result = add(d);
      expect('problem' in result, d.id).toBe(immune);
      if ('problem' in result) expect(result.problem).toContain('Purity of Body');
    }
  });

  const saveOf = (
    raceId: string,
    kind: 'common' | 'blight' | 'corprus' | 'lycanthropy',
    classId = 'mage',
  ) => {
    const c = testOf(classId, raceId, 1);
    const view = viewOf(stateOf(c), c);
    const end = view.attributes.find((a) => a.id === 'endurance')!;
    const parts = diseaseSaveParts(end.save, view.applied, kind, view.proficiencyBonus);
    return {
      mode: suggestMode(diseaseSaveModes(end.saveModes, kind)).mode,
      hints: diseaseSaveModes(end.saveModes, kind).filter((m) => m.situation).length,
      extra: parts.slice(end.save.length).map((p) => p.value),
    };
  };

  it.each(['high-elf', 'wood-elf', 'argonian'])('%s: advantage and Prof, common only', (race) => {
    for (const kind of ['common', 'lycanthropy'] as const) {
      expect(saveOf(race, kind)).toEqual({ mode: 'advantage', hints: 0, extra: [2] });
    }
    for (const kind of ['blight', 'corprus'] as const) {
      expect(saveOf(race, kind)).toEqual({ mode: 'normal', hints: 0, extra: [] });
    }
  });

  it('the race adds Prof on top of a class with Endurance saves; the Redguard has no Prof', () => {
    const cls = sheetData.classes.find((c) => c.savingThrows.includes('endurance'))!;
    expect(saveOf('argonian', 'common', cls.id).extra).toEqual([2]);
    expect(saveOf('redguard', 'common')).toEqual({ mode: 'advantage', hints: 0, extra: [] });
    expect(saveOf('redguard', 'blight').mode).toBe('normal');
    expect(saveOf('imperial', 'common').mode).toBe('normal');
  });

  it('Wraithguard: advantage against blights, a hint for Corprus', () => {
    const c = testOf('warrior', 'imperial', 1);
    const worn = [item('wraithguard', { equipped: true })];
    const end = viewOf(stateOf(c), c, worn).attributes.find((a) => a.id === 'endurance')!;
    expect(suggestMode(diseaseSaveModes(end.saveModes, 'blight')).mode).toBe('advantage');
    expect(diseaseSaveModes(end.saveModes, 'common')).toEqual([]);
    expect(diseaseSaveModes(end.saveModes, 'corprus')).toMatchObject([{ source: 'Wraithguard' }]);
    expect(suggestMode(diseaseSaveModes(end.saveModes, 'corprus')).mode).toBe('normal');
  });
});

describe('cures', () => {
  let all = caught('witbane').state;
  all = caught('ash-woe', all, imperial, { attributes: ['luck', 'speed'] }).state;
  all = caught('sanies-lupinus', all).state;
  all = caught('corprus', all).state;
  const LEFT = {
    common: ['Ash Woe', 'Corprus'],
    blight: ['Witbane', 'Sanies Lupinus', 'Corprus'],
    both: ['Corprus'],
  };

  it('exactly these potions cure, and which kind', () => {
    const found = [...fullCatalog.values()]
      .filter((e) => e.potion)
      .map((e) => [e.id, curesOfPotion({ effects: e.potion!.effects, description: e.description })])
      .filter(([, cures]) => cures.length);
    expect(Object.fromEntries(found)).toEqual({
      'cure-common-disease': ['common'],
      'cure-blight-disease': ['blight'],
      'spoiled-cure-disease': ['common'],
      'sinyaramens-potion': ['common'],
      'trebonius-potion-of-curing': ['common'],
    });
  });

  it.each([
    ['cure-common-disease', LEFT.common],
    ['cure-blight-disease', LEFT.blight],
    ['spoiled-cure-disease', LEFT.common],
    ['sinyaramens-potion', LEFT.common],
    ['trebonius-potion-of-curing', LEFT.common],
  ])('drinking %s', (id, left) => {
    expect(cured(all, gainsOfPotion(fullCatalog.get(id)!)).names).toEqual(left);
  });

  it.each([
    ['rilms-cure', LEFT.common, 'self'],
    ['vivecs-tears', LEFT.blight, 'self'],
    ['rilms-gift', LEFT.both, 'anyone'],
    ['panacea', LEFT.both, 'anyone'],
  ])('casting %s (also as a scroll or a homemade item)', (id, left, target) => {
    const gains = gainsOfSpells([spell(id)]);
    expect(gains).toMatchObject([{ kind: 'cure', target }]);
    expect(cured(all, gains).names).toEqual(left);
    const bound = scaledSpell(spell(id), { spellId: id, magnitude: null, duration: null });
    expect(gainsOfSpells([bound])).toEqual(gains);
  });

  it('no other spell cures, and every spell whose text cures a disease is known', () => {
    for (const s of sheetData.spells.spells) {
      const text = /cure .*disease/i.test(s.description);
      expect(curesOfSpell(s).length > 0, s.id).toBe(text);
    }
  });

  it('brewed potions, eaten ingredients and the DM’s potions cure too', () => {
    const effect = {
      effect: 'Cure Common Disease',
      quality: 'Standard' as const,
      strength: null,
      durationRounds: null,
      harmful: false,
    };
    expect(cured(all, gainsOfEating(effect, 'Muck')).names).toEqual(LEFT.common);
    expect(curesOfPotion({ effects: [effect], description: null })).toEqual(['common']);
    const text = (description: string) => curesOfPotion({ effects: [], description });
    expect(text('Cures common and blight diseases.')).toEqual(['common', 'blight']);
    expect(text('Cures poison. Common in the Ashlands.')).toEqual([]);
    expect(text('Saving throws against common disease.')).toEqual([]);
  });

  it('Sanies Lupinus stays when its three days are over; nothing cured adds no text', () => {
    const [gain] = gainsOfPotion(fullCatalog.get('cure-common-disease')!);
    const late = cured(all, [{ ...gain, sanies: false } as EffectGain]);
    expect(late.names).toEqual(['Ash Woe', 'Sanies Lupinus', 'Corprus']);
    expect(late.text).toBe('cured of Witbane');
    expect(cured(base, [gain]).text).toBe('');
  });

  it('a cure gives the attribute back', () => {
    const on = rest(caught('witbane').state).state;
    const result = addGains(on, gainsOfSpells([spell('rilms-cure')]), tools);
    if ('problem' in result) throw new Error(result.problem);
    expect(score({ ...on, ...result }, 'intelligence').current).toBe(
      score(base, 'intelligence').current,
    );
  });

  it('Cleansing Touch ends the picked disease, never Corprus', () => {
    const crusader = testOf('warrior', 'imperial', 14, { 3: { subclassId: 'crusader' } });
    const state = { ...stateOf(crusader), effects: all.effects };
    const view = viewOf(state, crusader);
    const key = 'feature:cleansing-touch';
    const use = (diseaseId?: string) => useFeature(state, view, key, { diseaseId });
    const id = (name: string) => state.effects.find((e) => e.source === name)!.id;
    const done = use(id('Ash Woe'));
    if ('problem' in done) throw new Error(done.problem);
    expect(names(done.state)).toEqual(['Witbane', 'Sanies Lupinus', 'Corprus']);
    expect(done.state.powerUses[key]).toBe(1);
    expect(use(id('Corprus'))).toHaveProperty('problem');
    const other = use();
    if ('problem' in other) throw new Error(other.problem);
    expect(other.state.effects).toEqual(state.effects);
  });
});

describe('the text of a disease', () => {
  it("lists the drains in the same order whatever the order of the map's keys", () => {
    const base = { id: 'd', target: 'disease', symptoms: true } as const;
    const blight = {
      ...base,
      source: 'Ash Woe',
      disease: 'ash-woe',
      kind: 'blight',
      attributes: ['agility', 'luck'],
      drain: { luck: 2, agility: 3 },
    } satisfies DiseaseEffect;
    expect(diseaseView(blight).short).toBe('Agility −3, Luck −2');
    const corprus = {
      ...base,
      source: 'Corprus',
      disease: 'corprus',
      kind: 'corprus',
      attributes: [],
      drain: { personality: 2, speed: 4, intelligence: 2 },
    } satisfies DiseaseEffect;
    expect(diseaseView(corprus).short).toBe(
      'Strength, Endurance +2, Intelligence −2, Speed −4, Personality −2',
    );
  });
});
