import {
  conditionAttackModes,
  conditionCheckModes,
  ModeSource,
  modeText,
  ownDiceProblem,
  suggestMode,
} from './roll-mode';

const fury: ModeSource = { mode: 'advantage', source: 'Battle Fury', situation: null };
const spells: ModeSource = {
  mode: 'advantage',
  source: 'Arcane Resilience',
  situation: 'against spells',
};
const prone: ModeSource = { mode: 'disadvantage', source: 'Prone', situation: null };

describe('suggestMode', () => {
  it('is normal, without a reason, when nothing applies', () => {
    expect(suggestMode([])).toEqual({ mode: 'normal', reason: null });
  });

  it('pre-selects advantage or disadvantage with its source', () => {
    expect(suggestMode([fury])).toEqual({ mode: 'advantage', reason: 'Advantage: Battle Fury' });
    expect(suggestMode([prone])).toEqual({ mode: 'disadvantage', reason: 'Disadvantage: Prone' });
    expect(suggestMode([spells, fury]).reason).toBe(
      'Advantage: Arcane Resilience (against spells), Battle Fury',
    );
  });

  it('cancels out to normal when both apply, however many there are, and says why', () => {
    expect(suggestMode([fury, spells, prone])).toEqual({
      mode: 'normal',
      reason:
        'They cancel out. Advantage: Battle Fury, Arcane Resilience (against spells). Disadvantage: Prone',
    });
  });
});

describe('modeText', () => {
  it('names only the sources of the chosen mode', () => {
    expect(modeText('advantage', [fury, prone])).toBe(' with advantage (Battle Fury)');
    expect(modeText('disadvantage', [fury])).toBe(' with disadvantage');
    expect(modeText('normal', [fury])).toBe('');
  });
});

describe('ownDiceProblem', () => {
  it('asks for one d20, or two with advantage or disadvantage', () => {
    expect(ownDiceProblem('normal', [14])).toBeNull();
    expect(ownDiceProblem('advantage', [14])).toContain('both');
    expect(ownDiceProblem('advantage', [14, null])).toContain('both');
    expect(ownDiceProblem('disadvantage', [14, 3])).toBeNull();
  });

  it('only takes whole numbers from 1 to 20', () => {
    for (const bad of [0, 21, 2.5, NaN]) expect(ownDiceProblem('normal', [bad])).not.toBeNull();
  });
});

describe('condition modes (Basic Rules, Conditions)', () => {
  it('gives attack rolls disadvantage when Blinded, Prone or Frightened, advantage when Invisible', () => {
    const modes = (ids: Parameters<typeof conditionAttackModes>[0]) =>
      conditionAttackModes(ids).map((m) => `${m.source}: ${m.mode}`);
    expect(modes(['blinded', 'prone', 'frightened', 'invisible'])).toEqual([
      'Blinded: disadvantage',
      'Prone: disadvantage',
      'Frightened: disadvantage',
      'Invisible: advantage',
    ]);
    expect(suggestMode(conditionAttackModes(['prone', 'invisible'])).mode).toBe('normal');
  });

  it('gives checks disadvantage only when Frightened', () => {
    expect(conditionCheckModes(['prone', 'blinded', 'invisible'])).toEqual([]);
    expect(conditionCheckModes(['frightened'])).toEqual([
      {
        mode: 'disadvantage',
        source: 'Frightened',
        situation: 'while you can see the source of your fear',
      },
    ]);
  });
});
