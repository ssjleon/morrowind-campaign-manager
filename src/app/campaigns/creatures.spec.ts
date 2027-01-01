import creaturesJson from '../../../public/data/creatures.json';
import itemsJson from '../../../public/data/items.json';
import spellsJson from '../../../public/data/spells.json';
import { CreatureEffect, CreaturesData, ItemsData, PlayEffect, Spell } from '../models';
import {
  bonusesFor,
  CreatureOwner,
  creatureOfSpell,
  creaturesAfterRest,
  damageCreature,
  mustReplace,
  SUMMONABLE,
} from '../rules/creatures';
import { parseRollText } from '../rules/stat-block-rolls';
import { bestiaryEntries } from './bestiary';
import { creatureBlock, creatureViews, tameable } from './creatures';
import { statBlockOf } from './stat-block';

const data = creaturesJson as unknown as CreaturesData;
const entries = bestiaryEntries(data);
const spells = (spellsJson as unknown as { spells: Spell[] }).spells;
const items = itemsJson as unknown as ItemsData;
const blockOf = (key: string) => statBlockOf(data, key);

const owner = (o: Partial<CreatureOwner> = {}): CreatureOwner => ({
  name: 'Manami',
  level: 5,
  proficiencyBonus: 3,
  limits: { summon: 1, companion: 0 },
  summonTimes: 1,
  summonTemp: 0,
  bonuses: [],
  ...o,
});
const bonus = (b: Partial<CreatureOwner['bonuses'][number]>) => ({
  source: 'Test',
  of: 'summon' as const,
  undeadOnly: false,
  hit: 0,
  damage: 0,
  saves: 0,
  health: 0,
  apex: false,
  ...b,
});
const creature = (key: string, o: Partial<CreatureEffect> = {}): CreatureEffect => ({
  id: 'c1',
  target: 'creature',
  kind: 'summon',
  sourceKey: `creature:${key}`,
  name: SUMMONABLE[key]?.name ?? key,
  color: SUMMONABLE[key]?.color ?? 'beasts',
  source: 'Test',
  lost: 0,
  temp: 0,
  duration: null,
  ...o,
});
const beasts = entries.filter((e) => e.kind === 'creature' && e.group === 'beasts');

describe('what can be summoned', () => {
  it('every summonable creature is in the Bestiary with this name and colour', () => {
    expect(Object.keys(SUMMONABLE)).toHaveLength(17);
    for (const [id, { name, color }] of Object.entries(SUMMONABLE)) {
      const entry = entries.find((e) => e.key === `creature:${id}`);
      expect(entry, id).toBeDefined();
      expect([entry!.name, entry!.color], id).toEqual([name, color]);
    }
  });

  it('16 summon spells call one of them; Call of Valor is not a spell that does', () => {
    const calling = spells.filter((s) => creatureOfSpell(s));
    expect(calling).toHaveLength(16);
    for (const s of spells.filter((x) => x.group === 'Summoning')) {
      expect(creatureOfSpell(s), s.name).not.toBeNull();
    }
  });

  it('every item whose text summons a creature has it in its data, with the rounds', () => {
    const all = Object.values(items).flatMap((v) => (Array.isArray(v) ? v : [])) as {
      name: string;
      enchantment?: { kind: string; text?: string; summons?: { id: string; rounds: number }[] };
    }[];
    const withData = all.filter((i) => i.enchantment?.summons?.length);
    expect(withData).toHaveLength(18);
    for (const i of withData) {
      // "As the Ghost Charm.": that item's text.
      const like = /^As the (.+)\.$/.exec(i.enchantment!.text!)?.[1];
      const text = (like ? all.find((x) => x.name === like)! : i).enchantment!.text!;
      for (const s of i.enchantment!.summons!) {
        expect(SUMMONABLE[s.id], i.name).toBeDefined();
        expect(text, i.name).toContain(`${s.rounds} rounds`);
        const [first] = SUMMONABLE[s.id].name.split(' ');
        expect(text.toLowerCase(), i.name).toContain(first.toLowerCase());
      }
    }
    const missing = all.filter(
      (i) =>
        /\bsummons?\b(?! the matching Bound weapon)/i.test(i.enchantment?.text ?? '') &&
        !withData.includes(i),
    );
    expect(missing.map((i) => i.name)).toEqual([]);
  });
});

describe('creatureBlock', () => {
  it('names it after its owner; a summon has no loot and keeps its own numbers', () => {
    const plain = blockOf('creature:scamp')!;
    const b = creatureBlock(plain, creature('scamp'), owner());
    expect(b.name).toBe('Scamp (Manami)');
    expect([b.ac, b.health, b.actions]).toEqual([plain.ac, plain.health, plain.actions]);
    expect(b.loot).toEqual([]);
  });

  it('Green Pact Taming: AC + Prof, (level + level) × 5 or its own Health, Prof + 3 to hit', () => {
    for (const beast of beasts) {
      const plain = blockOf(beast.key)!;
      const b = creatureBlock(plain, creature(beast.key, { kind: 'companion' }), owner());
      expect(b.ac, beast.name).toBe(plain.ac + 3);
      expect(b.acText, beast.name).toMatch(new RegExp(`^${plain.ac + 3}\\b`));
      expect(b.health, beast.name).toBe(Math.max(plain.health, (plain.level + 5) * 5));
      const before = plain.actions.map((a) => parseRollText(a.text).hit);
      const after = b.actions.map((a) => parseRollText(a.text).hit);
      after.forEach((hit, i) => {
        expect(!!hit, beast.name).toBe(!!before[i]);
        if (hit) expect(hit.bonus, `${beast.name}: ${b.actions[i].name}`).toBe(6);
      });
    }
  });

  it('follows the level: a higher owner raises AC, Health and attacks', () => {
    const beast = beasts[0];
    const at = (level: number, proficiencyBonus: number) =>
      creatureBlock(
        blockOf(beast.key)!,
        creature(beast.key, { kind: 'companion' }),
        owner({ level, proficiencyBonus }),
      );
    expect(at(20, 6).health).toBe((beast.level + 20) * 5);
    expect(at(20, 6).ac - at(5, 3).ac).toBe(3);
  });

  it('adds hit and damage bonuses to every creature that rolls them, once', () => {
    const keys = [
      ...Object.keys(SUMMONABLE).map((k) => `creature:${k}`),
      ...beasts.map((b) => b.key),
    ];
    const o = owner({ bonuses: [bonus({ hit: 2, damage: 3 })] });
    for (const key of keys) {
      const plain = blockOf(key)!;
      const c = creature(key.split(':')[1]);
      const b = creatureBlock(plain, c, o);
      plain.actions.forEach((a, i) => {
        const [p, q] = [parseRollText(a.text), parseRollText(b.actions[i].text)];
        if (p.hit) expect(q.hit!.bonus, `${key} ${a.name}`).toBe(p.hit.bonus + 2);
        if (!p.damage.length) return;
        expect(q.damage.length, `${key} ${a.name}`).toBe(p.damage.length);
        const mod = (dice: string) => {
          const m = /([+\-\u2212])\s*(\d+)$/.exec(dice);
          return m ? Number(m[2]) * (m[1] === '+' ? 1 : -1) : 0;
        };
        expect(mod(q.damage[0].dice), `${key} ${a.name}`).toBe(mod(p.damage[0].dice) + 3);
        for (let n = 1; n < p.damage.length; n++) {
          expect(q.damage[n].dice, `${key} ${a.name}`).toBe(p.damage[n].dice);
        }
      });
    }
  });

  it('Deathly Strength only helps the undead; saves add to what the block lists', () => {
    const o = owner({ bonuses: [bonus({ undeadOnly: true, health: 5 }), bonus({ saves: 3 })] });
    expect(bonusesFor(o, creature('scamp'))).toHaveLength(1);
    const bones = blockOf('creature:skeletal-minion')!;
    const b = creatureBlock(bones, creature('skeletal-minion'), o);
    expect(b.health).toBe(bones.health + 5);
    expect(b.saves).toMatch(/Strength [+\-−]\d+.*Luck/);
    expect(b.traits[0].name).toBe('Your features');
  });

  it('Apex Pack: attacks count as Silver-grade', () => {
    const wolf = beasts.find((e) =>
      blockOf(e.key)!.actions.some((a) => parseRollText(a.text).hit),
    )!;
    const o = owner({ bonuses: [bonus({ of: 'companion', apex: true })] });
    const b = creatureBlock(blockOf(wolf.key)!, creature(wolf.key, { kind: 'companion' }), o);
    expect(b.actions.some((a) => a.text.endsWith('Counts as Silver-grade.'))).toBe(true);
  });
});

describe('views, taming, Health', () => {
  it('works out Health from what was lost, and waits for the Bestiary', () => {
    const effects: PlayEffect[] = [creature('scamp', { lost: 4 })];
    const [v] = creatureViews(effects, owner(), blockOf);
    const max = blockOf('creature:scamp')!.health;
    expect(v.stats).toMatchObject({ health: max - 4, max });
    expect(creatureViews(effects, owner(), () => null)[0]).toMatchObject({
      name: 'Scamp (Manami)',
      stats: null,
    });
  });

  it('only beasts up to the level can be tamed', () => {
    const list = tameable(entries, 2);
    expect(list.length).toBeGreaterThan(0);
    expect(list.every((e) => e.group === 'beasts' && e.level <= 2)).toBe(true);
    expect(tameable(entries, 20)).toHaveLength(beasts.length);
  });

  it('damage uses its defenses, then the temporary Health', () => {
    const block = blockOf('creature:flame-atronach')!;
    const c = creature('flame-atronach', { temp: 4 });
    const fire = { amount: 10, type: 'fire' as const, normalWeapon: false };
    expect(damageCreature(c, block.health, fire, block.defenses).taken).toBe(0);
    const magic = { amount: 6, type: 'magic' as const, normalWeapon: false };
    expect(damageCreature(c, block.health, magic, block.defenses)).toMatchObject({
      taken: 6,
      absorbed: 4,
      temp: 0,
      after: block.health - 2,
    });
  });

  it('how many must go: one at a time, two with Twin Summons, a group takes every place', () => {
    expect(mustReplace(0, 1, 1)).toBe(0);
    expect(mustReplace(1, 1, 1)).toBe(1);
    expect(mustReplace(1, 1, 2)).toBe(0);
    expect(mustReplace(2, 1, 2)).toBe(1);
    expect(mustReplace(0, 3, 1)).toBe(0);
    expect(mustReplace(2, 3, 2)).toBe(2);
    expect(mustReplace(3, 1, 1)).toBe(3);
  });

  it('rests: summons end on a long rest, companions heal like their owner', () => {
    const effects: PlayEffect[] = [
      creature('scamp', { lost: 3 }),
      creature('wolf', { id: 'c2', kind: 'companion', lost: 9 }),
    ];
    const short = creaturesAfterRest(effects, { healed: 4 });
    expect(short.effects).toMatchObject([{ lost: 3 }, { lost: 5 }]);
    const long = creaturesAfterRest(effects, { long: true });
    expect(long.ended).toEqual(['Scamp']);
    expect(long.effects).toMatchObject([{ id: 'c2', lost: 0 }]);
  });

  it('rests: fatigue comes back on both, magicka on a long rest', () => {
    const spent = { magickaSpent: 5, fatigueSpent: 4 };
    const effects: PlayEffect[] = [
      creature('scamp', spent),
      creature('wolf', { id: 'c2', kind: 'companion', ...spent }),
    ];
    const short = creaturesAfterRest(effects, { healed: 0 });
    for (const e of short.effects as CreatureEffect[]) {
      expect(e.fatigueSpent ?? 0).toBe(0);
      expect(e.magickaSpent).toBe(5);
    }
    const long = creaturesAfterRest(effects, { long: true });
    expect(long.ended).toEqual(['Scamp']);
    const [wolf] = long.effects as CreatureEffect[];
    expect([wolf.fatigueSpent ?? 0, wolf.magickaSpent ?? 0]).toEqual([0, 0]);
    // Nothing spent, nothing changed: no new fields on older creatures.
    const plain = [creature('wolf', { kind: 'companion' })];
    expect(creaturesAfterRest(plain, { long: true }).effects).toEqual(plain);
  });

  it('shows magicka and fatigue from what was spent; older creatures are full', () => {
    const pools = (o: Partial<CreatureEffect>) =>
      creatureViews([creature('scamp', o)], owner(), blockOf)[0].stats!.pools;
    expect(pools({})).toMatchObject({ magicka: { current: 20 }, fatigue: { current: 12 } });
    expect(pools({ magickaSpent: 7, fatigueSpent: 12 })).toMatchObject({
      magicka: { current: 13, max: 20 },
      collapsed: true,
    });
  });
});
