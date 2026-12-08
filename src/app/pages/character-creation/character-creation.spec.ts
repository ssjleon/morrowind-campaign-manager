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
import { testData } from './logic/testing';

describe('CharacterCreationPage', () => {
  let fixture: ComponentFixture<CharacterCreationPage>;
  let el: HTMLElement;
  let backend: Record<string, ReturnType<typeof vi.fn>>;
  let confirm: { ask: ReturnType<typeof vi.fn> };

  beforeEach(async () => {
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
});
