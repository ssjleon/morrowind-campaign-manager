import classesJson from '../../../public/data/classes.json';
import creaturesJson from '../../../public/data/creatures.json';
import racesJson from '../../../public/data/races.json';
import rulesJson from '../../../public/data/rules.json';
import skillsJson from '../../../public/data/skills.json';
import weaponsJson from '../../../public/data/weapons.json';
import {
  AttributeId,
  ClassesData,
  ConditionRule,
  CreaturesData,
  NpcRank,
  Race,
  RacesData,
  Sex,
  SkillsData,
  WeaponsData,
} from '../models';
import { damageEnemy, defensesAgainst } from '../rules/enemy-health';
import { listedSaves, listedSkills, parseRollText } from '../rules/stat-block-rolls';
import { spawnNames } from './encounter-actions';
import { d20Plan } from './enemy-rolls';
import {
  bestiaryBook,
  DAMAGE_ATTRIBUTE,
  splitRaceKey,
  WEAPON_TYPE_SKILL,
  withRaceKey,
} from './npc-race';
import { EnemyBlock, statBlockOf } from './stat-block';

const creatures = creaturesJson as unknown as CreaturesData;
const races = racesJson as unknown as RacesData;
const classes = classesJson as unknown as ClassesData;
const skills = skillsJson as unknown as SkillsData;
const weapons = weaponsJson as unknown as WeaponsData;
const book = bestiaryBook(creatures, { races, classes, skills });

const ranks = creatures.npcTemplates.flatMap((t) =>
  t.ranks.map((rank, i) => ({ key: `npc:${t.id}:${i}`, rank })),
);
const everyRace = races.races.flatMap((race) =>
  (['male', 'female'] as const).map((sex) => ({ race, sex })),
);

const mod = (score: number) => Math.floor((score - 10) / 2);
const text = (items: { name: string; text: string }[], name: string) =>
  items.find((i) => i.name.startsWith(name))!.text;
const line = (b: EnemyBlock, label: string) => b.lines.find((l) => l.label === label)?.text;
const scores = (b: EnemyBlock) => b.attributes.map((a) => a.score).join('/');

describe('keys with a race', () => {
  it('reads and changes them', () => {
    expect(splitRaceKey('npc:guard:1')).toEqual({ base: 'npc:guard:1', race: null });
    expect(splitRaceKey('npc:guard:1:dark-elf:female')).toEqual({
      base: 'npc:guard:1',
      race: { raceId: 'dark-elf', sex: 'female' },
    });
    expect(withRaceKey('npc:guard:1:orc:male', { raceId: 'nord', sex: 'female' })).toBe(
      'npc:guard:1:nord:female',
    );
    expect(withRaceKey('npc:guard:1:orc:male', null)).toBe('npc:guard:1');
  });

  it('knows nothing under a wrong key', () => {
    for (const key of [
      'npc:guard:1:dwemer:male',
      'npc:guard:1:orc:other',
      'npc:guard:1:orc',
      'npc:guard:1:orc:male:x',
      'npc:guard:9:orc:male',
      'creature:rat:orc:male',
      'named:vivec:orc:male',
    ]) {
      expect(book.block(key), key).toBeNull();
      expect(book.entry(key), key).toBeNull();
    }
  });

  it('without a race gives the template as the book prints it', () => {
    for (const e of book.entries) {
      expect(book.block(e.key)).toEqual(statBlockOf(creatures, e.key));
      expect(book.entry(e.key)).toBe(e);
    }
  });

  it("has every weapon type's skill and damage attribute from the Armory", () => {
    expect(WEAPON_TYPE_SKILL).toEqual(
      Object.fromEntries(weapons.types.map((t) => [t.name, t.skill])),
    );
    const others = weapons.types.filter((t) => {
      const attribute = skills.skills.find((s) => s.name === t.skill)!.attributes[0];
      return t.damageAttribute && t.damageAttribute !== attribute;
    });
    expect(DAMAGE_ATTRIBUTE).toEqual(
      Object.fromEntries(others.map((t) => [t.name, t.damageAttribute])),
    );
  });
});

/**
 * Every number worked out from the book's formulas, not from the code under test: what isn't in
 * a formula (armor set, material, School Focus...) is what the printed block has beyond it.
 */
describe('every rank with every race and sex', () => {
  const attributesOf: Record<string, AttributeId[]> = Object.fromEntries(
    skills.skills.map((s) => [s.name, s.attributes]),
  );
  const HIT_DIE: Record<string, number> = {
    Warrior: 12, Barbarian: 12, Archer: 12,
    Thief: 10, Bard: 10, Assassin: 10, Monk: 10,
    Mage: 8, Sorcerer: 8,
  }; // prettier-ignore

  function expected(rank: NpcRank, race: Race, sex: Sex) {
    const now = { ...rank.attributes };
    for (const b of race.attributeBonuses[sex]) now[b.attribute] += b.value;
    const best = (from: typeof now, skill: string) =>
      Math.max(...attributesOf[skill].map((a) => mod(from[a])));
    const bonus = (skill: string) => race.skillBonuses.find((s) => s.skill === skill)?.value ?? 0;
    const die = HIT_DIE[rank.class] ?? 8;
    const end = mod(now.endurance);
    return {
      now,
      /** The printed number moved to the new attribute, plus the race's bonus. */
      moved: (printed: number, skill: string, racial = true) =>
        printed - best(rank.attributes, skill) + best(now, skill) + (racial ? bonus(skill) : 0),
      bonus,
      health: die + mod(now.strength) + end + (rank.level - 1) * (die / 2 + 1 + end),
      magicka: Math.floor(
        rank.level *
          (now.intelligence + Math.max(1, mod(now.intelligence))) *
          (1 + race.magickaPercent / 100),
      ),
      fatigue: Math.max(5, 8 + mod(now.strength) + end + mod(now.agility) + mod(now.willpower)),
    };
  }

  it('changes every number as the book says (72 ranks × 20)', () => {
    expect(ranks).toHaveLength(72);
    for (const { key, rank } of ranks) {
      for (const { race, sex } of everyRace) {
        const id = `${key}:${race.id}:${sex}`;
        const b = book.block(id)!;
        const e = book.entry(id)!;
        const want = expected(rank, race, sex);
        expect(b.name, id).toBe(`${race.name} ${rank.rank}`);
        expect(b.name.length).toBeLessThanOrEqual(56);
        expect(b.typeLine).toContain(`${sex} ${race.name}`);
        expect(b.classLine).toContain(race.name);
        expect(Object.fromEntries(b.attributes.map((a) => [a.id, a.score])), id).toEqual(want.now);
        expect([b.health, b.magicka, b.fatigue], id).toEqual([
          want.health,
          String(want.magicka),
          want.fatigue,
        ]);
        const monk = rank.class === 'Monk' ? 10 : 0;
        expect(parseInt(b.speed), id).toBe(Math.max(5, 30 + 10 * mod(want.now.speed)) + monk);

        // AC: Light with Agility, Medium and Heavy with Endurance, none with Speed.
        const diff = (a: AttributeId) => mod(want.now[a]) - mod(rank.attributes[a]);
        const ac = rank.acText.includes('light armor')
          ? diff('agility') + want.bonus('Light Armor')
          : rank.acText.includes('medium armor')
            ? diff('endurance') + want.bonus('Medium Armor')
            : rank.acText.includes('heavy armor')
              ? diff('endurance') + want.bonus('Heavy Armor')
              : diff('speed') +
                want.bonus('Unarmored') +
                (rank.acText.includes('Unarmored Defense') ? diff('agility') : 0) +
                (rank.acText.includes('Hide of the Wild') ? diff('endurance') : 0);
        expect(b.ac, id).toBe(rank.ac + ac);
        expect(b.acText).toBe(rank.acText.replace(String(rank.ac), String(b.ac)));

        for (const [a, n] of Object.entries(listedSaves(rank.saves))) {
          expect(listedSaves(b.saves)[a as AttributeId], `${id} ${a}`).toBe(
            n + diff(a as AttributeId),
          );
        }
        expect(listedSkills(b.skills), id).toEqual(
          listedSkills(rank.skills).map((s) => ({
            name: s.name,
            bonus: want.moved(s.bonus, s.name),
          })),
        );
        expect(line(b, 'Skills') ?? null).toBe(b.skills);
        expect(line(b, 'Saving Throws') ?? null).toBe(b.saves);
        expect(line(b, 'Passive Perception')).toBe(String(rank.passivePerception));

        rank.actions.forEach((a, i) => {
          const before = parseRollText(a.text);
          const after = parseRollText(b.actions[i].text);
          if (!before.hit) return expect(b.actions[i]).toEqual(a);
          const type = weapons.types.find((t) => a.name.endsWith(t.name));
          const skill = type?.skill ?? 'Hand-to-hand';
          expect(after.hit!.bonus, `${id} ${a.name}`).toBe(want.moved(before.hit.bonus, skill));
          const [dice, flat] = before.damage[0].dice.split('+');
          const now =
            type?.name === 'Long Bow'
              ? Number(flat ?? 0) + diff('strength')
              : want.moved(Number(flat ?? 0), skill, false);
          const sign = now > 0 ? `+${now}` : now < 0 ? `${now}` : '';
          expect(after.damage[0].dice, `${id} ${a.name}`).toBe(dice + sign);
          const [count, sides] = dice.split('d').map(Number);
          expect(after.damage[0].average, `${id} ${a.name}`).toBe(
            Math.max(0, Math.floor((count * (sides + 1)) / 2) + now),
          );
          return undefined;
        });
        rank.reactions.forEach((r, i) => {
          const read = (t: string) => Number(/roll d20 ([+-]\d+)/.exec(t)![1]);
          expect(read(b.reactions[i].text), id).toBe(want.moved(read(r.text), 'Block'));
        });
        rank.spells.forEach(([name, t], i) => {
          const school = /(\w+)\)$/.exec(name)![1];
          const before = parseRollText(t);
          const after = parseRollText(b.spells[i].text);
          if (before.hit) {
            expect(after.hit!.bonus, `${id} ${name}`).toBe(want.moved(before.hit.bonus, school));
          }
          if (before.save) {
            expect(after.save!.dc, `${id} ${name}`).toBe(want.moved(before.save.dc, school, false));
          }
          expect([after.damage, after.healing, after.other]).toEqual([
            before.damage,
            before.healing,
            before.other,
          ]);
          if (!before.hit && !before.save && !/save dc/i.test(t)) {
            expect(b.spells[i].text).toBe(t);
          }
        });

        expect(b.racialTraits).toHaveLength(race.traits.length);
        const own = b.ranks.find((r) => r.current)!;
        expect([own.ac, own.health, String(own.magicka)]).toEqual([b.ac, b.health, b.magicka]);
        expect([e.key, e.name, e.ac, e.health, e.initiativeMod]).toEqual([
          id,
          b.name,
          b.ac,
          b.health,
          mod(want.now.agility),
        ]);
      }
    }
  });
});

describe('worked out by hand', () => {
  it('a male Orc Guard (level 8)', () => {
    const b = book.block('npc:guard:1:orc:male')!;
    expect(b.name).toBe('Orc Guard');
    expect(b.typeLine).toBe('Medium humanoid (male Orc), level 8');
    expect(b.classLine).toBe('Orc Warrior');
    expect(scores(b)).toBe('18/9/12/11/10/19/9/10');
    expect([b.health, b.magicka, b.fatigue, b.speed, b.ac]).toEqual([97, '80', 17, '30 ft', 22]);
    expect(b.saves).toBe('Strength +7, Endurance +7');
    expect(b.skills).toBe('Athletics +3, Armorer +9, Perception +3, Insight +2');
    expect(text(b.actions, 'Steel Longsword')).toContain('+7 to hit');
    expect(text(b.actions, 'Steel Longsword')).toContain('9 (1d8 + 5) physical');
    expect(text(b.actions, 'Steel Crossbow')).toContain('+3 to hit');
    expect(text(b.actions, 'Steel Crossbow')).toContain('6 (1d10 + 1) physical');
    expect(text(b.reactions, 'Block')).toContain('roll d20 +8 against');
    expect(b.racialTraits.map((t) => t.name)).toEqual([
      'Thick Skin (once per long rest)',
      'Berserk (once per long rest)',
    ]);
  });

  it('a female High Elf Mage (level 7)', () => {
    const b = book.block('npc:mage:1:high-elf:female')!;
    expect(scores(b)).toBe('7/18/16/11/11/9/12/10');
    expect([b.health, b.magicka, b.fatigue, b.speed, b.ac]).toEqual([29, '269', 8, '30 ft', 10]);
    expect(b.saves).toBe('Intelligence +7, Willpower +6');
    expect(b.skills).toBe('Enchant +9, Alchemy +9, Lore +7, Investigation +7');
    expect(text(b.actions, 'Steel Dagger')).toContain('+3 to hit');
    expect(text(b.spells, 'Fireball')).toContain('ranged spell attack +9');
    expect(text(b.spells, 'Fire Storm')).toContain('DC 15');
    expect(text(b.spells, 'Paralysis')).toContain('DC 12');
    expect(line(b, 'Weaknesses')).toContain('fire, frost, shock, magicka');
    const hit = (type: 'fire' | 'poison' | 'magic') =>
      damageEnemy(29, 10, type, defensesAgainst(b.defenses, b.name, true)).taken;
    expect([hit('fire'), hit('poison'), hit('magic')]).toEqual([20, 10, 20]);
  });

  it('a male Khajiit Thief (level 5)', () => {
    const b = book.block('npc:thief:1:khajiit:male')!;
    expect(scores(b)).toBe('10/11/9/17/16/11/12/13');
    expect([b.health, b.magicka, b.fatigue, b.speed, b.ac]).toEqual([34, '60', 10, '60 ft', 16]);
    expect(b.saves).toBe('Agility +6, Speed +6');
    expect(b.skills).toBe(
      'Sneak +10, Security +10, Athletics +7, Acrobatics +6, Mercantile +4, Perception +4',
    );
    expect(text(b.actions, 'Steel Shortsword')).toContain('+7 to hit');
    expect(text(b.actions, 'Steel Shortsword')).toContain('8 (1d8 + 4)');
    expect(text(b.actions, 'Steel Throwing Star')).toContain('+6 to hit');
    expect(text(b.actions, 'Claws')).toBe(
      'Melee attack: +7 to hit, reach 5 ft. Hit: 10 (2d6 + 3) physical damage.',
    );
    expect(text(b.racialTraits, 'Eye of Fear')).toContain('DC 12.');
    expect(line(b, 'Senses')).toBe('night vision 60 ft');
  });
});

describe('racial traits', () => {
  it('Bite: no proficiency for a Mage, proficiency for a commoner', () => {
    // Mage Str 8 (-1), Spd 11 -> 12 (+1): the higher one hits, Strength is the damage.
    expect(text(book.block('npc:mage:1:argonian:male')!.actions, 'Bite')).toBe(
      'Melee attack: +1 to hit, reach 5 ft. Hit: 2 (1d6 - 1) physical damage.',
    );
    expect(text(book.block('npc:commoner:1:argonian:female')!.actions, 'Bite')).toContain(
      '+2 to hit',
    );
  });

  it('North Wind and Star of the West have their DC, from a listed spell when there is one', () => {
    // Guard, Nord: Wil 10, no Destruction: 8. Mage L7: Wil 16 (+3), Prof 3, School Focus 1: 15.
    expect(text(book.block('npc:guard:1:nord:male')!.racialTraits, 'North Wind')).toContain(
      'DC 8.',
    );
    expect(text(book.block('npc:mage:1:nord:male')!.racialTraits, 'North Wind')).toContain(
      'DC 15.',
    );
    // Thrall (Shadow Arts gives Illusion), Imperial: Per 11, Prof 3.
    expect(text(book.block('npc:assassin:0:imperial:male')!.racialTraits, 'Star of')).toContain(
      'DC 11.',
    );
  });

  it('Command Creature names its DC', () => {
    // Master of the dead: Int 18 -> 19 (+4), Prof 5.
    expect(text(book.block('npc:necromancer:2:breton:male')!.spells, 'Command Creature')).toContain(
      'spell save dc (DC 17)',
    );
  });

  it('defenses reach the Damage form', () => {
    const take = (key: string, type: 'frost' | 'shock' | 'poison' | 'fire' | 'magic') => {
      const b = book.block(key)!;
      return damageEnemy(50, 10, type, defensesAgainst(b.defenses, b.name, false)).taken;
    };
    expect(take('npc:guard:1:nord:male', 'frost')).toBe(0);
    expect(take('npc:guard:1:nord:male', 'shock')).toBe(5);
    expect(take('npc:guard:1:argonian:male', 'poison')).toBe(0);
    expect(take('npc:guard:1:redguard:male', 'poison')).toBe(5);
    expect(take('npc:guard:1:dark-elf:male', 'fire')).toBe(5);
    expect(take('npc:guard:1:breton:male', 'magic')).toBe(5);
    expect(take('npc:guard:1:orc:male', 'fire')).toBe(10);
  });

  it('saves offer the hints and the disease note; attacks and checks do not', () => {
    const rules = (rulesJson as unknown as { conditions: ConditionRule[] }).conditions;
    const enemy = {
      name: 'High Elf Mage',
      block: book.block('npc:mage:1:high-elf:male')!,
      conditions: [],
      pools: { modifier: 0, collapsed: false },
    };
    const plan = (kind: 'save' | 'check') =>
      d20Plan({ kind, attribute: 'endurance', label: 'Endurance', score: 10 }, enemy, rules);
    expect(plan('save')).toMatchObject({
      sources: [
        { mode: 'advantage', source: 'Highborn', situation: 'against common diseases' },
        { mode: 'disadvantage', source: 'Weaknesses' },
      ],
      notes: ['Against common diseases add +3 more (Highborn: proficiency)'],
    });
    expect(plan('check')).toMatchObject({ sources: [], notes: [] });
  });
});

describe('numbering', () => {
  it('male and female of a race share the numbers; "any race" has its own', () => {
    const enemy = (key: string, name: string | null = null) => {
      const e = book.entry(key)!;
      return { sourceKey: e.key, baseName: e.name, name };
    };
    const { names } = spawnNames(
      [],
      [
        enemy('npc:guard:1:orc:male'),
        enemy('npc:guard:1'),
        enemy('npc:guard:1:orc:female'),
        enemy('npc:guard:1:orc:female', 'Gra-Bol'),
      ],
    );
    expect(names).toEqual(['Orc Guard 1', 'Guard', 'Orc Guard 2', 'Gra-Bol']);
  });
});
