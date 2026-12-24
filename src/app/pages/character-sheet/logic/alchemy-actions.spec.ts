import { WeaponPoison } from '../../../models';
import { brewPotion, potionTable, sharedEffects } from '../../../rules/alchemy';
import { coating } from '../../../rules/poisons';
import { strikeOf } from '../../../rules/strikes';
import {
  brewPickProblem,
  brewResult,
  coatWeaponResult,
  eatIngredient,
  hitSpend,
  renameBrew,
  wipePoison,
} from './alchemy-actions';
import { InventoryCommit, InventoryResult } from './armory-actions';
import { fullCatalog, item, itemsData } from './testing';

const table = potionTable(itemsData);
const get = (id: string) => fullCatalog.get(id)!;

function commitOf(result: InventoryResult): InventoryCommit {
  if ('problem' in result) throw new Error(`Unexpected problem: ${result.problem}`);
  return result.commit;
}
function problemOf(result: InventoryResult): string {
  if (!('problem' in result)) throw new Error('Expected a problem');
  return result.problem;
}

describe('eating an ingredient', () => {
  it('uses one up, learns its first effect and logs it at Bargain strength', () => {
    const doc = item('bittergreen-petals', { quantity: 3 });
    const { result, effect } = eatIngredient(get('bittergreen-petals'), [doc], {}, table, 'Manami');
    const commit = commitOf(result);
    expect(commit.update).toEqual([{ id: doc.id, change: { quantity: 2 } }]);
    expect(commit.learned).toEqual({ 'bittergreen-petals': [0] });
    expect(commit.log.text).toBe('Manami ate Bittergreen Petals: Restore Intelligence (Bargain)');
    expect(effect?.strength).toBe('1');
  });
});

describe('brewing', () => {
  const alit = { entry: get('alit-hide'), docs: [item('alit-hide', { quantity: 2 })] };
  const pod = { entry: get('ampoule-pod'), docs: [item('ampoule-pod')] };
  const yam = { entry: get('ash-yam'), docs: [item('ash-yam')] };

  it('needs 2-4 different ingredients', () => {
    expect(brewPickProblem([alit])).toMatch(/at least 2/);
    expect(brewPickProblem([alit, alit])).toBe('Pick different ingredients');
    expect(brewPickProblem([alit, pod])).toBeNull();
  });

  it('makes the potion, uses one of each ingredient and teaches the effects in it', () => {
    const shared = sharedEffects([
      { id: 'alit-hide', effects: alit.entry.ingredientEffects! },
      { id: 'ampoule-pod', effects: pod.entry.ingredientEffects! },
    ]);
    const potion = brewPotion({ shared, quality: 'Standard', apparatus: {}, table });
    const commit = commitOf(
      brewResult({
        rolled: true,
        picked: [alit, pod],
        potion,
        failure: null,
        learned: {},
        characterName: 'Manami',
      }),
    );
    expect(commit.update).toEqual([{ id: alit.docs[0].id, change: { quantity: 1 } }]);
    expect(commit.remove).toEqual([pod.docs[0].id]);
    expect(commit.create?.[0]).toMatchObject({
      catalogId: 'brewed-potion',
      customName: 'Standard Detect Animal',
      brew: potion,
    });
    expect(commit.learned).toEqual({ 'alit-hide': [3], 'ampoule-pod': [2] });
    expect(commit.log.kind).toBe('roll');
    expect(commit.log.text).toBe(
      "Manami brewed 'Standard Detect Animal' (Detect Animal) - Standard",
    );
  });

  it('loses one of each ingredient when no effect is shared, without a potion or learning', () => {
    const commit = commitOf(
      brewResult({
        rolled: false,
        picked: [alit, yam],
        potion: null,
        failure: 'No effect is shared',
        learned: {},
        characterName: 'Manami',
      }),
    );
    expect(commit.update).toEqual([{ id: alit.docs[0].id, change: { quantity: 1 } }]);
    expect(commit.remove).toEqual([yam.docs[0].id]);
    expect(commit.create).toBeUndefined();
    expect(commit.learned).toBeUndefined();
    expect(commit.log.kind).toBe('item');
    expect(commit.log.text).toBe('Manami brewed Alit Hide, Ash Yam - failed, ingredients lost');
  });

  it('renames a brewed potion only', () => {
    const brewed = item('brewed-potion', {
      customName: 'Standard Detect Animal',
      brew: { quality: 'Standard', poison: false, effects: [] },
    });
    const commit = commitOf(
      renameBrew(brewed, 'Standard Detect Animal', " Hunter's Eye ", 'Manami'),
    );
    expect(commit.update).toEqual([{ id: brewed.id, change: { customName: "Hunter's Eye" } }]);
    expect(problemOf(renameBrew(item('alit-hide'), 'Alit Hide', 'x', 'Manami'))).toMatch(/Only/);
    expect(problemOf(renameBrew(brewed, 'a', ' ', 'Manami'))).toBe('Give the item a name');
  });
});

describe('poisons on weapons', () => {
  const paralyze = get('standard-paralyze');
  const coat = coating({ name: paralyze.name, ...paralyze.potion! }, false, 2);

  it('coats a weapon with one poison, logged with its DC and action', () => {
    const doc = item('standard-paralyze');
    const commit = commitOf(
      coatWeaponResult({
        potion: paralyze,
        potionDocs: [doc],
        weaponId: 'dagger-1',
        weaponName: 'Steel Dagger',
        coat,
        poisons: {},
        poisoner: false,
        characterName: 'Manami',
      }),
    );
    expect(commit.remove).toEqual([doc.id]);
    expect(commit.poisons).toEqual({ 'dagger-1': coat });
    expect(commit.log.text).toBe(
      'Manami coated Steel Dagger with Standard Paralyze (DC 12, an action)',
    );
  });

  it('refuses a potion that is not a poison', () => {
    const heal = get('standard-restore-health');
    expect(
      problemOf(
        coatWeaponResult({
          potion: heal,
          potionDocs: [item('standard-restore-health')],
          weaponId: 'dagger-1',
          weaponName: 'Steel Dagger',
          coat,
          poisons: {},
          poisoner: false,
          characterName: 'Manami',
        }),
      ),
    ).toMatch(/Only a poison/);
  });

  it('wipes a poison off', () => {
    const commit = commitOf(wipePoison('dagger-1', 'Steel Dagger', { 'dagger-1': coat }, 'Manami'));
    expect(commit.poisons).toEqual({});
    expect(commit.log.text).toBe('Manami wiped Standard Paralyze off Steel Dagger');
  });

  it('spends the poison on a hit, logged', () => {
    const poisons: Record<string, WeaponPoison> = { 'dagger-1': coat };
    const spend = hitSpend({
      characterName: 'Manami',
      weaponName: 'Steel Dagger',
      weaponId: 'dagger-1',
      strike: null,
      poisons,
    });
    expect(spend.commit?.poisons).toEqual({});
    expect(spend.commit?.log.text).toBe("Manami's Steel Dagger hit with Standard Paralyze (DC 12)");
  });
});

describe('Strikes on a hit', () => {
  const club = get('firebite-club');

  it('spends one use and logs the strike', () => {
    const doc = item('firebite-club', { equipped: true });
    const spend = hitSpend({
      characterName: 'Manami',
      weaponName: club.name,
      weaponId: doc.id,
      strike: { entry: club, docs: [doc], strike: strikeOf(club)! },
      poisons: {},
    });
    expect(spend.strikeApplies).toBe(true);
    expect(spend.commit?.update).toEqual([{ id: doc.id, change: { charge: 9, usesSpent: 0 } }]);
    expect(spend.commit?.log.text).toBe('Firebite Club strike: 1d4 fire, 9 of 10 uses left');
  });

  it('hits normally with no charge left', () => {
    const doc = item('firebite-club', { equipped: true, charge: 0 });
    const spend = hitSpend({
      characterName: 'Manami',
      weaponName: club.name,
      weaponId: doc.id,
      strike: { entry: club, docs: [doc], strike: strikeOf(club)! },
      poisons: {},
    });
    expect(spend.strikeApplies).toBe(false);
    expect(spend.commit).toBeNull();
    expect(spend.strikeNote).toBe('Firebite Club: no charge left');
  });

  it('Overcharge Item: spends one extra use with the strike, logged with the choice', () => {
    const doc = item('firebite-club', { equipped: true });
    const spend = hitSpend({
      characterName: 'Manami',
      weaponName: club.name,
      weaponId: doc.id,
      strike: { entry: club, docs: [doc], strike: strikeOf(club)! },
      poisons: {},
      overcharge: 'dice',
    });
    expect(spend.overcharged).toBe('dice');
    expect(spend.commit?.update).toEqual([{ id: doc.id, change: { charge: 8, usesSpent: 0 } }]);
    expect(spend.commit?.log.text).toBe(
      'Firebite Club strike (overcharged: its dice rolled twice): 1d4 fire, 8 of 10 uses left',
    );
  });

  it('Overcharge Item: with one use left the strike goes off without it', () => {
    const doc = item('firebite-club', { equipped: true, charge: 1 });
    const spend = hitSpend({
      characterName: 'Manami',
      weaponName: club.name,
      weaponId: doc.id,
      strike: { entry: club, docs: [doc], strike: strikeOf(club)! },
      poisons: {},
      overcharge: 'dc',
    });
    expect(spend.strikeApplies).toBe(true);
    expect(spend.overcharged).toBeNull();
    expect(spend.overchargeNote).toBe('Not overcharged: Firebite Club has 1 use left');
    expect(spend.commit?.update).toEqual([{ id: doc.id, change: { charge: 0, usesSpent: 0 } }]);
  });

  it('uses up one enchanted arrow', () => {
    const arrows = get('arrow-of-wasting-flame');
    const doc = item('arrow-of-wasting-flame', { quantity: 12 });
    const spend = hitSpend({
      characterName: 'Manami',
      weaponName: 'Long Bow',
      weaponId: 'bow-1',
      strike: { entry: arrows, docs: [doc], strike: strikeOf(arrows)! },
      poisons: {},
    });
    expect(spend.commit?.update).toEqual([{ id: doc.id, change: { quantity: 11 } }]);
    expect(spend.commit?.log.text).toBe('Arrow of Wasting Flame strike: 1d4 fire, 11 left');
  });
});
