import { FakeCampaignBackend, testCampaign } from '../../campaigns/testing';
import { CampaignBackend } from '../../services/campaign-backend';
import { Location } from '@angular/common';
import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { AuthService } from '../../core/auth.service';
import { CharacterBackend } from '../../services/character-backend';
import { RulesDataService } from '../../services/rules-data.service';
import { ConfirmService } from '../../shared/confirm-dialog/confirm-dialog';
import { CharacterCreationPage } from './character-creation';
import { DICE_RANDOM } from './creation-actions';
import { CreationChoices } from '../../models';
import { completeChoices, testData, testPool } from './logic/testing';

describe('CharacterCreationPage', () => {
  let fixture: ComponentFixture<CharacterCreationPage>;
  let el: HTMLElement;
  let backend: Record<string, ReturnType<typeof vi.fn>>;
  let confirm: { ask: ReturnType<typeof vi.fn> };
  let campaigns: FakeCampaignBackend;

  beforeEach(async () => {
    campaigns = new FakeCampaignBackend();
    campaigns.add(testCampaign({ name: 'The Red Year' }));
    localStorage.clear();
    backend = {
      newId: vi.fn(async () => 'new-id'),
      saveDraft: vi.fn(async () => {}),
      saveNewCharacter: vi.fn(async () => {}),
      get: vi.fn(async () => null),
    };
    confirm = { ask: vi.fn(async () => true) };
    const files: Record<string, unknown> = {
      races: { races: testData.races },
      classes: { classes: testData.classes },
      birthsigns: { birthsigns: testData.birthsigns },
      skills: testData.skills,
      spells: testData.spells,
    };
    TestBed.configureTestingModule({
      imports: [CharacterCreationPage],
      providers: [
        provideRouter([]),
        { provide: AuthService, useValue: { user: signal({ uid: 'alice' }) } },
        { provide: CharacterBackend, useValue: backend },
        { provide: ConfirmService, useValue: confirm },
        { provide: RulesDataService, useValue: { load: (f: string) => of(files[f]) } },
        { provide: DICE_RANDOM, useValue: () => 0.99 },
        { provide: CampaignBackend, useValue: campaigns.asBackend() },
      ],
    });
    fixture = TestBed.createComponent(CharacterCreationPage);
    el = fixture.nativeElement;
    await fixture.whenStable();
  });

  const button = (text: string) =>
    [...el.querySelectorAll<HTMLButtonElement>('button')].find((b) =>
      b.textContent?.trim().startsWith(text),
    )!;
  const heading = () => el.querySelector('.step-heading')?.textContent?.trim();
  async function pick(name: string, value: string) {
    el.querySelector<HTMLInputElement>(`input[name='${name}'][value='${value}']`)!.click();
    await fixture.whenStable();
  }

  it('starts on Race with Next disabled and says what is missing', () => {
    expect(heading()).toBe('Race');
    expect(button('Next').disabled).toBe(true);
    expect(el.querySelector('#step-problems')?.textContent).toContain('Choose a race.');
    expect(button('Next').getAttribute('aria-describedby')).toBe('step-problems');
  });

  it('shows every step, with only the current one marked', () => {
    const steps = [...el.querySelectorAll('.steps li')];
    expect(steps.map((s) => s.textContent?.replace(/\s+/g, ' ').trim())).toEqual([
      '1 Race',
      '2 Class (not reached yet)',
      '3 Birthsign (not reached yet)',
      '4 Attributes (not reached yet)',
      '5 Skills (not reached yet)',
      '6 Spells (not reached yet)',
      '7 Review (not reached yet)',
    ]);
    expect(el.querySelector('[aria-current=step]')?.textContent).toContain('Race');
    expect(el.querySelectorAll('.steps button')).toHaveLength(0);
  });

  it('enables Next once race and sex are chosen; the first Next creates the draft', async () => {
    const replaceState = vi.spyOn(TestBed.inject(Location), 'replaceState');
    await pick('race', 'nord');
    expect(button('Next').disabled).toBe(true);
    await pick('sex', 'female');
    expect(button('Next').disabled).toBe(false);

    button('Next').click();
    await fixture.whenStable();
    expect(heading()).toBe('Class');
    expect(backend['newId']).toHaveBeenCalled();
    expect(backend['saveDraft']).toHaveBeenCalledWith(
      'new-id',
      expect.objectContaining({ raceId: 'nord', sex: 'female', currentStep: 'class' }),
    );
    expect(replaceState).toHaveBeenCalledWith('/characters/new-id/create');
  });

  it('an invite: notes the campaign, keeps the code through the first Next', async () => {
    fixture = TestBed.createComponent(CharacterCreationPage);
    fixture.componentRef.setInput('join', 'abc234');
    el = fixture.nativeElement;
    await fixture.whenStable();
    expect(el.querySelector('.join-note')?.textContent).toContain('The Red Year');
    expect(el.querySelector('.join-note')?.textContent).toContain('ABC 234');
    const replaceState = vi.spyOn(TestBed.inject(Location), 'replaceState');
    await pick('race', 'nord');
    await pick('sex', 'female');
    button('Next').click();
    await fixture.whenStable();
    expect(replaceState).toHaveBeenCalledWith('/characters/new-id/create', 'join=ABC234');
    expect(localStorage.getItem('join-after-create:new-id')).toBe('ABC234');
    button("Don't ask to join").click();
    await fixture.whenStable();
    expect(el.querySelector('.join-note')).toBeNull();
    expect(localStorage.getItem('join-after-create:new-id')).toBeNull();
  });

  it('shows both portraits of the race, whichever sex is chosen', async () => {
    const portraits = () =>
      [...el.querySelectorAll('.sex-card')].map((card) => [
        card.querySelector('input')!.value,
        card.querySelector('img')?.getAttribute('src'),
      ]);
    expect(portraits()).toEqual([
      ['male', undefined],
      ['female', undefined],
    ]);
    const both = [
      ['male', '/images/races/Dark_Elf_male.svg'],
      ['female', '/images/races/Dark_Elf_female.svg'],
    ];
    await pick('race', 'dark-elf');
    expect(portraits()).toEqual(both);
    await pick('sex', 'female');
    expect(portraits()).toEqual(both);
  });

  it('lets the player jump back to a completed step', async () => {
    await pick('race', 'nord');
    await pick('sex', 'male');
    button('Next').click();
    await fixture.whenStable();

    const back = el.querySelector<HTMLButtonElement>('.steps li.done button')!;
    expect(back.textContent).toContain('Race');
    back.click();
    await fixture.whenStable();
    expect(heading()).toBe('Race');
    // Class was reached, so it can be jumped to again.
    expect(el.querySelector('.steps li.open button')?.textContent).toContain('Class');
  });

  it('asks before a new class clears chosen skills, and keeps them on cancel', async () => {
    await pick('race', 'nord');
    await pick('sex', 'male');
    button('Next').click();
    await fixture.whenStable();
    await pick('class', 'mage');
    fixture.componentInstance['store'].patch({ chosenSkillProficiencies: ['lore'] });

    confirm.ask.mockResolvedValueOnce(false);
    await pick('class', 'bard');
    expect(confirm.ask).toHaveBeenCalledWith(
      expect.objectContaining({ items: ['Your chosen skills (Lore)'] }),
    );
    expect(fixture.componentInstance['store'].choices().classId).toBe('mage');
    expect(el.querySelector<HTMLInputElement>("input[value='mage']")!.checked).toBe(true);
    expect(el.querySelector<HTMLInputElement>("input[value='bard']")!.checked).toBe(false);
  });

  it('needs no confirmation to leave before anything is chosen', () => {
    expect(fixture.componentInstance.canLeave()).toBe(true);
  });

  it('asks before leaving with choices that were never saved', async () => {
    await pick('race', 'nord');
    confirm.ask.mockResolvedValueOnce(false);
    expect(await fixture.componentInstance.canLeave()).toBe(false);
  });

  it('labels each rolled score card with its dice, and the table fields with labels', async () => {
    backend['get'].mockResolvedValue({
      ...completeChoices({
        attributePool: testPool(),
        baseAttributes: { strength: { method: 'rolled', value: 15, poolIndex: 0 } },
        currentStep: 'attributes',
        furthestStep: 'attributes',
      }),
      id: 'd1',
      status: 'draft',
      ownerId: 'alice',
      campaignId: null,
      updatedAt: null,
    });
    fixture.componentRef.setInput('id', 'd1');
    await fixture.whenStable();

    expect(el.querySelector('.pool')?.textContent).toContain(
      'Each score = the 3 highest of 4d6; the dimmed die was dropped.',
    );
    const cards = [...el.querySelectorAll('.pool-set')];
    expect(cards).toHaveLength(8);
    // testPool's first set is 1, 6, 5, 4 with the 1 dropped.
    expect(cards[0].querySelector('.visually-hidden')?.textContent?.trim()).toBe(
      'Score 15: dice 6, 5, 4, dropped 1; used for Strength',
    );
    expect(cards[1].querySelector('.visually-hidden')?.textContent?.trim()).toMatch(
      /^Score 14: .*; unused$/,
    );
    const dropped = cards[0].querySelectorAll('.die.dropped');
    expect(dropped).toHaveLength(1);
    expect(cards[0].querySelector('.die-caption')?.textContent).toBe('dropped');

    const score = el.querySelector<HTMLInputElement>('#score-luck')!;
    expect(score.placeholder).toBe('3-18');
    expect(el.querySelector("label[for='score-luck']")?.textContent?.trim()).toBe(
      'Luck score (3-18)',
    );
    expect(el.querySelector("label[for='pool-luck']")).not.toBeNull();
    expect(el.querySelector<HTMLSelectElement>('#pool-luck')!.options[0].text).toBe('Pick');
    // Each attribute's name explains what it does.
    const tips = [...el.querySelectorAll('tbody th app-info-tip')];
    expect(tips).toHaveLength(8);
    expect(tips[7].textContent).toContain('your ability to perceive the world around you');
  });

  it('only lets scores of 3-18 be typed', async () => {
    backend['get'].mockResolvedValue({
      ...completeChoices({
        baseAttributes: {},
        currentStep: 'attributes',
        furthestStep: 'attributes',
      }),
      id: 'd1',
      status: 'draft',
      ownerId: 'alice',
      campaignId: null,
      updatedAt: null,
    });
    fixture.componentRef.setInput('id', 'd1');
    await fixture.whenStable();
    const field = el.querySelector<HTMLInputElement>('#score-luck')!;
    const luck = () => fixture.componentInstance['store'].choices().baseAttributes['luck'];
    async function typeText(text: string) {
      field.value = text;
      field.dispatchEvent(new Event('input'));
      await fixture.whenStable();
    }

    await typeText('15');
    expect(luck()).toEqual({ method: 'manual', value: 15 });

    await typeText('19'); // refused: the field goes back to 15, nothing saved
    expect(field.value).toBe('15');
    expect(luck()).toEqual({ method: 'manual', value: 15 });

    await typeText('');
    await typeText('2'); // can't become 3-18
    expect(field.value).toBe('');
    await typeText('1'); // may become 10-18: shown, not saved
    expect(field.value).toBe('1');
    expect(luck()).toBeUndefined();
    field.dispatchEvent(new FocusEvent('blur'));
    expect(field.value).toBe('');

    const e = new KeyboardEvent('keydown', { key: 'e', cancelable: true });
    field.dispatchEvent(e);
    expect(e.defaultPrevented).toBe(true);
    const digit = new KeyboardEvent('keydown', { key: '7', cancelable: true });
    field.dispatchEvent(digit);
    expect(digit.defaultPrevented).toBe(false);
  });

  describe('The Warrior birthsign', () => {
    /** Opens a saved draft on the Birthsign step with The Warrior and its dice rolled. */
    async function openWarrior(birthsignRoll: CreationChoices['birthsignRoll']) {
      backend['get'].mockResolvedValue({
        ...completeChoices({
          birthsignId: 'the-warrior',
          warwyrdDice: [2, 4, 1],
          birthsignRoll,
          currentStep: 'birthsign',
          furthestStep: 'birthsign',
        }),
        id: 'd1',
        status: 'draft',
        ownerId: 'alice',
        campaignId: null,
        updatedAt: null,
      });
      fixture.componentRef.setInput('id', 'd1');
      await fixture.whenStable();
    }
    const field = () => el.querySelector<HTMLInputElement>('#warwyrd-manual');
    async function type(text: string) {
      field()!.value = text;
      field()!.dispatchEvent(new Event('input'));
      await fixture.whenStable();
    }

    it('shows the rolled dice with the highest one marked and its result', async () => {
      await openWarrior({ method: 'rolled', value: 4 });
      expect(heading()).toBe('Birthsign');
      const dice = [...el.querySelectorAll('.warwyrd .die')];
      expect(dice.map((d) => d.textContent?.trim())).toEqual(['2', '4', '1']);
      expect(dice.map((d) => d.classList.contains('kept'))).toEqual([false, true, false]);
      expect(el.querySelector('.warwyrd .result')?.textContent).toContain('Result: 4');
      expect(field()).toBeNull();
    });

    it('"Enter my own roll" shows a focused field; 2 enables Next, 5 shows an error', async () => {
      await openWarrior({ method: 'rolled', value: 4 });
      await pick('warwyrd', 'manual');
      expect(field()).not.toBeNull();
      expect(el.querySelector("label[for='warwyrd-manual']")?.textContent).toContain(
        'Your roll (1-4)',
      );
      expect(document.activeElement).toBe(field());
      expect(button('Next').disabled).toBe(true);

      await type('2');
      expect(button('Next').disabled).toBe(false);
      expect(el.querySelector('#warwyrd-error')).toBeNull();
      expect(fixture.componentInstance['store'].choices().birthsignRoll).toEqual({
        method: 'manual',
        value: 2,
      });

      await type('5');
      expect(el.querySelector('#warwyrd-error')?.textContent).toContain(
        'Enter a whole number from 1 to 4.',
      );
      expect(field()!.getAttribute('aria-invalid')).toBe('true');
      expect(button('Next').disabled).toBe(true);
      expect(el.querySelector('#step-problems')?.textContent).toContain(
        'Your Warwyrd roll must be a whole number from 1 to 4.',
      );
    });

    it('hides the field when the average is taken, and uses it', async () => {
      await openWarrior({ method: 'manual', value: 2 });
      expect(field()).not.toBeNull();
      await pick('warwyrd', 'average');
      expect(field()).toBeNull();
      expect(fixture.componentInstance['store'].choices().birthsignRoll).toEqual({
        method: 'average',
        value: 3,
      });
      expect(button('Next').disabled).toBe(false);
    });

    it('restores the selected option and the typed value from a draft', async () => {
      await openWarrior({ method: 'manual', value: 5 });
      expect(
        el.querySelector<HTMLInputElement>("input[name='warwyrd'][value='manual']")!.checked,
      ).toBe(true);
      expect(field()!.value).toBe('5');
      expect(el.querySelector('#warwyrd-error')).not.toBeNull();
      // Opening a draft doesn't move the focus into the field.
      expect(document.activeElement).not.toBe(field());
    });
  });
});
