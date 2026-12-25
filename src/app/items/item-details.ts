import { Component, computed, input } from '@angular/core';
import { CustomItem, PotionQuality, Spell } from '../models';
import { IngredientEffects } from '../pages/character-sheet/parts/ingredient-effects';
import { KnownEffect, potionEffectsText } from '../rules/alchemy';
import { CatalogEntry, CATEGORY_LABEL } from '../rules/catalog';
import { choiceText } from '../rules/enchanting';
import { ITEM_DC_TEXT } from '../rules/enchantment';
import { POISON_DC, POISON_DC_TEXT } from '../rules/poisons';
import { InfoTip } from '../shared/info-tip/info-tip';
import { allEffects } from './armory-browser';

const KIND_TEXT: Record<string, string> = {
  strikes: 'Strikes (goes off on every hit, one use each)',
  used: 'Used (an action or bonus action, one use each)',
  constant: 'Constant (always on while worn or held)',
  special: 'No enchantment',
};

/**
 * Everything an item's entry says (base item, damage, durability, enchantment, uses, spell,
 * effects, text): the Armory's details, the DM's Give dialog, an offer on the sheet and a
 * custom item in the inventory all show it this way.
 */
@Component({
  selector: 'app-item-details',
  imports: [InfoTip, IngredientEffects],
  template: `
    @let e = entry();
    <dl>
      <dt>Category</dt>
      <dd>{{ category() }}{{ e.slot ? ' · ' + e.slot : '' }}</dd>
      @if (e.baseName) {
        <dt>Base item</dt>
        <dd>{{ e.baseName }}</dd>
      }
      @if (e.weapon) {
        <dt>Weapon</dt>
        <dd>
          {{ e.weapon.skill }} · {{ e.keyStat }} ·
          {{ e.weapon.hands === 2 ? 'two-handed' : 'one-handed' }}
          @if (e.weapon.properties.length) {
            · {{ e.weapon.properties.join(', ') }}
          }
          @if (e.weapon.versatileDie) {
            · {{ e.weapon.versatileDie }} in two hands
          }
          @if (e.weapon.range; as r) {
            · range {{ r.normal }}/{{ r.long }} ft
          }
        </dd>
      } @else if (e.keyStat) {
        <dt>{{ e.armor ? 'Armor' : e.shield ? 'Shield' : 'Key stat' }}</dt>
        <dd>{{ e.armorType ? e.armorType + ' · ' : '' }}{{ e.keyStat }}</dd>
      }
      @if (e.armor?.slot === 'helm') {
        <dt>Helmet</dt>
        <dd>
          {{
            e.armor!.open ? 'Open helmet: Argonians and Khajiit can wear it' : 'Closed helmet'
          }}
        </dd>
      }
      @if (e.weapon?.silverGrade || e.silverGrade) {
        <dt>Grade</dt>
        <dd>Silver-grade: doesn't count as a normal weapon</dd>
      }
      @if (custom() && e.material) {
        <dt>Material</dt>
        <dd>{{ e.material }}</dd>
      }
      @if (custom() && e.armorRating) {
        <dt>Material rating</dt>
        <dd>{{ e.armorRating }}</dd>
      }
      @if (e.durability) {
        <dt>Durability</dt>
        <dd>{{ e.durability }}</dd>
      }
      @if (e.repairTool; as t) {
        <dt>Repair tool</dt>
        <dd>Armorer check × {{ t.multiplier }} · {{ t.uses }} uses</dd>
      }
      @if (e.pick; as p) {
        <dt>Uses</dt>
        <dd>{{ p.uses }}</dd>
      }
      @if (showPrice()) {
        <dt>Value</dt>
        <dd>{{ e.price === null ? 'None' : e.price + ' gold' }}</dd>
        <dt>Weight</dt>
        <dd>{{ e.weight === null ? 'None' : e.weight + ' lb' }}</dd>
      }
      @if (e.rarity !== 'common') {
        <dt>Rarity</dt>
        <dd>{{ e.rarity }}</dd>
      }
      @if (e.quality) {
        <dt>Quality</dt>
        <dd>{{ e.quality }}</dd>
      }
      @if (custom() && e.potion?.effects?.length) {
        <dt>Effects</dt>
        <dd>{{ effectsText(e.potion!.effects) }}</dd>
      }
      @if (e.potion?.poison && e.quality) {
        <dt>Poison</dt>
        <dd><app-info-tip [label]="'Save DC ' + poisonDC(e.quality)" [text]="poisonTip" /></dd>
      }
      @if (e.enchantment; as en) {
        <dt>Enchantment</dt>
        <dd>
          <span class="kind">{{ kindText(en.kind) }}</span>
          {{ en.text }}
        </dd>
        @if (en.uses || en.usesText) {
          <dt>Uses</dt>
          <dd>
            {{ en.usesText ?? en.uses }}
            @if (en.charge && en.costPerUse && !en.usesText) {
              (charge {{ en.charge }}, {{ en.costPerUse }} per use)
            }
          </dd>
        }
        @if (en.saveDC) {
          <dt>Save DC / spell attack</dt>
          <dd>
            <app-info-tip [label]="'' + en.saveDC" [text]="itemTip" /> / +{{ en.spellAttack }}
          </dd>
        }
      }
      @if (spell(); as s) {
        <dt>Spell</dt>
        <dd>
          <strong>{{ s.name }}</strong> ({{ s.level }} {{ s.school }}, {{ s.magicka }} magicka,
          {{ s.castTime }}).
          @if (castAt(); as at) {
            Cast at {{ at }}.
          }
          {{ s.description }}
        </dd>
        <dt>Reading</dt>
        <dd>
          An action and an Enchant check against DC {{ e.scroll!.readDC }}. Cast with DC
          {{ e.scroll!.saveDC }} / +{{ e.scroll!.spellAttack }}; no magicka needed.
        </dd>
      }
      @if (e.ingredientEffects) {
        <dt>Effects</dt>
        <dd><app-ingredient-effects [known]="known() ?? all(e)" /></dd>
      }
      @if (e.description) {
        <dt>Description</dt>
        <dd class="text">{{ e.description }}</dd>
      }
      @if (e.note) {
        <dt>Note</dt>
        <dd>{{ e.note }}</dd>
      }
      @if (e.where) {
        <dt>Where</dt>
        <dd>{{ e.where }}</dd>
      }
      @if (quest()) {
        <dt>Quest item</dt>
        <dd>Can't be sold or damaged</dd>
      }
      @if (text(); as t) {
        <dt>Text</dt>
        <dd class="text">{{ t }}</dd>
      }
    </dl>
  `,
  styles: `
    @use 'tokens' as *;
    :host {
      display: block;
    }
    dl {
      display: grid;
      grid-template-columns: max-content 1fr;
      gap: $space-1 $space-3;
      margin: 0 0 $space-3;
      font-size: $font-size-small;
    }
    dt {
      color: $color-text-muted;
    }
    dd {
      margin: 0;
    }
    .text {
      white-space: pre-wrap;
      overflow-wrap: anywhere;
    }
    .kind {
      display: block;
      color: $color-heading;
    }
    @container (max-width: 26rem) {
      dl {
        grid-template-columns: 1fr;
      }
      dd {
        margin-bottom: $space-1;
      }
    }
  `,
})
export class ItemDetails {
  protected readonly poisonTip = POISON_DC_TEXT;
  protected readonly itemTip = ITEM_DC_TEXT;
  readonly entry = input.required<CatalogEntry>();
  readonly spells = input<readonly Spell[]>([]);
  /** An ingredient's effects as the reader may see them; null = all of them (the DM). */
  readonly known = input<readonly KnownEffect[] | null>(null);
  /** The copy behind a custom item: its material, effects and text show too. */
  readonly custom = input<CustomItem | null>(null);
  /** Value and weight (the Armory's rows show them already). */
  readonly showPrice = input(false);

  protected readonly all = allEffects;
  protected readonly effectsText = potionEffectsText;
  protected readonly category = computed(() => CATEGORY_LABEL[this.entry().category]);
  protected readonly spell = computed(() => {
    const id = this.entry().scroll?.spellId;
    return id ? this.spells().find((s) => s.id === id) : undefined;
  });
  /** A scroll below its spell's full strength: "1d6, 3 rounds". */
  protected readonly castAt = computed(() => {
    const at = this.entry().scroll?.spells?.[0];
    return at ? choiceText(at) : '';
  });
  protected readonly quest = computed(() => {
    const c = this.custom();
    return c?.category === 'other' && c.stats.questItem;
  });
  protected readonly text = computed(() => {
    const c = this.custom();
    return c?.category === 'other' ? c.stats.text : '';
  });

  protected kindText(kind: string): string {
    return KIND_TEXT[kind] ?? kind;
  }

  protected poisonDC(quality: string): number {
    return POISON_DC[quality as PotionQuality];
  }
}
