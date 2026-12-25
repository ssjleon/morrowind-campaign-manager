/**
 * Custom items made by the DM (models/custom-item.model.ts): the CatalogEntry one works as,
 * the copy "Start from an Armory item" makes, which fields each category asks for, and what
 * is wrong with a half-filled form. Pure.
 *
 * customItemEntry() fills in the same entry fields buildCatalog() does, so deriveSheet, AC,
 * attacks, weight, durability, poisons, Strikes and enchanting need no rules of their own for
 * custom items. fromCatalogEntry() is its opposite: a value the Armory item doesn't have stays
 * null ("none"), never a made-up one (custom-items.spec.ts copies the whole Armory).
 */
import {
  CUSTOM_DESCRIPTION_MAX,
  CUSTOM_NAME_MAX,
  CUSTOM_TEXT_MAX,
  CustomCategory,
  CustomEnchantmentKind,
  CustomItem,
  CustomItemEnchantment,
  CustomToolStats,
  InventoryItem,
  ItemArmorSlot,
  PotionEffect,
  PotionQuality,
  Spell,
  Weapon,
  WeaponsData,
} from '../models';
import { apparatusFor, effectStrength, isHarmful, PotionTable } from './alchemy';
import {
  armorSlotOf,
  blankEntry,
  CatalogEntry,
  CatalogIndex,
  GRAND_SOUL,
  SLOT_LABEL,
  soulText,
  weaponDamageText,
} from './catalog';
import { parseDice } from './dice-expression';
import { capacityFromQuality, capacityFromRating } from './enchant-capacity';
import {
  brewedEntry,
  customEntry,
  customKey,
  fullChoice,
  readDC,
  scaleFactor,
  totalCost,
} from './enchanting';
import { fold } from './fold';

export const CUSTOM_CATEGORIES: readonly CustomCategory[] = [
  'other',
  'weapon',
  'ammunition',
  'armor',
  'shield',
  'clothing',
  'potion',
  'poison',
  'ingredient',
  'scroll',
  'tool',
];

export const CUSTOM_CATEGORY_LABEL: Record<CustomCategory, string> = {
  other: 'Quest & other items',
  weapon: 'Weapon',
  ammunition: 'Ammunition',
  armor: 'Armor',
  shield: 'Shield',
  clothing: 'Clothing and jewelry',
  potion: 'Potion',
  poison: 'Poison',
  ingredient: 'Ingredient',
  scroll: 'Scroll',
  tool: 'Tool',
};

export const WEAPON_PROPERTIES = [
  'Light',
  'Keen',
  'Versatile',
  'Reach',
  'Loading',
  'Tool',
  'Ammunition',
  'Thrown',
] as const;

/** Categories that can carry an enchantment. */
const ENCHANTABLE: ReadonlySet<CustomCategory> = new Set([
  'weapon',
  'ammunition',
  'armor',
  'shield',
  'clothing',
]);

export function isThrown(item: CustomItem): boolean {
  return item.category === 'weapon' && item.stats.properties.includes('Thrown');
}

/** Pieces that are used up one by one: arrows, bolts and thrown weapons. */
function isSpentOnUse(item: CustomItem): boolean {
  return item.category === 'ammunition' || isThrown(item);
}

// ---------------------------------------------------------------- the entry

export interface CustomContext {
  /** The Armory: an enchantment copied from it, and what a material can hold. */
  catalog: CatalogIndex;
  spellsById: ReadonlyMap<string, Spell>;
}

/** What an Armory item of that material can hold (rules/enchant-capacity.ts); Novice if none. */
function materialCapacity(material: string | null, catalog: CatalogIndex): number {
  if (material) {
    for (const e of catalog.values()) {
      if (e.enchantCapacity !== null && e.skill && e.material === material)
        return e.enchantCapacity;
    }
  }
  return 1;
}

/** Everything the category gives the entry, before any enchantment. */
function plainEntry(item: CustomItem, id: string, ctx: CustomContext): CatalogEntry {
  const base: CatalogEntry = {
    ...blankEntry(id, item.name, item.category),
    price: item.price,
    weight: item.weight,
    rarity: 'common',
    keyStat: '',
    description: item.description || null,
  };
  switch (item.category) {
    case 'weapon': {
      const s = item.stats;
      const weapon: Weapon = {
        id,
        name: item.name,
        type: s.type,
        material: s.material ?? '',
        skill: s.skill,
        damageDie: s.damageDie,
        materialBonus: s.materialBonus,
        versatileDie: s.versatileDie,
        hands: s.hands,
        properties: s.properties,
        silverGrade: s.silverGrade,
        range: s.range,
        damageAttribute: s.damageAttribute,
        weight: item.weight ?? 0,
        durability: s.durability,
        price: item.price ?? 0,
        source: 'Morrowind',
        priceAdjusted: false,
      };
      return {
        ...base,
        stackable: isThrown(item),
        keyStat: weaponDamageText(weapon),
        weapon,
        durability: s.durability,
        skill: s.skill,
        material: s.material,
        enchantCapacity: materialCapacity(s.material, ctx.catalog),
        slot: s.hands === 2 ? 'two-handed' : 'one-handed',
      };
    }
    case 'ammunition':
      return {
        ...base,
        keyStat: item.stats.damageBonus,
        skill: 'Marksman',
        slot: item.stats.kind,
        material: item.stats.material,
        silverGrade: item.stats.silverGrade,
        enchantCapacity: materialCapacity(item.stats.material, ctx.catalog),
      };
    case 'armor': {
      const s = item.stats;
      const { slot, pieces } = armorSlotOf(s.slot);
      return {
        ...base,
        keyStat: `${s.armorPoints} armor points${pieces === 2 ? ' each' : ''}`,
        armor: {
          slot,
          pieces,
          type: s.type,
          armorPoints: s.armorPoints,
          ...(s.slot === 'gauntlet-right' ? { rightOnly: true as const } : {}),
          ...(slot === 'helm' ? { open: s.open ?? false } : {}),
        },
        durability: s.durability,
        armorType: s.type,
        slot: pieces === 2 ? 'Gauntlets (pair)' : SLOT_LABEL[slot],
        material: s.material,
        armorRating: s.rating,
        enchantCapacity: s.rating === null ? null : capacityFromRating(s.rating),
      };
    }
    case 'shield': {
      const s = item.stats;
      return {
        ...base,
        keyStat: `+${s.ac} AC`,
        shield: { type: s.type, ac: s.ac },
        durability: s.durability,
        armorType: s.type,
        slot: s.tower ? 'Tower shield' : 'Shield',
        material: s.material,
        armorRating: s.rating,
        enchantCapacity: s.rating === null ? null : capacityFromRating(s.rating),
      };
    }
    case 'clothing':
      return {
        ...base,
        keyStat: 'plain',
        clothingSlot: item.stats.slot,
        slot: item.stats.slot,
        quality: item.stats.quality,
        enchantCapacity: capacityFromQuality(item.stats.quality),
      };
    case 'potion':
    case 'poison': {
      const { quality, effects } = item.stats;
      return {
        ...base,
        keyStat: effects.map((e) => [e.effect, e.strength].filter(Boolean).join(' ')).join(', '),
        quality,
        potion: { quality, poison: item.category === 'poison', effects },
      };
    }
    case 'ingredient':
      return {
        ...base,
        // What the character learned is kept by id: the same for every stack of this item.
        id: ingredientId(item.name, item.stats.effects),
        ingredientEffects: item.stats.effects,
        where: item.stats.where,
      };
    case 'scroll': {
      const s = item.stats;
      const spell = ctx.spellsById.get(s.spellId);
      const full = spell ? fullChoice(spell, 'scroll') : null;
      const scaled = !!full && (full.magnitude !== s.magnitude || full.duration !== s.duration);
      return {
        ...base,
        keyStat: spell ? `${spell.level} ${spell.school}` : 'scroll',
        school: spell?.school ?? null,
        spellLevel: spell?.level ?? null,
        scroll: {
          spellId: s.spellId,
          readDC: readDC(spell?.levelRank ?? 1),
          saveDC: s.saveDC,
          spellAttack: s.spellAttack,
          ...(scaled
            ? { spells: [{ spellId: s.spellId, magnitude: s.magnitude, duration: s.duration }] }
            : {}),
        },
      };
    }
    case 'tool':
      return { ...base, ...toolFields(item.stats) };
    case 'other':
      return { ...base, keyStat: item.stats.questItem ? 'quest item' : '' };
  }
}

function toolFields(stats: CustomToolStats): Partial<CatalogEntry> {
  switch (stats.tool) {
    case 'apparatus': {
      const apparatus = apparatusFor(stats.apparatus, stats.grade);
      return {
        apparatus,
        keyStat: 'alchemy apparatus' + (apparatus?.bonus ? ` +${apparatus.bonus}` : ''),
        slot: 'alchemy apparatus',
        quality: stats.grade,
      };
    }
    case 'lockpick':
    case 'probe':
      return {
        keyStat: stats.always
          ? `${stats.tool}, always succeeds`
          : `${stats.tool} ${stats.bonus >= 0 ? '+' : ''}${stats.bonus}`,
        slot: stats.tool,
        pick: {
          bonus: stats.bonus,
          uses: stats.uses,
          ...(stats.always ? { always: true as const } : {}),
        },
      };
    case 'repair tool':
      return {
        keyStat: 'repair tool',
        slot: 'repair tool',
        repairTool: { multiplier: stats.multiplier, uses: stats.uses },
      };
    case 'soul gem': {
      const capacity = stats.holdsUpTo ?? GRAND_SOUL;
      return {
        keyStat: soulText(capacity),
        slot: 'soul gem',
        soulCapacity: capacity,
        ...(stats.holdsUpTo === null ? { noSoulLimit: true as const } : {}),
        reusableGem: stats.reusable,
      };
    }
  }
}

/** "custom-ingredient:netch-berry-levitate-..." (name and effects). */
export function ingredientId(name: string, effects: readonly string[]): string {
  const slug = fold([name, ...effects].join(' '))
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  return `custom-ingredient:${slug}`;
}

/** The catalog entry a custom item shows and works as, on the sheet and in the DM's forms. */
export function customItemEntry(item: CustomItem, id: string, ctx: CustomContext): CatalogEntry {
  const plain = plainEntry(item, id, ctx);
  const e = item.enchantment;
  if (!e || !ENCHANTABLE.has(item.category)) return plain;
  const enchantment =
    e.from === 'armory'
      ? (ctx.catalog.get(e.itemId)?.enchantment ?? null)
      : customEntry(plain, '', item.name, e, ctx.spellsById).enchantment;
  // Its Armory enchantment isn't loaded (yet): never let it be enchanted a second time.
  if (!enchantment) return { ...plain, enchantCapacity: null };
  // Enchanted stars, knives and darts are ammunition in the Armory: one piece per strike.
  const spent = isSpentOnUse(item) && enchantment.kind === 'strikes';
  return {
    ...plain,
    category: spent ? 'ammunition' : plain.category,
    enchantCapacity: null,
    keyStat: item.category === 'clothing' ? enchantment.kind : plain.keyStat,
    enchantment: spent ? { ...enchantment, uses: 1, charge: null, costPerUse: null } : enchantment,
  };
}

/**
 * The catalog with an entry for every item that isn't in the Armory as it is: items the
 * player enchanted or brewed, and the DM's custom items (also when the player enchanted one
 * afterwards). Key customKey(id); entryOf() (rules/equipment.ts) picks it.
 */
export function withCustomEntries(
  catalog: CatalogIndex,
  items: readonly (InventoryItem & { id: string })[],
  spellsById: ReadonlyMap<string, Spell>,
): CatalogIndex {
  const made = items.filter((i) => i.custom || ((i.customEnchantment || i.brew) && i.customName));
  if (!made.length) return catalog;
  const map = new Map(catalog);
  for (const item of made) {
    const key = customKey(item.id);
    if (item.brew) {
      map.set(key, brewedEntry(item.id, item.customName!, item.brew));
      continue;
    }
    const base = item.custom
      ? customItemEntry(item.custom, key, { catalog, spellsById })
      : catalog.get(item.catalogId);
    if (!base) continue;
    map.set(
      key,
      item.customEnchantment && item.customName
        ? customEntry(base, item.id, item.customName, item.customEnchantment, spellsById)
        : base,
    );
  }
  return map;
}

// ---------------------------------------------------------------- starting an item

const EMPTY = { name: '', description: '', weight: null, price: null, enchantment: null };

/**
 * An empty form for a category. Numbers that must be filled in start as NaN (shown empty),
 * so nothing is suggested that nobody chose. Scrolls start at the book's DC 13 / +5.
 */
export function blankCustomItem(category: CustomCategory, questItem = true): CustomItem {
  switch (category) {
    case 'weapon':
      return {
        ...EMPTY,
        category,
        stats: {
          type: '',
          skill: 'Long Blade',
          damageDie: '',
          material: null,
          materialBonus: 0,
          versatileDie: null,
          hands: 1,
          properties: [],
          range: null,
          damageAttribute: null,
          silverGrade: false,
          durability: null,
        },
      };
    case 'ammunition':
      return {
        ...EMPTY,
        category,
        stats: { kind: 'Arrow', damageBonus: '+0', material: null, silverGrade: false },
      };
    case 'armor':
      return {
        ...EMPTY,
        category,
        stats: {
          slot: 'cuirass',
          type: 'Light',
          armorPoints: NaN,
          material: null,
          rating: null,
          durability: null,
        },
      };
    case 'shield':
      return {
        ...EMPTY,
        category,
        stats: {
          type: 'Light',
          ac: NaN,
          tower: false,
          material: null,
          rating: null,
          durability: null,
        },
      };
    case 'clothing':
      return { ...EMPTY, category, stats: { slot: 'ring', quality: null } };
    case 'potion':
    case 'poison':
      return { ...EMPTY, category, stats: { quality: null, effects: [] } };
    case 'ingredient':
      return { ...EMPTY, category, stats: { effects: [''], where: null } };
    case 'scroll':
      return {
        ...EMPTY,
        category,
        stats: { spellId: '', magnitude: null, duration: null, saveDC: 13, spellAttack: 5 },
      };
    case 'tool':
      return { ...EMPTY, category, stats: blankTool('lockpick') };
    case 'other':
      return { ...EMPTY, category, stats: { questItem, text: '' } };
  }
}

export function blankTool(tool: CustomToolStats['tool']): CustomToolStats {
  switch (tool) {
    case 'apparatus':
      return { tool, apparatus: 'mortar', grade: 'Apprentice' };
    case 'lockpick':
    case 'probe':
      return { tool, bonus: 0, uses: NaN };
    case 'repair tool':
      return { tool, multiplier: NaN, uses: NaN };
    case 'soul gem':
      return { tool, holdsUpTo: null, reusable: false };
  }
}

/**
 * Picking a weapon type fills in what the book gives that type (skill, die, hands,
 * properties, range...). Material, weight, price and durability stay as they are.
 */
export function withWeaponType(
  item: Extract<CustomItem, { category: 'weapon' }>,
  typeName: string,
  weapons: Pick<WeaponsData, 'types' | 'weapons'>,
): CustomItem {
  const type = weapons.types.find((t) => t.name === typeName);
  if (!type) return { ...item, stats: { ...item.stats, type: typeName } };
  const same = weapons.weapons.find((w) => w.type === typeName);
  // The types write "Versatile (1d10)"; the weapons (and the sheet) just "Versatile".
  const properties = type.properties.map((p) => p.replace(/ \(.*$/, ''));
  return {
    ...item,
    stats: {
      ...item.stats,
      type: type.name,
      skill: type.skill,
      damageDie: type.damageDie,
      hands: type.hands,
      properties,
      versatileDie: same?.versatileDie ?? null,
      range: same?.range ?? null,
      damageAttribute: type.damageAttribute,
      durability: properties.includes('Thrown') ? null : item.stats.durability,
    },
  };
}

/** Picking a material fills in its damage bonus and silver grade (weapons). */
export function withWeaponMaterial(
  item: Extract<CustomItem, { category: 'weapon' }>,
  name: string | null,
  weapons: Pick<WeaponsData, 'materials'>,
): CustomItem {
  const found = weapons.materials.find((m) => m.name === name);
  return {
    ...item,
    stats: {
      ...item.stats,
      material: found?.name ?? null,
      ...(found ? { materialBonus: found.damageBonus, silverGrade: found.silverGrade } : {}),
    },
  };
}

/** Every effect the form offers: the potion tables' and the ingredients' (poisons: harmful). */
export function potionEffectNames(
  table: PotionTable,
  ingredientEffects: readonly string[],
  harmfulOnly: boolean,
): string[] {
  const all = new Set([...table.rows.keys(), ...table.single.keys(), ...ingredientEffects]);
  return [...all].filter((e) => !harmfulOnly || isHarmful(e)).sort((a, b) => a.localeCompare(b));
}

/**
 * An effect with the book's strength and duration at the item's quality. Without a quality
 * the book gives no number: they stay empty for the DM to type.
 */
export function tableEffect(
  effect: string,
  quality: PotionQuality | null,
  table: PotionTable,
): PotionEffect {
  const at = quality ? effectStrength(effect, quality, table) : null;
  return {
    effect,
    // Only the type needs one here (as the Armory's cures, which have no quality either).
    quality: quality ?? 'Standard',
    strength: at?.strength ?? null,
    durationRounds: at?.durationRounds ?? null,
    harmful: isHarmful(effect),
  };
}

/** A new quality: effects still at the old one's numbers follow it, edited ones stay. */
export function withPotionQuality(
  item: Extract<CustomItem, { category: 'potion' | 'poison' }>,
  quality: PotionQuality | null,
  table: PotionTable,
): CustomItem {
  const effects = item.stats.effects.map((e) => {
    const before = tableEffect(e.effect, item.stats.quality, table);
    const untouched = before.strength === e.strength && before.durationRounds === e.durationRounds;
    return untouched && quality
      ? tableEffect(e.effect, quality, table)
      : { ...e, quality: quality ?? e.quality };
  });
  return { ...item, stats: { quality, effects } };
}

/**
 * A custom item that starts as an Armory item, with the same stats. What the Armory item
 * doesn't have stays null. Null for Blank Parchment, which has no custom version.
 */
export function fromCatalogEntry(
  entry: CatalogEntry,
  spellsById: ReadonlyMap<string, Spell>,
): CustomItem | null {
  const base = {
    name: entry.name,
    description: [entry.description, entry.note].filter(Boolean).join('\n'),
    weight: entry.weight,
    price: entry.price,
    enchantment: entry.enchantment ? ({ from: 'armory', itemId: entry.id } as const) : null,
  };
  const w = entry.weapon;
  if (w) {
    const material = w.material === 'Artifact' ? null : w.material;
    return {
      ...base,
      category: 'weapon',
      stats: {
        type: w.type,
        skill: w.skill,
        damageDie: w.damageDie,
        material,
        materialBonus: w.materialBonus,
        versatileDie: w.versatileDie,
        hands: w.hands,
        properties: w.properties.map((p) => p.replace(/ \(.*$/, '')),
        range: w.range,
        damageAttribute: w.damageAttribute,
        silverGrade: w.silverGrade,
        durability: entry.durability,
      },
    };
  }
  switch (entry.category) {
    case 'ammunition':
      return {
        ...base,
        category: 'ammunition',
        stats: {
          kind: entry.slot === 'Bolt' ? 'Bolt' : 'Arrow',
          damageBonus: entry.keyStat,
          material: entry.material,
          silverGrade: entry.silverGrade ?? false,
        },
      };
    case 'armor': {
      const a = entry.armor!;
      const slot: ItemArmorSlot =
        a.pieces === 2 ? 'gauntlets' : a.rightOnly ? 'gauntlet-right' : a.slot;
      return {
        ...base,
        category: 'armor',
        stats: {
          slot,
          ...(slot === 'helm' ? { open: a.open ?? false } : {}),
          type: a.type,
          armorPoints: a.armorPoints,
          material: entry.material,
          rating: entry.armorRating,
          durability: entry.durability,
        },
      };
    }
    case 'shield':
      return {
        ...base,
        category: 'shield',
        stats: {
          type: entry.shield!.type,
          ac: entry.shield!.ac,
          tower: entry.slot === 'Tower shield',
          material: entry.material,
          rating: entry.armorRating,
          durability: entry.durability,
        },
      };
    case 'clothing':
      return {
        ...base,
        category: 'clothing',
        stats: {
          slot: entry.clothingSlot!,
          quality: entry.quality as 'Common' | null,
        },
      };
    case 'potion':
    case 'poison':
      return {
        ...base,
        category: entry.category,
        stats: {
          quality: entry.potion!.quality,
          effects: entry.potion!.effects.map((e) => ({ ...e })),
        },
      };
    case 'ingredient':
      return {
        ...base,
        category: 'ingredient',
        stats: { effects: [...entry.ingredientEffects!], where: entry.where },
      };
    case 'scroll': {
      const s = entry.scroll!;
      const spell = spellsById.get(s.spellId);
      const full = spell ? fullChoice(spell, 'scroll') : { magnitude: null, duration: null };
      return {
        ...base,
        category: 'scroll',
        stats: {
          spellId: s.spellId,
          magnitude: full.magnitude,
          duration: full.duration,
          saveDC: s.saveDC,
          spellAttack: s.spellAttack,
        },
      };
    }
    case 'tool': {
      const stats = toolStatsOf(entry);
      return stats && { ...base, category: 'tool', stats };
    }
    default:
      return null;
  }
}

function toolStatsOf(entry: CatalogEntry): CustomToolStats | null {
  if (entry.apparatus) {
    return { tool: 'apparatus', apparatus: entry.apparatus.kind, grade: entry.apparatus.grade };
  }
  if (entry.pick) {
    return { tool: entry.slot === 'probe' ? 'probe' : 'lockpick', ...entry.pick };
  }
  if (entry.repairTool) return { tool: 'repair tool', ...entry.repairTool };
  if (entry.soulCapacity !== null) {
    return {
      tool: 'soul gem',
      holdsUpTo: entry.noSoulLimit ? null : entry.soulCapacity,
      reusable: entry.reusableGem,
    };
  }
  return null;
}

// ---------------------------------------------------------------- the form

export type CustomField =
  | 'questItem'
  | 'text'
  | 'weaponType'
  | 'weaponSkill'
  | 'damageDie'
  | 'weaponMaterial'
  | 'materialBonus'
  | 'hands'
  | 'properties'
  | 'versatileDie'
  | 'range'
  | 'damageAttribute'
  | 'silverGrade'
  | 'ammoKind'
  | 'damageBonus'
  | 'armorSlot'
  | 'openHelm'
  | 'armorType'
  | 'armorPoints'
  | 'shieldAc'
  | 'tower'
  | 'material'
  | 'rating'
  | 'durability'
  | 'clothingSlot'
  | 'clothingQuality'
  | 'potionQuality'
  | 'potionEffects'
  | 'poisonDC'
  | 'ingredientEffects'
  | 'where'
  | 'spell'
  | 'saveDC'
  | 'spellAttack'
  | 'tool'
  | 'apparatus'
  | 'bonus'
  | 'multiplier'
  | 'uses'
  | 'soulLimit'
  | 'reusable'
  | 'enchantment';

/** The fields the form shows, besides name, description, weight and price (always there). */
export function customFields(item: CustomItem): CustomField[] {
  switch (item.category) {
    case 'weapon': {
      const has = (p: string) => item.stats.properties.includes(p);
      return [
        'weaponType',
        'weaponSkill',
        'damageDie',
        'weaponMaterial',
        'materialBonus',
        'hands',
        'properties',
        ...(has('Versatile') ? (['versatileDie'] as const) : []),
        ...(has('Thrown') || has('Ammunition') ? (['range'] as const) : []),
        'damageAttribute',
        'silverGrade',
        // Thrown weapons are used up with each throw: they have no durability.
        ...(has('Thrown') ? [] : (['durability'] as const)),
        'enchantment',
      ];
    }
    case 'ammunition':
      return ['ammoKind', 'damageBonus', 'weaponMaterial', 'silverGrade', 'enchantment'];
    case 'armor':
      return [
        'armorSlot',
        ...(item.stats.slot === 'helm' ? (['openHelm'] as const) : []),
        'armorType',
        'armorPoints',
        'material',
        'rating',
        'durability',
        'enchantment',
      ];
    case 'shield':
      return ['armorType', 'shieldAc', 'tower', 'material', 'rating', 'durability', 'enchantment'];
    case 'clothing':
      return ['clothingSlot', 'clothingQuality', 'enchantment'];
    case 'potion':
      return ['potionQuality', 'potionEffects'];
    case 'poison':
      return ['potionQuality', 'poisonDC', 'potionEffects'];
    case 'ingredient':
      return ['ingredientEffects', 'where'];
    case 'scroll':
      return ['spell', 'saveDC', 'spellAttack'];
    case 'tool':
      switch (item.stats.tool) {
        case 'apparatus':
          return ['tool', 'apparatus'];
        case 'lockpick':
        case 'probe':
          return ['tool', 'bonus', 'uses'];
        case 'repair tool':
          return ['tool', 'multiplier', 'uses'];
        case 'soul gem':
          return ['tool', 'soulLimit', 'reusable'];
      }
      break;
    case 'other':
      return ['questItem', 'text'];
  }
}

/** The enchantment kinds an item can have, following kindOptions() for players' items. */
export function customEnchantmentKinds(item: CustomItem): CustomEnchantmentKind[] {
  if (isSpentOnUse(item)) return ['strikes'];
  if (item.category === 'weapon') return ['strikes', 'used'];
  return ENCHANTABLE.has(item.category) ? ['used', 'constant'] : [];
}

/** Whether an Armory item's enchantment can be copied onto this item. */
export function armoryEnchantmentFits(item: CustomItem, entry: CatalogEntry): boolean {
  if (!entry.enchantment) return false;
  if (isSpentOnUse(item)) return entry.category === 'ammunition';
  return entry.category === item.category;
}

/** Why this spell can't be on the item as this kind, or null (as spellFitProblem()). */
export function customSpellProblem(spell: Spell, kind: CustomEnchantmentKind): string | null {
  if (kind === 'constant' && !spell.constant) return 'not a lasting spell on yourself';
  if (kind === 'strikes' && spell.target === 'self') return 'only affects yourself';
  return null;
}

const isInt = (n: number, min: number, max: number) => Number.isInteger(n) && n >= min && n <= max;

function diceOk(text: string): boolean {
  try {
    const d = parseDice(text);
    return d.count >= 1 && d.count <= 20 && d.sides >= 2 && d.sides <= 100;
  } catch {
    return false;
  }
}

/** What is missing or wrong, in the form's order; empty when the item can be saved. */
export function customItemProblems(item: CustomItem, ctx: CustomContext): string[] {
  const out: string[] = [];
  const check = (ok: boolean, problem: string) => {
    if (!ok) out.push(problem);
  };
  const name = item.name.trim();
  check(!!name, 'Give the item a name');
  check(name.length <= CUSTOM_NAME_MAX, `Keep the name to ${CUSTOM_NAME_MAX} characters`);
  check(
    item.description.length <= CUSTOM_DESCRIPTION_MAX,
    `Keep the description to ${CUSTOM_DESCRIPTION_MAX} characters`,
  );
  check(
    item.weight === null || (item.weight >= 0 && item.weight <= 10_000),
    'Weight: 0 to 10,000 pounds, or empty for none',
  );
  check(
    item.price === null || isInt(item.price, 0, 1_000_000),
    'Value: whole gold from 0 to 1,000,000, or empty for none',
  );
  const durability = (d: number | null) =>
    check(d === null || isInt(d, 1, 10_000), 'Durability: 1 to 10,000, or empty for none');
  const rating = (r: number | null) =>
    check(r === null || isInt(r, 1, 8), 'Material rating: 1 to 8, or empty for none');
  switch (item.category) {
    case 'weapon': {
      const s = item.stats;
      check(!!s.type, 'Pick a weapon type');
      check(diceOk(s.damageDie), 'Damage: dice such as 1d8');
      check(isInt(s.materialBonus, -20, 20), 'Damage bonus: a whole number from -20 to 20');
      if (s.properties.includes('Versatile'))
        check(!!s.versatileDie && diceOk(s.versatileDie), 'Two-handed damage: dice such as 1d10');
      if (s.properties.includes('Thrown') || s.properties.includes('Ammunition'))
        check(
          !!s.range && isInt(s.range.normal, 5, 5000) && isInt(s.range.long, s.range.normal, 5000),
          'Range: normal and long range in feet',
        );
      if (!isThrown(item)) durability(s.durability);
      break;
    }
    case 'ammunition':
      check(
        !!item.stats.damageBonus.trim() && item.stats.damageBonus.length <= 40,
        'Damage bonus: such as +1',
      );
      break;
    case 'armor':
      check(isInt(item.stats.armorPoints, 0, 1000), 'Armor points: a whole number from 0');
      rating(item.stats.rating);
      durability(item.stats.durability);
      break;
    case 'shield':
      check(isInt(item.stats.ac, 0, 20), 'Shield AC: a whole number from 0 to 20');
      rating(item.stats.rating);
      durability(item.stats.durability);
      break;
    case 'potion':
    case 'poison': {
      const { quality, effects } = item.stats;
      if (item.category === 'poison') {
        check(!!quality, 'Pick a quality: a poison’s save DC follows it');
        check(effects.length > 0, 'Add at least one effect');
      }
      check(effects.length <= 8, 'At most 8 effects');
      check(
        effects.every((e) => !!e.effect),
        'Pick every effect, or remove the empty ones',
      );
      check(
        effects.every((e) => (e.strength ?? '').length <= 40),
        'Keep an effect’s strength to 40 characters',
      );
      check(
        effects.every((e) => e.durationRounds === null || isInt(e.durationRounds, 1, 10_000)),
        'Rounds: a whole number from 1, or empty when it works at once',
      );
      if (item.category === 'poison')
        check(
          effects.every((e) => e.harmful),
          'A poison only has harmful effects',
        );
      break;
    }
    case 'ingredient': {
      const e = item.stats.effects;
      check(e.length >= 1 && e.length <= 4 && e.every(Boolean), 'Pick 1 to 4 effects');
      check((item.stats.where ?? '').length <= 200, 'Keep where it is found to 200 characters');
      break;
    }
    case 'scroll': {
      const s = item.stats;
      const spell = ctx.spellsById.get(s.spellId);
      check(!!spell, 'Pick a spell');
      if (spell) {
        const f = scaleFactor(
          spell,
          { spellId: s.spellId, magnitude: s.magnitude, duration: s.duration },
          'scroll',
        );
        if ('problem' in f) out.push(f.problem);
      }
      dcProblems(s.saveDC, s.spellAttack, check);
      break;
    }
    case 'tool': {
      const s = item.stats;
      if (s.tool === 'lockpick' || s.tool === 'probe')
        check(isInt(s.bonus, -20, 20), 'Bonus: a whole number from -20 to 20');
      if (s.tool === 'repair tool')
        check(isInt(s.multiplier, 1, 100), 'Multiplier: a whole number from 1 to 100');
      if (s.tool === 'lockpick' || s.tool === 'probe' || s.tool === 'repair tool')
        check(isInt(s.uses, 1, 1000), 'Uses: a whole number from 1');
      if (s.tool === 'soul gem')
        check(
          s.holdsUpTo === null || isInt(s.holdsUpTo, 1, 1000),
          'Holds up to: a soul from 1 to 1000, or empty for no limit',
        );
      break;
    }
    case 'other':
      check(item.stats.text.length <= CUSTOM_TEXT_MAX, `Keep the text to ${CUSTOM_TEXT_MAX}`);
      break;
  }
  if (item.enchantment) out.push(...enchantmentProblems(item, item.enchantment, ctx));
  return out;
}

function dcProblems(dc: number, attack: number, check: (ok: boolean, p: string) => void): void {
  check(isInt(dc, 1, 40), 'Save DC: a whole number from 1 to 40');
  check(isInt(attack, -10, 40), 'Spell attack: a whole number from -10 to 40');
}

function enchantmentProblems(
  item: CustomItem,
  e: CustomItemEnchantment,
  ctx: CustomContext,
): string[] {
  if (e.from === 'armory') {
    const source = ctx.catalog.get(e.itemId);
    return source && armoryEnchantmentFits(item, source)
      ? []
      : ['Pick an enchantment that fits this kind of item'];
  }
  const out: string[] = [];
  const check = (ok: boolean, problem: string) => {
    if (!ok) out.push(problem);
  };
  check(customEnchantmentKinds(item).includes(e.kind), 'Pick a kind this item can have');
  const bound = e.spells.map((choice) => ({ spell: ctx.spellsById.get(choice.spellId), choice }));
  check(bound.length >= 1 && bound.every((b) => b.spell), 'Pick the enchantment’s spell');
  check(new Set(e.spells.map((s) => s.spellId)).size === e.spells.length, 'Two different spells');
  for (const { spell, choice } of bound) {
    if (!spell) continue;
    const fit = customSpellProblem(spell, e.kind);
    if (fit) out.push(`${spell.name}: ${fit}`);
    const f = scaleFactor(spell, choice, e.kind);
    if ('problem' in f) out.push(f.problem);
  }
  if (e.kind !== 'constant' && !isSpentOnUse(item)) {
    check(isInt(e.costPerUse, 1, 100_000), 'Cost per use: a whole number from 1');
    check(
      isInt(e.fullCharge, 1, 100_000) && e.fullCharge >= e.costPerUse,
      'Charge: a whole number, at least one use’s cost',
    );
  }
  dcProblems(e.saveDC, e.spellAttack, check);
  return out;
}

/**
 * The item as it is saved or offered: trimmed, and without values its fields no longer show
 * (a thrown weapon's durability, a range without Thrown or Ammunition...). Only call it on an
 * item without problems.
 */
export function cleanCustomItem(item: CustomItem, ctx: CustomContext): CustomItem {
  const base = { ...item, name: item.name.trim(), description: item.description.trim() };
  if (base.category === 'weapon') {
    const s = base.stats;
    const has = (p: string) => s.properties.includes(p);
    base.stats = {
      ...s,
      versatileDie: has('Versatile') ? s.versatileDie : null,
      range: has('Thrown') || has('Ammunition') ? s.range : null,
      durability: has('Thrown') ? null : s.durability,
    };
  }
  const e = base.enchantment;
  if (e?.from === 'spells' && (e.kind === 'constant' || isSpentOnUse(item))) {
    // Always on, or one use per piece: exactly one use's charge, only so the shape is complete.
    const spells = e.spells.flatMap((choice) => {
      const spell = ctx.spellsById.get(choice.spellId);
      return spell ? [{ spell, choice }] : [];
    });
    const cost = totalCost(spells, e.kind);
    const perUse = 'cost' in cost ? cost.cost : 1;
    base.enchantment = { ...e, fullCharge: perUse, costPerUse: perUse };
  }
  return base;
}

/** A ticked quest item: can't be sold or damaged, and Drop asks first. */
export function isQuestItem(item: Pick<InventoryItem, 'custom'>): boolean {
  return item.custom?.category === 'other' && item.custom.stats.questItem;
}
