import { InventoryItem } from '../../../models';
import {
  add,
  buy,
  buyProblem,
  drop,
  fillGem,
  InventoryCommit,
  InventoryResult,
  longRestCharges,
  readScroll,
  recharge,
  sell,
  takeFrom,
  useCharge,
  useItem,
} from './armory-actions';
import { fullCatalog, item } from './testing';

const get = (id: string) => fullCatalog.get(id)!;
const entryOf = (i: InventoryItem) => fullCatalog.get(i.catalogId);

function commitOf(result: InventoryResult): InventoryCommit {
  if ('problem' in result) throw new Error(`Unexpected problem: ${result.problem}`);
  return result.commit;
}
function problemOf(result: InventoryResult): string {
  if (!('problem' in result)) throw new Error('Expected a problem');
  return result.problem;
}

describe('buy', () => {
  it('takes the price off the gold and creates a bought item, logged', () => {
    const commit = commitOf(buy(get('iron-longsword'), 1, 100, 'Manami'));
    const price = get('iron-longsword').price!;
    expect(commit.gold).toBe(100 - price);
    expect(commit.create).toEqual([
      {
        catalogId: 'iron-longsword',
        quantity: 1,
        equipped: false,
        acquiredBy: 'bought',
        pricePaid: price,
        usesSpent: 0,
        charge: null,
        soul: null,
        customName: null,
        customEnchantment: null,
        brew: null,
      },
    ]);
    expect(commit.log.text).toBe(`Manami bought Iron Longsword (${price} gold)`);
    expect(commit.log.kind).toBe('item');
  });

  it('charges price × quantity for a stack (3 Bargain Restore Health at 5)', () => {
    const commit = commitOf(buy(get('bargain-restore-health'), 3, 20, 'Manami'));
    expect(commit.gold).toBe(5);
    expect(commit.create![0]).toMatchObject({ quantity: 3, pricePaid: 15 });
    expect(commit.log.text).toBe('Manami bought Bargain Restore Health x3 (15 gold)');
  });

  it('refuses when gold is short, saying how much', () => {
    expect(buyProblem(get('bargain-restore-health'), 3, 14)).toBe(
      'Not enough gold: costs 15, you have 14',
    );
    expect(problemOf(buy(get('bargain-restore-health'), 3, 14, 'Manami'))).toMatch(/Not enough/);
  });

  it('allows spending every last coin', () => {
    expect(buyProblem(get('bargain-restore-health'), 3, 15)).toBeNull();
  });

  it('refuses items without a price', () => {
    expect(buyProblem(get('azuras-star'), 1, 10000)).toBe('Not for sale: it has no price');
  });

  it('refuses bad quantities, and more than one of an item that does not stack', () => {
    expect(buyProblem(get('bargain-restore-health'), 0, 100)).toMatch(/quantity from 1 to 999/);
    expect(buyProblem(get('bargain-restore-health'), 1.5, 100)).toMatch(/quantity/);
    expect(buyProblem(get('bargain-restore-health'), 1000, 1e9)).toMatch(/quantity/);
    expect(buyProblem(get('iron-longsword'), 2, 1e6)).toBe(
      'Iron Longsword is bought one at a time',
    );
  });
});

describe('add', () => {
  it('creates a free item and logs it', () => {
    const commit = commitOf(add(get('bargain-restore-health'), 3, 'Manami'));
    expect(commit.gold).toBeUndefined();
    expect(commit.create![0]).toMatchObject({ acquiredBy: 'added', pricePaid: null, quantity: 3 });
    expect(commit.log.text).toBe('Manami added Bargain Restore Health x3 (free)');
  });

  it('adds items that have no price', () => {
    expect(commitOf(add(get('azuras-star'), 1, 'Manami')).log.text).toBe(
      "Manami added Azura's Star (free)",
    );
  });
});

describe('takeFrom / drop / useItem', () => {
  it('takes from the largest stack first and deletes the stacks that run out', () => {
    const small = item('bargain-restore-health', { quantity: 1 });
    const big = item('bargain-restore-health', { quantity: 3 });
    expect(takeFrom([small, big], 2)).toEqual({
      update: [{ id: big.id, change: { quantity: 1 } }],
      remove: [],
    });
    expect(takeFrom([small, big], 4)).toEqual({ update: [], remove: [big.id, small.id] });
  });

  it('drops part of a row', () => {
    const doc = item('bargain-restore-health', { quantity: 3 });
    const commit = commitOf(drop('Bargain Restore Health', [doc], 2));
    expect(commit.update).toEqual([{ id: doc.id, change: { quantity: 1 } }]);
    expect(commit.log.text).toBe('Dropped 2× Bargain Restore Health');
    expect(problemOf(drop('Bargain Restore Health', [doc], 4))).toBe('Drop between 1 and 3');
  });

  it('drinks three at once across two documents: one journal line', () => {
    const small = item('bargain-restore-health', { quantity: 1 });
    const big = item('bargain-restore-health', { quantity: 2 });
    const potion = get('bargain-restore-health');
    const commit = commitOf(useItem(potion, [small, big], 'Manami', 3));
    expect(commit.remove).toEqual([big.id, small.id]);
    expect(commit.log.text).toBe('Manami drank 3× Bargain Restore Health');
    expect(problemOf(useItem(potion, [small, big], 'Manami', 4))).toContain('between 1 and 3');
    expect(problemOf(useItem(potion, [small, big], 'Manami', 0))).toContain('between 1 and 3');
    expect(problemOf(useItem(potion, [small, big], 'Manami', 1.5))).toContain('between 1 and 3');
  });

  it('sells some of a stack: half price, the gold and the log line in one commit', () => {
    const doc = item('bargain-restore-health', { quantity: 4 });
    const input = {
      entry: get('bargain-restore-health'),
      docs: [doc],
      price: 5,
      count: 3,
      gold: 10,
      characterName: 'Manami',
      bonus: null,
    };
    const commit = commitOf(sell(input));
    expect(commit.gold).toBe(17);
    expect(commit.update).toEqual([{ id: doc.id, change: { quantity: 1 } }]);
    expect(commit.log.text).toBe('Manami sold 3× Bargain Restore Health (7 gold)');
    const bonus = { percent: 10, label: "Trader's Eye" };
    expect(commitOf(sell({ ...input, bonus })).log.text).toContain("8 gold, Trader's Eye +10%");
    expect(problemOf(sell({ ...input, count: 5 }))).toBe('Sell between 1 and 4');
    expect(problemOf(sell({ ...input, price: null }))).toContain('has no price');
    expect(problemOf(sell({ ...input, price: 1, count: 1 }))).toContain('less than 1 gold');
    const worn = item('bargain-restore-health', { equipped: true });
    expect(problemOf(sell({ ...input, docs: [worn], count: 1 }))).toBe('Unequip it first');
  });

  it('drinks a potion: one goes, logged with its effect', () => {
    const doc = item('bargain-restore-health', { quantity: 1 });
    const commit = commitOf(useItem(get('bargain-restore-health'), [doc], 'Manami'));
    expect(commit.remove).toEqual([doc.id]);
    expect(commit.log).toMatchObject({
      text: 'Manami drank Bargain Restore Health',
      detail: 'Regain Health.',
    });
  });

  it("doesn't use weapons", () => {
    expect(problemOf(useItem(get('iron-longsword'), [item('iron-longsword')], 'M'))).toMatch(
      /can't be used/,
    );
  });
});

describe('enchantment uses', () => {
  it('spends one use: the cost per use comes off the charge', () => {
    const club = item('firebite-club', { equipped: true, charge: 8 });
    const commit = commitOf(useCharge(get('firebite-club'), club, 'Manami'));
    expect(commit.update).toEqual([{ id: club.id, change: { charge: 7, usesSpent: 0 } }]);
    expect(commit.log.text).toBe("Manami struck with Firebite Club's enchantment (7/10 uses left)");
  });

  it('converts an older uses-spent count on the first use', () => {
    const chest = item('chest-of-fire', { equipped: true, usesSpent: 2 }); // 10 charge, 2 per use
    const commit = commitOf(useCharge(get('chest-of-fire'), chest, 'Manami'));
    expect(commit.update).toEqual([{ id: chest.id, change: { charge: 4, usesSpent: 0 } }]);
  });

  it('refuses when the charge is short of one use', () => {
    const chest = item('chest-of-fire', { equipped: true, charge: 1 });
    expect(problemOf(useCharge(get('chest-of-fire'), chest, 'Manami'))).toBe(
      'Chest of Fire has no uses left (charge 1, needs 2): recharge it or rest',
    );
  });

  it('Overcharge Item: a Used enchantment spends two uses, logged with the choice', () => {
    const ring = item('ring-of-fireball', { equipped: true }); // 45 charge, 9 per use
    const dice = commitOf(useCharge(get('ring-of-fireball'), ring, 'Manami', 'dice'));
    expect(dice.update).toEqual([{ id: ring.id, change: { charge: 27, usesSpent: 0 } }]);
    expect(dice.log.text).toBe(
      "Manami overcharged Ring of Fireball's enchantment, its dice rolled twice (3/5 uses left)",
    );
    const dc = commitOf(useCharge(get('ring-of-fireball'), ring, 'Manami', 'dc'));
    expect(dc.log.text).toBe(
      "Manami overcharged Ring of Fireball's enchantment, DC 14 (12 + 2) (3/5 uses left)",
    );
  });

  it('Overcharge Item: refuses with one use left, and sends Strikes to the damage roll', () => {
    const ring = item('ring-of-fireball', { equipped: true, charge: 9 });
    expect(problemOf(useCharge(get('ring-of-fireball'), ring, 'Manami', 'dice'))).toBe(
      'Overcharging needs 2 uses; Ring of Fireball has 1 left',
    );
    const club = item('firebite-club', { equipped: true });
    expect(problemOf(useCharge(get('firebite-club'), club, 'Manami', 'dc'))).toMatch(
      /when you roll its damage/,
    );
  });

  it('a long rest gives each item 1 use of charge back, or 2 when proficient in Enchant', () => {
    const club = item('firebite-club', { charge: 7 });
    const chest = item('chest-of-fire', { charge: 9 });
    const full = item('firebite-dagger');
    const plain = item('iron-longsword');
    const items = [club, chest, full, plain];
    expect(commitOf(longRestCharges(items, entryOf, false)!).update).toEqual([
      { id: club.id, change: { charge: 8, usesSpent: 0 } },
      { id: chest.id, change: { charge: null, usesSpent: 0 } },
    ]);
    expect(commitOf(longRestCharges(items, entryOf, true)!).update![0]).toEqual({
      id: club.id,
      change: { charge: 9, usesSpent: 0 },
    });
    expect(longRestCharges([full, plain], entryOf, true)).toBeNull();
  });
});

describe('soul gems', () => {
  it('fills a single gem in place', () => {
    const gem = item('petty-soul-gem');
    const commit = commitOf(fillGem(get('petty-soul-gem'), gem, 20, 'Manami'));
    expect(commit.update).toEqual([{ id: gem.id, change: { soul: 20 } }]);
    expect(commit.log.text).toBe('Manami trapped a soul of 20 in Petty Soul Gem');
  });

  it('splits one gem off a stack, with its share of the price paid', () => {
    const stack = item('petty-soul-gem', { quantity: 3, acquiredBy: 'bought', pricePaid: 30 });
    const commit = commitOf(fillGem(get('petty-soul-gem'), stack, 20, 'Manami'));
    expect(commit.update).toEqual([{ id: stack.id, change: { quantity: 2 } }]);
    expect(commit.create).toEqual([
      expect.objectContaining({ quantity: 1, soul: 20, acquiredBy: 'bought', pricePaid: 10 }),
    ]);
  });

  it('refuses a soul too big for the gem, or a gem that is already full', () => {
    expect(problemOf(fillGem(get('petty-soul-gem'), item('petty-soul-gem'), 31, 'M'))).toBe(
      'Petty Soul Gem holds souls up to 30',
    );
    expect(
      problemOf(fillGem(get('petty-soul-gem'), item('petty-soul-gem', { soul: 5 }), 10, 'M')),
    ).toMatch(/already holds/);
  });

  const chest = () => item('chest-of-fire', { charge: 2 });

  it('on success adds the soul as charge and uses the gem up', () => {
    const gem = item('petty-soul-gem', { soul: 5 });
    const target = chest();
    const commit = commitOf(
      recharge(get('petty-soul-gem'), gem, get('chest-of-fire'), target, true, 'Manami'),
    );
    expect(commit.remove).toEqual([gem.id]);
    expect(commit.update).toEqual([{ id: target.id, change: { charge: 7, usesSpent: 0 } }]);
    expect(commit.log.kind).toBe('roll');
    expect(commit.log.text).toBe(
      'Manami recharged Chest of Fire with a soul of 5: charge 7/10, 3 of 5 uses',
    );
  });

  it('Soul Saver keeps the soul in the gem after a failure', () => {
    const gem = item('petty-soul-gem', { soul: 5 });
    const commit = commitOf(
      recharge(get('petty-soul-gem'), gem, get('chest-of-fire'), chest(), false, 'Manami', true),
    );
    expect(commit.remove).toEqual([]);
    expect(commit.update).toEqual([]);
    expect(commit.log.text).toMatch(/Soul Saver keeps the soul of 5/);
  });

  it('never restores above full', () => {
    const commit = commitOf(
      recharge(
        get('petty-soul-gem'),
        item('petty-soul-gem', { soul: 30 }),
        get('chest-of-fire'),
        chest(),
        true,
        'M',
      ),
    );
    expect(commit.update![0].change).toEqual({ charge: null, usesSpent: 0 });
  });

  it('on failure changes nothing but still uses the gem up', () => {
    const gem = item('petty-soul-gem', { soul: 5 });
    const commit = commitOf(
      recharge(get('petty-soul-gem'), gem, get('chest-of-fire'), chest(), false, 'Manami'),
    );
    expect(commit.remove).toEqual([gem.id]);
    expect(commit.update).toEqual([]);
    expect(commit.log.text).toBe('Manami failed to recharge Chest of Fire: the soul of 5 is lost');
  });

  it("empties Azura's Star instead of using it up", () => {
    const star = item('azuras-star', { soul: 600 });
    const commit = commitOf(
      recharge(get('azuras-star'), star, get('chest-of-fire'), chest(), false, 'M'),
    );
    expect(commit.remove).toEqual([]);
    expect(commit.update).toEqual([{ id: star.id, change: { soul: null } }]);
  });

  it("refuses an empty gem, a full item and an item that can't be recharged", () => {
    expect(
      problemOf(
        recharge(
          get('petty-soul-gem'),
          item('petty-soul-gem'),
          get('chest-of-fire'),
          chest(),
          true,
          'M',
        ),
      ),
    ).toBe('This Petty Soul Gem is empty');
    const gem = item('petty-soul-gem', { soul: 5 });
    expect(
      problemOf(
        recharge(
          get('petty-soul-gem'),
          gem,
          get('chest-of-fire'),
          item('chest-of-fire'),
          true,
          'M',
        ),
      ),
    ).toBe('Chest of Fire is fully charged');
    expect(
      problemOf(
        recharge(
          get('petty-soul-gem'),
          gem,
          get('iron-longsword'),
          item('iron-longsword'),
          true,
          'M',
        ),
      ),
    ).toBe("Iron Longsword can't be recharged");
  });
});

describe('readScroll', () => {
  const scroll = () => get('scroll-of-burden');

  it('on success logs the cast at DC 13 / +5, and uses one scroll', () => {
    const doc = item('scroll-of-burden', { quantity: 2 });
    const commit = commitOf(readScroll(scroll(), [doc], true, 'Burden', 'Manami', false));
    expect(commit.update).toEqual([{ id: doc.id, change: { quantity: 1 } }]);
    expect(commit.log.kind).toBe('roll');
    expect(commit.log.text).toBe('Manami read Scroll of Burden: Burden is cast (DC 13 / +5)');
  });

  it('on failure the scroll crumbles, still used up', () => {
    const doc = item('scroll-of-burden');
    const commit = commitOf(readScroll(scroll(), [doc], false, 'Burden', 'Manami', false));
    expect(commit.remove).toEqual([doc.id]);
    expect(commit.log.kind).toBe('roll');
    expect(commit.log.text).toBe('Manami read Scroll of Burden: the scroll crumbles');
  });

  it('says when it was a bonus action (Scroll and Ring)', () => {
    const commit = commitOf(
      readScroll(scroll(), [item('scroll-of-burden')], true, 'Burden', 'Manami', true),
    );
    // No check was rolled.
    expect(commit.log.kind).toBe('item');
    expect(commit.log.text).toBe(
      'Manami read Scroll of Burden (bonus action): Burden is cast (DC 13 / +5)',
    );
  });

  it('refuses what is not a scroll', () => {
    expect(
      problemOf(readScroll(get('iron-longsword'), [item('iron-longsword')], true, '', 'M', false)),
    ).toMatch(/isn't a scroll/);
  });
});
