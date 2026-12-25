/** Picking a lock and disarming a trap: the use off the tool and the journal line. Pure. */
import { checkLine, InventoryItem, WithId } from '../../../models';
import { CatalogEntry } from '../../../rules/catalog';
import { spendPick, ThiefJob, ThiefOutcome } from '../../../rules/thieves-tools';
import { InventoryCommit } from './armory-actions';

export function thiefResult(input: {
  entry: CatalogEntry;
  doc: WithId<InventoryItem>;
  job: ThiefJob;
  outcome: ThiefOutcome;
  /** The Security check; null with the Skeleton Key (no roll). */
  total: number | null;
  dc: number | null;
  /** Light Fingers, on a success. */
  keepsUse: boolean;
  characterName: string;
}): {
  commit: InventoryCommit;
  headline: { text: string; tone: 'success' | 'failure' } | undefined;
} {
  const { entry, job, outcome, total, dc } = input;
  const { text: used, update, remove } = spendPick(entry, input.doc, input.keepsUse);
  const what = job === 'lock' ? 'a lock' : 'a trap';
  const rolled =
    total === null ? 'no roll' : dc === null ? `${total}` : `${total} against DC ${dc}`;
  const verdict =
    outcome.success === null
      ? 'the DM says if it worked'
      : outcome.success
        ? 'success'
        : outcome.goesOff
          ? 'failure, the trap goes off'
          : 'failure';
  const verb =
    outcome.success === true
      ? job === 'lock'
        ? 'picked'
        : 'disarmed'
      : job === 'lock'
        ? 'tried to pick'
        : 'tried to disarm';
  const text = `${input.characterName} ${verb} ${what} with ${entry.name}: ${rolled}, ${verdict} (${used})`;
  const headline =
    outcome.success === null
      ? undefined
      : outcome.success
        ? {
            text: job === 'lock' ? 'Success – the lock opens' : 'Success – the trap is gone',
            tone: 'success' as const,
          }
        : {
            text: outcome.goesOff
              ? 'Failure – the trap goes off on you (saves DC 13, spell attack +5)'
              : 'Failure – you can try again',
            tone: 'failure' as const,
          };
  return { commit: { update, remove, log: checkLine(text) }, headline };
}
