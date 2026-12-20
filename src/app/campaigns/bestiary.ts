/**
 * The Bestiary (creatures.json) as one searchable list of enemies for the DM screen:
 * creatures, every rank of the NPC templates and the named NPCs, with what the search, the
 * results and initiative need. The full stat blocks are built by stat-block.ts.
 */
import { CreatureFamily, CreaturesData, NamedNpc, NpcTemplate } from '../models';
import { creatureInitiativeMod, hasInitiativeAdvantage } from '../rules/creature-initiative';
import { fold } from '../rules/fold';

export type BestiaryKind = 'creature' | 'npc' | 'named';

export const BESTIARY_KINDS: { id: BestiaryKind; label: string }[] = [
  { id: 'creature', label: 'Creatures' },
  { id: 'npc', label: 'NPCs (templates)' },
  { id: 'named', label: 'Named NPCs' },
];

/**
 * The Bestiary's stat-block colour (Morrowind_Bestiary.pdf): creatures by family, people by
 * class, "no class" people slate, the Sixth House sleepers purple, the two gods gold.
 */
export type BestiaryColor =
  | 'beasts'
  | 'goblins'
  | 'undead'
  | 'daedra'
  | 'constructs'
  | 'sixth-house'
  | 'common'
  | 'divine'
  | 'warrior'
  | 'mage'
  | 'thief'
  | 'barbarian'
  | 'sorcerer'
  | 'bard'
  | 'assassin'
  | 'monk'
  | 'archer';

export const BESTIARY_COLORS: readonly BestiaryColor[] = [
  'beasts',
  'goblins',
  'undead',
  'daedra',
  'constructs',
  'sixth-house',
  'common',
  'divine',
  'warrior',
  'mage',
  'thief',
  'barbarian',
  'sorcerer',
  'bard',
  'assassin',
  'monk',
  'archer',
];

/** The book's chapters: six creature families, then the people. */
export const BESTIARY_GROUPS = [
  { id: 'beasts', label: 'Beasts', kind: 'creature' },
  { id: 'goblins', label: 'Goblins', kind: 'creature' },
  { id: 'undead', label: 'Undead', kind: 'creature' },
  { id: 'daedra', label: 'Daedra', kind: 'creature' },
  { id: 'constructs', label: 'Constructs', kind: 'creature' },
  { id: 'sixth-house', label: 'Sixth House', kind: 'creature' },
  { id: 'common-folk', label: 'Common folk', kind: 'npc' },
  { id: 'warriors', label: 'Warriors and soldiers', kind: 'npc' },
  { id: 'thieves', label: 'Thieves, killers and wanderers', kind: 'npc' },
  { id: 'mages', label: 'Mages and priests', kind: 'npc' },
  { id: 'main-quest', label: 'Main quest characters', kind: 'named' },
  { id: 'great-houses', label: 'Great Houses and the Temple', kind: 'named' },
  { id: 'guilds', label: 'Guild masters', kind: 'named' },
] as const satisfies readonly { id: string; label: string; kind: BestiaryKind }[];

export type BestiaryGroup = (typeof BESTIARY_GROUPS)[number]['id'];

const FAMILY_GROUP: Record<CreatureFamily, BestiaryGroup> = {
  Beasts: 'beasts',
  Goblins: 'goblins',
  Undead: 'undead',
  Daedra: 'daedra',
  Dwemer: 'constructs',
  'Sixth House': 'sixth-house',
};
const TEMPLATE_GROUP: Record<NpcTemplate['group'], BestiaryGroup> = {
  Common: 'common-folk',
  Combat: 'warriors',
  Stealth: 'thieves',
  Magic: 'mages',
};
const NAMED_GROUP: Record<NamedNpc['group'], BestiaryGroup> = {
  'Main quest': 'main-quest',
  'Great Houses': 'great-houses',
  Guilds: 'guilds',
};

/** The ten classes as the book's class lines name them. */
const CLASS_NAMES: Record<string, BestiaryColor> = {
  warrior: 'warrior',
  mage: 'mage',
  thief: 'thief',
  barbarian: 'barbarian',
  sorcerer: 'sorcerer',
  bard: 'bard',
  assassin: 'assassin',
  monk: 'monk',
  archer: 'archer',
};

/** Named NPCs whose block isn't in their class's colour (the book's). */
const NAMED_COLORS: Record<string, BestiaryColor> = {
  vivec: 'divine',
  'dagoth-ur': 'divine',
  'yagrum-bagarn': 'common',
};

/**
 * The class a person's class line names ("Wise Woman: Mage (Healer)" → mage), or null
 * ("no class", "last of the Dwemer (corprus)", "Warrior-Poet, god of the Tribunal").
 */
export function npcClassId(classText: string): BestiaryColor | null {
  const main = classText.includes(':') ? classText.split(':')[1] : classText;
  const word = main.trim().split(/\s+/)[0].toLowerCase();
  return CLASS_NAMES[word] ?? null;
}

/** A person's block colour from its class line (and id, for the named exceptions). */
export function npcColor(classText: string, namedId: string | null = null): BestiaryColor {
  if (namedId && NAMED_COLORS[namedId]) return NAMED_COLORS[namedId];
  if (/sixth house sleeper/i.test(classText)) return 'sixth-house';
  return npcClassId(classText) ?? 'common';
}

/** Creature families → colours (the Dwemer family is the book's Constructs chapter). */
export function familyColor(family: CreatureFamily): BestiaryColor {
  return FAMILY_GROUP[family] as BestiaryColor;
}

/** The type filter's people options: classes, no class, other. */
const CLASS_LABEL: Record<string, string> = {
  warrior: 'Warrior',
  mage: 'Mage',
  thief: 'Thief',
  barbarian: 'Barbarian',
  sorcerer: 'Sorcerer',
  bard: 'Bard',
  assassin: 'Assassin',
  monk: 'Monk',
  archer: 'Archer',
};

function npcType(classText: string): string {
  const id = npcClassId(classText);
  if (id) return CLASS_LABEL[id];
  return /^no class/i.test(classText) ? 'No class' : 'Other';
}

export interface BestiaryEntry {
  /** 'creature:<id>', 'npc:<templateId>:<rank index>' or 'named:<id>'. */
  key: string;
  kind: BestiaryKind;
  /** The name enemies get: the creature's, the NPC rank's ("Bandit chief") or the NPC's. */
  name: string;
  /** One line under the name: "Beasts · level 2", "Guard template · level 4". */
  subtitle: string;
  /** The book chapter. */
  group: BestiaryGroup;
  /** Creatures: the book's type ("beast (kwama)"); people: the class ("Warrior", "No class"). */
  type: string;
  /** The stat block's line: "Small beast (kwama)", "Medium humanoid (Dark Elf)". */
  typeLine: string;
  color: BestiaryColor;
  expansion: 'Bloodmoon' | 'Tribunal' | null;
  level: number;
  ac: number;
  health: number;
  agility: number;
  initiativeMod: number;
  advantage: boolean;
  /** Folded name, subtitle and type, for search. */
  search: string;
}

function entry(
  base: Omit<
    BestiaryEntry,
    'level' | 'ac' | 'health' | 'agility' | 'initiativeMod' | 'advantage' | 'search'
  >,
  stats: {
    level: number;
    ac: number;
    health: number;
    attributes: { agility: number };
    traits?: { name: string; text: string }[];
  },
): BestiaryEntry {
  return {
    ...base,
    level: stats.level,
    ac: stats.ac,
    health: stats.health,
    agility: stats.attributes.agility,
    initiativeMod: creatureInitiativeMod(stats.attributes.agility),
    advantage: hasInitiativeAdvantage(stats.traits),
    search: fold(`${base.name} ${base.subtitle} ${base.type}`),
  };
}

/** Every creature, NPC template rank and named NPC, in the book's order. */
export function bestiaryEntries(data: CreaturesData): BestiaryEntry[] {
  return [
    ...data.creatures.map((c) =>
      entry(
        {
          key: `creature:${c.id}`,
          kind: 'creature',
          name: c.name,
          subtitle: `${groupLabel(FAMILY_GROUP[c.family])} · level ${c.level}`,
          group: FAMILY_GROUP[c.family],
          type: c.type,
          typeLine: `${c.size} ${c.type}`,
          color: familyColor(c.family),
          expansion: c.expansion,
        },
        c,
      ),
    ),
    ...data.npcTemplates.flatMap((t) =>
      t.ranks.map((r, i) =>
        entry(
          {
            key: `npc:${t.id}:${i}`,
            kind: 'npc',
            name: r.rank,
            subtitle: `${t.name} template · level ${r.level}`,
            group: TEMPLATE_GROUP[t.group],
            type: npcType(r.class),
            typeLine: `Medium humanoid (${r.race})`,
            color: npcColor(r.class),
            expansion: null,
          },
          r,
        ),
      ),
    ),
    ...data.namedNpcs.map((n) =>
      entry(
        {
          key: `named:${n.id}`,
          kind: 'named',
          name: n.name,
          subtitle: `${n.faction ?? n.group} · level ${n.level}`,
          group: NAMED_GROUP[n.group],
          type: NAMED_COLORS[n.id] === 'divine' ? 'Other' : npcType(n.class),
          typeLine: `Medium humanoid (${n.race})`,
          color: npcColor(n.class, n.id),
          expansion: null,
        },
        n,
      ),
    ),
  ];
}

export function groupLabel(id: BestiaryGroup): string {
  return BESTIARY_GROUPS.find((g) => g.id === id)!.label;
}

export type BestiaryGame = 'base' | 'Tribunal' | 'Bloodmoon';

export interface BestiaryFilters {
  text: string;
  kind: BestiaryKind | '';
  group: BestiaryGroup | '';
  /** An entry's `type`, exactly. */
  type: string;
  levelMin: number | null;
  levelMax: number | null;
  game: BestiaryGame | '';
}

export const NO_FILTERS: BestiaryFilters = {
  text: '',
  kind: '',
  group: '',
  type: '',
  levelMin: null,
  levelMax: null,
  game: '',
};

function gameOf(e: BestiaryEntry): BestiaryGame {
  return e.expansion ?? 'base';
}

/** Entries matching every filter; the text matches every word (accents ignored). */
export function filterBestiary(
  list: readonly BestiaryEntry[],
  filters: Partial<BestiaryFilters>,
): BestiaryEntry[] {
  const f = { ...NO_FILTERS, ...filters };
  const words = fold(f.text).split(/\s+/).filter(Boolean);
  return list.filter(
    (e) =>
      (!f.kind || e.kind === f.kind) &&
      (!f.group || e.group === f.group) &&
      (!f.type || e.type === f.type) &&
      (f.levelMin === null || e.level >= f.levelMin) &&
      (f.levelMax === null || e.level <= f.levelMax) &&
      (!f.game || gameOf(e) === f.game) &&
      words.every((w) => e.search.includes(w)),
  );
}

/** Entries whose name or subtitle has every word of `text` (accents ignored), of `kind`. */
export function searchBestiary(
  list: readonly BestiaryEntry[],
  text: string,
  kind: BestiaryKind | '' = '',
): BestiaryEntry[] {
  return filterBestiary(list, { text, kind });
}

/**
 * The choices the Group and Type selects offer: only what exists under the other choices
 * (Group under the kind; Type under the kind and group), in the book's order.
 */
export function bestiaryOptions(
  list: readonly BestiaryEntry[],
  filters: Partial<BestiaryFilters>,
): {
  groups: { id: BestiaryGroup; label: string }[];
  types: { creature: string[]; people: string[] };
} {
  const f = { ...NO_FILTERS, ...filters };
  const ofKind = list.filter((e) => !f.kind || e.kind === f.kind);
  const present = new Set(ofKind.map((e) => e.group));
  const groups = BESTIARY_GROUPS.filter((g) => present.has(g.id)).map((g) => ({
    id: g.id as BestiaryGroup,
    label: g.label,
  }));
  const ofGroup = ofKind.filter((e) => !f.group || e.group === f.group);
  const unique = (xs: string[]) => [...new Set(xs)];
  return {
    groups,
    types: {
      creature: unique(ofGroup.filter((e) => e.kind === 'creature').map((e) => e.type)),
      people: unique(ofGroup.filter((e) => e.kind !== 'creature').map((e) => e.type)).sort(
        (a, b) => PEOPLE_ORDER.indexOf(a) - PEOPLE_ORDER.indexOf(b),
      ),
    },
  };
}

const PEOPLE_ORDER = ['No class', ...Object.values(CLASS_LABEL), 'Other'];
