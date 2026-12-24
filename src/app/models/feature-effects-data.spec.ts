import birthsignsJson from '../../../public/data/birthsigns.json';
import classesJson from '../../../public/data/classes.json';
import racesJson from '../../../public/data/races.json';
import spellsJson from '../../../public/data/spells.json';
import { BirthsignsData } from './birthsigns.model';
import { ClassesData } from './classes.model';
import { FeatureEffect, FeatureModifier, FeatureResult } from './feature-effect.model';
import { RacesData } from './races.model';
import { SpellsData } from './spells.model';

const classes = (classesJson as unknown as ClassesData).classes;
const races = (racesJson as unknown as RacesData).races;
const birthsigns = (birthsignsJson as unknown as BirthsignsData).birthsigns;
const spells = (spellsJson as unknown as SpellsData).spells;
const spellIds = new Set(spells.map((s) => s.id));
const spellGroups = new Set(spells.map((s) => s.group));

const KINDS = ['passive', 'power', 'toggle', 'reaction', 'inPlay'];

/** The id every feature carries: its name in lower case, apostrophes dropped, dashes. */
function slug(name: string): string {
  return name
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

interface Owned {
  owner: string;
  id: string;
  name: string;
  effect: FeatureEffect;
}

/** Every feature of a class: its own, its specialties' and (Bard) its tales. */
function classFeatures(classId: string): Owned[] {
  const cls = classes.find((c) => c.id === classId)!;
  return [
    ...cls.features.map((f) => ({ owner: cls.name, ...f })),
    ...cls.subclasses.flatMap((s) => s.features.map((f) => ({ owner: s.name, ...f }))),
    ...(cls.tales ?? []).map((t) => ({ owner: `${cls.name} tale`, ...t })),
  ];
}

const all: Owned[] = [
  ...classes.flatMap((c) => classFeatures(c.id)),
  ...races.flatMap((r) => r.traits.map((t) => ({ owner: r.name, ...t }))),
  ...birthsigns.flatMap((b) => b.features.map((f) => ({ owner: b.name, ...f }))),
];

const label = (f: Owned) => `${f.owner}: ${f.name}`;

/** Ids a modifier or result names (other features, spells, spell groups). */
function references(effect: FeatureEffect): {
  features: string[];
  spells: string[];
  groups: string[];
} {
  const features: string[] = [];
  const spellRefs: string[] = [];
  const groups: string[] = [];
  const filters: unknown[] = [];
  const visit = (m: FeatureModifier | FeatureResult) => {
    const any = m as Record<string, unknown>;
    if (typeof any['feature'] === 'string') features.push(any['feature'] as string);
    for (const w of (any['when'] as string[] | undefined) ?? []) {
      if (w.startsWith('toggle:')) features.push(w.slice('toggle:'.length));
    }
    if (any['spells'] && typeof any['spells'] === 'object') filters.push(any['spells']);
  };
  (effect.modifiers ?? []).forEach(visit);
  (effect.result ?? []).forEach(visit);
  (effect.onEnd ?? []).forEach(visit);
  for (const w of effect.requires ?? []) {
    if (w.startsWith('toggle:')) features.push(w.slice('toggle:'.length));
  }
  for (const f of filters as { ids?: string[]; groups?: string[] }[]) {
    spellRefs.push(...(f.ids ?? []));
    groups.push(...(f.groups ?? []));
  }
  return { features, spells: spellRefs, groups };
}

describe('feature effects data', () => {
  it('gives every feature, tale, racial trait and birthsign feature an effect with a kind', () => {
    const missing = all.filter((f) => !f.effect || !KINDS.includes(f.effect.kind)).map(label);
    expect(missing).toEqual([]);
  });

  it('gives every feature its id: the name as a slug', () => {
    const wrong = all.filter((f) => f.id !== slug(f.name)).map((f) => `${label(f)} (${f.id})`);
    expect(wrong).toEqual([]);
  });

  it('keeps ids unique within one owner (a class, a specialty, a race, a birthsign)', () => {
    const seen = new Map<string, string>();
    const twice: string[] = [];
    for (const f of all) {
      const key = `${f.owner}/${f.id}`;
      if (seen.has(key)) twice.push(key);
      seen.set(key, f.name);
    }
    expect(twice).toEqual([]);
  });

  it('gives each kind the data it needs', () => {
    const problems = all.flatMap((f) => {
      const e = f.effect;
      switch (e.kind) {
        case 'passive':
          return e.modifiers?.length || e.handledBy
            ? []
            : [`${label(f)}: no modifiers or handledBy`];
        case 'power':
          return e.uses || e.cost || e.result?.length
            ? []
            : [`${label(f)}: no uses, cost or result`];
        case 'toggle':
          return e.modifiers?.length || e.result?.length
            ? []
            : [`${label(f)}: no modifiers or result`];
        case 'reaction':
          return e.trigger ? [] : [`${label(f)}: no trigger`];
        case 'inPlay':
          return e.reason ? [] : [`${label(f)}: no reason`];
        default:
          return [];
      }
    });
    expect(problems).toEqual([]);
  });

  it('only names features of the same class, and spells and groups that exist', () => {
    const problems: string[] = [];
    for (const cls of classes) {
      const owned = classFeatures(cls.id);
      const ids = new Set(owned.map((f) => f.id));
      for (const f of owned) {
        const refs = references(f.effect);
        for (const id of refs.features) {
          if (!ids.has(id)) problems.push(`${label(f)}: unknown feature ${id}`);
        }
        for (const id of refs.spells) {
          if (!spellIds.has(id)) problems.push(`${label(f)}: unknown spell ${id}`);
        }
        for (const g of refs.groups) {
          if (!spellGroups.has(g)) problems.push(`${label(f)}: unknown spell group ${g}`);
        }
      }
    }
    expect(problems).toEqual([]);
  });

  it('counts racial and birthsign powers as their text says', () => {
    const problems: string[] = [];
    const sources = [
      ...races.flatMap((r) => r.traits.map((t) => ({ owner: r.name, ...t }))),
      ...birthsigns.flatMap((b) => b.features.map((f) => ({ owner: b.name, ...f }))),
    ];
    for (const f of sources) {
      const text = f.uses?.toLowerCase() ?? '';
      const match = /^(\d+) per (long rest|day|short rest)/.exec(text);
      if (!match) continue;
      const uses = f.effect.uses;
      const reset = match[2] === 'short rest' ? 'short' : 'long';
      if (!uses || uses.count !== Number(match[1]) || uses.reset !== reset) {
        problems.push(`${f.owner}: ${f.name} (${f.uses})`);
      }
    }
    expect(problems).toEqual([]);
  });

  it('marks the batch 1 features the sheet carries out', () => {
    const mage = classFeatures('mage');
    const byId = (id: string) => mage.find((f) => f.id === id)!.effect;
    expect(byId('efficient-casting').modifiers).toEqual([
      { type: 'spellCost', spells: { levels: ['Novice'] }, minus: 1 },
    ]);
    expect(byId('meditation')).toMatchObject({
      kind: 'power',
      uses: { count: 1, reset: 'long' },
      action: 'shortRest',
    });
  });
});

describe('saves in the feature texts', () => {
  /**
   * Texts that name a save the TARGET makes ("it must pass a Strength saving throw (8 + ...)",
   * "makes a Willpower saving throw against your Spell Save DC") need a DC in the data, or the
   * sheet shows none. Texts about your own saves never give a DC to beat.
   */
  const texts = new Map(
    [
      ...classes.flatMap((c) => [
        ...c.features,
        ...c.subclasses.flatMap((s) => s.features),
        ...(c.tales ?? []),
      ]),
      ...races.flatMap((r) => r.traits),
      ...birthsigns.flatMap((b) => b.features),
    ].map((f) => [f.effect, f.text]),
  );
  const target =
    /8 \+ proficiency|(makes|(?<!you )make|make the target pass|must pass|unless (they|it) pass(es)?|must make) an? \w+ saving throw/i;

  it('gives every feature that makes a target save a DC', () => {
    const missing = all
      .filter((f) => target.test(texts.get(f.effect) ?? ''))
      .filter((f) => !JSON.stringify(f.effect).includes('"dc":{'))
      // Relentless Fury and Survivalist-style texts are the character's own saves.
      .filter((f) => !(f.effect.result ?? []).some((r) => r.type === 'escalatingSave'))
      .map(label);
    expect(missing).toEqual([]);
  });

  it('finds them (the check is not empty)', () => {
    expect(all.filter((f) => target.test(texts.get(f.effect) ?? '')).length).toBeGreaterThan(14);
  });
});
