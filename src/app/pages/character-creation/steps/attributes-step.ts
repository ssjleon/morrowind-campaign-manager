import { CdkDrag, CdkDragDrop, CdkDropList, CdkDropListGroup } from '@angular/cdk/drag-drop';
import { Component, computed, inject, input } from '@angular/core';
import { AttributeId } from '../../../models';
import { attributeTips } from '../../../rules/attribute-tips';
import { attributeSetScore, rollAttributePool } from '../../../rules/dice';
import { attributeIcon } from '../../../shared/art/art';
import { InfoTip } from '../../../shared/info-tip/info-tip';
import { CreationActions } from '../creation-actions';
import { DraftStore } from '../draft-store';
import {
  assignPooled,
  classifyScoreText,
  clearAttribute,
  poolIndexOf,
  poolSetLabel,
  setManual,
  unusedPoolIndexes,
} from '../logic/attribute-pool';
import { CreationData } from '../logic/creation-data';
import { stepIndex } from '../logic/steps';
import { summarize } from '../logic/summary';
import { formatMod } from './format';

/**
 * Step 4: attribute scores, 4d6 drop the lowest, eight times.
 *
 * - "Roll attributes" fills a pool of eight scores (saved in the draft, so reopening gives
 *   no free reroll). Each pooled score goes to one attribute, by dragging it onto the row
 *   (CDK drag and drop) or with the row's "From pool" select (the keyboard way).
 * - Each row's Score field takes a number the player rolled themselves (3-18). Typing
 *   overrides the pooled score (method 'manual'); clearing it leaves the attribute empty.
 * - "Reroll all" is offered until the player has gone past this step.
 */
@Component({
  selector: 'app-attributes-step',
  imports: [CdkDropListGroup, CdkDropList, CdkDrag, InfoTip],
  templateUrl: './attributes-step.html',
  styleUrls: ['./step.scss', './attributes-step.scss'],
})
export class AttributesStep {
  private readonly store = inject(DraftStore);
  protected readonly attributeIcon = attributeIcon;
  private readonly actions = inject(CreationActions);
  readonly data = input.required<CreationData>();

  protected readonly choices = this.store.choices;
  protected readonly pool = computed(() => this.choices().attributePool);
  protected readonly rows = computed(() => summarize(this.choices(), this.data()).attributes);
  /** What each attribute does, shown on its name. */
  protected readonly tips = computed(() => attributeTips(this.data().skills));
  protected readonly unused = computed(() => {
    const pool = this.pool();
    return pool ? unusedPoolIndexes(this.choices().baseAttributes, pool) : [];
  });
  /** Reroll is only offered while the player hasn't gone past this step. */
  protected readonly canReroll = computed(
    () => stepIndex(this.choices().furthestStep) <= stepIndex('attributes'),
  );
  protected readonly formatMod = formatMod;
  protected readonly setScore = attributeSetScore;

  /** Attribute name using pool set i, or null. */
  protected usedBy(index: number): string | null {
    const scores = this.choices().baseAttributes;
    const row = this.rows().find((r) => poolIndexOf(scores, r.id) === index);
    return row?.name ?? null;
  }

  protected poolIndex(attribute: AttributeId): number | null {
    return poolIndexOf(this.choices().baseAttributes, attribute);
  }

  /** The text in an attribute's Score field: its rolled or typed value. */
  protected scoreText(attribute: AttributeId): string {
    const score = this.choices().baseAttributes[attribute];
    return score ? String(score.value) : '';
  }

  protected method(attribute: AttributeId): 'rolled' | 'manual' | null {
    return this.choices().baseAttributes[attribute]?.method ?? null;
  }

  protected isInvalid(attribute: AttributeId): boolean {
    const score = this.choices().baseAttributes[attribute];
    return score?.method === 'manual' && this.rows().find((r) => r.id === attribute)!.base === null;
  }

  /** Pool options for one row: the unused sets plus the one it already has. */
  protected options(attribute: AttributeId): number[] {
    const own = this.poolIndex(attribute);
    return [...this.unused(), ...(own === null ? [] : [own])].sort((a, b) => a - b);
  }

  protected roll(): void {
    this.store.patch({ attributePool: rollAttributePool(this.actions.random) });
  }

  protected async reroll(): Promise<void> {
    await this.actions.change({ kind: 'reroll', pool: rollAttributePool(this.actions.random) });
  }

  protected selectPooled(attribute: AttributeId, event: Event): void {
    const value = (event.target as HTMLSelectElement).value;
    if (value === '') {
      // "None" only clears a pooled score; a typed one is left alone.
      if (this.method(attribute) === 'rolled') {
        this.store.patch({
          baseAttributes: clearAttribute(this.choices().baseAttributes, attribute),
        });
      }
      return;
    }
    this.assign(attribute, Number(value));
  }

  protected drop(attribute: AttributeId, event: CdkDragDrop<unknown, unknown, number>): void {
    this.assign(attribute, event.item.data);
  }

  /** What each Score field last showed, to put back when a keystroke is refused. */
  private readonly shownText = new Map<AttributeId, string>();

  /**
   * Number fields still accept "e", "+", "-" and "." (exponents, decimals); a score is a
   * plain whole number, so only digits get through. Keys like Backspace, Tab and the
   * arrows (which step within min/max) are left alone, and so are shortcuts like Ctrl+V.
   */
  protected onScoreKey(event: KeyboardEvent): void {
    if (event.key.length === 1 && !/\d/.test(event.key) && !event.ctrlKey && !event.metaKey) {
      event.preventDefault();
    }
  }

  /**
   * Only scores of 3-18 can be typed. A "1" stays in the field (it may become 10-18) but
   * isn't saved until it does; anything that can't become a score (0, 2, 19...) is refused
   * and the field goes back to what it showed before.
   */
  protected type(attribute: AttributeId, event: Event): void {
    const input = event.target as HTMLInputElement;
    const text = input.value.trim();
    const scores = this.choices().baseAttributes;
    switch (classifyScoreText(text)) {
      case 'rejected':
        input.value = this.shownText.get(attribute) ?? this.scoreText(attribute);
        return;
      case 'partial':
        break;
      case 'empty':
        this.store.patch({ baseAttributes: clearAttribute(scores, attribute) });
        break;
      case 'valid':
        this.store.patch({ baseAttributes: setManual(scores, attribute, Number(text)) });
        break;
    }
    this.shownText.set(attribute, text);
  }

  /** Leaving the field with an unfinished "1" puts back the saved score (or empties it). */
  protected leaveScore(attribute: AttributeId, event: FocusEvent): void {
    const input = event.target as HTMLInputElement;
    input.value = this.scoreText(attribute);
    this.shownText.delete(attribute);
  }

  private assign(attribute: AttributeId, index: number): void {
    const pool = this.pool();
    if (!pool?.[index]) return;
    this.store.patch({
      baseAttributes: assignPooled(this.choices().baseAttributes, pool, attribute, index),
    });
  }

  protected readonly poolSetLabel = poolSetLabel;
}
