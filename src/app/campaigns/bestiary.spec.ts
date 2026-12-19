import creaturesJson from '../../../public/data/creatures.json';
import { CreaturesData } from '../models';
import { bestiaryEntries, searchBestiary } from './bestiary';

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
