/**
 * NPC templates with a race, pure. Bestiary (p. 91), "Adding a race": "Apply the race's attribute
 * changes (male or female), add its weapon and spell bonuses to hit, its armor bonus to AC, and
 * give it the racial traits. These all come from the Basic Rules." The numbers and traits come
 * from races.json (`raceModifiers`), and everything is changed in the stat block itself, texts
 * too, so what is shown and what is rolled always agree.
 *
 * The race and sex are part of the Bestiary key ("npc:guard:1:orc:female"), so nothing else is
 * stored; "npc:guard:1" is the template as the book prints it ("any race").
 */
import {
  AttributeId,
  ClassesData,
  CreaturesData,
  Modifier,
  NamedText,
  Race,
  RacesData,
  RaceTrait,
  Sex,
  SkillsData,
} from '../models';
import { attributeModifier } from '../rules/attribute-modifier';
import { DefenseKind, defenseDamageType } from '../rules/defenses';
import { StatDefense } from '../rules/enemy-health';
import { movement } from '../rules/movement';
import { raceModifiers } from '../rules/race-modifiers';
import { formatBonus } from '../rules/roll-parts';
import { listedSaves, listedSkills, parseRollText } from '../rules/stat-block-rolls';
import { addDamage, addToDC, changeHit, isAttackText } from '../rules/stat-block-text';
import { fold } from '../rules/fold';
import { creatureInitiativeMod } from '../rules/creature-initiative';
import { bestiaryEntries, BestiaryEntry } from './bestiary';
import { attributesOf, EnemyBlock, statBlockOf, StatLine } from './stat-block';

/** The data files a race needs, besides creatures.json. */
export interface NpcRaceData {
  races: RacesData;
  classes: Pick<ClassesData, 'classes'>;
  skills: Pick<SkillsData, 'skills'>;
}

/** The part of a key after the template and rank. */
export interface RaceKey {
  raceId: string;
  sex: Sex;
}

export const SEXES: readonly Sex[] = ['male', 'female'];

/** Splits "npc:guard:1:orc:female" into the template's key and the race (null: any race). */
export function splitRaceKey(key: string): { base: string; race: RaceKey | null } {
  const [kind, id, rank, raceId, sex, ...rest] = key.split(':');
  if (kind !== 'npc' || raceId === undefined) return { base: key, race: null };
  // Anything malformed stays an unknown key.
  if (rest.length || !SEXES.includes(sex as Sex)) return { base: key, race: null };
  return { base: `${kind}:${id}:${rank}`, race: { raceId, sex: sex as Sex } };
}

/** The key of the same template with another race (null: any race). */
export function withRaceKey(key: string, race: RaceKey | null): string {
  const { base } = splitRaceKey(key);
  return race ? `${base}:${race.raceId}:${race.sex}` : base;
}

/**
 * The skill of each Armory weapon type (weapons.json `types`; npc-race.spec.ts compares them), by
 * the end of the weapon's name: some of the Bestiary's weapons ("Iron Pick", "Silver Mace")
 * aren't in the Armory under that name.
 */
export const WEAPON_TYPE_SKILL: Readonly<Record<string, string>> = {
  Dagger: 'Short Blade',
  Tanto: 'Short Blade',
  Wakizashi: 'Short Blade',
  Shortsword: 'Short Blade',
  Saber: 'Long Blade',
  Broadsword: 'Long Blade',
  Longsword: 'Long Blade',
  Katana: 'Long Blade',
  Claymore: 'Long Blade',
  'Dai-katana': 'Long Blade',
  'War Axe': 'Axe',
  'Battle Axe': 'Axe',
  Pick: 'Axe',
  Club: 'Blunt Weapon',
  Mace: 'Blunt Weapon',
  Warhammer: 'Blunt Weapon',
  Staff: 'Blunt Weapon',
  Spear: 'Spear',
  Halberd: 'Spear',
  'Short Bow': 'Marksman',
  'Long Bow': 'Marksman',
  Crossbow: 'Marksman',
  'Throwing Knife': 'Marksman',
  'Throwing Star': 'Marksman',
  Dart: 'Marksman',
};
/** Types that hit with their skill's attribute but deal damage with another one. */
export const DAMAGE_ATTRIBUTE: Readonly<Record<string, AttributeId>> = { 'Long Bow': 'strength' };

const HAND_TO_HAND = 'Hand-to-hand';
const MONK_MOVEMENT = 10;

type Scores = Record<AttributeId, number>;

function unreadable(what: string, text: string): never {
  throw new Error(`Can't read ${what} in the Bestiary: "${text}"`);
}

const capital = (text: string) => text[0].toUpperCase() + text.slice(1);

/**
 * An NPC's magicka: "level × (Intelligence + Intelligence mod)" (Bestiary, p. 91). Every printed
 * number counts the mod as at least +1 (Int 9: 10 per level), so it is kept here; then the
 * race's percentage.
 */
export function npcMagicka(level: number, intelligence: number, percent = 0): number {
  const base = level * (intelligence + Math.max(1, attributeModifier(intelligence)));
  return Math.floor((base * (100 + percent)) / 100);
}

/** What changed: attribute mods, and the race's bonus to a skill by its name. */
interface Changes {
  /** The new mod minus the old one. */
  of(attributes: readonly AttributeId[]): number;
  skill(name: string): number;
  /** The attributes a skill uses (skills.json), the best one counting. */
  attributes(skill: string): readonly AttributeId[];
}

/** The armor in the AC text: the attributes its AC uses and the racial skill that adds to it. */
function armorOf(acText: string): { attributes: AttributeId[]; skill: string } {
  const type = /\b(light|medium|heavy) armor\b/.exec(acText)?.[1];
  if (type) {
    return {
      attributes: [type === 'light' ? 'agility' : 'endurance'],
      skill: `${capital(type)} Armor`,
    };
  }
  if (acText.includes('Unarmored Defense')) {
    return { attributes: ['speed', 'agility'], skill: 'Unarmored' };
  }
  if (acText.includes('Hide of the Wild')) {
    return { attributes: ['speed', 'endurance'], skill: 'Unarmored' };
  }
  if (/\b(?:clothes|robes?)\)$/.test(acText)) return { attributes: ['speed'], skill: 'Unarmored' };
  return unreadable('the armor', acText);
}

/** An action or reaction with the race's numbers. */
function changeAction(item: NamedText, change: Changes): NamedText {
  if (item.name === 'Block') {
    const by = change.of(change.attributes('Block')) + change.skill('Block');
    const text = item.text.replace(
      /\broll d20 ([+-]\d+)/,
      (_m, bonus: string) => `roll d20 ${formatBonus(Number(bonus) + by)}`,
    );
    if (!/\broll d20 [+-]\d+/.test(text)) unreadable('Block', item.text);
    return { ...item, text };
  }
  if (!isAttackText(item.text)) {
    return /\d+d\d+|\bDC \d/.test(item.text) ? unreadable('an action', item.text) : item;
  }
  const type = Object.keys(WEAPON_TYPE_SKILL).find((t) => item.name.endsWith(t));
  const skill = item.name === 'Unarmed Strike' ? HAND_TO_HAND : type && WEAPON_TYPE_SKILL[type];
  if (!skill) return unreadable('the weapon', item.name);
  const hit = change.of(change.attributes(skill));
  const damageAttribute = type && DAMAGE_ATTRIBUTE[type];
  return {
    ...item,
    text: addDamage(
      changeHit(item.text, (bonus) => bonus + hit + change.skill(skill)),
      damageAttribute ? change.of([damageAttribute]) : hit,
    ),
  };
}

/** "Fireball (7 magicka, Novice Destruction)" → "Destruction". */
function schoolOf(name: string): string {
  return /, \w+ (\w+)\)$/.exec(name)?.[1] ?? unreadable("a spell's school", name);
}

/** A spell: to hit with the attribute and the race's bonus, its DC with the attribute only. */
function changeSpell(item: NamedText, change: Changes, dcOf: (school: string) => number) {
  const school = schoolOf(item.name);
  const mod = change.of(change.attributes(school));
  const text = addToDC(
    changeHit(item.text, (bonus) => bonus + mod + change.skill(school)),
    mod,
  );
  // Command Creature: "according to your conjuration spell save dc".
  return {
    ...item,
    text: text.replace(/\bspell save dc\b(?! \()/i, (m) => `${m} (DC ${dcOf(school)})`),
  };
}

/** The template with the race and sex: the one function that turns both into the block. */
export function racedBlock(
  block: EnemyBlock,
  race: Race,
  sex: Sex,
  data: Pick<NpcRaceData, 'classes' | 'skills'>,
): EnemyBlock {
  const modifiers: Modifier[] = raceModifiers(race, sex);
  const old = Object.fromEntries(block.attributes.map((a) => [a.id, a.score])) as Scores;
  const scores = { ...old };
  for (const m of modifiers) if (m.type === 'attribute') scores[m.attribute] += m.value;
  for (const id of Object.keys(scores) as AttributeId[]) {
    scores[id] = Math.min(30, Math.max(1, scores[id]));
  }
  const mod = (id: AttributeId) => attributeModifier(scores[id]);
  const delta = (id: AttributeId) => mod(id) - attributeModifier(old[id]);
  const change: Changes = {
    of: (attributes) =>
      Math.max(...attributes.map(mod)) -
      Math.max(...attributes.map((a) => attributeModifier(old[a]))),
    skill: (name) =>
      modifiers.reduce((n, m) => (m.type === 'skill' && m.skill === name ? n + m.value : n), 0),
    attributes: (name) =>
      data.skills.skills.find((s) => s.name === name)?.attributes ?? unreadable('a skill', name),
  };
  const percent = modifiers.reduce((n, m) => (m.type === 'magickaPercent' ? n + m.value : n), 0);

  // Class hit die maximum + Str and End mods at level 1, then half the die + 1 + End mod for
  // each level after (Bestiary, p. 91): only the mods change.
  const health = Math.max(1, block.health + delta('strength') + block.level * delta('endurance'));
  const magicka = npcMagicka(block.level, scores.intelligence, percent);
  const fatigue = Math.max(
    5,
    8 + mod('strength') + mod('endurance') + mod('agility') + mod('willpower'),
  );
  const monk = block.traits.some((t) => t.name === 'Disciplined Breath');
  const speed = `${movement(mod('speed')) + (monk ? MONK_MOVEMENT : 0)} ft${
    monk ? ' (Disciplined Breath included)' : ''
  }`;

  const armor = armorOf(block.acText);
  const ac =
    block.ac + armor.attributes.reduce((n, a) => n + delta(a), 0) + change.skill(armor.skill);

  const saves = Object.entries(listedSaves(block.saves))
    .map(([id, bonus]) => `${capital(id)} ${formatBonus(bonus + delta(id as AttributeId))}`)
    .join(', ');
  const skills = listedSkills(block.skills)
    .map(({ name, bonus }) => {
      const by = change.of(change.attributes(name)) + change.skill(name);
      return `${name} ${formatBonus(bonus + by)}`;
    })
    .join(', ');

  /** A spell save DC: from a spell the block lists, else 8 + Prof (a class school) + mod. */
  const cls = data.classes.classes.find((c) => c.name === block.classLine);
  const schoolDC = (school: string): number => {
    const attribute = change.attributes(school)[0];
    for (const spell of block.spells) {
      if (schoolOf(spell.name) !== school) continue;
      const rolls = parseRollText(spell.text);
      if (rolls.save) return rolls.save.dc + delta(attribute);
      if (rolls.hit) return 8 + rolls.hit.bonus + delta(attribute);
    }
    const proficient =
      (cls?.magicSchools as readonly string[] | undefined)?.includes(school) ||
      block.traits.some((t) => new RegExp(`gain proficiency in[^.]*\\b${school}\\b`).test(t.text));
    return 8 + (proficient ? block.proficiency : 0) + mod(attribute);
  };

  // Bite and Claws: proficient with unarmed strikes by class; common folk are ("Untrained").
  const unarmedProficient = cls
    ? cls.weaponProficiencies.some((w) => w.skill === HAND_TO_HAND)
    : block.traits.some((t) => t.text.includes('unarmed strikes'));
  const unarmedHit =
    Math.max(...change.attributes(HAND_TO_HAND).map(mod)) +
    (unarmedProficient ? block.proficiency : 0) +
    change.skill(HAND_TO_HAND);
  const unarmed = race.traits.flatMap((t) =>
    (t.effect.modifiers ?? []).flatMap((m): NamedText[] =>
      m.type === 'unarmedAttack'
        ? [racialAttack(m.label, m.dice, mod(m.attribute), unarmedHit)]
        : [],
    ),
  );

  const defense = (kind: DefenseKind, list: readonly string[]): StatDefense[] =>
    list.flatMap((text) => {
      const to = defenseDamageType(text);
      return to ? [{ defense: kind, to, normalWeaponsOnly: false }] : [];
    });
  const both = (label: string, list: readonly string[]): StatLine => ({
    label,
    text: [block.lines.find((l) => l.label === label)?.text, ...list].filter(Boolean).join(', '),
  });
  const night = race.traits.find((t) => /night vision/i.test(t.text));
  const reach = night && /(\d+) ft/.exec(night.text)?.[1];
  const lines = [
    { label: 'Saving Throws', text: saves },
    { label: 'Skills', text: skills },
    both('Immunities', race.immunities),
    both('Resistances', race.resistances),
    both('Weaknesses', race.weaknesses),
    both('Senses', night ? [`night vision${reach ? ` ${reach} ft` : ''}`] : []),
    // Languages and passive Perception (Luck, which no race changes) stay.
    ...block.lines.filter((l) => ['Languages', 'Passive Perception'].includes(l.label)),
  ].filter((l) => l.text);

  return {
    ...block,
    key: withRaceKey(block.key, { raceId: race.id, sex }),
    name: `${race.name} ${block.name}`,
    typeLine: `Medium humanoid (${sex} ${race.name}), level ${block.level}`,
    classLine:
      block.classLine &&
      (block.classLine.startsWith('no class')
        ? `${race.name}, ${block.classLine}`
        : `${race.name} ${block.classLine}`),
    ac,
    acText: block.acText.replace(/^\d+/, String(ac)),
    health,
    healthText: String(health),
    magicka: String(magicka),
    fatigue,
    speed,
    attributes: attributesOf({ attributeOrder: block.attributes.map((a) => a.id) }, scores),
    lines,
    saves: saves || null,
    skills: skills || null,
    defenses: {
      ...block.defenses,
      damage: [
        ...block.defenses.damage,
        ...defense('immunity', race.immunities),
        ...defense('resistance', race.resistances),
        ...defense('weakness', race.weaknesses),
      ],
    },
    racialTraits: race.traits.map((t) => racialTrait(t, block.proficiency, mod, schoolDC)),
    actions: [...block.actions.map((a) => changeAction(a, change)), ...unarmed],
    reactions: block.reactions.map((r) => changeAction(r, change)),
    spells: block.spells.map((s) => changeSpell(s, change, schoolDC)),
    race: raceSaves(race, block.proficiency),
  };
}

function racialAttack(name: string, dice: string, mod: number, hit: number): NamedText {
  const text = `Melee attack: ${formatBonus(hit)} to hit, reach 5 ft. Hit: ${average(dice)} (${dice}) physical damage.`;
  return { name, text: addDamage(text, mod) };
}

function average(dice: string): number {
  const [count, sides] = dice.split('d').map(Number);
  return Math.floor((count * (sides + 1)) / 2);
}

/** "Eye of Fear (once per long rest)" and its text, with the save DC as a number. */
function racialTrait(
  trait: RaceTrait,
  proficiency: number,
  mod: (id: AttributeId) => number,
  schoolDC: (school: string) => number,
): NamedText {
  const dcs = (trait.effect.result ?? []).flatMap((r) => {
    if (r.type !== 'dc') return [];
    const { label, school, attribute } = r.dc;
    if (school) return [` ${label}: DC ${schoolDC(school)}.`];
    if (attribute) return [` ${label}: DC ${8 + proficiency + mod(attribute as AttributeId)}.`];
    return [];
  });
  const uses = trait.uses ? ` (${trait.uses.replace(/^1 per/, 'once per')})` : '';
  return { name: trait.name + uses, text: trait.text + dcs.join('') };
}

function raceSaves(race: Race, proficiency: number): NonNullable<EnemyBlock['race']> {
  const saveHints: NonNullable<EnemyBlock['race']>['saveHints'] = [];
  const notes: string[] = [];
  for (const trait of race.traits) {
    for (const m of trait.effect.modifiers ?? []) {
      if (m.type === 'rollMode' && m.on === 'save') {
        saveHints.push({ mode: m.mode, source: trait.name, situation: m.situation ?? '' });
      }
      if (m.type === 'diseaseSave') {
        notes.push(
          `Against common diseases add ${formatBonus(proficiency)} more (${trait.name}: proficiency)`,
        );
      }
    }
  }
  return { saveHints, saveNotes: notes.length ? { endurance: notes } : {} };
}

/** The search entry of a template with a race: what adding, numbering and initiative use. */
export function racedEntry(entry: BestiaryEntry, block: EnemyBlock, race: Race, sex: Sex) {
  const agility = block.attributes.find((a) => a.id === 'agility')!.score;
  const [template, level] = entry.subtitle.split(' · ');
  const subtitle = `${template} · ${race.name}, ${sex} · ${level}`;
  return {
    ...entry,
    key: block.key,
    name: block.name,
    subtitle,
    typeLine: `Medium humanoid (${sex} ${race.name})`,
    ac: block.ac,
    health: block.health,
    agility,
    initiativeMod: creatureInitiativeMod(agility),
    search: fold(`${block.name} ${subtitle} ${entry.type}`),
  };
}

/** The whole Bestiary by key, races included. Each block is worked out once. */
export interface BestiaryBook {
  /** The searchable list, without races. */
  entries: BestiaryEntry[];
  /** The ten races for the select. */
  races: Race[];
  entry(key: string): BestiaryEntry | null;
  block(key: string): EnemyBlock | null;
}

export function bestiaryBook(creatures: CreaturesData, data: NpcRaceData): BestiaryBook {
  const entries = bestiaryEntries(creatures);
  const byKey = new Map<string, BestiaryEntry | null>(entries.map((e) => [e.key, e]));
  const blocks = new Map<string, EnemyBlock | null>();

  const raceOf = (key: string) => {
    const { base, race } = splitRaceKey(key);
    const found = race && data.races.races.find((r) => r.id === race.raceId);
    return found ? { base, race: found, sex: race.sex } : null;
  };

  const build = (key: string): EnemyBlock | null => {
    const raced = raceOf(key);
    if (!raced) return statBlockOf(creatures, key);
    const plain = (base: string) => {
      const b = statBlockOf(creatures, base);
      return b && racedBlock(b, raced.race, raced.sex, data);
    };
    const block = plain(raced.base);
    if (!block) return null;
    // The ranks table shows every rank with this race.
    const template = raced.base.replace(/:\d+$/, '');
    return {
      ...block,
      ranks: block.ranks.map((r, i) => {
        const rank = plain(`${template}:${i}`)!;
        return { ...r, ac: rank.ac, health: rank.health, magicka: Number(rank.magicka) };
      }),
    };
  };

  const block = (key: string) => {
    if (!blocks.has(key)) blocks.set(key, build(key));
    return blocks.get(key)!;
  };

  const entry = (key: string) => {
    if (!byKey.has(key)) {
      const raced = raceOf(key);
      const plain = raced && byKey.get(raced.base);
      const b = plain && block(key);
      byKey.set(key, raced && plain && b ? racedEntry(plain, b, raced.race, raced.sex) : null);
    }
    return byKey.get(key)!;
  };

  return { entries, races: data.races.races, entry, block };
}
