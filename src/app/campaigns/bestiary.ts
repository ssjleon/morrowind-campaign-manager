/**
 * The Bestiary (creatures.json) as one searchable list of enemies for the DM screen:
 * creatures, every rank of the NPC templates and the named NPCs. Only what initiative
 * needs is kept; the stat blocks stay in the data file.
 */
import { CreaturesData } from '../models';
import { creatureInitiativeMod, hasInitiativeAdvantage } from '../rules/creature-initiative';
import { fold } from '../rules/fold';

export type BestiaryKind = 'creature' | 'npc' | 'named';

export const BESTIARY_KINDS: { id: BestiaryKind; label: string }[] = [
  { id: 'creature', label: 'Creatures' },
  { id: 'npc', label: 'NPCs (templates)' },
  { id: 'named', label: 'Named NPCs' },
];

export interface BestiaryEntry {
  /** 'creature:<id>', 'npc:<templateId>:<rank index>' or 'named:<id>'. */
  key: string;
  kind: BestiaryKind;
  /** The name enemies get: the creature's, the NPC rank's ("Bandit chief") or the NPC's. */
  name: string;
  /** One line under the name: "Beasts · level 2", "Guard template · level 4". */
  subtitle: string;
  level: number;
  agility: number;
  initiativeMod: number;
  advantage: boolean;
  /** Folded name and subtitle, for search. */
  search: string;
}

function entry(
  key: string,
  kind: BestiaryKind,
  name: string,
  subtitle: string,
  stats: {
    level: number;
    attributes: { agility: number };
    traits?: { name: string; text: string }[];
  },
): BestiaryEntry {
  return {
    key,
    kind,
    name,
    subtitle,
    level: stats.level,
    agility: stats.attributes.agility,
    initiativeMod: creatureInitiativeMod(stats.attributes.agility),
    advantage: hasInitiativeAdvantage(stats.traits),
    search: fold(`${name} ${subtitle}`),
  };
}

/** Every creature, NPC template rank and named NPC, in the book's order. */
export function bestiaryEntries(data: CreaturesData): BestiaryEntry[] {
  return [
    ...data.creatures.map((c) =>
      entry(`creature:${c.id}`, 'creature', c.name, `${c.family} · level ${c.level}`, c),
    ),
    ...data.npcTemplates.flatMap((t) =>
      t.ranks.map((r, i) =>
        entry(`npc:${t.id}:${i}`, 'npc', r.rank, `${t.name} template · level ${r.level}`, r),
      ),
    ),
    ...data.namedNpcs.map((n) =>
      entry(`named:${n.id}`, 'named', n.name, `${n.faction ?? n.group} · level ${n.level}`, n),
    ),
  ];
}

/** Entries whose name or subtitle has every word of `text` (accents ignored), of `kind`. */
export function searchBestiary(
  list: readonly BestiaryEntry[],
  text: string,
  kind: BestiaryKind | '' = '',
): BestiaryEntry[] {
  const words = fold(text).split(/\s+/).filter(Boolean);
  return list.filter((e) => (!kind || e.kind === kind) && words.every((w) => e.search.includes(w)));
}
