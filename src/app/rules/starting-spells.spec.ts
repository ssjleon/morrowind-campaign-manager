import classesJson from '../../../public/data/classes.json';
import spellsJson from '../../../public/data/spells.json';
import { ClassesData, SpellsData } from '../models';
import { startingSpells } from './starting-spells';

const classes = (classesJson as ClassesData).classes;
const spells = spellsJson as SpellsData;
const idsFor = (classId: string) =>
  startingSpells(
    classes.find((c) => c.id === classId)!,
    spells,
  ).map((s) => s.id);

describe('startingSpells', () => {
  it('gives the Mage every starting spell (proficient in all six schools)', () => {
    expect(idsFor('mage')).toEqual(spells.startingSpells.map((s) => s.id));
    expect(idsFor('mage')).toHaveLength(9);
  });

  it('gives the Sorcerer only the Conjuration, Mysticism, Destruction and Alteration ones', () => {
    expect(idsFor('sorcerer')).toEqual([
      'bound-dagger',
      'summon-ancestral-ghost',
      'water-walking',
      'brittle-shield',
      'firebite',
      'detect-creature',
    ]);
  });

  it('gives the Bard the Illusion ones', () => {
    expect(idsFor('bard')).toEqual(['sanctuary', 'chameleon']);
  });

  it('gives classes without magic schools none', () => {
    for (const id of ['warrior', 'thief', 'barbarian', 'assassin', 'monk', 'archer']) {
      expect(idsFor(id)).toEqual([]);
    }
  });

  it('finds every starting spell in the spell list', () => {
    const all = new Set(spells.spells.map((s) => s.id));
    for (const s of spells.startingSpells) expect(all).toContain(s.id);
  });
});
