/**
 * One shape for every Bestiary stat block (creatures.json: creatures, NPC template ranks,
 * named NPCs), as the book lays it out: name, the type line, AC, Health, Magicka, Fatigue,
 * Movement, the eight attributes, the detail lines, traits, actions, reactions, spells,
 * gear and loot. Pure; the DM screen and the read-only view both show it.
 */
import { AttributeId, CreaturesData, NamedText } from '../models';
import { attributeModifier } from '../rules/attribute-modifier';
import { EnemyDefenses, enemyDefenses } from '../rules/enemy-health';
import { proficiencyBonus } from '../rules/proficiency';
import { listedSkills } from '../rules/stat-block-rolls';
import {
  BestiaryColor,
  BestiaryKind,
  familyColor,
  groupLabel,
  npcColor,
  BestiaryGroup,
} from './bestiary';

export interface StatLine {
  label: string;
  text: string;
}

export interface EnemyBlock {
  key: string;
  kind: BestiaryKind;
  name: string;
  color: BestiaryColor;
  expansion: 'Tribunal' | 'Bloodmoon' | null;
  /** The book's chapter. */
  group: string;
  /** "Small beast (kwama), level 1". */
  typeLine: string;
  /** People: "WARRIOR (KNIGHT)" as the book prints it, here in its own case. */
  classLine: string | null;
  description: string;
  level: number;
  proficiency: number;
  ac: number;
  acText: string;
  health: number;
  healthText: string;
  magicka: string | null;
  fatigue: number;
  speed: string;
  attributes: { id: AttributeId; label: string; score: number; mod: number }[];
  /** Saving Throws, Skills, Immunities ... Passive Perception (only the lines it has). */
  lines: StatLine[];
  saves: string | null;
  skills: string | null;
  defenses: EnemyDefenses;
  traits: NamedText[];
  racialTraits: NamedText[];
  actions: NamedText[];
  reactions: NamedText[];
  /** "Fireball (7 magicka, Novice Destruction)" + its text. */
  spells: NamedText[];
  /** Gear and loot: Carries, Soul, Drops, Summoned by. */
  loot: StatLine[];
  /** People: Faction, Services, Covers, Essential. */
  about: StatLine[];
  /** NPC templates: every rank of the template, the shown one marked. */
  ranks: {
    rank: string;
    level: number;
    ac: number;
    health: number;
    magicka: number;
    current: boolean;
  }[];
  /** A template with a race chosen (npc-race.ts): what its race adds to saving throws. */
  race?: {
    /** "against fire spells": the DM's one-click hints on saves. */
    saveHints: { mode: 'advantage' | 'disadvantage'; source: string; situation: string }[];
    /** Notes on one attribute's saves (extra proficiency against common diseases). */
    saveNotes: Partial<Record<AttributeId, string[]>>;
  };
}

const ATTRIBUTE_LABEL: Record<AttributeId, string> = {
  strength: 'STR',
  intelligence: 'INT',
  willpower: 'WIL',
  agility: 'AGI',
  speed: 'SPD',
  endurance: 'END',
  personality: 'PER',
  luck: 'LCK',
};

function line(label: string, text: string | number | null | undefined): StatLine[] {
  return text === null || text === undefined || text === '' ? [] : [{ label, text: String(text) }];
}

export function attributesOf(
  data: Pick<CreaturesData, 'attributeOrder'>,
  scores: Record<AttributeId, number>,
) {
  return data.attributeOrder.map((id) => ({
    id,
    label: ATTRIBUTE_LABEL[id],
    score: scores[id],
    mod: attributeModifier(scores[id]),
  }));
}

/**
 * Passive Perception, as the Bestiary defines it: "10 + Luck mod, plus proficiency if the
 * creature is proficient in Perception". People list it; for creatures the listed Perception
 * skill already holds the mod and proficiency.
 */
function creaturePassive(luck: number, skills: string | null): number {
  const perception = listedSkills(skills).find((s) => s.name === 'Perception');
  return 10 + (perception ? perception.bonus : attributeModifier(luck));
}

/** The stat block for a Bestiary key, or null when the key isn't in the data. */
export function statBlockOf(data: CreaturesData, key: string): EnemyBlock | null {
  const [kind, id, rank, extra] = key.split(':');
  // A key with a race is built by npc-race.ts, from this block.
  if (extra !== undefined) return null;
  if (kind === 'creature') {
    const c = data.creatures.find((x) => x.id === id);
    if (!c) return null;
    return {
      key,
      kind: 'creature',
      name: c.name,
      color: familyColor(c.family),
      expansion: c.expansion,
      group: groupLabel(familyColor(c.family) as BestiaryGroup),
      typeLine: `${c.size} ${c.type}, level ${c.level}`,
      classLine: null,
      description: c.description,
      level: c.level,
      proficiency: proficiencyBonus(c.level),
      ac: c.ac,
      acText: c.acText,
      health: c.health,
      healthText: c.healthText,
      magicka: c.magicka === null ? null : String(c.magicka),
      fatigue: c.fatigue,
      speed: c.speed,
      attributes: attributesOf(data, c.attributes),
      lines: [
        ...line('Saving Throws', c.saves),
        ...line('Skills', c.skills),
        ...line('Immunities', c.immunities),
        ...line('Resistances', c.resistances),
        ...line('Weaknesses', c.weaknesses),
        ...line('Senses', c.senses),
        ...line('Languages', c.languages),
        ...line('Passive Perception', creaturePassive(c.attributes.luck, c.skills)),
      ],
      saves: c.saves,
      skills: c.skills,
      defenses: enemyDefenses(c),
      traits: c.traits ?? [],
      racialTraits: [],
      actions: c.actions,
      reactions: [],
      spells: [],
      loot: [
        ...line('Soul', c.soul),
        ...line('Drops', c.drops),
        ...line(
          'Summoned by',
          c.summonedBy ? `${c.summonedBy}${c.summonLevel ? ` (${c.summonLevel})` : ''}` : null,
        ),
      ],
      about: [],
      ranks: [],
    };
  }
  const template = kind === 'npc' ? data.npcTemplates.find((t) => t.id === id) : undefined;
  const named = kind === 'named' ? data.namedNpcs.find((n) => n.id === id) : undefined;
  const r = template ? template.ranks[Number(rank)] : named;
  if (!r || (template && !Number.isInteger(Number(rank)))) return null;
  const name = template ? template.ranks[Number(rank)].rank : named!.name;
  const color = npcColor(r.class, named?.id ?? null);
  const group = template
    ? {
        Common: 'Common folk',
        Combat: 'Warriors and soldiers',
        Stealth: 'Thieves, killers and wanderers',
        Magic: 'Mages and priests',
      }[template.group]
    : {
        'Main quest': 'Main quest characters',
        'Great Houses': 'Great Houses and the Temple',
        Guilds: 'Guild masters',
      }[named!.group];
  return {
    key,
    kind: template ? 'npc' : 'named',
    name,
    color,
    expansion: null,
    group,
    typeLine: `Medium humanoid (${r.race}), level ${r.level}`,
    classLine: r.class,
    description: template ? template.description : named!.description,
    level: r.level,
    proficiency: proficiencyBonus(r.level),
    ac: r.ac,
    acText: r.acText,
    health: r.health,
    healthText: String(r.health),
    magicka: r.magicka === null ? null : String(r.magicka),
    fatigue: r.fatigue,
    speed: r.speed,
    attributes: attributesOf(data, r.attributes),
    lines: [
      ...line('Saving Throws', r.saves),
      ...line('Skills', r.skills),
      ...line('Immunities', r.immunities),
      ...line('Resistances', r.resistances),
      ...line('Weaknesses', r.weaknesses),
      ...line('Senses', r.senses),
      ...line('Languages', r.languages),
      ...line('Passive Perception', r.passivePerception),
    ],
    saves: r.saves,
    skills: r.skills,
    defenses: enemyDefenses(r),
    traits: r.traits,
    racialTraits: r.racialTraits,
    actions: r.actions,
    reactions: r.reactions,
    spells: r.spells.map(([n, text]) => ({ name: n, text })),
    loot: [
      ...line('Carries', r.gear),
      { label: 'Soul', text: "none: people can't be soul trapped" },
    ],
    about: [
      ...line('Faction', named?.faction),
      ...line('Covers', template?.covers),
      ...line('Services', template ? template.services : named!.services),
      ...line('Essential', named?.essential ? 'Yes: needed for the main quest' : null),
    ],
    ranks: template
      ? template.ranks.map((x, i) => ({
          rank: x.rank,
          level: x.level,
          ac: x.ac,
          health: x.health,
          magicka: x.magicka,
          current: i === Number(rank),
        }))
      : [],
  };
}
