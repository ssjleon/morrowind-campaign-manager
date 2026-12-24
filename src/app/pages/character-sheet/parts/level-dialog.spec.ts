import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { TestBed } from '@angular/core/testing';
import { Character } from '../../../models';
import { face } from '../../../rules/testing';
import { DICE_RANDOM } from '../../../shared/dice-random';
import { LevelChange } from '../logic/level-wizard';
import { historyTo, sheetData, stateOf, testCharacter, testOf } from '../logic/testing';
import { LevelDialog, LevelDialogData } from './level-dialog';

/** The Level dialog on its own: the target, the pages, the summary and the warning. */
describe('LevelDialog', () => {
  function open(
    character: Character,
    submit = vi.fn(async (_c: LevelChange): Promise<string | null> => null),
  ) {
    const close = vi.fn();
    const data: LevelDialogData = {
      input: { character, state: stateOf(character), items: [], data: sheetData },
      submit,
    };
    TestBed.configureTestingModule({
      imports: [LevelDialog],
      providers: [
        { provide: DIALOG_DATA, useValue: data },
        { provide: DialogRef, useValue: { close } },
        // Every hit die shows a 4.
        { provide: DICE_RANDOM, useValue: () => face(4, 8) },
      ],
    });
    const fixture = TestBed.createComponent(LevelDialog);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    const submitButton = () => el.querySelector('button[type="submit"]') as HTMLButtonElement;
    const next = async () => {
      submitButton().click();
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();
    };
    const pickTarget = (level: number) => {
      const select = el.querySelector('#level-first') as HTMLSelectElement;
      select.value = String(level);
      select.dispatchEvent(new Event('change'));
      fixture.detectChanges();
    };
    const radio = (text: string) => {
      const label = [...el.querySelectorAll('label')].find((l) => l.textContent?.includes(text))!;
      const input = label.querySelector('input')!;
      input.click();
      fixture.detectChanges();
    };
    return { fixture, el, next, pickTarget, radio, submitButton, close, submit };
  }

  it('levels up one page at a time with a progress line, then confirms', async () => {
    const { el, next, pickTarget, radio, submitButton, submit, close } = open(testCharacter());
    expect(el.textContent).toContain('Current level: 1');
    pickTarget(3);
    expect(submitButton().textContent).toContain('Level up to 3');
    await next();
    // Level 2: the site rolled the hit die (a 4), so Next is free.
    expect(el.textContent).toContain('Level 2 · step 1 of 3');
    expect(el.textContent).toContain('Rolled: 4');
    expect(submitButton().getAttribute('aria-disabled')).toBeNull();
    await next();
    // Level 3: the specialty is missing; Next says why and stays on the page.
    expect(el.textContent).toContain('Level 3 · step 2 of 3');
    expect(submitButton().getAttribute('aria-disabled')).toBe('true');
    expect(el.querySelector('#level-problem')?.textContent).toContain('Choose a specialty');
    await next();
    expect(el.textContent).toContain('Level 3 · step 2 of 3');
    radio('Healer');
    expect(submitButton().getAttribute('aria-disabled')).toBeNull();
    await next();
    expect(el.textContent).toContain('Summary · step 3 of 3');
    expect(el.textContent).toContain('Level 3: Specialty: Healer');
    expect(submitButton().textContent).toContain('Confirm level up');
    expect(submit).not.toHaveBeenCalled();
    await next();
    expect(submit).toHaveBeenCalledTimes(1);
    const change = submit.mock.calls[0][0];
    expect(change.level).toBe(3);
    expect(change.levelHistory['2'].health).toEqual({ method: 'rolled', value: 4 });
    expect(change.levelHistory['3'].subclassId).toBe('healer');
    expect(close).toHaveBeenCalledWith(true);
  });

  it('disables a specialty of another race and says why', async () => {
    const elf = testOf('monk', 'high-elf', 2);
    const { el, next, pickTarget, radio, submitButton } = open(elf);
    pickTarget(3);
    await next();
    const label = [...el.querySelectorAll('label')].find((l) =>
      l.textContent?.includes('Graybeard'),
    )!;
    const input = label.querySelector('input')!;
    expect(input.disabled).toBe(true);
    expect(el.querySelector(`#${input.getAttribute('aria-describedby')}`)!.textContent).toBe(
      'Only Nords can choose this',
    );
    radio('Graybeard');
    expect(submitButton().getAttribute('aria-disabled')).toBe('true');
  });

  it('a typed roll outside 1 to the die maximum keeps Next disabled', async () => {
    const { el, fixture, next, pickTarget, radio, submitButton } = open(testCharacter());
    pickTarget(2);
    await next();
    radio('Enter my own roll');
    const field = el.querySelector('#level-manual') as HTMLInputElement;
    field.value = '9';
    field.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(el.querySelector('#level-problem')?.textContent).toContain('1 to 8');
    expect(field.getAttribute('aria-invalid')).toBe('true');
    field.value = '8';
    field.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(submitButton().getAttribute('aria-disabled')).toBeNull();
    radio('Take the average (5)');
    radio('Rolled');
    // Going back to "Rolled" keeps the first roll.
    expect(el.textContent).toContain('Rolled: 4');
  });

  it('levelling down shows what is lost and a warning button', async () => {
    const character = testCharacter(
      {},
      {
        level: 4,
        levelHistory: historyTo(4, {
          3: { subclassId: 'healer' },
          4: { asi: { kind: 'single', attribute: 'luck' } },
        }),
      },
    );
    const { el, next, pickTarget, submitButton, submit } = open(character);
    pickTarget(2);
    expect(submitButton().textContent).toContain('Level down to 2');
    await next();
    expect(el.textContent).toContain('Level 4');
    expect(el.textContent).toContain('Attribute Score Improvement: Luck +2');
    expect(el.textContent).toContain('Specialty: Healer');
    // Losses read as losses.
    expect(el.textContent).toMatch(/You lose \d+ Health, \d+ base magicka and one hit die/);
    expect(el.textContent).not.toContain('Health +');
    expect(el.textContent).toContain("Spells above your new limit stay known but can't be cast");
    expect(submitButton().className).toContain('button-danger');
    await next();
    expect(submit.mock.calls[0][0]).toMatchObject({ level: 2 });
    expect(Object.keys(submit.mock.calls[0][0].rememberedLevels).sort()).toEqual(['3', '4']);
  });

  it('shows the save problem and stays open', async () => {
    const submit = vi.fn(async (_c: LevelChange): Promise<string | null> => 'offline');
    const { el, next, pickTarget, close } = open(testCharacter(), submit);
    pickTarget(2);
    await next();
    await next();
    await next();
    expect(el.querySelector('#level-problem')?.textContent).toContain('offline');
    expect(close).not.toHaveBeenCalled();
  });
});
