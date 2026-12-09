import rulesJson from '../../../public/data/rules.json';
import { CONDITION_IDS, RulesData } from '../models';
import {
  actProblem,
  activeConditions,
  attackNotes,
  castBlock,
  checkNotes,
  saveAutoFail,
} from './conditions';

const rules = (rulesJson as unknown as RulesData).conditions;
const full = { health: 10, fatigue: 10 };

describe('conditions data', () => {
  it('has the 13 conditions of the Basic Rules, in order, each with its text', () => {
    expect(rules.map((r) => r.id)).toEqual([...CONDITION_IDS]);
    expect(rules.every((r) => r.text.length > 20)).toBe(true);
  });
});

describe('activeConditions', () => {
  it('lists the added ones in the book order', () => {
    expect(activeConditions(['silenced', 'blinded'], full)).toEqual([
      { id: 'blinded', source: 'player' },
      { id: 'silenced', source: 'player' },
    ]);
  });

  it('adds Collapsed and Prone at Fatigue 0', () => {
    expect(activeConditions([], { health: 10, fatigue: 0 })).toEqual([
      { id: 'collapsed', source: 'fatigue' },
      { id: 'prone', source: 'fatigue' },
    ]);
  });

  it('adds Unconscious, Paralyzed and Prone at Health 0, once each', () => {
    expect(activeConditions(['prone'], { health: 0, fatigue: 10 })).toEqual([
      { id: 'paralyzed', source: 'health' },
      { id: 'prone', source: 'health' },
      { id: 'unconscious', source: 'health' },
    ]);
  });
});

describe('what conditions block', () => {
  it("can't act while Unconscious, Paralyzed, Stunned or Collapsed", () => {
    expect(actProblem(['stunned'], rules)).toBe("Stunned: you can't act");
    expect(actProblem(['collapsed', 'prone'], rules)).toBe("Collapsed: you can't act");
    expect(actProblem(['unconscious', 'paralyzed'], rules)).toBe("Unconscious: you can't act");
    expect(actProblem(['prone', 'blinded', 'silenced'], rules)).toBeNull();
  });

  it("Silenced can't cast spells", () => {
    expect(castBlock(['silenced'], rules)).toBe("Silenced: you can't cast spells");
    expect(castBlock(['prone'], rules)).toBeNull();
  });

  it('fails Strength and Agility saves automatically while Paralyzed, Stunned or Unconscious', () => {
    expect(saveAutoFail(['paralyzed'], 'strength', rules)).toBe(
      'Paralyzed: Strength saving throws fail automatically',
    );
    expect(saveAutoFail(['stunned'], 'agility', rules)).toMatch(/^Stunned: Agility/);
    expect(saveAutoFail(['stunned'], 'willpower', rules)).toBeNull();
    expect(saveAutoFail(['collapsed'], 'strength', rules)).toBeNull();
  });

  it('reminds of disadvantage and advantage on attacks and checks', () => {
    expect(attackNotes(['prone', 'invisible'])).toEqual([
      'Prone: your attack rolls have disadvantage',
      'Invisible: your attack rolls have advantage',
    ]);
    expect(checkNotes(['blinded'])).toEqual(['Blinded: checks that need sight fail automatically']);
    expect(attackNotes([])).toEqual([]);
  });
});
