import { inject, Injectable, signal } from '@angular/core';
import {
  d20Headline,
  d20Plan,
  dmRoll,
  rollEnemyDamage,
  rollEnemyDice,
  RollingEnemy,
  saveText,
  StatRoll,
} from '../../campaigns/enemy-rolls';
import { rollD20 } from '../../rules/d20';
import { ParsedDamage, ParsedSave } from '../../rules/stat-block-rolls';
import { modeText } from '../../rules/roll-mode';
import { sumParts } from '../../rules/roll-parts';
import { DICE_RANDOM } from '../../shared/dice-random';
import { RollModeDialogService } from '../character-sheet/parts/roll-mode-dialog';
import { EncounterStore } from './encounter-store';

/** A roll's result on the DM screen, with what may follow it ("Roll damage"). */
export interface EnemyRollResult {
  id: number;
  title: string;
  headline: string;
  detail: string;
  notes: string[];
  followUps: { label: string; run: () => void }[];
}

/**
 * The DM's rolls for enemies (provided by the DM screen): every d20 roll asks Normal /
 * Advantage / Disadvantage first (the same dialog as the sheet; the enemy's own conditions
 * pre-select it, its "advantage on ..." traits are hints), then rolls with the stat block's
 * numbers. The last result shows in the stat block; every roll goes into the encounter's
 * DM-only recent rolls. Players never see them, and nothing is applied to a character.
 */
@Injectable()
export class EnemyRoller {
  private readonly store = inject(EncounterStore);
  private readonly modes = inject(RollModeDialogService);
  private readonly random = inject(DICE_RANDOM);
  private nextId = 1;

  /** The latest result, shown in the stat block it came from. */
  readonly last = signal<EnemyRollResult | null>(null);

  async roll(enemy: RollingEnemy, request: StatRoll): Promise<void> {
    if (request.kind === 'damage') return this.damage(enemy, request.title, request, false);
    if (request.kind === 'dice') {
      const r = rollEnemyDice(request.dice, this.random);
      const label = request.label ? ` ${request.label}` : '';
      return this.show(`${enemy.name}: ${request.title}`, `${r.total}${label}`, r.detail);
    }
    const plan = d20Plan(request, enemy, this.store.conditionRules());
    if (!plan) return;
    if ('refused' in plan) {
      this.last.set({
        id: this.nextId++,
        title: enemy.name,
        headline: plan.refused,
        detail: 'Nothing was rolled.',
        notes: [],
        followUps: [],
      });
      return;
    }
    if ('autoFail' in plan) return this.show(plan.title, 'Fails automatically', plan.autoFail);
    const choice = await this.modes.ask({
      title: plan.title,
      bonus: sumParts(plan.parts),
      sources: plan.sources,
    });
    if (!choice) return;
    const roll = rollD20(plan.parts, this.random, {
      hit: plan.hit,
      mode: choice.mode,
      ...(choice.dice ? { dice: choice.dice } : {}),
    });
    const mode = modeText(choice, plan.sources);
    const followUps: EnemyRollResult['followUps'] = [];
    if (request.kind === 'hit' && request.damage.length) {
      followUps.push({
        label: roll.critical ? 'Roll damage (critical: dice doubled)' : 'Roll damage',
        run: () => void this.damage(enemy, request.title, request, roll.critical),
      });
    }
    return this.show(
      plan.title + mode,
      d20Headline(roll, plan.hit),
      roll.detail,
      plan.notes,
      followUps,
    );
  }

  private damage(
    enemy: RollingEnemy,
    title: string,
    request: { damage: ParsedDamage[]; save: ParsedSave | null },
    critical: boolean,
  ): Promise<void> {
    const r = rollEnemyDamage(request.damage, this.random, critical);
    const notes = request.save ? [saveText(request.save)] : [];
    return this.show(`${enemy.name}: ${title} damage`, r.headline, r.detail, notes);
  }

  private async show(
    title: string,
    headline: string,
    detail: string,
    notes: string[] = [],
    followUps: EnemyRollResult['followUps'] = [],
  ): Promise<void> {
    this.last.set({ id: this.nextId++, title, headline, detail, notes, followUps });
    const text = [`${headline}: ${detail}`, ...notes].join(' · ');
    await this.store.saveRoll(dmRoll(title, text, Date.now()));
  }
}
