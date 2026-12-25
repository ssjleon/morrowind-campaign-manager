import { Component, computed, inject, signal } from '@angular/core';
import { OVERCHARGE_CHOICES, OverchargeChoice } from '../../../rules/overcharge';
import { FortifyEffect, RegenEffect } from '../../../models';
import { regenEffects, regenText } from '../../../rules/fatigue';
import { fortifyEffects } from '../../../rules/resources';
import { formatBonus } from '../../../rules/roll-parts';
import { removeEffect, setTwoHands, targetLabel } from '../logic/actions';
import { newEffectId } from '../logic/spell-effects';
import { AttackView, FeatureView } from '../logic/derive';
import { FeatureRunner } from '../feature-runner';
import { D20Request, DamageOption, refusal, SheetRoller } from '../roller';
import { spendExertion } from '../logic/feature-actions';
import { SheetStore } from '../sheet-store';
import { SheetUi } from '../sheet-ui';
import { itemUses } from '../../../rules/enchantment';
import { entryOf } from '../../../rules/equipment';
import { POISON_DC_TEXT, POISON_ROUNDS } from '../../../rules/poisons';
import { carried } from '../../../rules/ammunition';
import { strikeOf } from '../../../rules/strikes';
import { InfoTip } from '../../../shared/info-tip/info-tip';
import { InventoryActions } from '../inventory-actions';
import {
  ammoRows,
  notNormalText,
  PickedAmmo,
  pickedRow,
  pieceDocs,
  pieceProblem,
  withAmmo,
} from '../logic/ammo';
import { InventoryRow, inventoryRows, stackKey } from '../logic/items';
import { BoundEquipment } from './bound-equipment';
import { DurabilityBar } from './durability-bar';
import { DcTip } from './dc-tip';
import { LaterDamage } from './later-damage';
import { RollButton } from './roll-button';
import { ammoMemoryKey, storeTab, storedTab } from './tab-memory';

/** Active bound spells with End spell, then toggles and Fortify effects as removable badges. They stay until the player removes them. */
@Component({
  selector: 'app-effects-panel',
  imports: [BoundEquipment],
  template: `
    <app-bound-equipment />
    @if (effects().length || toggles().length || regen().length) {
      <ul class="badges">
        @for (t of toggles(); track t.key) {
          <li class="badge">
            <span>{{ t.name }}</span>
            <span class="source">{{ t.duration ? 'lasts ' + t.duration : t.source }}</span>
            @if (!store.readOnly()) {
              <button type="button" class="remove" (click)="end(t)">
                <span aria-hidden="true">×</span>
                <span class="visually-hidden">End {{ t.name }}</span>
              </button>
            }
          </li>
        }
        @for (e of effects(); track e.id) {
          <li class="badge">
            <span>Fortify {{ label(e) }} +{{ e.amount }}</span>
            <span class="source">{{ e.source }}</span>
            @if (!store.readOnly()) {
              <button type="button" class="remove" (click)="remove(e)">
                <span aria-hidden="true">×</span>
                <span class="visually-hidden">Remove Fortify {{ label(e) }} ({{ e.source }})</span>
              </button>
            }
          </li>
        }
        @for (e of regen(); track e.id) {
          <li class="badge">
            <span>{{ regenText(e) }}</span>
            <span class="source"
              >{{ e.source }}{{ e.duration ? ' · lasts ' + e.duration : '' }}</span
            >
            @if (!store.readOnly()) {
              <button type="button" class="remove" (click)="remove(e)">
                <span aria-hidden="true">×</span>
                <span class="visually-hidden">Remove {{ regenText(e) }} ({{ e.source }})</span>
              </button>
            }
          </li>
        }
      </ul>
    } @else if (!store.view()?.bound?.length) {
      <p class="empty">No Fortify effects or toggles are on.</p>
    }
    @if (problem(); as p) {
      <p class="field-error" role="alert">{{ p }}</p>
    }
    @if (!store.readOnly()) {
      <button type="button" class="small" (click)="ui.openFortify('health')">Add Fortify</button>
    }
  `,
  styles: `
    @use 'tokens' as *;
    @use 'mixins' as *;
    @use 'sheet' as *;
    .badges {
      @include plain-list;
      display: flex;
      flex-wrap: wrap;
      gap: $space-2;
      margin-bottom: $space-3;
    }
    .badge {
      display: flex;
      align-items: center;
      gap: $space-2;
      padding: 0 0 0 $space-2;
      border: 1px solid $color-brass;
      border-radius: $radius;
      background: $color-panel-raised;
    }
    .source,
    .empty {
      @include muted-small;
    }
    .empty {
      margin: 0 0 $space-3;
    }
    .remove {
      min-width: $touch-target-compact;
      min-height: $touch-target-compact;
      border: 0;
      background: none;
      color: $color-text;
      font-size: 1.25rem;
      cursor: pointer;
      &:hover {
        color: $color-heading;
      }
      &:focus-visible {
        @include focus-ring;
      }
    }
    .small {
      @include small-button;
    }
  `,
})
export class EffectsPanel {
  protected readonly store = inject(SheetStore);
  protected readonly ui = inject(SheetUi);
  private readonly runner = inject(FeatureRunner);
  protected readonly effects = computed(() => fortifyEffects(this.store.state()?.effects ?? []));
  /** Fatigue each turn from used items; "Regain" by Fatigue counts it. */
  protected readonly regen = computed(() => regenEffects(this.store.state()?.effects ?? []));
  protected readonly regenText = regenText;
  /** Toggles that are on (Dragonskin, Battle Fury...): their effects apply until End. */
  protected readonly toggles = computed(() =>
    (this.store.view()?.features ?? []).filter((f) => f.on),
  );
  protected readonly problem = signal<string | null>(null);

  protected end(feature: FeatureView): void {
    this.problem.set(this.runner.end(feature));
  }

  protected label(effect: FortifyEffect): string {
    return targetLabel(this.store.view()!, effect.target);
  }

  protected remove(effect: FortifyEffect | RegenEffect): void {
    const state = this.store.state();
    const view = this.store.view();
    if (!state || !view) return;
    this.problem.set(this.store.apply(removeEffect(state, view, effect.id)));
  }
}

/**
 * Equipped weapons: the hit roll (then "Roll damage") and a damage roll on its own. An attack
 * roll with a bow, crossbow or thrown weapon uses one piece, hit or miss. A Strikes
 * enchantment (on the weapon or the enchanted arrows or bolts picked) and a poison on the
 * blade are spent automatically when the damage is rolled.
 */
@Component({
  selector: 'app-attacks-panel',
  imports: [DcTip, DurabilityBar, InfoTip, LaterDamage, RollButton],
  template: `
    @if (view().attacksPerAction > 1) {
      <p class="note">Attack action: {{ view().attacksPerAction }} attacks</p>
    }
    @if (view().attacks.length) {
      <ul class="list">
        @if (view().encumbrance.tier === 'Overloaded') {
          <li class="note">Overloaded: you carry too much for power attacks.</li>
        }
        @for (a of attacks(); track a.itemId) {
          <li class="attack">
            <span class="name">
              {{ a.weapon.name }}
              @if (a.critMin < 20) {
                <span class="note">crit {{ a.critMin }}-20</span>
              }
              @if (a.bound) {
                <span class="note">Bound · not a normal weapon</span>
              }
              @if (piecesText(a); as t) {
                <span class="note">{{ t }}</span>
              }
              @if (special(a); as t) {
                <span class="note enchant">{{ t }}</span>
              }
              @if (a.offHand) {
                <span class="note">off-hand (bonus action)</span>
              }
              @if (a.enchantment) {
                <span class="note enchant"
                  >{{ a.strike ? 'Strikes: ' : '' }}{{ a.enchantment }}
                  @if (a.enchantmentDC; as dc) {
                    <app-info-tip [label]="'Save DC ' + dc.value" [text]="dc.text" />
                  }
                  @if (usesText(a); as u) {
                    <span class="uses">{{ u }}</span>
                  }
                </span>
              }
              <app-durability-bar [durability]="a.durability" />
            </span>
            <span class="rolls">
              <span class="note">Hit</span>
              <app-roll-button
                [text]="bonus(a.hitBonus)"
                [label]="a.weapon.name + ' attack'"
                [blocked]="view().actProblem ?? noPiece(a)"
                [run]="hit(a)"
              />
              <span class="note">Damage</span>
              <app-roll-button
                [text]="a.damageText"
                [label]="a.weapon.name + ' damage'"
                [blocked]="view().actProblem"
                [run]="damage(a)"
              />
              <app-roll-button
                variant="action"
                [text]="'Power (' + a.powerAttack.cost + ')'"
                [label]="
                  a.weapon.name +
                  (a.damage.dice.count ? ' power attack: +1 damage die, ' : ' power attack: +1 damage, ') + a.powerAttack.cost + ' fatigue'
                "
                [blocked]="a.powerAttack.problem ?? noPiece(a)"
                [run]="powerHit(a)"
              />
            </span>

            @if (a.versatile; as v) {
              @if (store.readOnly()) {
                <p class="options">In {{ v.on ? 'two hands' : 'one hand' }}</p>
              } @else {
                <label class="options">
                  <input
                    type="checkbox"
                    [checked]="v.on"
                    [disabled]="!!v.problem"
                    (change)="useTwoHands(a, $any($event.target))"
                  />
                  Use two hands ({{ v.die }})
                  <span class="visually-hidden">: {{ a.weapon.name }}</span>
                  @if (v.problem) {
                    <span class="note">({{ v.problem }})</span>
                  }
                </label>
              }
            }
            @if (a.damageOptions.length && !store.readOnly()) {
              <fieldset class="options">
                <legend class="note">On a hit, add</legend>
                @for (o of a.damageOptions; track o.key) {
                  <label>
                    <input
                      type="checkbox"
                      [checked]="isPicked(a, o.key)"
                      [disabled]="!!o.problem && !isPicked(a, o.key)"
                      (change)="pick(a, o.key, $any($event.target).checked)"
                    />
                    {{ o.label }}{{ o.dice ? ' +' + o.dice : '' }}
                    @if (o.problem) {
                      <span class="note">({{ o.problem }})</span>
                    } @else if (o.note) {
                      <span class="note">({{ o.note }})</span>
                    }
                  </label>
                  @if (o.dc; as dc) {
                    <app-dc-tip [dc]="dc" />
                  }
                }
              </fieldset>
            } @else if (a.damageOptions.length) {
              <ul class="options saves">
                @for (o of a.damageOptions; track o.key) {
                  <li>
                    {{ o.label }}{{ o.dice ? ' +' + o.dice : '' }}
                    @if (o.dc; as dc) {
                      · <app-dc-tip [dc]="dc" />
                    }
                  </li>
                }
              </ul>
            }
            @if (a.dcs.length) {
              <p class="options">
                @for (dc of a.dcs; track dc.label) {
                  <app-dc-tip [dc]="dc" />
                }
              </p>
            }
            @if (a.ammoKind && !store.readOnly()) {
              @if (ammoOptions(a.ammoKind); as options) {
                @if (options.length) {
                  <label class="ammo">
                    <span class="note">{{ a.ammoKind }}s</span>
                    <select (change)="setAmmo(a, $any($event.target).value)">
                      @if (!ammoOf(a)) {
                        <option value="" selected>Pick {{ a.ammoKind.toLowerCase() }}s</option>
                      }
                      @for (o of options; track o.key) {
                        <option [value]="o.key" [selected]="o.key === ammoOf(a)?.key">
                          {{ o.label }}
                        </option>
                      }
                    </select>
                  </label>
                } @else {
                  <p class="options note">
                    No {{ a.ammoKind.toLowerCase() }}s: buy or add some in the Armory.
                  </p>
                }
              }
            }
            @if (!store.readOnly()) {
              @for (r of usedRows(a); track r.key) {
                <button type="button" class="small" (click)="pickUp(r)">
                  Pick up {{ r.name }} ({{ r.shot }})
                </button>
              }
            }
            @if (canOverchargeStrike(a) && !store.readOnly()) {
              <label class="ammo">
                <span class="note">Overcharge the strike (+1 use)</span>
                <select
                  [value]="overchargeOf(a)"
                  (change)="setOvercharge(a, $any($event.target).value)"
                >
                  <option value="">No</option>
                  @for (c of overchargeChoices; track c.value) {
                    <option [value]="c.value">{{ c.label }}</option>
                  }
                </select>
              </label>
            }
            @if (a.bound && !store.readOnly()) {
              <button
                type="button"
                class="small"
                (click)="problem.set(ui.removeEffect(a.bound.id))"
              >
                End spell<span class="visually-hidden">: {{ a.bound.name }}</span>
              </button>
            }
            @if (a.poison; as p) {
              <span class="poison">
                <span
                  >Poisoned: {{ p.name }},
                  <app-info-tip [label]="'DC ' + p.dc" [text]="poisonTip" />
                  <span class="note">· lasts {{ rounds }} rounds</span></span
                >
                @if (!store.readOnly()) {
                  <button type="button" class="small" (click)="wipe(a)">
                    Wipe<span class="visually-hidden"> {{ p.name }} off {{ a.weapon.name }}</span>
                  </button>
                }
              </span>
            }
          </li>
        }
      </ul>
      <app-later-damage [damage]="view().laterDamage" />
      @if (problem(); as p) {
        <p class="field-error" role="alert">{{ p }}</p>
      }
    } @else {
      <p class="empty">
        No weapon equipped.{{ store.readOnly() ? '' : ' Equip one in your inventory.' }}
      </p>
    }
  `,
  styles: `
    @use 'tokens' as *;
    @use 'mixins' as *;
    @use 'sheet' as *;
    .list,
    .saves {
      @include plain-list;
    }
    .attack {
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      align-items: center;
      gap: $space-2;
      padding: $space-1 0;
    }
    .attack + .attack {
      border-top: 1px solid $color-brass-dark;
    }
    .rolls,
    .ammo,
    .poison {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: $space-2;
    }
    .ammo,
    .poison,
    .options {
      flex-basis: 100%;
    }
    .options {
      display: flex;
      flex-wrap: wrap;
      gap: $space-1 $space-3;
      margin: 0;
      padding: 0;
      border: 0;
      font-size: $font-size-small;
      legend {
        padding: 0;
      }
    }
    .ammo select {
      min-height: $touch-target-compact;
      max-width: 100%;
    }
    .poison {
      justify-content: space-between;
      padding: 0 0 0 $space-2;
      border: 1px solid $color-brass;
      border-radius: $radius;
      font-size: $font-size-small;
    }
    .note,
    .empty {
      @include muted-small;
    }
    .empty {
      margin: 0;
    }
    .enchant {
      display: block;
    }
    .uses {
      margin-left: $space-1;
      white-space: nowrap;
    }
    .small {
      @include small-button;
    }
  `,
})
export class AttacksPanel {
  protected readonly store = inject(SheetStore);
  private readonly roller = inject(SheetRoller);
  private readonly actions = inject(InventoryActions);
  protected readonly ui = inject(SheetUi);
  protected readonly view = computed(() => this.store.view()!);
  protected readonly bonus = formatBonus;
  protected readonly rounds = POISON_ROUNDS;
  protected readonly poisonTip = POISON_DC_TEXT;
  protected readonly problem = signal<string | null>(null);
  /** The ammunition picked per bow or crossbow this visit (stackKey), by its storage key. */
  private readonly ammo = signal<Record<string, string>>({});

  private readonly rows = computed(() => inventoryRows(this.store.items(), this.store.catalog()));

  /** The attacks with the damage of the arrows or bolts picked. */
  protected readonly attacks = computed(() =>
    this.view().attacks.map((a) => withAmmo(a, this.ammoOf(a)?.entry ?? null)),
  );

  /** Every arrow or bolt the character has, ordinary and enchanted: "Iron Arrow, +1 (12)". */
  protected ammoOptions(kind: 'Arrow' | 'Bolt'): { key: string; label: string }[] {
    return ammoRows(this.rows(), kind).map((r) => ({
      key: stackKey(r.docs[0]),
      label: `${r.name}, ${r.entry!.keyStat}${r.entry!.enchantment ? ', enchanted' : ''} (${r.quantity})`,
    }));
  }

  /** Per character and weapon, in this browser; a bound bow is another item every time. */
  private ammoMemory(a: AttackView): string {
    return ammoMemoryKey(this.store.character()?.id ?? '', a.bound?.name ?? a.itemId);
  }

  /** The arrows or bolts picked for a bow or crossbow; null for other weapons, or with none. */
  protected ammoOf(a: AttackView): PickedAmmo | null {
    if (!a.ammoKind) return null;
    const memory = this.ammoMemory(a);
    const row = pickedRow(
      ammoRows(this.rows(), a.ammoKind),
      this.ammo()[memory] ?? storedTab(memory),
    );
    return row?.entry ? { key: stackKey(row.docs[0]), entry: row.entry } : null;
  }

  /** Why there is nothing to shoot or throw, or null. */
  protected noPiece(a: AttackView): string | null {
    return pieceProblem(a, this.ammoOf(a), this.store.items());
  }

  /** "5 left" for a thrown weapon. */
  protected piecesText(a: AttackView): string | null {
    const docs = a.ammoKind ? null : pieceDocs(a, null, this.store.items());
    return docs && `${carried(docs)} left`;
  }

  /** Silver-grade or enchanted, the weapon or its ammunition. */
  protected special(a: AttackView): string | null {
    return a.bound ? null : notNormalText(a, this.ammoOf(a)?.entry ?? null);
  }

  /** What this weapon used and can be picked up again. */
  protected usedRows(a: AttackView): InventoryRow[] {
    if (a.ammoKind) return ammoRows(this.rows(), a.ammoKind).filter((r) => r.shot > 0);
    const ids = pieceDocs(a, null, this.store.items())?.map((d) => d.id) ?? [];
    return this.rows().filter((r) => r.shot > 0 && r.docs.some((d) => ids.includes(d.id)));
  }

  protected async pickUp(row: InventoryRow): Promise<void> {
    this.problem.set(await this.actions.pickUp(row));
  }

  protected useTwoHands(a: AttackView, box: HTMLInputElement): void {
    const { state, view } = this.store;
    this.problem.set(
      this.store.apply(setTwoHands(state()!, view()!, a.itemId, box.checked, newEffectId())),
    );
    box.checked = !!view()!.attacks.find((x) => x.itemId === a.itemId)?.versatile?.on;
  }

  protected setAmmo(a: AttackView, key: string): void {
    const memory = this.ammoMemory(a);
    storeTab(memory, key);
    this.ammo.update((m) => ({ ...m, [memory]: key }));
  }

  /** "Charge 9/10 · 9 of 10 uses" for a weapon with a Strikes enchantment. */
  protected usesText(a: AttackView): string | null {
    if (!a.strike) return null;
    const doc = this.store.items().find((i) => i.id === a.itemId);
    if (!doc) return null;
    const entry = entryOf(doc, this.store.catalog());
    if (a.strike.consumesPiece) return null;
    const u = itemUses(entry, doc);
    if (!u) return null;
    return u.kind === 'charge'
      ? `Charge ${u.charge}/${u.full} · ${u.left} of ${u.max} uses`
      : `Uses ${u.left}/${u.max}`;
  }

  /** Damage options ticked per weapon, used (and cleared) by the next damage roll. */
  private readonly picked = signal<Record<string, string[]>>({});

  protected isPicked(a: AttackView, key: string): boolean {
    return (this.picked()[a.itemId] ?? []).includes(key);
  }

  protected pick(a: AttackView, key: string, on: boolean): void {
    this.picked.update((all) => {
      const now = (all[a.itemId] ?? []).filter((k) => k !== key);
      return { ...all, [a.itemId]: on ? [...now, key] : now };
    });
  }

  /** Overcharge Item: the choice per weapon for its next strike ('' = none). */
  private readonly overcharges = signal<Record<string, OverchargeChoice | ''>>({});
  protected readonly overchargeChoices = OVERCHARGE_CHOICES;

  /** Overcharge Item, and a Strikes enchantment on the weapon or the arrows or bolts picked. */
  protected canOverchargeStrike(a: AttackView): boolean {
    return this.actions.canOvercharge() && (!!a.strike || !!strikeOf(this.ammoOf(a)?.entry));
  }

  protected overchargeOf(a: AttackView): OverchargeChoice | '' {
    return this.canOverchargeStrike(a) ? (this.overcharges()[a.itemId] ?? '') : '';
  }

  protected setOvercharge(a: AttackView, value: string): void {
    const choice = value === 'dice' || value === 'dc' ? value : '';
    this.overcharges.update((all) => ({ ...all, [a.itemId]: choice }));
  }

  /** Rolls the damage with the ticked options and the overcharge, then clears them. */
  private rollDamage(
    a: AttackView,
    ammo: PickedAmmo | null,
    critical: boolean,
    powerAttack = false,
  ) {
    const optionKeys = this.picked()[a.itemId] ?? [];
    const overcharge = this.overchargeOf(a) || null;
    this.picked.update((all) => ({ ...all, [a.itemId]: [] }));
    this.overcharges.update((all) => ({ ...all, [a.itemId]: '' }));
    return this.actions.weaponDamage(a, ammo, critical, {
      powerAttack,
      optionKeys,
      overcharge,
    });
  }

  private option(a: AttackView, ammo: PickedAmmo | null, powerAttack: boolean): DamageOption {
    return {
      label: powerAttack && !a.fixedDamage ? `${a.damageText} + 1 die` : a.damageText,
      formula: a.damage,
      onHit: true,
      run: (critical) => this.rollDamage(a, ammo, critical, powerAttack),
    };
  }

  private hitRequest(
    a: AttackView,
    ammo: PickedAmmo | null,
    powerAttack: boolean,
    note: string | null = null,
  ): D20Request {
    return {
      title: `${a.weapon.name} ${powerAttack ? 'power attack' : 'attack'}`,
      parts: a.hitParts,
      modes: a.modes,
      hit: true,
      critMin: a.critMin,
      damage: [this.option(a, ammo, powerAttack)],
      note: [note, ...this.view().featureNotes.attack].filter(Boolean).join('. ') || null,
    };
  }

  /** Asks how to roll, uses one arrow, bolt or thrown weapon, then rolls to hit. */
  protected hit(a: AttackView) {
    return async () => {
      const ammo = this.ammoOf(a);
      const request = this.hitRequest(a, ammo, false);
      const choice = await this.roller.choose(request);
      if (!choice) return null;
      const problem = await this.actions.shoot(a, ammo);
      return problem ? refusal(request.title, problem) : this.roller.rollD20(request, choice);
    };
  }

  /**
   * A power attack: asks how to roll, pays its fatigue (and the piece shot, in one write), then
   * rolls to hit; the damage adds one weapon die.
   */
  protected powerHit(a: AttackView) {
    return async () => {
      const ammo = this.ammoOf(a);
      const choice = await this.roller.choose(this.hitRequest(a, ammo, true));
      if (!choice) return null;
      const state = this.store.state();
      const view = this.store.view();
      const title = `${a.weapon.name} power attack`;
      if (!state || !view) return refusal(title, 'The sheet is still loading');
      const found = view.attacks.find((x) => x.itemId === a.itemId);
      const current = found ? withAmmo(found, ammo?.entry ?? null) : a;
      const result = spendExertion(
        state,
        view,
        current.powerAttack,
        `Power attack with ${a.weapon.name}`,
      );
      if ('problem' in result) return refusal(title, result.problem);
      const problem = await this.actions.shoot(current, ammo, result);
      if (problem) return refusal(title, problem);
      // Rolled with the numbers from before the cost, like the choice showed them.
      return this.roller.rollD20(this.hitRequest(current, ammo, true, result.log.text), choice);
    };
  }

  protected damage(a: AttackView) {
    return () => this.rollDamage(a, this.ammoOf(a), false);
  }

  protected async wipe(a: AttackView): Promise<void> {
    this.problem.set(await this.actions.wipe(a));
  }
}
