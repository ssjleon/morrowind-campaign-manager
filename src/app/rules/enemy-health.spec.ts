import creaturesJson from '../../../public/data/creatures.json';
import { CreaturesData } from '../models';
import {
  asksNormalWeapon,
  conditionProblem,
  damageEnemy,
  defensesAgainst,
  enemyDefenses,
  healEnemy,
  healthBar,
  healthWords,
} from './enemy-health';

const data = creaturesJson as unknown as CreaturesData;
const blocks = [...data.creatures, ...data.npcTemplates.flatMap((t) => t.ranks), ...data.namedNpcs];
const creature = (id: string) => data.creatures.find((c) => c.id === id)!;

describe('enemy defenses from the stat block', () => {
  it('reads every Immunities, Resistances and Weaknesses line in the Bestiary', () => {
    for (const b of blocks) expect(() => enemyDefenses(b)).not.toThrow();
  });

  it('splits damage types, conditions and the normal-weapons rule', () => {
    const ghost = enemyDefenses(creature('ancestral-ghost'));
    expect(ghost.damage).toEqual([
      { defense: 'immunity', to: 'frost', normalWeaponsOnly: false },
      { defense: 'immunity', to: 'poison', normalWeaponsOnly: false },
      { defense: 'resistance', to: 'physical', normalWeaponsOnly: true },
    ]);
    const ash = enemyDefenses({
      immunities: 'frost, poison, disease; paralysis, charm and fear',
      resistances: null,
      weaknesses: 'fire',
    });
    expect(ash.conditionImmunities).toEqual(['paralyzed', 'charmed', 'frightened']);
    expect(ash.damage.at(-1)).toEqual({
      defense: 'weakness',
      to: 'fire',
      normalWeaponsOnly: false,
    });
  });

  it("leaves Dagoth Ur's extra element to the DM", () => {
    const d = enemyDefenses(data.namedNpcs.find((n) => n.id === 'dagoth-ur')!);
    expect(d.notes.join()).toMatch(/Heart-Bound/);
  });

  it('refuses words it does not know', () => {
    expect(() =>
      enemyDefenses({ immunities: 'boredom', resistances: null, weaknesses: null }),
    ).toThrow();
  });
});

describe('damage to an enemy (the Basic Rules multipliers, halves round down)', () => {
  const defenses = (
    immunities: string | null,
    resistances: string | null,
    weaknesses: string | null,
  ) => enemyDefenses({ immunities, resistances, weaknesses });

  it('immune takes nothing', () => {
    const d = defensesAgainst(defenses('fire', null, null), 'Flame Atronach', true);
    const r = damageEnemy(40, 13, 'fire', d);
    expect(r).toMatchObject({ before: 40, after: 40, taken: 0 });
    expect(r.parts[0]).toBe('Fire ×0 (immune): immunity: Flame Atronach (Bestiary)');
  });

  it('resistant takes half, rounded down', () => {
    const d = defensesAgainst(defenses(null, 'shock', null), 'Storm Atronach', true);
    expect(damageEnemy(40, 13, 'shock', d)).toMatchObject({ after: 34, taken: 6 });
  });

  it('weak takes double; two weaknesses (critical weakness) triple', () => {
    const one = defensesAgainst(defenses(null, null, 'fire'), 'Ash Slave', true);
    expect(damageEnemy(40, 7, 'fire', one).taken).toBe(14);
    const two = [...one, { defense: 'weakness' as const, to: 'fire', source: 'Weakness to Fire' }];
    expect(damageEnemy(40, 7, 'fire', two).taken).toBe(21);
  });

  it('a weakness and a resistance cancel out', () => {
    const d = [
      ...defensesAgainst(defenses(null, null, 'frost'), 'X', true),
      { defense: 'resistance' as const, to: 'frost', source: 'Frost Shield' },
    ];
    expect(damageEnemy(40, 9, 'frost', d).taken).toBe(9);
  });

  it('normal weapons: resisted, unless the weapon or a spell bypasses it', () => {
    const ghost = enemyDefenses(creature('ancestral-ghost'));
    expect(asksNormalWeapon(ghost, 'physical')).toBe(true);
    expect(asksNormalWeapon(ghost, 'fire')).toBe(false);
    expect(damageEnemy(18, 9, 'physical', defensesAgainst(ghost, 'Ghost', true)).taken).toBe(4);
    expect(damageEnemy(18, 9, 'physical', defensesAgainst(ghost, 'Ghost', false)).taken).toBe(9);
  });

  it('never goes below 0 or above the maximum', () => {
    expect(damageEnemy(5, 30, null, []).after).toBe(0);
    expect(healEnemy(40, 45, 20)).toEqual({ before: 40, after: 45, healed: 5 });
  });
});

describe('the Health bar players see', () => {
  it('is a whole percentage, 0 only at 0 Health', () => {
    expect(healthBar(45, 45)).toBe(100);
    expect(healthBar(1, 200)).toBe(1);
    expect(healthBar(0, 200)).toBe(0);
    expect(healthBar(22, 45)).toBe(49);
    expect(healthBar(30, 45)).toBe(67);
  });

  it('has a rough wording without numbers', () => {
    expect(healthWords(100, 'alive')).toBe('Unhurt');
    expect(healthWords(80, 'alive')).toBe('Lightly hurt');
    expect(healthWords(50, 'alive')).toBe('Hurt');
    expect(healthWords(30, 'alive')).toBe('Badly hurt');
    expect(healthWords(3, 'alive')).toBe('Near death');
    expect(healthWords(0, 'dead')).toBe('Dead');
    expect(healthWords(0, 'unconscious')).toBe('Unconscious');
  });
});

describe('conditions on enemies', () => {
  it('refuses what the stat block is immune to, and Collapsed', () => {
    const d = enemyDefenses({
      immunities: 'poison, disease; paralysis',
      resistances: null,
      weaknesses: null,
    });
    expect(conditionProblem('paralyzed', d, 'Bonewalker', 'Paralyzed')).toBe(
      "Bonewalker is immune to paralysis (Bestiary): it can't be paralyzed.",
    );
    expect(conditionProblem('prone', d, 'Bonewalker', 'Prone')).toBeNull();
    expect(conditionProblem('collapsed', d, 'Bonewalker', 'Collapsed')).toMatch(/fatigue/);
  });
});
