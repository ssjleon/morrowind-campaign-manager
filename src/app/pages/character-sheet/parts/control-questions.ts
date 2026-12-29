import { Component, ElementRef, inject } from '@angular/core';
import { ControlActions, SaveQuestion } from '../control-actions';
import { SheetStore } from '../sheet-store';

/**
 * The save questions not answered yet, one line each, under the header in every layout: "Command
 * Creature (DC 16): did it fail its save?" Yes opens the picker, No is the end of it. They block
 * nothing else on the sheet and aren't saved.
 */
@Component({
  selector: 'app-control-questions',
  template: `
    @if (!store.readOnly()) {
      @for (q of control.questions(); track q.id) {
        <div class="question" role="group" [attr.aria-label]="q.text">
          <span>{{ q.text }}</span>
          <button type="button" class="small" aria-haspopup="dialog" (click)="yes(q)">Yes</button>
          <button type="button" class="small" (click)="no(q)">No</button>
        </div>
      }
      @if (control.problem(); as p) {
        <p class="field-error" role="alert">{{ p }}</p>
      }
    }
  `,
  // Nothing open: no empty grid row on the sheet.
  host: {
    '[style.display]': "control.questions().length && !store.readOnly() ? null : 'none'",
  },
  styles: `
    @use 'tokens' as *;
    @use 'mixins' as *;
    @use 'sheet' as *;
    :host {
      display: grid;
      gap: $space-1;
    }
    .question {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: $space-2;
      padding: $space-1 $space-3;
      border: 1px solid $color-brass;
      background: $color-panel-raised;
    }
    span {
      overflow-wrap: anywhere;
    }
    .small {
      @include small-button;
    }
    p {
      margin: 0;
    }
  `,
})
export class ControlQuestions {
  protected readonly store = inject(SheetStore);
  protected readonly control = inject(ControlActions);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  protected async yes(question: SaveQuestion): Promise<void> {
    await question.yes();
    if (!question.isOpen()) this.focusNext();
  }

  protected no(question: SaveQuestion): void {
    question.no();
    this.focusNext();
  }

  /** The line goes with its focused button: on to the next line, or the first control below. */
  private focusNext(): void {
    setTimeout(() => {
      const host = this.host.nativeElement;
      const next =
        host.querySelector<HTMLElement>('button') ??
        host.parentElement?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]');
      if (host.ownerDocument.activeElement === host.ownerDocument.body) next?.focus();
    });
  }
}
