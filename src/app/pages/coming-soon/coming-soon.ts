import { Component, inject } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { Panel } from '../../shared/panel/panel';

/** Placeholder for pages that aren't built yet. The heading comes from the route's data. */
@Component({
  selector: 'app-coming-soon',
  imports: [RouterLink, Panel],
  template: `
    <app-panel [heading]="heading" [level]="1">
      <p>This part of the campaign manager isn't built yet.</p>
      <a class="button" routerLink="/dashboard">Back to your dashboard</a>
    </app-panel>
  `,
  styles: `
    :host {
      display: block;
      max-width: 32rem;
      margin: 1rem auto;
    }
  `,
})
export class ComingSoonPage {
  protected readonly heading: string =
    inject(ActivatedRoute).snapshot.data['heading'] ?? 'Coming soon';
}
