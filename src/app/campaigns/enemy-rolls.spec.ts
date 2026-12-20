import creaturesJson from '../../../public/data/creatures.json';
import rulesJson from '../../../public/data/rules.json';
import { ConditionRule, CreaturesData } from '../models';
import { parseRollText } from '../rules/stat-block-rolls';
import { d20Plan, dmRoll, rollEnemyDamage, RollingEnemy, StatRoll } from './enemy-rolls';
import { statBlockOf } from './stat-block';

const data = creaturesJson as unknown as CreaturesData;
const rules = (rulesJson as unknown as { conditions: ConditionRule[] }).conditions;
const block = statBlockOf(data, 'creature:kagouti')!;
const kagouti = (conditions: RollingEnemy['conditions'] = []): RollingEnemy => ({
  name: 'Kagouti 2',
  block,
  conditions,
});
// "Melee attack: +6 to hit, reach 5 ft. Hit: 9 (1d10 + 4) physical damage." (Bestiary, Kagouti)
const tusks = parseRollText(block.actions[0].text);
const attack: StatRoll = {
  kind: 'hit',
  title: 'Tusks',
  hit: tusks.hit!,
  damage: tusks.damage,
  save: tusks.save,
};

describe('enemy rolls from a stat block', () => {
  it("rolls an attack with the book's to-hit bonus", () => {
    const plan = d20Plan(attack, kagouti(), rules);
    expect(plan).toMatchObject({ title: 'Kagouti 2: Tusks (melee attack)', hit: true });
    expect(plan && 'parts' in plan && plan.parts).toEqual([{ label: 'To hit', value: 6 }]);
  });

  it("pre-selects disadvantage from the enemy's own conditions", () => {
    const plan = d20Plan(attack, kagouti(['prone']), rules);
    expect(plan && 'sources' in plan && plan.sources).toContainEqual(
      expect.objectContaining({ mode: 'disadvantage', source: 'Prone', situation: null }),
    );
  });

  it("refuses attacks and checks when it can't act; fails Strength and Agility saves", () => {
    expect(d20Plan(attack, kagouti(['paralyzed']), rules)).toEqual({
      refused: "Paralyzed: it can't act",
    });
    const save: StatRoll = { kind: 'save', attribute: 'agility', label: 'Agility', score: 12 };
    expect(d20Plan(save, kagouti(['paralyzed']), rules)).toMatchObject({
      title: 'Kagouti 2: Agility save',
    });
    expect(d20Plan(save, kagouti(['paralyzed']), rules)).toHaveProperty('autoFail');
    const will: StatRoll = { kind: 'save', attribute: 'willpower', label: 'Willpower', score: 4 };
    expect(d20Plan(will, kagouti(['paralyzed']), rules)).toHaveProperty('parts');
  });

  it('doubles the damage dice on a critical, never the modifier', () => {
    const always6 = () => 0.99;
    expect(rollEnemyDamage(tusks.damage, always6).headline).toBe('14 physical damage');
    const crit = rollEnemyDamage(tusks.damage, always6, true);
    expect(crit.headline).toBe('24 physical damage');
    expect(crit.rolls[0].dice).toHaveLength(2);
  });

  it("cuts a recent roll's text to the rules' sizes", () => {
    const r = dmRoll('x'.repeat(100), 'y'.repeat(400), 5);
    expect(r.title).toHaveLength(80);
    expect(r.text).toHaveLength(300);
    expect(r.at).toBe(5);
  });
});
