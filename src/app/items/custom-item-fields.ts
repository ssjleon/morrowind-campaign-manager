import { Component, computed, input, output } from '@angular/core';
import {
  CustomItem,
  CustomToolStats,
  EnchantedSpell,
  PotionEffect,
  PotionQuality,
} from '../models';
import { APPARATUS_GRADES, APPARATUS_KINDS, APPARATUS_NAME, QUALITIES } from '../rules/alchemy';
import {
  blankTool,
  customFields,
  potionEffectNames,
  tableEffect,
  WEAPON_PROPERTIES,
  withPotionQuality,
  withWeaponMaterial,
  withWeaponType,
} from '../rules/custom-items';
import { fullChoice, readDC } from '../rules/enchanting';
import { POISON_DC } from '../rules/poisons';
import { CustomEnchantmentFields } from './custom-enchantment-fields';
import { ItemData } from './item-data.service';
import { NumberField } from './number-field';
import { SelectField } from './select-field';
import { SpellScale } from './spell-scale';

const ARMOR_SLOTS = [
  { value: 'cuirass', label: 'Cuirass' },
  { value: 'helm', label: 'Helm' },
  { value: 'pauldron', label: 'Pauldron' },
  { value: 'gauntlet', label: 'Gauntlet' },
  { value: 'gauntlets', label: 'Gauntlets (a pair)' },
  { value: 'gauntlet-right', label: 'Gauntlet (right hand only)' },
  { value: 'greaves', label: 'Greaves' },
  { value: 'boots', label: 'Boots' },
];
const HELMETS = [
  { value: 'closed', label: 'Closed' },
  { value: 'open', label: 'Open (any race)' },
];
const CLOTHING_SLOTS = [
  'amulet',
  'belt',
  'gloves',
  'pants',
  'ring',
  'robe',
  'shirt',
  'shoes',
  'skirt',
].map((s) => ({ value: s, label: s[0].toUpperCase() + s.slice(1) }));
const TOOLS = [
  { value: 'lockpick', label: 'Lockpick' },
  { value: 'probe', label: 'Probe' },
  { value: 'repair tool', label: 'Repair tool' },
  { value: 'soul gem', label: 'Soul gem' },
  { value: 'apparatus', label: 'Alchemy apparatus' },
];
const ATTRIBUTES = [
  'strength',
  'intelligence',
  'willpower',
  'agility',
  'speed',
  'endurance',
  'personality',
  'luck',
].map((a) => ({ value: a, label: a[0].toUpperCase() + a.slice(1) }));

/**
 * The fields of a custom item's category, which ones (rules/custom-items.ts customFields()):
 * a weapon asks for its type and damage, a potion for its effects, and so on. Every change is
 * emitted as a whole new item; nothing is kept here.
 */
@Component({
  selector: 'app-custom-item-fields',
  imports: [CustomEnchantmentFields, NumberField, SelectField, SpellScale],
  templateUrl: './custom-item-fields.html',
  styleUrl: './custom-item-form.scss',
})
export class CustomItemFields {
  readonly item = input.required<CustomItem>();
  readonly data = input.required<ItemData>();
  readonly itemChange = output<CustomItem>();

  protected readonly fields = computed(() => customFields(this.item()));
  /** The category's stats; the template only reads the ones customFields() lists. */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  protected readonly stats = computed<any>(() => this.item().stats);

  protected readonly armorSlots = ARMOR_SLOTS;
  protected readonly helmets = HELMETS;
  protected readonly clothingSlots = CLOTHING_SLOTS;
  protected readonly tools = TOOLS;
  protected readonly attributes = ATTRIBUTES;
  protected readonly qualities = QUALITIES;
  protected readonly properties = WEAPON_PROPERTIES;
  protected readonly grades = APPARATUS_GRADES;
  protected readonly apparatus = APPARATUS_KINDS.map((k) => ({
    value: k,
    label: APPARATUS_NAME[k],
  }));
  protected readonly skills = [
    'Short Blade',
    'Long Blade',
    'Axe',
    'Blunt Weapon',
    'Spear',
    'Marksman',
  ];
  protected readonly types = computed(() => this.data().weapons.types.map((t) => t.name));
  protected readonly weaponMaterials = computed(() =>
    this.data().weapons.materials.map((m) => m.name),
  );
  protected readonly armorMaterials = computed(() => {
    const names = this.data().entries.flatMap((e) =>
      (e.category === 'armor' || e.category === 'shield') && e.material ? [e.material] : [],
    );
    return [...new Set(names)].sort();
  });
  protected readonly spells = computed(() =>
    this.data().spells.map((s) => ({ value: s.id, label: `${s.name} (${s.level} ${s.school})` })),
  );
  protected readonly effects = computed(() =>
    potionEffectNames(
      this.data().potions,
      this.data().ingredientEffects,
      this.item().category === 'poison',
    ),
  );
  protected readonly scrollSpell = computed(() => {
    const item = this.item();
    return item.category === 'scroll' ? this.data().spellsById.get(item.stats.spellId) : undefined;
  });
  protected readonly dc = computed(() => {
    const item = this.item();
    return item.category === 'poison' && item.stats.quality ? POISON_DC[item.stats.quality] : null;
  });
  protected readonly readDC = readDC;

  protected set(change: object): void {
    const item = this.item();
    this.itemChange.emit({ ...item, stats: { ...item.stats, ...change } } as CustomItem);
  }

  protected setType(name: string): void {
    const item = this.item();
    if (item.category === 'weapon')
      this.itemChange.emit(withWeaponType(item, name, this.data().weapons));
  }

  protected setMaterial(name: string): void {
    const item = this.item();
    if (item.category === 'weapon')
      return this.itemChange.emit(withWeaponMaterial(item, name || null, this.data().weapons));
    const found = this.data().weapons.materials.find((m) => m.name === name);
    this.set({ material: name || null, ...(found ? { silverGrade: found.silverGrade } : {}) });
  }

  protected toggleProperty(property: string, on: boolean): void {
    const now: string[] = this.stats().properties;
    const properties = on ? [...now, property] : now.filter((p) => p !== property);
    // Thrown weapons are used up with each throw: no durability.
    this.set({ properties, ...(on && property === 'Thrown' ? { durability: null } : {}) });
  }

  protected setRange(part: 'normal' | 'long', feet: number | null): void {
    this.set({ range: { ...(this.stats().range ?? { normal: NaN, long: NaN }), [part]: feet } });
  }

  // ---- potions and poisons

  protected setQuality(quality: string): void {
    const item = this.item();
    if (item.category === 'potion' || item.category === 'poison')
      this.itemChange.emit(
        withPotionQuality(item, (quality || null) as PotionQuality | null, this.data().potions),
      );
  }

  protected setEffects(effects: PotionEffect[]): void {
    this.set({ effects });
  }

  protected addEffect(): void {
    const none = { effect: '', strength: null, durationRounds: null, harmful: false };
    const quality = this.stats().quality ?? 'Standard';
    // A poison's effects are all harmful, also before one is picked.
    const harmful = this.item().category === 'poison';
    this.setEffects([...this.stats().effects, { ...none, quality, harmful }]);
  }

  protected pickEffect(index: number, effect: string): void {
    const picked = tableEffect(effect, this.stats().quality, this.data().potions);
    this.editEffect(index, picked);
  }

  protected editEffect(index: number, change: Partial<PotionEffect>): void {
    this.setEffects(
      this.stats().effects.map((e: PotionEffect, i: number) =>
        i === index ? { ...e, ...change } : e,
      ),
    );
  }

  protected removeAt(index: number): void {
    this.set({ effects: this.stats().effects.filter((_: unknown, i: number) => i !== index) });
  }

  // ---- ingredients

  protected setIngredient(index: number, effect: string): void {
    this.set({
      effects: this.stats().effects.map((e: string, i: number) => (i === index ? effect : e)),
    });
  }

  // ---- scrolls and tools

  protected setSpell(id: string): void {
    const spell = this.data().spellsById.get(id);
    const full = spell ? fullChoice(spell, 'scroll') : { magnitude: null, duration: null };
    this.set({ spellId: id, magnitude: full.magnitude, duration: full.duration });
  }

  protected setScale(choice: EnchantedSpell): void {
    this.set({ magnitude: choice.magnitude, duration: choice.duration });
  }

  protected setTool(tool: string): void {
    const item = this.item();
    if (item.category === 'tool')
      this.itemChange.emit({ ...item, stats: blankTool(tool as CustomToolStats['tool']) });
  }
}
