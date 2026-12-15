import { Location } from '@angular/common';
import {
  afterNextRender,
  Component,
  computed,
  effect,
  ElementRef,
  inject,
  Injector,
  input,
  linkedSignal,
  resource,
  signal,
  viewChild,
} from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { firstValueFrom, forkJoin, map } from 'rxjs';
import { AuthService } from '../../core/auth.service';
import { CanLeave } from '../../core/unsaved-changes.guard';
import { Character, CREATION_STEPS, CreationStep, WithId } from '../../models';
import { JoinActions } from '../../campaigns/join-actions';
import { normalizeJoinCode, spacedJoinCode } from '../../campaigns/join-code';
import { reportWriteError } from '../../core/firestore-errors';
import { forgetJoin, rememberedJoin, rememberJoin } from './join-memory';
import { RulesDataService } from '../../services/rules-data.service';
import { ConfirmService } from '../../shared/confirm-dialog/confirm-dialog';
import { Panel } from '../../shared/panel/panel';
import { CreationActions } from './creation-actions';
import { CreationSummaryPanel } from './creation-summary/creation-summary';
import { DraftStore } from './draft-store';
import { CreationData } from './logic/creation-data';
import { buildCharacter } from './logic/finish';
import {
  canVisit,
  NAME_MAX_LENGTH,
  nextStep,
  previousStep,
  STEP_LABELS,
  stepIndex,
  stepProblems,
  withStep,
} from './logic/steps';
import { AttributesStep } from './steps/attributes-step';
import { BirthsignStep } from './steps/birthsign-step';
import { ClassStep } from './steps/class-step';
import { RaceStep } from './steps/race-step';
import { ReviewStep } from './steps/review-step';
import { SkillsStep } from './steps/skills-step';
import { SpellsStep } from './steps/spells-step';

/** How long Leave waits for a pending save before asking. */
const LEAVE_FLUSH_MS = 3000;

/**
 * The character creation wizard, at /characters/new and /characters/:id/create.
 *
 * Layout: one panel with the name and the step indicator on top, the current step on the
 * left, the live summary on the right (below on phones), Back / Next at the bottom.
 * State lives in DraftStore (provided here, so each visit starts fresh); see it for saving.
 */
@Component({
  selector: 'app-character-creation',
  imports: [
    RouterLink,
    Panel,
    CreationSummaryPanel,
    RaceStep,
    ClassStep,
    BirthsignStep,
    AttributesStep,
    SkillsStep,
    SpellsStep,
    ReviewStep,
  ],
  providers: [DraftStore, CreationActions],
  templateUrl: './character-creation.html',
  styleUrl: './character-creation.scss',
  host: { '(window:beforeunload)': 'onBeforeUnload($event)' },
})
export class CharacterCreationPage implements CanLeave {
  private readonly rulesData = inject(RulesDataService);
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly location = inject(Location);
  private readonly confirm = inject(ConfirmService);
  private readonly injector = inject(Injector);
  protected readonly store = inject(DraftStore);
  private readonly actions = inject(CreationActions);
  private readonly joinActions = inject(JoinActions);

  /** The draft's id from /characters/:id/create; undefined at /characters/new. */
  readonly id = input<string>();
  /** ?join=<code>: an invite's "Create a new character"; it asks to join when finished. */
  readonly join = input<string>();

  /** The join code to send the request with when the character is finished. */
  protected readonly joinCode = linkedSignal(() => {
    const id = this.id();
    return normalizeJoinCode(this.join() ?? (id ? (rememberedJoin(id) ?? '') : '')) || null;
  });
  /** The campaign behind it, for the note ("asks to join The Red Year"). */
  protected readonly joinPreview = resource({
    params: () => ({ code: this.joinCode() }),
    loader: async ({ params }) =>
      params.code ? (await this.joinActions.lookUp(params.code)).preview : null,
  });
  protected readonly spacedJoinCode = spacedJoinCode;

  protected readonly steps = CREATION_STEPS;
  protected readonly stepLabels = STEP_LABELS;
  protected readonly nameMax = NAME_MAX_LENGTH;
  protected readonly choices = this.store.choices;

  /**
   * The five rules files, loaded together (each is cached by RulesDataService).
   * A plain resource() with firstValueFrom rather than rxResource: rxResource lives in
   * @angular/core/rxjs-interop, which the first download already uses (toSignal), so it
   * and its rxjs dependencies would be pulled into that first download.
   */
  protected readonly data = resource<CreationData, void>({
    loader: () =>
      firstValueFrom(
        forkJoin({
          races: this.rulesData.load('races'),
          classes: this.rulesData.load('classes'),
          birthsigns: this.rulesData.load('birthsigns'),
          skills: this.rulesData.load('skills'),
          spells: this.rulesData.load('spells'),
        }).pipe(
          map((d) => ({
            races: d.races.races,
            classes: d.classes.classes,
            birthsigns: d.birthsigns.birthsigns,
            skills: d.skills,
            spells: d.spells,
          })),
        ),
      ),
  });

  /** Opening a saved draft: 'new' at /characters/new. */
  protected readonly draft = resource({
    params: () => ({ id: this.id() }),
    loader: async ({ params }) => (params.id ? this.store.load(params.id) : ('new' as const)),
  });

  protected readonly ready = computed(
    () => this.data.hasValue() && this.draft.hasValue() && this.draft.value() !== 'missing',
  );

  protected readonly currentStep = computed(() => this.choices().currentStep);
  protected readonly problems = computed(() => {
    const data = this.data.value();
    return data ? stepProblems(this.currentStep(), this.choices(), data) : [];
  });
  protected readonly isFirst = computed(() => previousStep(this.currentStep()) === null);
  protected readonly isLast = computed(() => nextStep(this.currentStep()) === null);

  protected readonly busy = signal(false);
  protected readonly finishError = signal<string | null>(null);

  private readonly stepBody = viewChild<ElementRef<HTMLElement>>('stepBody');

  constructor() {
    effect(() => this.actions.data.set(this.data.value() ?? null));
    // A finished character has no wizard: show its sheet instead.
    effect(() => {
      const id = this.id();
      if (this.draft.value() === 'active' && id) {
        void this.router.navigate(['/characters', id], { replaceUrl: true });
      }
    });
  }

  protected stepState(step: CreationStep): 'current' | 'done' | 'open' | 'locked' {
    const data = this.data.value();
    const choices = this.choices();
    if (step === choices.currentStep) return 'current';
    if (!data || !canVisit(step, choices, data)) return 'locked';
    return stepIndex(step) < stepIndex(choices.furthestStep) ? 'done' : 'open';
  }

  protected setName(event: Event): void {
    this.store.patch({ name: (event.target as HTMLInputElement).value });
  }

  protected goTo(step: CreationStep): void {
    const data = this.data.value();
    if (!data || !canVisit(step, this.choices(), data)) return;
    this.store.patch(withStep(this.choices(), step));
    this.focusStep();
  }

  protected back(): void {
    const previous = previousStep(this.currentStep());
    if (previous) this.goTo(previous);
  }

  /** On the first Next the draft is created and the URL becomes /characters/:id/create. */
  protected async next(): Promise<void> {
    const next = nextStep(this.currentStep());
    if (!next || this.problems().length || this.busy()) return;
    this.busy.set(true);
    try {
      this.store.patch(withStep(this.choices(), next));
      if (!this.store.id()) {
        const id = await this.store.start();
        // Changes the address bar without navigating, so this page and its state stay.
        const code = this.joinCode();
        if (code) {
          rememberJoin(id, code);
          this.location.replaceState(`/characters/${id}/create`, `join=${code}`);
        } else {
          this.location.replaceState(`/characters/${id}/create`);
        }
      }
    } finally {
      this.busy.set(false);
    }
    this.focusStep();
  }

  protected async finish(): Promise<void> {
    const data = this.data.value();
    const uid = this.auth.user()?.uid;
    if (!data || !uid || this.problems().length || this.busy()) return;
    this.busy.set(true);
    this.finishError.set(null);
    try {
      const built = buildCharacter(this.choices(), uid, data);
      await this.store.finish(built);
      const id = this.store.id()!;
      const code = this.joinCode();
      if (code) {
        forgetJoin(id);
        const sent = await this.askToJoin({ ...built, id, createdAt: null, updatedAt: null }, code);
        // Refused or failed: the sheet opens the campaign dialog with the code and the reason.
        if (!sent) {
          await this.router.navigate(['/characters', id], { queryParams: { join: code } });
          return;
        }
      }
      await this.router.navigate(['/characters', id]);
    } catch {
      // DraftStore.finish logged the real error and kept the reason.
      this.finishError.set(
        `Couldn't create the character: ${this.store.saveError() ?? 'unknown error'} Your draft is kept.`,
      );
    } finally {
      this.busy.set(false);
    }
  }

  /** Sends the join request of a character just finished; whether it was sent. */
  private async askToJoin(character: WithId<Character>, code: string): Promise<boolean> {
    const user = this.auth.user();
    if (!user) return false;
    try {
      return (await this.joinActions.send(character, code, user)).ok;
    } catch (error) {
      reportWriteError('Sending a join request after creation', error);
      return false;
    }
  }

  /** The player decided not to ask to join after all. */
  protected dropJoin(): void {
    const id = this.store.id();
    if (id) forgetJoin(id);
    this.joinCode.set(null);
    if (id) this.location.replaceState(`/characters/${id}/create`);
  }

  canLeave(): boolean | Promise<boolean> {
    return this.store.hasUnsavedChanges() ? this.confirmLeave() : true;
  }

  private async confirmLeave(): Promise<boolean> {
    if (this.store.id()) {
      // Give a pending save a moment to finish, so leaving right after a change is quiet.
      const wait = new Promise((resolve) => setTimeout(resolve, LEAVE_FLUSH_MS));
      await Promise.race([this.store.flush().catch(() => {}), wait]);
      if (!this.store.hasUnsavedChanges()) return true;
    }
    return this.confirm.ask({
      title: 'Leave character creation?',
      message: this.store.id()
        ? "Your latest changes haven't been saved yet. If you leave now, they will be lost."
        : 'This character is saved from the first Next on. If you leave now, your choices will be lost.',
      confirmLabel: 'Leave',
      cancelLabel: 'Stay',
    });
  }

  /** Closing or reloading the tab: the browser shows its own "Leave site?" prompt. */
  protected onBeforeUnload(event: BeforeUnloadEvent): void {
    if (this.store.hasUnsavedChanges()) event.preventDefault();
  }

  /** After a step change, move focus to the new step's heading (for screen readers too). */
  private focusStep(): void {
    afterNextRender(
      () => this.stepBody()?.nativeElement.querySelector<HTMLElement>('.step-heading')?.focus(),
      { injector: this.injector },
    );
  }

  protected retry(): void {
    if (this.data.error()) this.data.reload();
    if (this.draft.error()) this.draft.reload();
  }
}
