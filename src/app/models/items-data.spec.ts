import armorJson from '../../../public/data/armor.json';
import itemsJson from '../../../public/data/items.json';
import spellsJson from '../../../public/data/spells.json';
import weaponsJson from '../../../public/data/weapons.json';
import { QUALITIES } from '../rules/alchemy';
import { buildCatalog } from '../rules/catalog';
import { coatProblem, POISON_DC } from '../rules/poisons';
import { ArmorData, ItemsData, SpellsData, WeaponsData } from './index';

const items = (itemsJson as unknown as ItemsData).items;
const weapons = weaponsJson as WeaponsData;
const armor = armorJson as ArmorData;
const spellIds = new Set((spellsJson as unknown as SpellsData).spells.map((s) => s.id));
const plainIds = new Set([
  ...weapons.weapons.map((w) => w.id),
  ...weapons.ammunition.map((a) => a.id),
  ...armor.shields.map((s) => s.id),
  ...armor.armorSets.flatMap((s) => s.pieces.map((p) => `${s.id}:${p.slot}`)),
]);

describe('items.json', () => {
  it('has unique ids', () => {
    expect(new Set(items.map((i) => i.id)).size).toBe(items.length);
  });

  it('points every weapon, ammunition, armor and shield baseItem at a catalog id', () => {
    const missing = items.flatMap((i) => {
      if (i.category === 'clothing' || !('baseItem' in i) || !i.baseItem) return [];
      return plainIds.has(i.baseItem) ? [] : [`${i.id} → ${i.baseItem}`];
    });
    expect(missing).toEqual([]);
  });

  it('points every scroll at a spell in spells.json', () => {
    const missing = items.flatMap((i) =>
      i.category === 'scroll' && !spellIds.has(i.spellId) ? [i.id] : [],
    );
    expect(missing).toEqual([]);
  });

  it('gives every scroll the book values: DC 13 / +5 and a read DC from 10 to 18', () => {
    const scrolls = items.filter((i) => i.category === 'scroll');
    expect(scrolls.length).toBeGreaterThan(0);
    for (const s of scrolls) {
      expect([s.saveDC, s.spellAttack]).toEqual([13, 5]);
      expect(s.readDC).toBeGreaterThanOrEqual(10);
      expect(s.readDC).toBeLessThanOrEqual(18);
    }
  });
});

describe('potions and alchemy data', () => {
  const data = itemsJson as unknown as ItemsData;

  it('names the Frost and Lightning Shield potions after their effect', () => {
    const shields = items.flatMap((i) =>
      i.category === 'potion' && i.effect?.endsWith('Shield') ? [i.effect] : [],
    );
    expect([...new Set(shields)].sort()).toEqual([
      'Fire Shield',
      'Frost Shield',
      'Lightning Shield',
    ]);
    expect(
      items.some((i) => i.name.includes('Fire Frost') || i.name.includes('Fire Lightning')),
    ).toBe(false);
  });

  it('has the brewed-only table with a strength for every quality', () => {
    expect(data.brewedEffects.map((r) => r.effect)).toEqual([
      'Poison, Damage Health',
      'Drain Health',
      'Drain an attribute',
      'Damage Intelligence',
      'Drain or Damage Fatigue',
      'Drain Magicka',
      'Weakness to Poison',
      'Fortify Attack',
    ]);
    for (const row of data.brewedEffects) {
      expect(Object.keys(row.strengths)).toEqual([
        'Bargain',
        'Cheap',
        'Standard',
        'Quality',
        'Exclusive',
      ]);
    }
  });

  it('sells a poison-damage poison per quality, from the brewed-only Poison row', () => {
    const row = data.brewedEffects.find((r) => r.effect === 'Poison, Damage Health')!;
    const prices = { Bargain: 5, Cheap: 15, Standard: 35, Quality: 80, Exclusive: 175 };
    const catalog = buildCatalog(weapons, armor, data);
    for (const quality of QUALITIES) {
      const id = `${quality.toLowerCase()}-poison`;
      const item = items.find((i) => i.id === id);
      expect(item, id).toMatchObject({
        name: `${quality} Poison`,
        category: 'poison',
        effect: 'Poison',
        quality,
        strength: row.strengths[quality],
        poisonDC: POISON_DC[quality],
        price: prices[quality],
      });
      expect(item && 'durationRounds' in item, id).toBe(false);
      const entry = catalog.find((e) => e.id === id)!;
      expect(entry.potion?.poison).toBe(true);
      expect(entry.potion?.effects[0]).toMatchObject({ effect: 'Poison', durationRounds: null });
      expect(coatProblem({ name: entry.name, ...entry.potion! })).toBeNull();
    }
  });

  it('gives every ingredient 1 to 4 effects ("up to four")', () => {
    for (const i of items) {
      if (i.category !== 'ingredient') continue;
      expect(i.effects.length, i.id).toBeGreaterThanOrEqual(1);
      expect(i.effects.length, i.id).toBeLessThanOrEqual(4);
    }
  });
});

describe('Strikes dice', () => {
  const strikes = items.flatMap((i) =>
    'enchantment' in i && i.enchantment?.kind === 'strikes'
      ? [{ id: i.id, enchantment: i.enchantment }]
      : [],
  );

  it('lists the dice of every Strikes enchantment', () => {
    expect(strikes.length).toBeGreaterThan(200);
    for (const i of strikes) expect(Array.isArray(i.enchantment.strikeDamage), i.id).toBe(true);
  });

  it('only rolls dice the text names', () => {
    const wrong = strikes.flatMap((i) =>
      (i.enchantment.strikeDamage ?? []).flatMap((d) =>
        i.enchantment.text.includes(d.dice) ? [] : [`${i.id}: ${d.dice}`],
      ),
    );
    expect(wrong).toEqual([]);
  });

  it('reads the element of variant texts from the item (Flame- fire, Viper- poison)', () => {
    const of = (id: string) => strikes.find((i) => i.id === id)?.enchantment.strikeDamage;
    expect(of('dire-flameblade')).toEqual([{ dice: '1d10', type: 'fire' }]);
    expect(of('dire-viperblade')).toEqual([{ dice: '1d10', type: 'poison' }]);
    expect(of('firebite-club')).toEqual([{ dice: '1d4', type: 'fire' }]);
  });
});

describe('Used dice', () => {
  const used = items.flatMap((i) =>
    'enchantment' in i && i.enchantment?.kind === 'used'
      ? [{ id: i.id, enchantment: i.enchantment }]
      : [],
  );

  it('lists the dice of every Used enchantment', () => {
    expect(used.length).toBeGreaterThan(300);
    for (const i of used) expect(Array.isArray(i.enchantment.usedDice), i.id).toBe(true);
  });

  it('only rolls dice the text names', () => {
    const wrong = used.flatMap((i) =>
      (i.enchantment.usedDice ?? []).flatMap((d) =>
        i.enchantment.text.includes(d.dice) ? [] : [`${i.id}: ${d.dice}`],
      ),
    );
    expect(wrong).toEqual([]);
  });

  it('rolls after a hit only when the text makes a spell attack, and every attack has a hit roll', () => {
    const wrong = used.flatMap((i) => {
      const attack = /spell attack/.test(i.enchantment.text);
      return (i.enchantment.usedDice ?? []).some((d) => d.onHit && !attack) ? [i.id] : [];
    });
    expect(wrong).toEqual([]);
  });

  it('misses no amount dice (only chances on a d10 and a distance are left out)', () => {
    const left = used.flatMap((i) =>
      !i.enchantment.usedDice?.length && /\b\d+d\d+\b/.test(i.enchantment.text) ? [i.id] : [],
    );
    expect(left).toEqual(['dwemer-boots-of-flying']);
  });

  it('reads damage, healing and their timing', () => {
    const of = (id: string) => used.find((i) => i.id === id)?.enchantment.usedDice;
    expect(of('life-belt')).toEqual([{ dice: '1d10', type: 'Health regained' }]);
    expect(of('stormkiss')).toEqual([{ dice: '2d8', type: 'shock', onHit: true }]);
    expect(of('ring-of-fireball')).toEqual([
      { dice: '2d8', type: 'fire (half on a successful save)' },
    ]);
    expect(of('founders-belt')).toEqual([
      { dice: '2d6', type: 'temporary Health' },
      { dice: '2d8', type: 'poison', onHit: true },
    ]);
    expect(of('staff-of-magnus')).toEqual([]);
  });
});

describe('Blank Parchment', () => {
  it('is a 5 gold tool of type parchment (Armory: holds a spell of any level)', () => {
    const parchment = items.find((i) => i.id === 'blank-parchment');
    expect(parchment).toMatchObject({ category: 'tool', toolType: 'parchment', price: 5 });
  });
});

describe('armor.json shield ratings', () => {
  const setRating = new Map(armor.armorSets.map((s) => [s.name, s.rating]));

  it('gives every shield its material set rating (Armory: "a shield uses its material\'s rating")', () => {
    for (const shield of armor.shields) {
      expect(shield.rating).toBeGreaterThanOrEqual(1);
      expect(shield.rating).toBeLessThanOrEqual(8);
      const material = shield.name.replace(/ (Tower )?Shield$/, '');
      if (setRating.has(material)) expect(shield.rating).toBe(setRating.get(material));
    }
  });

  it('uses the decided ratings for shields without an armor set', () => {
    const rating = (name: string) => armor.shields.find((s) => s.name === name)!.rating;
    expect(rating('Nordic Leather Shield')).toBe(1);
    expect(rating('Riekling Shield')).toBe(1);
    expect(rating('Goblin Buckler')).toBe(1);
    expect(rating('Hlaalu / Redoran / Telvanni Guard Shield')).toBe(3);
    expect(rating('Dragonscale Tower Shield')).toBe(3);
    expect(rating('Imperial Shield')).toBe(4);
  });
});
