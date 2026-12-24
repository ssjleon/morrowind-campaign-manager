/**
 * Immunities, resistances and weaknesses to damage (Basic Rules): what every source together
 * does to one damage type. `netDefense` is the only place that combines them; the sheet's
 * list per type and `damageTaken` both use it. Pure.
 *
 * Decided with the player (the books only describe single sources, Trollkin and Elfborn):
 * 1. Any immunity: ×0.
 * 2. A Resist spell or potion on someone already resistant makes them immune (Spellbook,
 *    Resist Fire...): two or more resistances, at least one of them from such an effect.
 *    Race, sign and item resistances alone don't stack.
 * 3. Weaknesses − resistances: −1 or less ×½, 0 ×1, 1 ×2, 2 or more ×3 (critical weakness).
 * 4. The Lord's Trollkin (fire only) isn't a weakness in that count: when the net result is
 *    a resistance it cancels one resistance and adds nothing, otherwise it adds half the
 *    character's level after the multiplier.
 */

export const DAMAGE_TYPES = ['physical', 'fire', 'frost', 'shock', 'poison', 'magic'] as const;
export type DamageType = (typeof DAMAGE_TYPES)[number];

export type DefenseKind = 'immunity' | 'resistance' | 'weakness';

/** A defense against a damage type, with where it comes from. */
export interface Defense {
  defense: DefenseKind;
  to: string;
  source: string;
  /** A resistance from a Resist X spell or potion: immunity when already resistant. */
  resistEffect?: boolean;
}

/** The Lord's Trollkin: half the character's level, and its name. */
export interface Trollkin {
  value: number;
  label: string;
}

/**
 * Which damage type a defense's `to` text covers. "magicka (non-elemental)" is magic: spells
 * that aren't fire, frost, shock or poison. "common disease" is not a damage type.
 */
export function defenseDamageType(to: string): DamageType | null {
  const t = to.toLowerCase();
  if (t.startsWith('magic')) return 'magic';
  if (t.startsWith('poison')) return 'poison';
  return (DAMAGE_TYPES as readonly string[]).includes(t) ? (t as DamageType) : null;
}

export type DefenseMultiplier = 0 | 0.5 | 1 | 2 | 3;

export interface NetDefense {
  multiplier: DefenseMultiplier;
  /** Flat damage after the multiplier (Trollkin). */
  bonus: number;
  /** Every defense against the type, so the player can see why. */
  sources: Defense[];
  /** What else shaped the result: the Resist rule, Trollkin. */
  notes: string[];
}

function multiplierOf(net: number): DefenseMultiplier {
  return net <= -1 ? 0.5 : net === 0 ? 1 : net === 1 ? 2 : 3;
}

/** Every source's defenses against one damage type, combined (see the header). */
export function netDefense(
  type: DamageType,
  defenses: readonly Defense[],
  trollkin: Trollkin | null = null,
): NetDefense {
  const sources = defenses.filter((d) => defenseDamageType(d.to) === type);
  const result = (multiplier: DefenseMultiplier, notes: string[] = [], bonus = 0): NetDefense => ({
    multiplier,
    bonus,
    sources,
    notes,
  });

  if (sources.some((d) => d.defense === 'immunity')) return result(0);
  const resistances = sources.filter((d) => d.defense === 'resistance');
  if (resistances.length >= 2 && resistances.some((d) => d.resistEffect)) {
    return result(0, ['a Resist effect on a resistant character gives immunity']);
  }
  const net = sources.length - 2 * resistances.length; // weaknesses − resistances
  if (type !== 'fire' || !trollkin) return result(multiplierOf(net));
  if (net <= -1) {
    return result(multiplierOf(net + 1), [`${trollkin.label} cancels one resistance`]);
  }
  return result(
    multiplierOf(net),
    trollkin.value > 0 ? [`${trollkin.label} +${trollkin.value}`] : [],
    Math.max(0, trollkin.value),
  );
}

const MULTIPLIER_TEXT: Record<DefenseMultiplier, string> = {
  0: '×0',
  0.5: '×½',
  1: '×1',
  2: '×2',
  3: '×3',
};
const MULTIPLIER_NAME: Record<DefenseMultiplier, string> = {
  0: 'immune',
  0.5: 'resistant',
  1: 'normal',
  2: 'weak',
  3: 'critically weak',
};

export function damageTypeLabel(type: DamageType): string {
  return type[0].toUpperCase() + type.slice(1);
}

/** "Fire ×1 + 3 (normal)". */
export function netDefenseTitle(type: DamageType, net: NetDefense): string {
  const bonus = net.bonus ? ` + ${net.bonus}` : '';
  return `${damageTypeLabel(type)} ${MULTIPLIER_TEXT[net.multiplier]}${bonus} (${MULTIPLIER_NAME[net.multiplier]})`;
}

/** Why: "resistance: Dark Elf; weakness: Weakness to Fire spell; Trollkin +3". */
export function netDefenseReason(net: NetDefense): string {
  return [...net.sources.map((d) => `${d.defense}: ${d.source}`), ...net.notes].join('; ');
}

export interface DamageTaken {
  amount: number;
  /** "Fire ×½ (resistant): resistance: Dark Elf"; empty when nothing changed the damage. */
  parts: string[];
}

/** Damage after the defenses against its type; halves round down. */
export function damageTaken(
  amount: number,
  type: DamageType | null,
  defenses: readonly Defense[],
  trollkin: Trollkin | null = null,
): DamageTaken {
  if (!type) return { amount, parts: [] };
  const net = netDefense(type, defenses, trollkin);
  if (!net.sources.length && !net.notes.length) return { amount, parts: [] };
  return {
    amount: Math.floor(amount * net.multiplier) + net.bonus,
    parts: [`${netDefenseTitle(type, net)}: ${netDefenseReason(net)}`],
  };
}

/**
 * Spells that give a defense while they last, for homemade Constant items (the item counts
 * as an item resistance, so Resist X on an item doesn't turn into immunity by itself).
 */
export const SPELL_DEFENSES: Readonly<Record<string, { defense: DefenseKind; to: DamageType }>> = {
  'fire-shield': { defense: 'resistance', to: 'fire' },
  'frost-shield': { defense: 'resistance', to: 'frost' },
  'lightning-shield': { defense: 'resistance', to: 'shock' },
  'resist-fire': { defense: 'resistance', to: 'fire' },
  'resist-frost': { defense: 'resistance', to: 'frost' },
  'resist-shock': { defense: 'resistance', to: 'shock' },
  'resist-poison': { defense: 'resistance', to: 'poison' },
  'resist-magicka': { defense: 'resistance', to: 'magic' },
  flameguard: { defense: 'immunity', to: 'fire' },
  frostguard: { defense: 'immunity', to: 'frost' },
  shockguard: { defense: 'immunity', to: 'shock' },
  poisonguard: { defense: 'immunity', to: 'poison' },
  magickguard: { defense: 'immunity', to: 'magic' },
};
