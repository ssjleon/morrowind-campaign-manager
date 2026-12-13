import {
  deathSaveStatus,
  failDeathSave,
  isMassiveDamage,
  noDeathSaves,
  rollDeathSave,
} from './death-saves';

const saves = (successes: number, failures: number, massive = false) => ({
  successes,
  failures,
  massive,
});

describe('death saves (Basic Rules, Dropping to 0 Health)', () => {
  it('10 or higher is a success, 9 or lower a failure', () => {
    expect(rollDeathSave(noDeathSaves(), 10)).toEqual({ result: 'success', saves: saves(1, 0) });
    expect(rollDeathSave(noDeathSaves(), 19).saves).toEqual(saves(1, 0));
    expect(rollDeathSave(noDeathSaves(), 9)).toEqual({ result: 'failure', saves: saves(0, 1) });
    expect(rollDeathSave(noDeathSaves(), 2).saves).toEqual(saves(0, 1));
  });

  it('a natural 1 counts as two failures, never above three', () => {
    expect(rollDeathSave(saves(1, 0), 1)).toEqual({ result: 'twoFailures', saves: saves(1, 2) });
    expect(rollDeathSave(saves(0, 2), 1).saves).toEqual(saves(0, 3));
  });

  it('a natural 20 brings you back and clears everything', () => {
    expect(rollDeathSave(saves(2, 2, true), 20)).toEqual({
      result: 'revived',
      saves: noDeathSaves(),
    });
  });

  it('three successes are stable, three failures dead (failures win)', () => {
    expect(deathSaveStatus(saves(2, 2))).toBe('dying');
    expect(deathSaveStatus(saves(3, 2))).toBe('stable');
    expect(deathSaveStatus(saves(2, 3))).toBe('dead');
    expect(deathSaveStatus(saves(3, 3))).toBe('dead');
  });

  it('damage is one failure, two on a critical; a stable character is dying again', () => {
    expect(failDeathSave(saves(2, 0))).toEqual(saves(2, 1));
    expect(failDeathSave(saves(0, 0), true)).toEqual(saves(0, 2));
    expect(failDeathSave(saves(0, 2), true)).toEqual(saves(0, 3));
    expect(failDeathSave(saves(3, 1))).toEqual(saves(0, 2));
  });

  it('massive damage: what is left over equals or exceeds the maximum Health', () => {
    expect(isMassiveDamage(13, 4, 9)).toBe(true);
    expect(isMassiveDamage(12, 4, 9)).toBe(false);
    expect(isMassiveDamage(50, 0, 9)).toBe(false);
  });
});
