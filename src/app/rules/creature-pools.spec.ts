import creaturesJson from '../../../public/data/creatures.json';
import { bestiaryEntries } from '../campaigns/bestiary';
import { EnemyBlock, statBlockOf } from '../campaigns/stat-block';
import { CreaturesData } from '../models';
import {
  bandText,
  changePool,
  costProblem,
  maxMagickaOf,
  PoolBlock,
  poolsLine,
  poolsOf,
  withCollapsed,
} from './creature-pools';
import { costsOf, StatCost } from './stat-block-costs';

const data = creaturesJson as unknown as CreaturesData;
const block = (key: string): EnemyBlock => statBlockOf(data, key)!;
const scamp = block('creature:scamp'); // 20 magicka, 12 fatigue, End +0
const kagouti = block('creature:kagouti'); // no magicka, 15 fatigue, End +2
const guard = block('npc:guard:0'); // Block costs 1
const cost = (o: Partial<StatCost> = {}): StatCost => ({
  label: 'Fireball',
  pool: 'magicka',
  amount: 7,
  block: false,
  free: null,
  ...o,
});
/** A block with 20 fatigue, so each band's edges are whole numbers. */
const twenty: PoolBlock = { magicka: null, fatigue: 20, attributes: [] };

describe('magicka and fatigue of a stat block', () => {
  it('starts full when nothing is stored', () => {
    expect(poolsOf(scamp, {})).toMatchObject({
      magicka: { current: 20, max: 20 },
      unlimited: null,
      fatigue: { current: 12, max: 12 },
      band: 'Fresh',
      modifier: 1,
      collapsed: false,
    });
    expect(poolsLine(poolsOf(scamp, { magickaSpent: 7 }))).toBe(
      'Magicka 13 / 20 · Fatigue 12 / 12 · Fresh',
    );
  });

  it('no magicka: fatigue only; "unlimited" is shown, never tracked', () => {
    expect(poolsOf(kagouti, {})).toMatchObject({ magicka: null, unlimited: null });
    expect(poolsLine(poolsOf(kagouti, {}))).toBe('Fatigue 15 / 15 · Fresh');
    const unlimited = bestiaryEntries(data)
      .map((e) => block(e.key))
      .filter((b) => poolsOf(b, {}).unlimited);
    expect(unlimited.map((b) => b.name).sort()).toEqual(['Dagoth Ur', 'Vivec']);
    for (const b of unlimited) {
      expect(maxMagickaOf(b)).toBeNull();
      const spend = { kind: 'spend', pool: 'magicka', amount: 1 } as const;
      expect(changePool(b, {}, spend)).toEqual({ problem: 'It has no magicka to track' });
    }
  });

  it('every stat block has fatigue, and magicka that is a number, unlimited or none', () => {
    for (const { key } of bestiaryEntries(data)) {
      const b = block(key);
      expect(b.fatigue, key).toBeGreaterThan(0);
      const known = b.magicka === null || /unlimited/i.test(b.magicka) || maxMagickaOf(b) !== null;
      expect(known, `${key}: ${b.magicka}`).toBe(true);
    }
  });

  it("uses the characters' bands, with their modifier", () => {
    const at = (current: number) => {
      const p = poolsOf(twenty, { fatigueSpent: 20 - current });
      return [p.band, p.modifier, p.collapsed];
    };
    expect(at(20)).toEqual(['Fresh', 1, false]);
    expect(at(16)).toEqual(['Fresh', 1, false]);
    expect(at(15)).toEqual(['Steady', 0, false]);
    expect(at(10)).toEqual(['Steady', 0, false]);
    expect(at(9)).toEqual(['Winded', -1, false]);
    expect(at(5)).toEqual(['Winded', -1, false]);
    expect(at(4)).toEqual(['Weary', -2, false]);
    expect(at(1)).toEqual(['Weary', -2, false]);
    expect(at(0)).toEqual(['Collapsed', null, true]);
    expect(bandText({ modifier: 1 })).toBe('Fatigue +1 on d20 rolls');
    expect(bandText({ modifier: -2 })).toBe('Fatigue -2 on d20 rolls');
    expect(bandText({ modifier: null })).toContain("can't act until it has at least 1 fatigue");
  });

  it('a lower maximum later never shows below 0', () => {
    expect(poolsOf(twenty, { fatigueSpent: 99 }).fatigue).toEqual({ current: 0, max: 20 });
  });

  it('0 fatigue is Collapsed and prone, without touching the conditions', () => {
    expect(withCollapsed(['prone', 'silenced'], true)).toEqual(['prone', 'silenced', 'collapsed']);
    expect(withCollapsed(['silenced'], false)).toEqual(['silenced']);
  });
});

describe('spending, restoring, regaining', () => {
  it('spends down to 0, never more than is left', () => {
    expect(changePool(scamp, {}, { kind: 'spend', pool: 'fatigue', amount: 6 })).toMatchObject({
      spent: { fatigueSpent: 6 },
      text: '6 fatigue spent (12 → 6)',
    });
    const some = { fatigueSpent: 6 };
    expect(changePool(scamp, some, { kind: 'spend', pool: 'fatigue', amount: 7 })).toEqual({
      problem: 'Only 6 fatigue left: nothing was spent',
    });
    expect(changePool(scamp, some, { kind: 'spend', pool: 'fatigue', amount: 6 })).toMatchObject({
      spent: { fatigueSpent: 12 },
      pools: { collapsed: true },
      text: '6 fatigue spent (6 → 0): it collapses',
    });
  });

  it('restores up to the maximum; 1 fatigue ends Collapsed', () => {
    const down = { fatigueSpent: 12 };
    expect(changePool(scamp, down, { kind: 'restore', pool: 'fatigue', amount: 1 })).toMatchObject({
      spent: { fatigueSpent: 11 },
      pools: { collapsed: false, band: 'Weary' },
      text: '1 fatigue restored (0 → 1): no longer collapsed',
    });
    const hurt = { magickaSpent: 5 };
    expect(changePool(scamp, hurt, { kind: 'restore', pool: 'magicka', amount: 50 })).toMatchObject(
      { spent: { magickaSpent: 0 }, text: '5 magicka restored (15 → 20)' },
    );
    expect(changePool(scamp, {}, { kind: 'restore', pool: 'magicka', amount: 1 })).toEqual({
      problem: 'Already at full magicka',
    });
  });

  it('regains 1 + the Endurance modifier, at least 1', () => {
    expect(poolsOf(scamp, {}).regain).toBe(1);
    expect(poolsOf(kagouti, {}).regain).toBe(3);
    const weak = { ...twenty, attributes: [{ id: 'endurance' as const, mod: -4 }] };
    expect(poolsOf(weak, {}).regain).toBe(1);
    expect(changePool(kagouti, { fatigueSpent: 2 }, { kind: 'regain' })).toMatchObject({
      spent: { fatigueSpent: 0 },
      text: '2 fatigue regained (13 → 15)',
    });
    // Also when Collapsed.
    expect(changePool(kagouti, { fatigueSpent: 15 }, { kind: 'regain' })).toMatchObject({
      spent: { fatigueSpent: 12 },
    });
  });

  it('refuses anything but a whole number from 1', () => {
    for (const amount of [0, -3, 1.5, NaN, 10001]) {
      const result = changePool(scamp, {}, { kind: 'spend', pool: 'fatigue', amount });
      expect(result, String(amount)).toHaveProperty('problem');
    }
  });
});

describe('cost buttons', () => {
  it('pays, or says why not', () => {
    expect(changePool(scamp, {}, { kind: 'pay', cost: cost() })).toMatchObject({
      spent: { magickaSpent: 7 },
      text: 'Fireball: 7 magicka paid (20 → 13)',
    });
    const low = { magickaSpent: 14 };
    expect(changePool(scamp, low, { kind: 'pay', cost: cost() })).toEqual({
      problem: 'Not enough magicka for Fireball (needs 7, 6 left). Nothing was paid.',
    });
    expect(changePool(kagouti, {}, { kind: 'pay', cost: cost() })).toHaveProperty('problem');
  });

  it('refuses Block while Weary, and everything when it can’t act', () => {
    const block = costsOf(
      guard.reactions.find((r) => r.name === 'Block')!,
      guard.traits,
    )[0];
    expect(block).toMatchObject({ amount: 1, pool: 'fatigue', block: true, free: null });
    const weary = poolsOf(guard, { fatigueSpent: guard.fatigue - 2 });
    expect(weary.band).toBe('Weary');
    expect(costProblem(block, weary, null)).toContain('Weary: power attacks, sprints, leaps');
    expect(costProblem(cost(), weary, null)).toBeNull();
    expect(costProblem(cost(), weary, "Stunned: it can't act")).toBe("Stunned: it can't act");
    expect(costProblem(block, poolsOf(guard, {}), null)).toBeNull();
  });
});
