import { featureModes } from '../../../rules/features';
import { suggestMode } from '../../../rules/roll-mode';
import { Character } from '../../../models';
import { deriveSheet, SheetState } from './derive';
import {
  fullCatalog,
  historyTo,
  item,
  itemsData,
  sheetData,
  stateOf,
  testBarbarian,
  testCharacter,
} from './testing';

function viewOf(
  c: Character,
  state: Partial<SheetState> = {},
  items = [] as ReturnType<typeof item>[],
) {
  return deriveSheet(c, { ...stateOf(c), ...state }, items, sheetData, fullCatalog);
}
const condition = (id: 'prone' | 'invisible' | 'frightened' | 'blinded') => ({
  conditions: [{ id, source: null, duration: null }],
});
const on = (...ids: string[]) => ({
  activeFeatures: Object.fromEntries(ids.map((id) => [`feature:${id}`, ''])),
});

describe('advantage and disadvantage the sheet knows', () => {
  it('Battle Fury: Strength checks (skills too) and saves, only while it is on', () => {
    const c = testBarbarian(2);
    const modes = (view: ReturnType<typeof viewOf>) => ({
      check: view.attributes.filter((a) => a.checkModes.length).map((a) => a.id),
      save: view.attributes.filter((a) => a.saveModes.length).map((a) => a.id),
      skills: view.skills.filter((s) => s.modes.length).map((s) => s.abbr),
    });
    expect(modes(viewOf(c))).toEqual({ check: [], save: [], skills: [] });
    const furious = modes(viewOf(c, on('battle-fury')));
    expect(furious.check).toEqual(['strength']);
    expect(furious.save).toEqual(['strength']);
    expect(new Set(furious.skills)).toEqual(new Set(['Str']));
  });

  it('Reckless Attack: Strength melee attacks, not spells or bows', () => {
    const view = viewOf(testBarbarian(2), on('reckless-attack'), [
      item('iron-longsword', { equipped: true }),
    ]);
    expect(suggestMode(view.attacks[0].modes).reason).toBe('Advantage: Reckless Attack');
    expect(view.attackModes).toEqual([]);
    const bow = sheetData.weapons.weapons.find((w) => w.id === 'long-bow')!;
    expect(featureModes(view.applied, 'attack', { weapon: bow })).toEqual([]);
    expect(view.featureNotes.ac).toContain(
      'Reckless Attack: Attacks against you have advantage until your next turn',
    );
  });

  it('Reckless Attack while Prone cancels out', () => {
    const view = viewOf(testBarbarian(2), { ...on('reckless-attack'), ...condition('prone') }, [
      item('iron-longsword', { equipped: true }),
    ]);
    expect(suggestMode(view.attacks[0].modes)).toEqual({
      mode: 'normal',
      reason: 'They cancel out. Advantage: Reckless Attack. Disadvantage: Prone',
    });
  });

  it('Feral Instinct: initiative from level 7', () => {
    expect(viewOf(testBarbarian(6)).initiative.modes).toEqual([]);
    expect(suggestMode(viewOf(testBarbarian(7)).initiative.modes).reason).toBe(
      'Advantage: Feral Instinct',
    );
  });

  it('races: a High Elf has both on saves, so they cancel with both reasons', () => {
    const save = viewOf(testCharacter()).attributes[0].saveModes;
    expect(suggestMode(save)).toEqual({
      mode: 'normal',
      reason:
        'They cancel out. Advantage: Highborn (against common diseases). ' +
        'Disadvantage: Weaknesses (against non-elemental or poison spells)',
    });
  });

  it('Frightened: checks, skills and attacks; saves and initiative stay normal', () => {
    const view = viewOf(testBarbarian(1), condition('frightened'));
    expect(view.skills.every((s) => suggestMode(s.modes).mode === 'disadvantage')).toBe(true);
    expect(suggestMode(view.attackModes).mode).toBe('disadvantage');
    expect(view.attributes.every((a) => a.saveModes.length === 0)).toBe(true);
    expect(view.initiative.modes).toEqual([]);
  });

  it('Silver Tongue: only Speechcraft and Mercantile', () => {
    const c = testCharacter(
      { raceId: 'nord', classId: 'bard' },
      { level: 3, levelHistory: historyTo(3, { 3: { tale: 'Silver Tongue' } }) },
    );
    const named = viewOf(c)
      .skills.filter((s) => s.modes.length)
      .map((s) => s.skill.id);
    expect(named).toEqual(['speechcraft', 'mercantile']);
  });
});
