import { Component, computed, input, output } from '@angular/core';
import {
  CustomEnchantmentKind,
  CustomItem,
  CustomItemEnchantment,
  EnchantedSpell,
} from '../models';
import {
  armoryEnchantmentFits,
  customEnchantmentKinds,
  customSpellProblem,
} from '../rules/custom-items';
import { fullChoice, KIND_LABEL, totalCost } from '../rules/enchanting';
import { ItemData } from './item-data.service';
import { NumberField } from './number-field';
import { SelectField } from './select-field';
import { SpellScale } from './spell-scale';

type Spells = Extract<CustomItemEnchantment, { from: 'spells' }>;

/**
 * A custom item's enchantment: none, one or two Spellbook spells at a chosen strength (as
 * players enchant, but the DM sets the charge, cost, DC and attack), or the enchantment of an
 * Armory item, copied unchanged. There are no other effects: the rest is description.
 */
@Component({
  selector: 'app-custom-enchantment-fields',
  imports: [NumberField, SelectField, SpellScale],
  template: `
    @let e = item().enchantment;
    <fieldset>
      <legend>Enchantment</legend>
      <div class="grid">
        <app-select-field
          class="wide"
          label="Where it comes from"
          none="No enchantment"
          [value]="e?.from ?? null"
          [choices]="[
            { value: 'spells', label: 'Spells from the Spellbook' },
            { value: 'armory', label: 'The same as an Armory item' },
          ]"
          (valueChange)="setFrom($event)"
        />
        @if (e?.from === 'armory') {
          <app-select-field
            class="wide"
            label="Armory item to copy the enchantment of"
            none="Pick an item"
            [value]="$any(e).itemId"
            [choices]="sources()"
            (valueChange)="enchantmentChange.emit({ from: 'armory', itemId: $event })"
          />
          @if (copied(); as text) {
            <p class="hint wide">{{ text }}</p>
          }
        }
        @if (spells(); as s) {
          <app-select-field
            label="Kind"
            [value]="s.kind"
            [choices]="kinds()"
            (valueChange)="setKind($any($event))"
          />
          @for (i of slots(); track i) {
            <app-select-field
              class="wide"
              [label]="i ? 'Second spell (optional)' : 'Spell'"
              [none]="i ? 'None' : 'Pick a spell'"
              [value]="s.spells[i]?.spellId ?? null"
              [choices]="spellChoices()"
              (valueChange)="pickSpell(i, $event)"
            />
            @if (spellOf(s.spells[i]); as spell) {
              <app-spell-scale
                class="wide"
                [spell]="spell"
                [kind]="s.kind"
                [choice]="s.spells[i]"
                (choiceChange)="scale(i, $event)"
              />
            }
          }
          @if (charged()) {
            <app-number-field
              label="Cost per use"
              [min]="1"
              [hint]="bookCost() === null ? '' : 'By the book: ' + bookCost()"
              [value]="s.costPerUse"
              (valueChange)="patch({ costPerUse: $any($event) })"
            />
            <app-number-field
              label="Full charge"
              [min]="1"
              [hint]="
                uses() === null ? '' : uses() + (uses() === 1 ? ' use' : ' uses') + ' when full'
              "
              [value]="s.fullCharge"
              (valueChange)="patch({ fullCharge: $any($event) })"
            />
          } @else {
            <p class="hint wide">
              {{
                s.kind === 'constant'
                  ? 'Always on while worn: no charge.'
                  : 'One use per piece: no charge.'
              }}
            </p>
          }
          <app-number-field
            label="Save DC"
            [min]="1"
            [max]="40"
            hint="Armory: 12, unique items 15, artifacts 17"
            [value]="s.saveDC"
            (valueChange)="patch({ saveDC: $any($event) })"
          />
          <app-number-field
            label="Spell attack bonus"
            [min]="-10"
            [max]="40"
            hint="Armory: +4, unique items +7, artifacts +9"
            [value]="s.spellAttack"
            (valueChange)="patch({ spellAttack: $any($event) })"
          />
        }
      </div>
    </fieldset>
  `,
  styleUrl: './custom-item-form.scss',
})
export class CustomEnchantmentFields {
  readonly item = input.required<CustomItem>();
  readonly data = input.required<ItemData>();
  readonly enchantmentChange = output<CustomItemEnchantment | null>();

  protected readonly spells = computed<Spells | null>(() => {
    const e = this.item().enchantment;
    return e?.from === 'spells' ? e : null;
  });
  protected readonly kinds = computed(() =>
    customEnchantmentKinds(this.item()).map((k) => ({ value: k, label: KIND_LABEL[k] })),
  );
  /** The second spell's field appears once there is a first. */
  protected readonly slots = computed(() => (this.spells()?.spells.length ? [0, 1] : [0]));
  protected readonly spellChoices = computed(() => {
    const kind = this.spells()?.kind;
    if (!kind) return [];
    return this.data().spells.map((s) => {
      const problem = customSpellProblem(s, kind);
      const label = `${s.name} (${s.level} ${s.school})${problem ? `: ${problem}` : ''}`;
      return { value: s.id, label, disabled: !!problem };
    });
  });
  protected readonly sources = computed(() =>
    this.data()
      .entries.filter((e) => armoryEnchantmentFits(this.item(), e))
      .map((e) => ({ value: e.id, label: e.name }))
      .sort((a, b) => a.label.localeCompare(b.label)),
  );
  protected readonly copied = computed(() => {
    const e = this.item().enchantment;
    return e?.from === 'armory' ? this.data().catalog.get(e.itemId)?.enchantment?.text : undefined;
  });
  /** Constant and one-piece items (arrows, thrown weapons) have no charge of their own. */
  protected readonly charged = computed(() => {
    const item = this.item();
    const pieces =
      item.category === 'ammunition' ||
      (item.category === 'weapon' && item.stats.properties.includes('Thrown'));
    return this.spells()?.kind !== 'constant' && !pieces;
  });
  protected readonly bookCost = computed(() => {
    const s = this.spells();
    return s ? this.costOf(s) : null;
  });
  protected readonly uses = computed(() => {
    const s = this.spells();
    const uses = s ? Math.floor(s.fullCharge / s.costPerUse) : NaN;
    return Number.isFinite(uses) ? uses : null;
  });

  private costOf(e: Spells): number | null {
    const bound = e.spells.flatMap((choice) => {
      const spell = this.data().spellsById.get(choice.spellId);
      return spell ? [{ spell, choice }] : [];
    });
    const cost = bound.length ? totalCost(bound, e.kind) : { problem: '' };
    return 'cost' in cost ? cost.cost : null;
  }

  protected spellOf(choice: EnchantedSpell | undefined) {
    return choice ? this.data().spellsById.get(choice.spellId) : undefined;
  }

  protected setFrom(from: string): void {
    if (from === 'armory') return this.enchantmentChange.emit({ from, itemId: '' });
    if (from !== 'spells') return this.enchantmentChange.emit(null);
    this.enchantmentChange.emit({
      from: 'spells',
      kind: customEnchantmentKinds(this.item())[0],
      spells: [],
      fullCharge: NaN,
      costPerUse: NaN,
      saveDC: NaN,
      spellAttack: NaN,
    });
  }

  protected patch(change: Partial<Spells>): void {
    this.enchantmentChange.emit({ ...this.spells()!, ...change });
  }

  /** New spells or strengths: the cost follows the book until the DM types their own. */
  private setSpells(spells: EnchantedSpell[], kind = this.spells()!.kind): void {
    const now = this.spells()!;
    const next = { ...now, kind, spells };
    const followed = Number.isNaN(now.costPerUse) || now.costPerUse === this.costOf(now);
    const cost = this.costOf(next);
    this.enchantmentChange.emit(followed ? { ...next, costPerUse: cost ?? NaN } : next);
  }

  protected setKind(kind: CustomEnchantmentKind): void {
    const list = this.spells()!.spells.flatMap((c) => {
      const spell = this.spellOf(c);
      return spell && !customSpellProblem(spell, kind) ? [fullChoice(spell, kind)] : [];
    });
    this.setSpells(list, kind);
  }

  protected pickSpell(index: number, id: string): void {
    const s = this.spells()!;
    const spell = this.data().spellsById.get(id);
    const list = [...s.spells];
    if (spell) list[index] = fullChoice(spell, s.kind);
    else list.splice(index, 1);
    this.setSpells(list);
  }

  protected scale(index: number, choice: EnchantedSpell): void {
    this.setSpells(this.spells()!.spells.map((c, i) => (i === index ? choice : c)));
  }
}
