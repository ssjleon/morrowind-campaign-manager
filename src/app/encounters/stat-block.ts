import { Component, computed, input, output } from '@angular/core';
import { StatRoll } from '../campaigns/enemy-rolls';
import { EnemyBlock } from '../campaigns/stat-block';
import { AttributeId, NamedText } from '../models';
import { costProblem, CreaturePools } from '../rules/creature-pools';
import { exhaustedProblem } from '../rules/exertions';
import { formatBonus } from '../rules/roll-parts';
import {
  listedSaves,
  listedSkills,
  ParsedDamage,
  ParsedRolls,
  parseRollText,
} from '../rules/stat-block-rolls';
import { costsOf, StatCost } from '../rules/stat-block-costs';
import { bestiaryColorClass, expansionClass } from '../shared/bestiary-color';
import { PoolNote } from './pools-form';

interface RollableText extends NamedText {
  rolls: ParsedRolls;
  costs: CostRow[];
}

/** One printed cost: a button, or why there is none ("Free (Conditioned)"). */
interface CostRow {
  key: string;
  label: string;
  cost: StatCost;
  /** Shown instead of a button. */
  free: string | null;
  /** Why it can't be paid now; the button says so when pressed. */
  problem: string | null;
}

/** What the cost buttons need: what is left, whether it can act, and the last result. */
export interface CostControls {
  pools: CreaturePools;
  cantAct: string | null;
  /** A change is still being written. */
  busy: boolean;
  result: PoolNote | null;
}

const ATTRIBUTE_NAME: Record<AttributeId, string> = {
  strength: 'Strength',
  intelligence: 'Intelligence',
  willpower: 'Willpower',
  agility: 'Agility',
  speed: 'Speed',
  endurance: 'Endurance',
  personality: 'Personality',
  luck: 'Luck',
};

/**
 * A Bestiary stat block, laid out like the book's: the name and rules in the block's colour
 * (bestiary-color), AC to Movement, the attributes, the detail lines, traits, actions,
 * reactions, spells, gear and loot, the ranks table. With `rollable` (the DM screen) every
 * attack, damage, dice, check, save and listed skill is a button that emits `rolled`;
 * without it (the Bestiary search, the prepared encounter editor) it is text only. With `costs`
 * everything with a printed magicka or fatigue cost also has a button that emits `paid`; rolling
 * never pays by itself.
 */
@Component({
  selector: 'app-stat-block',
  template: `
    @let b = block();
    <article class="block" [class]="color()">
      <header>
        <h2 class="name" [id]="headingId()">{{ b.name }}</h2>
        <p class="type">
          {{ b.typeLine }}
          @if (b.expansion) {
            <span class="tag" [class]="expansion()">{{ b.expansion }}</span>
          }
        </p>
        @if (b.classLine) {
          <p class="class">{{ b.classLine }}</p>
        }
      </header>
      <dl class="core">
        <div>
          <dt>Armor Class</dt>
          <dd>{{ b.acText }}</dd>
        </div>
        <div>
          <dt>Health</dt>
          <dd>{{ b.healthText }}</dd>
        </div>
        <div>
          <dt>Magicka</dt>
          <dd>{{ b.magicka ?? '—' }}</dd>
        </div>
        <div>
          <dt>Fatigue</dt>
          <dd>{{ b.fatigue }}</dd>
        </div>
        <div>
          <dt>Movement</dt>
          <dd>{{ b.speed }}</dd>
        </div>
      </dl>
      <table class="attrs">
        <caption class="visually-hidden">
          Attributes
        </caption>
        <thead>
          <tr>
            @for (a of b.attributes; track a.id) {
              <th scope="col">
                <abbr [title]="names[a.id]">{{ a.label }}</abbr>
              </th>
            }
          </tr>
        </thead>
        <tbody>
          <tr>
            @for (a of b.attributes; track a.id) {
              <td>{{ a.score }} ({{ bonus(a.mod) }})</td>
            }
          </tr>
        </tbody>
      </table>
      @if (rollable()) {
        <details class="checks" open>
          <summary>Checks and saves</summary>
          <ul>
            @for (a of b.attributes; track a.id) {
              <li>
                <span>{{ names[a.id] }}</span>
                <button
                  type="button"
                  class="small"
                  (click)="
                    roll({ kind: 'check', attribute: a.id, label: names[a.id], score: a.score })
                  "
                >
                  Check {{ bonus(a.mod) }}<span class="visually-hidden"> ({{ names[a.id] }})</span>
                </button>
                <button
                  type="button"
                  class="small"
                  (click)="
                    roll({ kind: 'save', attribute: a.id, label: names[a.id], score: a.score })
                  "
                >
                  Save {{ bonus(saves()[a.id] ?? a.mod)
                  }}<span class="visually-hidden"> ({{ names[a.id] }})</span>
                </button>
              </li>
            }
          </ul>
        </details>
      }
      <dl class="lines">
        @for (l of b.lines; track l.label) {
          <div>
            <dt>{{ l.label }}</dt>
            <dd>
              @if (rollable() && l.label === 'Skills') {
                @for (s of skills(); track s.name) {
                  <button type="button" class="small" (click)="roll({ kind: 'skill', skill: s })">
                    {{ s.name }} {{ bonus(s.bonus) }}
                  </button>
                }
              } @else {
                {{ l.text }}
              }
            </dd>
          </div>
        }
        <div>
          <dt>Level</dt>
          <dd>{{ b.level }} (proficiency {{ bonus(b.proficiency) }})</dd>
        </div>
      </dl>
      @for (note of b.defenses.notes; track note) {
        <p class="note">{{ note }}</p>
      }
      @for (s of sections(); track s.title) {
        @if (s.items.length) {
          <h3>{{ s.title }}</h3>
          @for (item of s.items; track $index) {
            <div class="entry">
              <p>
                <strong>{{ item.name }}.</strong> {{ item.text }}
              </p>
              @if (rollable() && s.rollable) {
                @let r = item.rolls;
                @if (r.hit || r.damage.length || r.healing || r.other.length || r.save) {
                  <div class="rolls">
                    @if (r.hit) {
                      <button
                        type="button"
                        class="small"
                        (click)="
                          roll({
                            kind: 'hit',
                            title: item.name,
                            hit: r.hit,
                            damage: r.damage,
                            save: r.save,
                          })
                        "
                      >
                        Roll to hit {{ bonus(r.hit.bonus)
                        }}<span class="visually-hidden"> ({{ item.name }})</span>
                      </button>
                    }
                    @if (r.damage.length) {
                      <button
                        type="button"
                        class="small"
                        (click)="
                          roll({ kind: 'damage', title: item.name, damage: r.damage, save: r.save })
                        "
                      >
                        Damage {{ damageText(r.damage)
                        }}<span class="visually-hidden"> ({{ item.name }})</span>
                      </button>
                    }
                    @if (r.healing) {
                      <button
                        type="button"
                        class="small"
                        (click)="
                          roll({ kind: 'dice', title: item.name, dice: r.healing, label: 'Health' })
                        "
                      >
                        Roll {{ r.healing }} Health<span class="visually-hidden">
                          ({{ item.name }})</span
                        >
                      </button>
                    }
                    @for (o of r.other; track $index) {
                      <button
                        type="button"
                        class="small"
                        (click)="
                          roll({ kind: 'dice', title: item.name, dice: o.dice, label: o.label })
                        "
                      >
                        Roll {{ o.dice }}{{ o.label ? ' ' + o.label : ''
                        }}<span class="visually-hidden"> ({{ item.name }})</span>
                      </button>
                    }
                    @if (r.save) {
                      <span class="dc"
                        >Save DC {{ r.save.dc }} {{ names[r.save.attribute]
                        }}{{ r.save.half ? ', half on a success' : '' }}</span
                      >
                    }
                  </div>
                }
              }
              @if (item.costs.length) {
                <div class="rolls">
                  @for (c of item.costs; track c.key) {
                    @if (c.free) {
                      <span class="dc">{{ c.free }}</span>
                    } @else {
                      <button
                        type="button"
                        class="small"
                        [disabled]="costs()!.busy"
                        [attr.aria-disabled]="c.problem ? true : null"
                        [attr.title]="c.problem"
                        (click)="paid.emit({ key: c.key, cost: c.cost })"
                      >
                        {{ c.label
                        }}<span class="visually-hidden">
                          ({{ c.cost.label }}){{ c.problem ? '. ' + c.problem : '' }}</span
                        >
                      </button>
                    }
                    @if (costs()!.result?.key === c.key) {
                      <span class="dc paid" aria-hidden="true">{{ costs()!.result!.text }}</span>
                    }
                  }
                </div>
              }
            </div>
          }
        }
      }
      @if (b.loot.length) {
        <h3>{{ b.kind === 'creature' ? 'Loot' : 'Gear and loot' }}</h3>
        <dl class="lines">
          @for (l of b.loot; track l.label) {
            <div>
              <dt>{{ l.label }}</dt>
              <dd>{{ l.text }}</dd>
            </div>
          }
        </dl>
      }
      @if (b.ranks.length) {
        <h3>Ranks</h3>
        <p class="note">Other ranks use the same features, up to their own level.</p>
        <div class="scroll">
          <table class="ranks">
            <thead>
              <tr>
                <th scope="col">Rank</th>
                <th scope="col">Lvl</th>
                <th scope="col">AC</th>
                <th scope="col">Health</th>
                <th scope="col">Magicka</th>
              </tr>
            </thead>
            <tbody>
              @for (r of b.ranks; track r.rank) {
                <tr [class.current]="r.current">
                  <th scope="row">{{ r.rank }}{{ r.current ? ' (this one)' : '' }}</th>
                  <td>{{ r.level }}</td>
                  <td>{{ r.ac }}</td>
                  <td>{{ r.health }}</td>
                  <td>{{ r.magicka }}</td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      }
      @if (b.about.length) {
        <dl class="lines about">
          @for (l of b.about; track l.label) {
            <div>
              <dt>{{ l.label }}</dt>
              <dd>{{ l.text }}</dd>
            </div>
          }
        </dl>
      }
      <p class="description">{{ b.description }}</p>
    </article>
  `,
  styleUrl: './stat-block.scss',
})
export class StatBlockView {
  readonly block = input.required<EnemyBlock>();
  /** The DM screen: rolls are buttons. */
  readonly rollable = input(false);
  /** The heading's id (dialogs label themselves with it). */
  readonly headingId = input('stat-block-name');
  readonly rolled = output<StatRoll>();
  /** Cost buttons (an enemy in the order, the player's own creature); null: none. */
  readonly costs = input<CostControls | null>(null);
  readonly paid = output<{ key: string; cost: StatCost }>();

  protected readonly names = ATTRIBUTE_NAME;
  protected readonly bonus = formatBonus;

  protected readonly color = computed(() => `block ${bestiaryColorClass(this.block().color)}`);
  protected readonly expansion = computed(() => `tag ${expansionClass(this.block().expansion)}`);
  protected readonly saves = computed(() => listedSaves(this.block().saves));
  protected readonly skills = computed(() => listedSkills(this.block().skills));

  protected readonly sections = computed(() => {
    const b = this.block();
    const parse = (items: readonly NamedText[], section: string): RollableText[] =>
      items.map((i, at) => ({
        ...i,
        rolls: parseRollText(i.text),
        costs: this.costRows(i, `${section}:${at}`),
      }));
    return [
      { title: 'Traits', items: parse(b.traits, 'trait'), rollable: false },
      { title: 'Racial traits', items: parse(b.racialTraits, 'racial'), rollable: false },
      { title: 'Actions', items: parse(b.actions, 'action'), rollable: true },
      { title: 'Reactions', items: parse(b.reactions, 'reaction'), rollable: true },
      { title: 'Spells', items: parse(b.spells, 'spell'), rollable: true },
    ];
  });

  private costRows(item: NamedText, key: string): CostRow[] {
    const controls = this.costs();
    if (!controls) return [];
    const { pools, cantAct } = controls;
    const costs = costsOf(item, this.block().traits);
    return costs.map((cost, n) => ({
      key: `${key}:${n}`,
      cost,
      label:
        costs.length > 1
          ? `${cost.label}: ${cost.amount} ${cost.pool}`
          : `Spend ${cost.amount} ${cost.pool}`,
      // Free, but a tired creature still can't block.
      free: cost.free && (cantAct ?? exhaustedProblem(pools.band) ?? `Free (${cost.free})`),
      problem: costProblem(cost, pools, cantAct),
    }));
  }

  protected damageText(damage: ParsedDamage[]): string {
    return damage.map((d) => `${d.dice}${d.type ? ` ${d.type}` : ''}`).join(' + ');
  }

  protected roll(request: StatRoll): void {
    this.rolled.emit(request);
  }
}
