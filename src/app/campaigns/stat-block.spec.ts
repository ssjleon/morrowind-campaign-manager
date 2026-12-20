import creaturesJson from '../../../public/data/creatures.json';
import { CreaturesData } from '../models';
import { bestiaryEntries } from './bestiary';
import { statBlockOf } from './stat-block';

const data = creaturesJson as unknown as CreaturesData;

describe('stat blocks', () => {
  it('builds one for every Bestiary entry, with its Health and colour', () => {
    for (const e of bestiaryEntries(data)) {
      const block = statBlockOf(data, e.key);
      expect(block, e.key).not.toBeNull();
      expect(block!.name).toBe(e.name);
      expect(block!.health).toBe(e.health);
      expect(block!.color).toBe(e.color);
      expect(block!.attributes).toHaveLength(8);
    }
  });

  it('lays out a creature as the book does', () => {
    const b = statBlockOf(data, 'creature:kwama-forager')!;
    expect(b.typeLine).toBe('Small beast (kwama), level 1');
    expect(b.proficiency).toBe(2);
    expect(b.lines.find((l) => l.label === 'Passive Perception')?.text).toBe('10');
    expect(b.loot.find((l) => l.label === 'Soul')?.text).toBe('15 (Petty)');
  });

  it('shows a template rank with the ranks table, and a named NPC with its faction', () => {
    const guard = statBlockOf(data, 'npc:guard:1')!;
    expect(guard.ranks.map((r) => r.rank)).toContain('Captain of the guard');
    expect(guard.ranks.filter((r) => r.current)).toHaveLength(1);
    const caius = statBlockOf(data, 'named:caius-cosades')!;
    expect(caius.about[0]).toEqual({ label: 'Faction', text: 'Blades (Grand Spymaster)' });
    expect(caius.color).toBe('monk');
  });

  it('returns null for keys that no longer exist', () => {
    expect(statBlockOf(data, 'creature:nope')).toBeNull();
    expect(statBlockOf(data, 'npc:guard:99')).toBeNull();
    expect(statBlockOf(data, 'named:nope')).toBeNull();
  });
});
