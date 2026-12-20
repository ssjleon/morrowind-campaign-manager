import creaturesJson from '../../../public/data/creatures.json';
import { CreaturesData } from '../models';
import { bestiaryEntries, bestiaryOptions, filterBestiary, searchBestiary } from './bestiary';

const data = creaturesJson as unknown as CreaturesData;
const list = bestiaryEntries(data);

describe('the Bestiary list of enemies', () => {
  it('holds every creature, NPC template rank and named NPC, each with a unique key', () => {
    const ranks = data.npcTemplates.reduce((n, t) => n + t.ranks.length, 0);
    expect(list.length).toBe(data.creatures.length + ranks + data.namedNpcs.length);
    expect(new Set(list.map((e) => e.key)).size).toBe(list.length);
  });

  it('has an Agility score for every entry (initiative needs it)', () => {
    for (const e of list) {
      expect(Number.isInteger(e.agility), e.key).toBe(true);
      expect(e.initiativeMod).toBe(Math.floor((e.agility - 10) / 2));
      expect(e.name.length).toBeLessThanOrEqual(50);
    }
  });

  it('names NPC template ranks by rank, with the template in the subtitle', () => {
    const chief = list.find((e) => e.name === 'Bandit chief')!;
    expect(chief.kind).toBe('npc');
    expect(chief.subtitle).toMatch(/template · level \d+$/);
  });

  it('marks Feral Instinct (advantage on initiative)', () => {
    expect(list.filter((e) => e.advantage).map((e) => e.name)).toEqual([
      'Barbarian',
      'Ashlander champion',
    ]);
  });

  it('searches by every word, accents ignored, and by kind', () => {
    expect(searchBestiary(list, 'cliff').map((e) => e.name)).toEqual(['Cliff Racer']);
    expect(searchBestiary(list, 'ghost ancestral').map((e) => e.key)).toEqual([
      'creature:ancestral-ghost',
    ]);
    expect(searchBestiary(list, '', 'named').length).toBe(data.namedNpcs.length);
    expect(searchBestiary(list, 'caius', 'creature')).toEqual([]);
  });
});

describe('the Bestiary search filters', () => {
  it('combines the name search with kind, group, type, level and game', () => {
    const beasts = filterBestiary(list, { group: 'beasts', levelMin: 3, levelMax: 5 });
    expect(beasts.length).toBeGreaterThan(0);
    for (const e of beasts) {
      expect(e.kind).toBe('creature');
      expect(e.level).toBeGreaterThanOrEqual(3);
      expect(e.level).toBeLessThanOrEqual(5);
    }
    const tribunal = filterBestiary(list, { game: 'Tribunal' });
    expect(tribunal.length).toBeGreaterThan(0);
    expect(tribunal.every((e) => e.expansion === 'Tribunal')).toBe(true);
    expect(filterBestiary(list, { text: 'cliff', group: 'daedra' })).toEqual([]);
    const mages = filterBestiary(list, { kind: 'npc', type: 'Mage' });
    expect(mages.length).toBeGreaterThan(0);
    expect(mages.every((e) => e.type === 'Mage' && e.color === 'mage')).toBe(true);
  });

  it('offers only the groups and types that exist under the other choices', () => {
    const creatures = bestiaryOptions(list, { kind: 'creature' });
    expect(creatures.types.people).toEqual([]);
    expect(creatures.groups.map((g) => g.id)).not.toContain('main-quest');
    const daedra = bestiaryOptions(list, { group: 'daedra' });
    expect(daedra.types.creature.every((t) => t.startsWith('daedra'))).toBe(true);
    const all = bestiaryOptions(list, {});
    expect(all.types.people[0]).toBe('No class');
  });

  it('shows every entry with its Health, AC and level', () => {
    for (const e of list) {
      expect(e.health, e.key).toBeGreaterThan(0);
      expect(e.ac, e.key).toBeGreaterThan(0);
      expect(e.level, e.key).toBeGreaterThanOrEqual(1);
    }
  });
});
