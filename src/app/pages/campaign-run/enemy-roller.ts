import { inject, Injectable } from '@angular/core';
import { dmRoll } from '../../campaigns/enemy-rolls';
import { KeptRoll, StatRoller } from '../../encounters/stat-roller';
import { EncounterStore } from './encounter-store';

/**
 * The DM's rolls for enemies (provided by the DM screen): every roll goes into the encounter's
 * DM-only recent rolls. Players never see them.
 */
@Injectable()
export class EnemyRoller extends StatRoller {
  private readonly store = inject(EncounterStore);

  protected conditionRules() {
    return this.store.conditionRules();
  }

  protected save({ title, headline, detail, notes }: KeptRoll): Promise<void> {
    const text = [`${headline}: ${detail}`, ...notes].join(' · ');
    return this.store.saveRoll(dmRoll(title, text, Date.now()));
  }
}
