import { AttributeId } from '../../../models';
import {
  assignPooled,
  attributeProblems,
  classifyScoreText,
  clearAttribute,
  DraftAttributes,
  poolIndexOf,
  poolSetLabel,
  setManual,
  unusedPoolIndexes,
  withoutRolled,
} from './attribute-pool';
import { testData, testPool } from './testing';

const pool = testPool(); // scores 15, 14, 13, 12, 11, 10, 9, 8
const attributes = testData.skills.attributeOrder;

/** Every attribute from pool set i, in order (strength gets 15 ... luck gets 8). */
function allPooled(): DraftAttributes {
  return attributes.reduce<DraftAttributes>((s, a, i) => assignPooled(s, pool, a, i), {});
}

describe('assignPooled', () => {
  it('stores the set score with method rolled and its pool index', () => {
    expect(assignPooled({}, pool, 'strength', 0)).toEqual({
      strength: { method: 'rolled', value: 15, poolIndex: 0 },
    });
  });

  it('uses each pooled score once: assigning a used set moves it', () => {
    let scores = assignPooled({}, pool, 'strength', 0);
    scores = assignPooled(scores, pool, 'agility', 0);
    expect(scores).toEqual({ agility: { method: 'rolled', value: 15, poolIndex: 0 } });
  });

  it('frees the set an attribute had when it gets another one', () => {
    let scores = assignPooled({}, pool, 'strength', 0);
    scores = assignPooled(scores, pool, 'strength', 3);
    expect(unusedPoolIndexes(scores, pool)).toEqual([0, 1, 2, 4, 5, 6, 7]);
  });

  it('rejects a set that is not in the pool', () => {
    expect(() => assignPooled({}, pool, 'strength', 8)).toThrow(RangeError);
  });
});

describe('setManual (override)', () => {
  it('stores a typed score with method manual', () => {
    expect(setManual({}, 'luck', 17)).toEqual({ luck: { method: 'manual', value: 17 } });
  });

  it('replaces a pooled score and frees its set', () => {
    const scores = setManual(assignPooled({}, pool, 'luck', 2), 'luck', 17);
    expect(scores['luck']).toEqual({ method: 'manual', value: 17 });
    expect(poolIndexOf(scores, 'luck')).toBeNull();
    expect(unusedPoolIndexes(scores, pool)).toContain(2);
  });
});

describe('clearAttribute', () => {
  it('returns the attribute to unassigned and frees its set', () => {
    const scores = clearAttribute(assignPooled({}, pool, 'speed', 4), 'speed');
    expect(scores).toEqual({});
    expect(unusedPoolIndexes(scores, pool)).toHaveLength(8);
  });

  it('clears a typed score too', () => {
    expect(clearAttribute(setManual({}, 'speed', 9), 'speed')).toEqual({});
  });
});

describe('withoutRolled (reroll)', () => {
  it('keeps typed scores and drops rolled ones', () => {
    const scores = setManual(assignPooled({}, pool, 'strength', 0), 'luck', 16);
    expect(withoutRolled(scores)).toEqual({ luck: { method: 'manual', value: 16 } });
  });
});

describe('attributeProblems', () => {
  it('is empty when all eight come from the pool', () => {
    expect(attributeProblems(allPooled(), pool, attributes)).toEqual([]);
  });

  it('accepts a mix of pooled and typed scores', () => {
    let scores = allPooled();
    scores = setManual(scores, 'luck', 18);
    expect(attributeProblems(scores, pool, attributes)).toEqual([]);
  });

  it('accepts only typed scores, with no pool at all', () => {
    const scores = attributes.reduce<DraftAttributes>((s, a) => setManual(s, a, 10), {});
    expect(attributeProblems(scores, null, attributes)).toEqual([]);
  });

  it('counts the attributes still missing', () => {
    expect(attributeProblems({}, pool, attributes)).toEqual(['Give a score to 8 more attributes.']);
    expect(attributeProblems(clearAttribute(allPooled(), 'luck'), pool, attributes)).toEqual([
      'Give a score to 1 more attribute.',
    ]);
  });

  it.each([2, 19, 12.5, NaN])('rejects a typed score of %s', (value) => {
    const scores = setManual(allPooled(), 'luck', value);
    expect(attributeProblems(scores, pool, attributes)).toEqual([
      'Typed scores must be whole numbers from 3 to 18.',
    ]);
  });

  it('rejects a pool set used twice (e.g. tampered saved data)', () => {
    const scores: DraftAttributes = {
      ...allPooled(),
      luck: { method: 'rolled', value: 15, poolIndex: 0 },
    };
    expect(attributeProblems(scores, pool, attributes)).toEqual([
      'A rolled score is used twice or no longer matches the roll.',
    ]);
  });

  it('rejects a rolled value that does not match its set', () => {
    const scores: DraftAttributes = {
      ...allPooled(),
      strength: { method: 'rolled', value: 18, poolIndex: 0 },
    };
    expect(attributeProblems(scores, pool, attributes)).toHaveLength(1);
  });

  it('rejects rolled scores when there is no pool', () => {
    const scores = assignPooled({}, pool, 'strength', 0);
    const all = attributes
      .filter((a): a is AttributeId => a !== 'strength')
      .reduce((s, a) => setManual(s, a, 10), scores);
    expect(attributeProblems(all, null, attributes)).toHaveLength(1);
  });
});

describe('poolSetLabel', () => {
  it('names the score, the kept dice, the dropped die and its use', () => {
    const set = { dice: [6, 2, 6, 3], dropped: 1 };
    expect(poolSetLabel(set, null)).toBe('Score 15: dice 6, 6, 3, dropped 2; unused');
    expect(poolSetLabel(set, 'Strength')).toBe(
      'Score 15: dice 6, 6, 3, dropped 2; used for Strength',
    );
  });
});

describe('classifyScoreText', () => {
  it('accepts 3-18, the "1" on the way to 10-18, and empty; refuses the rest', () => {
    expect(classifyScoreText('')).toBe('empty');
    for (const t of ['3', '9', '10', '15', '18']) expect(classifyScoreText(t)).toBe('valid');
    expect(classifyScoreText('1')).toBe('partial');
    for (const t of ['0', '2', '19', '20', '25', '100', '03', '1.5', '-3', 'e']) {
      expect(classifyScoreText(t)).toBe('rejected');
    }
  });
});
