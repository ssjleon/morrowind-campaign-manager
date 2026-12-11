/**
 * Level pages filled in like a player would, with the app's own level wizard: the given
 * picks first, then the average hit die, an ASI pair (the heavier ASI shape), the first
 * specialty / tale / feature options. Throws if a page still has a problem.
 */
import { AsiChoice, AttributeId } from '../src/app/models';
import {
  DraftEntry,
  LevelInput,
  levelPage,
  startDrafts,
} from '../src/app/pages/character-sheet/logic/level-wizard';
import { choiceCount } from '../src/app/rules/levels';

const ASI_PAIRS: [AttributeId, AttributeId][] = [
  ['strength', 'endurance'],
  ['agility', 'speed'],
  ['willpower', 'luck'],
  ['personality', 'intelligence'],
  ['endurance', 'strength'],
];

export function fillDrafts(
  input: LevelInput,
  to: number,
  picks: Record<number, Partial<DraftEntry>> = {},
): DraftEntry[] {
  const drafts = startDrafts(input.character, to).map((d, i) => ({
    ...d,
    ...picks[input.character.level + 1 + i],
  }));
  let asi = 0;
  for (let i = 0; i < drafts.length; i++) {
    const d = drafts[i];
    let page = levelPage(input, drafts, i);
    d.health ??= { method: 'average', value: page.health.average };
    if (page.asi && !d.asi) {
      d.asi = { kind: 'pair', attributes: ASI_PAIRS[asi++ % ASI_PAIRS.length] } as AsiChoice;
    }
    if (page.subclass && !d.subclassId) d.subclassId = page.subclass.options[0].id;
    page = levelPage(input, drafts, i);
    if (page.tale && !d.tale) {
      d.tale = page.tale.options.find((t) => !page.tale!.taken.includes(t.name))!.name;
    }
    // Feature options can depend on earlier picks on the page: one slot at a time.
    for (let guard = 0; guard < 10; guard++) {
      page = levelPage(input, drafts, i);
      const open = page.features.find((f) => f.values.length < choiceCount(f.slot.choice));
      if (!open) break;
      const { choice } = open.slot;
      const values =
        choice.kind === 'spellMastery'
          ? ['Apprentice', 'Journeyman'].map((g) => open.options.find((o) => o.group === g)!.id)
          : open.options.slice(0, choiceCount(choice)).map((o) => o.id);
      d.choices = { ...d.choices, [choice.id]: values };
    }
    page = levelPage(input, drafts, i);
    if (page.problems.length) throw new Error(`Level ${page.level}: ${page.problems.join('; ')}`);
  }
  return drafts;
}
