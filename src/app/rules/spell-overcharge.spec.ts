import spellsJson from '../../../public/data/spells.json';
import { SpellsData } from '../models';
import { spellOvercharges } from './spell-overcharge';

const spells = (spellsJson as unknown as SpellsData).spells;
const kinds = (id: string) => spellOvercharges(spells.find((s) => s.id === id)!);

describe('spellOvercharges (Wizard: +1 die, or twice as long / +2 DC)', () => {
  it('a damaging spell only gets the die, even with a save', () => {
    expect(kinds('firebite')).toEqual(['die']);
    expect(kinds('gods-frost')).toEqual(['die']);
  });

  it('a spell that lasts and has a save leaves the choice', () => {
    expect(kinds('paralysis')).toEqual(['duration', 'dc']);
  });

  it('without a save it lasts longer; Lock raises its lock level', () => {
    expect(kinds('bound-dagger')).toEqual(['duration']);
    expect(kinds('lock')).toEqual(['dc']);
  });

  it('every spell can be overcharged somehow', () => {
    for (const s of spells) expect(spellOvercharges(s).length, s.name).toBeGreaterThan(0);
  });
});
