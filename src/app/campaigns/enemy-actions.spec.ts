import rulesJson from '../../../public/data/rules.json';
import { ConditionRule, EnemyDetails, EnemyInitiativeEntry } from '../models';
import { PoolBlock, PoolChange } from '../rules/creature-pools';
import { enemyDefenses } from '../rules/enemy-health';
import {
  addConditionUpdate,
  damageUpdate,
  EnemyNow,
  EnemyUpdate,
  enemyHealthOf,
  healUpdate,
  enemyCantAct,
  poolUpdate,
  publicOf,
  removeConditionUpdate,
  revealUpdate,
} from './enemy-actions';

const details = (over: Partial<EnemyDetails> = {}): EnemyDetails => ({
  name: 'Ancestral Ghost 1',
  baseName: 'Ancestral Ghost',
  sourceKey: 'creature:ancestral-ghost',
  initiativeMod: 2,
  advantage: false,
  health: 18,
  maxHealth: 18,
  state: 'alive',
  conditions: [],
  updatedAt: null,
  ...over,
});
const entry = (over: Partial<EnemyInitiativeEntry> = {}): EnemyInitiativeEntry => ({
  kind: 'enemy',
  name: null,
  enemyNo: 1,
  value: 12,
  order: 1024,
  bar: 100,
  state: 'alive',
  conditions: [],
  color: null,
  updatedAt: null,
  ...over,
});
const now = (d: Partial<EnemyDetails> = {}, e: Partial<EnemyInitiativeEntry> = {}): EnemyNow => ({
  details: details(d),
  entry: entry(e),
});
const ctx = { bestiaryHealth: 18, color: 'undead' };
const ghost = enemyDefenses({
  immunities: 'frost, poison, disease; paralysis, charm and fear',
  resistances: 'physical damage from normal weapons',
  weaknesses: null,
});
const hit = (
  amount: number,
  type: 'physical' | 'fire' | 'frost' | null = null,
  zero = null as never,
) => ({
  amount,
  type,
  normalWeapon: true,
  defenses: ghost,
  zero,
});
const asUpdate = (u: unknown) => u as Extract<EnemyUpdate, { kind: 'update' }>;

describe('enemy Health', () => {
  it('fills in documents from before part 5 with the Bestiary Health', () => {
    expect(enemyHealthOf({}, 18)).toEqual({
      health: 18,
      maxHealth: 18,
      state: 'alive',
      conditions: [],
    });
    expect(enemyHealthOf({}, null)).toBeNull();
    expect(enemyHealthOf({ health: 5, maxHealth: 18 }, 99)?.health).toBe(5);
  });

  it('damage goes through its defenses and says why', () => {
    const u = asUpdate(damageUpdate(now(), ctx, hit(9, 'physical')));
    expect(u.details.health).toBe(14);
    expect(u.entry.bar).toBe(78);
    expect(u.summary).toContain('9 damage → 4 taken, 18 → 14');
    expect(u.summary).toContain(
      'Physical ×½ (resistant): resistance: Ancestral Ghost 1 (Bestiary, normal weapons)',
    );
    const frost = asUpdate(damageUpdate(now(), ctx, hit(9, 'frost')));
    expect(frost.details.health).toBe(18);
  });

  it('a silver or better weapon (or a spell) bypasses "normal weapons"', () => {
    const u = asUpdate(damageUpdate(now(), ctx, { ...hit(9, 'physical'), normalWeapon: false }));
    expect(u.details.health).toBe(9);
  });

  it("reaching 0 needs the DM's answer; without one nothing is written (changed meanwhile)", () => {
    expect(damageUpdate(now({ health: 3 }), ctx, hit(5))).toMatchObject({
      kind: 'problem',
      changed: true,
    });
    const dead = asUpdate(damageUpdate(now({ health: 3 }), ctx, { ...hit(5), zero: 'dead' }));
    expect(dead.details).toMatchObject({ health: 0, state: 'dead' });
    expect(dead.entry).toMatchObject({ bar: 0, state: 'dead' });
    const ko = asUpdate(damageUpdate(now({ health: 3 }), ctx, { ...hit(5), zero: 'unconscious' }));
    expect(ko.details.state).toBe('unconscious');
    expect(damageUpdate(now({ health: 3 }), ctx, { ...hit(5), zero: 'remove' }).kind).toBe(
      'remove',
    );
    // The answer was given but fresh Health is higher: the damage applies, no mark.
    const still = asUpdate(damageUpdate(now({ health: 10 }), ctx, { ...hit(5), zero: 'dead' }));
    expect(still.details).toMatchObject({ health: 5, state: 'alive' });
  });

  it('refuses damage at 0 and bad amounts', () => {
    expect(damageUpdate(now({ health: 0, state: 'dead' }), ctx, hit(5)).kind).toBe('problem');
    expect(damageUpdate(now(), ctx, hit(0)).kind).toBe('problem');
    expect(damageUpdate(now(), ctx, hit(2.5)).kind).toBe('problem');
  });

  it('healing never goes above the maximum and clears the mark', () => {
    const u = asUpdate(
      healUpdate(now({ health: 0, state: 'dead' }, { bar: 0, state: 'dead' }), ctx, 50),
    );
    expect(u.details).toMatchObject({ health: 18, state: 'alive' });
    expect(u.entry).toMatchObject({ bar: 100, state: 'alive' });
    expect(u.summary).toContain('no longer dead');
    expect(healUpdate(now(), ctx, 3).kind).toBe('problem');
  });
});

describe('what players see of an enemy', () => {
  const h = {
    health: 7,
    maxHealth: 45,
    state: 'alive' as const,
    conditions: [{ id: 'prone' as const, source: null, duration: null }],
  };

  it('hidden: the bar and the state only, no colour or conditions', () => {
    expect(publicOf(h, false, 'daedra')).toEqual({
      bar: 16,
      state: 'alive',
      conditions: [],
      color: null,
    });
  });

  it('revealed: the conditions and the colour too', () => {
    expect(publicOf(h, true, 'daedra')).toEqual({
      bar: 16,
      state: 'alive',
      conditions: h.conditions,
      color: 'daedra',
    });
  });

  it('conditions are mirrored only while revealed; revealing copies them, hiding clears them', () => {
    const added = asUpdate(
      addConditionUpdate(
        now(),
        ctx,
        { id: 'prone', source: ' Shield bash ', duration: '' },
        'Prone',
      ),
    );
    expect(added.details.conditions).toEqual([
      { id: 'prone', source: 'Shield bash', duration: null },
    ]);
    expect(added.entry.conditions).toEqual([]);
    const withProne = { conditions: added.details.conditions };
    const shown = asUpdate(revealUpdate(now(withProne), ctx, true));
    expect(shown.entry).toMatchObject({
      name: 'Ancestral Ghost 1',
      conditions: withProne.conditions,
      color: 'undead',
    });
    const hidden = asUpdate(
      revealUpdate(now(withProne, { name: 'Ancestral Ghost 1' }), ctx, false),
    );
    expect(hidden.entry).toMatchObject({ name: null, conditions: [], color: null });
  });

  it('removes a condition, and says when it is already gone', () => {
    const c = { conditions: [{ id: 'prone' as const, source: null, duration: null }] };
    expect(
      asUpdate(removeConditionUpdate(now(c), ctx, 0, 'prone', 'Prone')).details.conditions,
    ).toEqual([]);
    expect(removeConditionUpdate(now(), ctx, 0, 'prone', 'Prone').kind).toBe('problem');
  });
});

describe('enemy magicka and fatigue', () => {
  const rules = (rulesJson as unknown as { conditions: ConditionRule[] }).conditions;
  const block: PoolBlock = {
    magicka: '20',
    fatigue: 12,
    attributes: [{ id: 'endurance', mod: 1 }],
  };
  const change = (n: EnemyNow, c: PoolChange) => poolUpdate(n, ctx, block, c, rules);
  const fireball: PoolChange = {
    kind: 'pay',
    cost: { label: 'Fireball', pool: 'magicka', amount: 7, block: false, free: null },
  };

  it('stores what was spent for the DM; players only get the mark', () => {
    const u = asUpdate(change(now(), fireball));
    expect(u.details).toMatchObject({ magickaSpent: 7, health: 18 });
    expect(u.details).not.toHaveProperty('fatigueSpent');
    expect(Object.keys(u.entry).sort()).toEqual([
      'bar',
      'collapsed',
      'color',
      'conditions',
      'state',
    ]);
    expect(u.entry.collapsed).toBe(false);
    expect(u.summary).toBe('Fireball: 7 magicka paid (20 → 13)');
  });

  it('a hidden enemy that collapses gives away nothing else', () => {
    const conditions = [{ id: 'silenced' as const, source: null, duration: null }];
    const spend: PoolChange = { kind: 'spend', pool: 'fatigue', amount: 12 };
    const u = asUpdate(change(now({ conditions }), spend));
    expect(u.entry).toEqual({
      bar: 100,
      state: 'alive',
      conditions: [],
      color: null,
      collapsed: true,
    });
    const up = asUpdate(change(now({ fatigueSpent: 12 }), { kind: 'regain' }));
    expect(up.details.fatigueSpent).toBe(10);
    expect(up.entry.collapsed).toBe(false);
  });

  it('works from the values in the transaction, so presses add up and never overspend', () => {
    expect(asUpdate(change(now({ magickaSpent: 7 }), fireball)).details.magickaSpent).toBe(14);
    expect(change(now({ magickaSpent: 14 }), fireball)).toMatchObject({
      kind: 'problem',
      problem: 'Not enough magicka for Fireball (needs 7, 6 left). Nothing was paid.',
    });
  });

  it('an older enemy gets its Health filled in by the same write', () => {
    const old = now({
      health: undefined,
      maxHealth: undefined,
      state: undefined,
      conditions: undefined,
    });
    expect(asUpdate(change(old, fireball)).details).toMatchObject({
      health: 18,
      maxHealth: 18,
      state: 'alive',
      conditions: [],
      magickaSpent: 7,
    });
  });

  it('pays nothing while it can’t act, but the DM can still type', () => {
    const stunned = [{ id: 'stunned' as const, source: null, duration: null }];
    const cases: [Partial<EnemyDetails>, string][] = [
      [{ conditions: stunned }, "Stunned: it can't act"],
      [{ fatigueSpent: 12 }, "Collapsed: it can't act"],
      [{ health: 0, state: 'dead' }, "Dead: it can't act"],
      [{ health: 0, state: 'unconscious' }, "Unconscious: it can't act"],
    ];
    for (const [d, problem] of cases) {
      expect(change(now(d), fireball)).toEqual({
        kind: 'problem',
        problem: `${problem}. Nothing was paid.`,
      });
      const typed: PoolChange = { kind: 'spend', pool: 'magicka', amount: 3 };
      expect(change(now(d), typed)).toMatchObject({ kind: 'update' });
    }
    expect(enemyCantAct(enemyHealthOf(details(), 18)!, { collapsed: false }, rules)).toBeNull();
  });

  it('damage, healing, conditions and reveal leave the spent values and the mark alone', () => {
    const n = now({ magickaSpent: 7, fatigueSpent: 12, health: 9 }, { collapsed: true });
    for (const u of [
      damageUpdate(n, ctx, hit(2)),
      healUpdate(n, ctx, 2),
      revealUpdate(n, ctx, true),
    ].map(asUpdate)) {
      expect(u.details).not.toHaveProperty('magickaSpent');
      expect(u.details).not.toHaveProperty('fatigueSpent');
      expect(u.entry).not.toHaveProperty('collapsed');
    }
  });
});
