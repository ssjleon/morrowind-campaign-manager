/**
 * The Armory catalog: weapons.json, armor.json and items.json merged into one list of
 * entries with a common shape, plus search, filters, sorting and paging. Pure (no Angular).
 *
 * Inventory items point at catalog ids (InventoryItem.catalogId):
 * - weapons, ammunition and shields keep their ids from weapons.json / armor.json;
 * - an armor piece is "setId:slot" (the same form items.json uses for `baseItem`);
 * - items.json entries keep their ids.
 * The ids don't collide (checked in catalog.spec.ts).
 *
 * An enchanted item takes its damage, armor points, shield AC and weight from its base
 * item (Armory: "A weapon keeps its base stats from the tables above and adds its
 * enchantment").
 */
import {
  ArmorData,
  ArmorSlot,
  ArmorType,
  ClothingSlot,
  EnchantedSpell,
  EnchantmentKind,
  Item,
  ItemArmorSlot,
  ItemCategory,
  ItemRarity,
  ItemsData,
  PoisonItem,
  PotionEffect,
  PotionItem,
  PotionQuality,
  ItemBound,
  ItemEffect,
  Spell,
  SpellLevel,
  StrikeDamage,
  UsedDice,
  SpellSchool,
  Weapon,
  WeaponSkill,
  WeaponsData,
} from '../models';
import { DefenseKind } from './defenses';
import {
  capacityFromMaterial,
  capacityFromQuality,
  capacityFromRating,
  PARCHMENT_CAPACITY,
} from './enchant-capacity';
import { Apparatus, apparatusOf, isHarmful, isInstant } from './alchemy';
import { fold } from './fold';

/** 'other': "Quest & other items", which only exist as custom items (the Armory has none). */
export type CatalogCategory = ItemCategory | 'other';
export type CatalogRarity = ItemRarity;

/** Display order of the categories (the Armory's category filter). */
export const CATALOG_CATEGORIES: readonly ItemCategory[] = [
  'weapon',
  'ammunition',
  'armor',
  'shield',
  'clothing',
  'potion',
  'poison',
  'ingredient',
  'tool',
  'scroll',
];

export const CATEGORY_LABEL: Record<CatalogCategory, string> = {
  weapon: 'Weapon',
  ammunition: 'Ammunition',
  armor: 'Armor',
  shield: 'Shield',
  clothing: 'Clothing',
  potion: 'Potion',
  poison: 'Poison',
  ingredient: 'Ingredient',
  tool: 'Tool',
  scroll: 'Scroll',
  other: 'Quest & other',
};

/** Items bought and carried as a stack with a quantity. */
const STACKABLE: ReadonlySet<CatalogCategory> = new Set([
  'ammunition',
  'potion',
  'poison',
  'ingredient',
  'tool',
  'scroll',
  'other',
]);

/** Azura's Star "works as a Grand soul gem" (Armory, Soul gems). */
export const GRAND_SOUL = 600;

/** A worn armor item: which slot, how many pieces (2 for a pair), and the stats per piece. */
export interface CatalogArmor {
  slot: ArmorSlot;
  pieces: 1 | 2;
  type: ArmorType | null;
  armorPoints: number;
  /** A single gauntlet made for the right hand (Wraithguard). */
  rightOnly?: true;
  /** Helms only: true for an open one, which Argonians and Khajiit can wear. */
  open?: boolean;
}

export interface CatalogEnchantment {
  kind: EnchantmentKind;
  text: string;
  /** Uses when full; null when it never runs out (constant, "—"). */
  uses: number | null;
  /** Full charge and cost per use (for recharging with a soul gem); null when unknown. */
  charge: number | null;
  costPerUse: number | null;
  /** The book's uses text for unique items, e.g. "10 (40/4)". */
  usesText: string | null;
  saveDC: number | null;
  spellAttack: number | null;
  /** Strikes: the dice rolled on the target on each hit (empty: nothing rolled). */
  strikeDamage: StrikeDamage[] | null;
  /** Used: the dice the effect rolls (empty: nothing rolled). */
  usedDice: UsedDice[] | null;
  /** Constant: damage defenses while worn (Ebony Mail: resistance to fire). */
  defenses: { defense: DefenseKind; to: string }[];
  /** Constant: everything else it does while worn (rules/constant-items.ts). */
  effects: ItemEffect[];
  /** Used: Feather on the user (Feather Ring). */
  carry: { amount: number; rounds: number } | null;
  /** Used: fatigue regained each turn for a few rounds (Merisan Helm). */
  fatigueRegen: { amount: number; rounds: number } | null;
  /** Used: the bound weapon or armor it puts on the user (Demon Tanto, Demon Helm). */
  bound: ItemBound | null;
  /** Used: the Bestiary creatures it summons (Scamp Slinker Belt). */
  summons: { id: string; rounds: number }[];
  /** Used: takes over a creature of at most this level (Amulet of Domination). */
  control: { rounds: number; maxLevel: number } | null;
  /** Homemade and the DM's: the bound spells at the strength and duration chosen. */
  spells: Spell[];
}

/** A potion or poison: what drinking or applying it does. */
export interface CatalogPotion {
  /** null for potions that come in a single quality (cures) or none (drinks). */
  quality: PotionQuality | null;
  /** Every effect harmful: it can coat a melee weapon (Armory, Poisons). */
  poison: boolean;
  /** Empty for drinks and special potions: the description says what they do. */
  effects: PotionEffect[];
  /** Potion of Heroism: fatigue regained each turn for a few rounds. */
  fatigueRegen?: { amount: number; rounds: number };
}

export interface CatalogScroll {
  spellId: string;
  readDC: number;
  saveDC: number;
  spellAttack: number;
  /** A homemade scroll: its spells at the strength and duration the maker chose. */
  spells?: EnchantedSpell[];
}

export interface CatalogEntry {
  id: string;
  name: string;
  category: CatalogCategory;
  /** null when it can't be bought. */
  price: number | null;
  /** Pounds per item; null where the book gives none (counted as 0). */
  weight: number | null;
  /** Plain weapons, armor and shields count as 'common'. */
  rarity: CatalogRarity;
  stackable: boolean;
  /** The one number that matters most: damage, armor points, shield AC, potion strength... */
  keyStat: string;
  /** The plain item an enchanted one is made from, by name. */
  baseName: string | null;
  /** Equips as a weapon with these stats (enchanted weapons: the base weapon's). */
  weapon: Weapon | null;
  armor: CatalogArmor | null;
  shield: { type: ArmorType; ac: number } | null;
  /** Arrows and bolts: silver-grade (a held weapon has its own in `weapon`). */
  silverGrade?: boolean;
  clothingSlot: ClothingSlot | null;
  enchantment: CatalogEnchantment | null;
  scroll: CatalogScroll | null;
  /** Potions, poisons and brewed potions. */
  potion: CatalogPotion | null;
  /**
   * Ingredients: every effect, in order. Which ones a character knows depends on its
   * training and what it learned (rules/alchemy.ts): never show this list as it is.
   */
  ingredientEffects: string[] | null;
  /** Soul gems: the largest soul it holds; null for anything else. */
  soulCapacity: number | null;
  /** Azura's Star: no soul limit is written (it works as a Grand gem). */
  noSoulLimit?: true;
  /** Azura's Star: emptied instead of used up. */
  reusableGem: boolean;
  /**
   * Full durability of a weapon, armor piece or shield (an enchanted one: its base item's);
   * null for thrown weapons, ammunition, artifacts without a base item and everything else.
   */
  durability: number | null;
  /** Alchemy apparatus: what it is and its grade. */
  apparatus: Apparatus | null;
  /**
   * Lockpicks and probes: the bonus and the uses of a new one; `always` needs no roll (the
   * Skeleton Key).
   */
  pick: { bonus: number; uses: number; always?: true } | null;
  /** Repair tools: what an Armorer check is multiplied by, and the uses of a new one. */
  repairTool: { multiplier: number; uses: number } | null;
  /** Armor and shields: the material rating R (an enchanted one: its base item's). */
  armorRating: number | null;
  /**
   * The highest spell level rank (1 Novice ... 5 Master) the item can be enchanted with;
   * null when it can't be (already enchanted, or not an item that takes enchantments).
   */
  enchantCapacity: number | null;
  // Filter fields (null when they don't apply).
  skill: WeaponSkill | null;
  armorType: ArmorType | null;
  slot: string | null;
  material: string | null;
  quality: string | null;
  school: SpellSchool | null;
  spellLevel: SpellLevel | null;
  description: string | null;
  note: string | null;
  where: string | null;
}

export type CatalogIndex = ReadonlyMap<string, CatalogEntry>;

/** An entry with nothing set but its id, name and category. */
export function blankEntry(
  id: string,
  name: string,
  category: CatalogCategory,
): Omit<CatalogEntry, 'price' | 'weight' | 'rarity' | 'keyStat'> {
  return {
    id,
    name,
    category,
    stackable: STACKABLE.has(category),
    baseName: null,
    weapon: null,
    armor: null,
    shield: null,
    clothingSlot: null,
    enchantment: null,
    scroll: null,
    potion: null,
    ingredientEffects: null,
    soulCapacity: null,
    reusableGem: false,
    durability: null,
    apparatus: null,
    pick: null,
    repairTool: null,
    armorRating: null,
    enchantCapacity: null,
    skill: null,
    armorType: null,
    slot: null,
    material: null,
    quality: null,
    school: null,
    spellLevel: null,
    description: null,
    note: null,
    where: null,
  };
}

/** "1d8 + 2", "1d4". */
export function weaponDamageText(weapon: Weapon): string {
  return weapon.materialBonus ? `${weapon.damageDie} + ${weapon.materialBonus}` : weapon.damageDie;
}

/** Charge and cost from a unique item's uses text: "10 (1,500/150)" gives 1500 and 150. */
export function parseUsesText(text: string): { charge: number; costPerUse: number } | null {
  const match = /\(([\d,]+)\s*\/\s*([\d,]+)\)/.exec(text);
  if (!match) return null;
  const num = (s: string) => Number(s.replace(/,/g, ''));
  const charge = num(match[1]);
  const costPerUse = num(match[2]);
  return charge > 0 && costPerUse > 0 ? { charge, costPerUse } : null;
}

function enchantmentOf(item: Item): CatalogEnchantment | null {
  if (!('enchantment' in item) || !item.enchantment) return null;
  const e = item.enchantment;
  const fromText = 'usesText' in e ? parseUsesText(e.usesText) : null;
  return {
    kind: e.kind,
    text: e.text,
    uses: e.uses ?? null,
    charge: 'charge' in e ? e.charge : (fromText?.charge ?? null),
    costPerUse: 'costPerUse' in e ? e.costPerUse : (fromText?.costPerUse ?? null),
    usesText: 'usesText' in e ? e.usesText : null,
    saveDC: e.saveDC ?? null,
    spellAttack: e.spellAttack ?? null,
    strikeDamage: e.kind === 'strikes' ? (e.strikeDamage ?? []) : null,
    usedDice: e.kind === 'used' ? (e.usedDice ?? []) : null,
    defenses: e.defenses ?? [],
    effects: e.effects ?? [],
    carry: e.carry ?? null,
    fatigueRegen: e.fatigueRegen ?? null,
    bound: e.bound ?? null,
    summons: e.summons ?? [],
    control: e.control ?? null,
    spells: [],
  };
}

/** A bought potion or poison's single effect (none for drinks and special potions). */
function potionOf(item: PotionItem | PoisonItem): CatalogPotion {
  const poison = item.category === 'poison';
  const quality = item.quality ?? null;
  const fatigueRegen = item.category === 'potion' ? item.fatigueRegen : undefined;
  if (!item.effect) {
    return { quality, poison, effects: [], ...(fatigueRegen ? { fatigueRegen } : {}) };
  }
  const instant = isInstant(item.effect);
  return {
    quality,
    poison,
    effects: [
      {
        effect: item.effect,
        quality: quality ?? 'Standard',
        strength: item.strength ?? null,
        durationRounds: instant ? null : (item.durationRounds ?? null),
        harmful: poison || isHarmful(item.effect),
      },
    ],
  };
}

/** Pairs and single right gauntlets of items.json, as worn armor. */
export function armorSlotOf(slot: ItemArmorSlot): { slot: ArmorSlot; pieces: 1 | 2 } {
  if (slot === 'gauntlets') return { slot: 'gauntlet', pieces: 2 };
  if (slot === 'gauntlet-right') return { slot: 'gauntlet', pieces: 1 };
  return { slot, pieces: 1 };
}

export const SLOT_LABEL: Record<ArmorSlot, string> = {
  cuirass: 'Cuirass',
  helm: 'Helm',
  pauldron: 'Pauldron',
  gauntlet: 'Gauntlet',
  greaves: 'Greaves',
  boots: 'Boots',
};

function plainEntries(weapons: WeaponsData, armor: ArmorData): CatalogEntry[] {
  const out: CatalogEntry[] = [];
  for (const w of weapons.weapons) {
    out.push({
      ...blankEntry(w.id, w.name, 'weapon'),
      stackable: w.properties.includes('Thrown'),
      price: w.price,
      weight: w.weight,
      rarity: 'common',
      keyStat: weaponDamageText(w),
      weapon: w,
      durability: w.durability,
      skill: w.skill,
      material: w.material,
      enchantCapacity: capacityFromMaterial(w.material, weapons.materials),
      slot: w.hands === 2 ? 'two-handed' : 'one-handed',
    });
  }
  for (const a of weapons.ammunition) {
    out.push({
      ...blankEntry(a.id, a.name, 'ammunition'),
      price: a.price,
      weight: a.weight,
      rarity: 'common',
      keyStat: a.damageBonus,
      silverGrade: a.silverGrade,
      skill: 'Marksman',
      slot: a.kind,
      material: a.name.replace(/ (Arrow|Bolt)$/, ''),
      enchantCapacity: capacityFromMaterial(
        a.name.replace(/ (Arrow|Bolt)$/, ''),
        weapons.materials,
      ),
    });
  }
  for (const set of armor.armorSets) {
    for (const piece of set.pieces) {
      out.push({
        ...blankEntry(`${set.id}:${piece.slot}`, piece.name, 'armor'),
        price: piece.price,
        weight: piece.weight,
        rarity: 'common',
        keyStat: `${piece.armorPoints} armor points`,
        armor: {
          slot: piece.slot,
          pieces: 1,
          type: set.type,
          armorPoints: piece.armorPoints,
          ...(piece.slot === 'helm' ? { open: piece.open ?? false } : {}),
        },
        durability: piece.durability,
        armorType: set.type,
        slot: SLOT_LABEL[piece.slot],
        material: set.name,
        armorRating: set.rating,
        enchantCapacity: capacityFromRating(set.rating),
      });
    }
  }
  for (const s of armor.shields) {
    out.push({
      ...blankEntry(s.id, s.name, 'shield'),
      price: s.price,
      weight: s.weight,
      rarity: 'common',
      keyStat: `+${s.ac} AC`,
      shield: { type: s.type, ac: s.ac },
      durability: s.durability,
      armorType: s.type,
      slot: s.tower ? 'Tower shield' : 'Shield',
      material: s.name.replace(/ (Tower )?Shield$/, ''),
      armorRating: s.rating,
      enchantCapacity: capacityFromRating(s.rating),
    });
  }
  return out;
}

/** An artifact weapon without a base weapon: its type's stats plus its damage bonus. */
function artifactWeapon(item: Item & { category: 'weapon' }, weapons: WeaponsData): Weapon | null {
  const type = weapons.types.find((t) => t.name === item.weaponType);
  if (!type) return null;
  const sameType = weapons.weapons.find((w) => w.type === type.name);
  return {
    id: item.id,
    name: item.name,
    type: type.name,
    material: 'Artifact',
    skill: type.skill,
    damageDie: type.damageDie,
    materialBonus: item.damageBonus ?? 0,
    versatileDie: sameType?.versatileDie ?? null,
    hands: item.enchantment?.effects?.some((e) => e.type === 'oneHanded') ? 1 : type.hands,
    properties: type.properties,
    silverGrade: true,
    range: sameType?.range ?? null,
    damageAttribute: type.damageAttribute,
    weight: item.weight ?? sameType?.weight ?? 0,
    durability: null,
    price: item.price ?? 0,
    source: 'Morrowind',
    priceAdjusted: false,
  };
}

export const soulText = (capacity: number) => `holds up to ${capacity}`;

function itemEntry(
  item: Item,
  plain: ReadonlyMap<string, CatalogEntry>,
  weapons: WeaponsData,
): CatalogEntry {
  const base = blankEntry(item.id, item.name, item.category);
  const common = {
    ...base,
    price: item.price,
    weight: item.weight,
    rarity: ('rarity' in item && item.rarity ? item.rarity : 'common') as CatalogRarity,
    enchantment: enchantmentOf(item),
    where: 'where' in item ? (item.where ?? null) : null,
    note: 'note' in item ? (item.note ?? null) : null,
  };
  switch (item.category) {
    case 'weapon': {
      const from = item.baseItem ? plain.get(item.baseItem) : undefined;
      const weapon = from?.weapon
        ? { ...from.weapon, id: item.id, name: item.name, silverGrade: true }
        : artifactWeapon(item, weapons);
      return {
        ...common,
        weight: item.weight ?? from?.weight ?? null,
        keyStat: weapon ? weaponDamageText(weapon) : '',
        baseName: from?.name ?? item.weaponType ?? null,
        weapon,
        durability: from?.durability ?? null,
        stackable: weapon?.properties.includes('Thrown') ?? false,
        skill: weapon?.skill ?? null,
        material: from?.material ?? weapon?.material ?? null,
        slot: weapon ? (weapon.hands === 2 ? 'two-handed' : 'one-handed') : null,
      };
    }
    case 'ammunition': {
      const from = plain.get(item.baseItem);
      // Enchanted stars, knives and darts are thrown weapons; arrows and bolts aren't held.
      const weapon = from?.weapon
        ? { ...from.weapon, id: item.id, name: item.name, silverGrade: true }
        : null;
      return {
        ...common,
        weight: item.weight ?? from?.weight ?? null,
        keyStat: weapon ? weaponDamageText(weapon) : (from?.keyStat ?? ''),
        silverGrade: item.silverGrade,
        baseName: from?.name ?? null,
        weapon,
        skill: 'Marksman',
        slot: from?.slot ?? (weapon ? weapon.type : null),
        material: from?.material ?? null,
      };
    }
    case 'armor': {
      const from = item.baseItem ? plain.get(item.baseItem) : undefined;
      const { slot, pieces } = armorSlotOf(item.slot);
      const each = pieces === 2 ? ' each' : '';
      // An enchanted piece has its base piece's armor points; artifacts their own.
      const points = from?.armor?.armorPoints ?? item.armorPoints;
      return {
        ...common,
        weight: item.weight ?? (from?.weight != null ? from.weight * pieces : null),
        keyStat: `${points} armor points${each}`,
        baseName: from?.name ?? item.baseNote ?? null,
        armor: {
          slot,
          pieces,
          type: item.armorType,
          armorPoints: points,
          ...(item.slot === 'gauntlet-right' ? { rightOnly: true as const } : {}),
          ...(slot === 'helm' ? { open: from?.armor?.open ?? item.open ?? false } : {}),
        },
        durability: from?.durability ?? item.durability ?? null,
        armorType: item.armorType,
        slot: pieces === 2 ? 'Gauntlets (pair)' : SLOT_LABEL[slot],
        material: from?.material ?? null,
        armorRating: from?.armorRating ?? null,
        enchantCapacity: item.enchantment ? null : (from?.enchantCapacity ?? null),
      };
    }
    case 'shield': {
      const from = item.baseItem ? plain.get(item.baseItem) : undefined;
      return {
        ...common,
        weight: item.weight ?? from?.weight ?? null,
        keyStat: `+${item.shieldAc} AC`,
        baseName: from?.name ?? null,
        shield: { type: item.armorType, ac: item.shieldAc },
        durability: from?.durability ?? null,
        armorType: item.armorType,
        slot: from?.slot ?? 'Shield',
        material: from?.material ?? null,
        armorRating: from?.armorRating ?? null,
        enchantCapacity: item.enchantment ? null : (from?.enchantCapacity ?? null),
      };
    }
    case 'clothing':
      return {
        ...common,
        keyStat: item.enchantment ? item.enchantment.kind : 'plain',
        baseName: item.baseItem ?? null,
        clothingSlot: item.slot,
        slot: item.slot,
        quality: item.quality ?? null,
        enchantCapacity: item.enchantment ? null : capacityFromQuality(item.quality),
      };
    case 'potion':
    case 'poison':
      return {
        ...common,
        keyStat: [item.effect, item.strength].filter(Boolean).join(' '),
        quality: item.quality ?? null,
        description: item.description,
        slot: item.group,
        potion: potionOf(item),
      };
    case 'ingredient':
      return {
        ...common,
        // The effects depend on what the character knows: see ingredientEffects.
        keyStat: '',
        ingredientEffects: item.effects,
        where: item.where,
      };
    case 'tool': {
      const gem = item.toolType === 'soul gem';
      const capacity = gem ? (item.holdsUpTo ?? GRAND_SOUL) : null;
      const bonus =
        item.bonus === null || item.bonus === undefined
          ? ''
          : typeof item.bonus === 'number'
            ? ` ${item.bonus >= 0 ? '+' : ''}${item.bonus}`
            : ` ${item.bonus}`;
      return {
        ...common,
        keyStat: gem
          ? soulText(capacity!)
          : `${item.toolType}${item.alwaysOpens ? ', always succeeds' : bonus}`,
        description: item.description,
        slot: item.toolType,
        quality: item.grade ?? null,
        soulCapacity: capacity,
        ...(gem && item.holdsUpTo == null ? { noSoulLimit: true as const } : {}),
        reusableGem: gem && item.rarity === 'artifact',
        apparatus:
          item.toolType === 'alchemy apparatus'
            ? apparatusOf(item.name, item.grade ?? null)
            : null,
        pick:
          (item.toolType === 'lockpick' || item.toolType === 'probe') && item.uses
            ? {
                bonus: Number(item.bonus ?? 0),
                uses: item.uses,
                ...(item.alwaysOpens ? { always: true as const } : {}),
              }
            : null,
        repairTool:
          item.toolType === 'repair tool' && item.multiplier && item.uses
            ? { multiplier: item.multiplier, uses: item.uses }
            : null,
        enchantCapacity: item.toolType === 'parchment' ? PARCHMENT_CAPACITY : null,
      };
    }
    case 'scroll':
      return {
        ...common,
        keyStat: `${item.spellLevel} ${item.school}`,
        description: item.description,
        school: item.school,
        spellLevel: item.spellLevel,
        scroll: {
          spellId: item.spellId,
          readDC: item.readDC,
          saveDC: item.saveDC,
          spellAttack: item.spellAttack,
        },
      };
  }
}

/**
 * Every catalog entry: the plain weapons, ammunition, armor pieces and shields, then
 * items.json when it's loaded (it is loaded only when the Armory or an owned item needs it).
 */
export function buildCatalog(
  weapons: WeaponsData,
  armor: ArmorData,
  items: ItemsData | null,
): CatalogEntry[] {
  const plain = plainEntries(weapons, armor);
  if (!items) return plain;
  const byId = new Map(plain.map((e) => [e.id, e]));
  return [...plain, ...items.items.map((item) => itemEntry(item, byId, weapons))];
}

export function indexCatalog(entries: readonly CatalogEntry[]): CatalogIndex {
  return new Map(entries.map((e) => [e.id, e]));
}

// ---- Search, filters, sorting, paging ----

export interface CatalogFilters {
  search: string;
  category: CatalogCategory | '';
  skill: string;
  armorType: string;
  slot: string;
  material: string;
  rarity: string;
  quality: string;
  school: string;
  spellLevel: string;
  minPrice: number | null;
  maxPrice: number | null;
}

export type CatalogSort = 'name' | 'price' | 'weight';

export function emptyFilters(): CatalogFilters {
  return {
    search: '',
    category: '',
    skill: '',
    armorType: '',
    slot: '',
    material: '',
    rarity: '',
    quality: '',
    school: '',
    spellLevel: '',
    minPrice: null,
    maxPrice: null,
  };
}

/** The select filters, each matched against the entry field of the same name. */
export const SELECT_FILTERS = [
  'skill',
  'armorType',
  'slot',
  'material',
  'rarity',
  'quality',
  'school',
  'spellLevel',
] as const;
export type SelectFilter = (typeof SELECT_FILTERS)[number];

export { fold };

export function filterCatalog(
  entries: readonly CatalogEntry[],
  filters: CatalogFilters,
): CatalogEntry[] {
  const words = fold(filters.search).split(/\s+/).filter(Boolean);
  return entries.filter((e) => {
    if (filters.category && e.category !== filters.category) return false;
    for (const key of SELECT_FILTERS) {
      if (filters[key] && e[key] !== filters[key]) return false;
    }
    if (filters.minPrice !== null && (e.price === null || e.price < filters.minPrice)) {
      return false;
    }
    if (filters.maxPrice !== null && (e.price === null || e.price > filters.maxPrice)) {
      return false;
    }
    if (words.length) {
      const name = fold(e.name);
      if (!words.every((w) => name.includes(w))) return false;
    }
    return true;
  });
}

/** Sorted copy: by name, or cheapest / lightest first (unknown price or weight last). */
export function sortCatalog(entries: readonly CatalogEntry[], by: CatalogSort): CatalogEntry[] {
  const byName = (a: CatalogEntry, b: CatalogEntry) => a.name.localeCompare(b.name);
  if (by === 'name') return [...entries].sort(byName);
  const value = (e: CatalogEntry) => (by === 'price' ? e.price : e.weight);
  return [...entries].sort((a, b) => {
    const va = value(a);
    const vb = value(b);
    if (va === null && vb === null) return byName(a, b);
    if (va === null) return 1;
    if (vb === null) return -1;
    return va - vb || byName(a, b);
  });
}

export const PAGE_SIZE = 50;

export interface CatalogPage<T = CatalogEntry> {
  items: T[];
  /** 0-based, clamped to the last page. */
  page: number;
  pages: number;
}

export function pageOf<T>(list: readonly T[], page: number, size = PAGE_SIZE): CatalogPage<T> {
  const pages = Math.max(1, Math.ceil(list.length / size));
  const current = Math.min(Math.max(0, page), pages - 1);
  return { items: list.slice(current * size, (current + 1) * size), page: current, pages };
}

/** The values a select filter can take within the entries (e.g. the category's slots). */
export function filterOptions(entries: readonly CatalogEntry[], key: SelectFilter): string[] {
  const values = new Set<string>();
  for (const e of entries) {
    const v = e[key];
    if (v) values.add(v);
  }
  return [...values].sort((a, b) => a.localeCompare(b));
}
