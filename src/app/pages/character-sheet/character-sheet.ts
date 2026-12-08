import { Component, inject, input, resource } from '@angular/core';
import { RouterLink } from '@angular/router';
import { CharacterBackend } from '../../services/character-backend';
import { Panel } from '../../shared/panel/panel';

/**
 * Placeholder character sheet at /characters/:id, so finishing creation has somewhere to go.
 * The real sheet (computed numbers, resources, inventory) comes in a later task.
 * No background image: the sheet stays plain (see app.routes.ts).
 */
@Component({
  selector: 'app-character-sheet',
  imports: [RouterLink, Panel],
  template: `
    @if (character.isLoading()) {
      <p role="status">Loading character…</p>
    } @else if (character.error() || !character.value()) {
      <app-panel heading="Character not found" [level]="1">
        <p>This character doesn't exist, or it isn't yours.</p>
        <a class="button" routerLink="/dashboard">Back to your dashboard</a>
      </app-panel>
    } @else {
      @let c = character.value()!;
      <app-panel [heading]="c.name || 'Unnamed character'" [level]="1">
        @if (c.status === 'draft') {
          <p>This character is still a draft.</p>
          <a class="button-primary" [routerLink]="['/characters', c.id, 'create']">
            Continue creating
          </a>
        } @else {
          <p>The character sheet isn't built yet. Your character is saved.</p>
          <a class="button" routerLink="/dashboard">Back to your dashboard</a>
        }
      </app-panel>
    }
  `,
  styles: `
    :host {
      display: block;
      max-width: 32rem;
      margin: 1rem auto;
    }
  `,
})
export class CharacterSheetPage {
  private readonly backend = inject(CharacterBackend);
  /** From the route's :id, via withComponentInputBinding() in app.config.ts. */
  readonly id = input.required<string>();

  protected readonly character = resource({
    params: () => this.id(),
    loader: ({ params }) => this.backend.get(params),
  });
}
