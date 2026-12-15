import { cleanSettings, defaultSettings, settingsProblems } from './campaign-settings';

describe('campaign settings', () => {
  const valid = { ...defaultSettings(), name: 'The Red Year' };

  it('defaults to level 1 and 6 players', () => {
    expect(defaultSettings()).toMatchObject({ startingLevel: 1, maxPlayers: 6 });
  });

  it('accepts valid settings, trimmed', () => {
    expect(settingsProblems(valid)).toEqual({});
    expect(cleanSettings({ ...valid, name: '  X  ', tableRules: ' a \n' })).toMatchObject({
      name: 'X',
      tableRules: 'a',
    });
  });

  it('explains each wrong field', () => {
    const problems = settingsProblems({
      name: ' ',
      description: 'x'.repeat(1001),
      startingLevel: 21,
      maxPlayers: 13,
      tableRules: 'x'.repeat(5001),
    });
    expect(Object.keys(problems).sort()).toEqual([
      'description',
      'maxPlayers',
      'name',
      'startingLevel',
      'tableRules',
    ]);
    expect(settingsProblems({ ...valid, name: 'x'.repeat(61) }).name).toContain('60');
    expect(settingsProblems({ ...valid, startingLevel: NaN }).startingLevel).toBeDefined();
    expect(settingsProblems({ ...valid, maxPlayers: 2.5 }).maxPlayers).toBeDefined();
  });

  it('refuses Max players below the characters already in the campaign', () => {
    expect(settingsProblems({ ...valid, maxPlayers: 2 }, 3).maxPlayers).toContain('already 3');
    expect(settingsProblems({ ...valid, maxPlayers: 3 }, 3)).toEqual({});
  });
});
