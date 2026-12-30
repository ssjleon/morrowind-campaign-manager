import { Component } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ArmoryView } from '../../items/armory-view';
import { Panel } from '../../shared/panel/panel';

/** The view-only Armory (/armory), for planning. A normal page with a background. */
@Component({
  selector: 'app-armory-page',
  imports: [ArmoryView, Panel, RouterLink],
  template: `
    <app-panel heading="Armory" [level]="1">
      <app-armory-view />
      <a class="button back" routerLink="/dashboard">Back to your dashboard</a>
    </app-panel>
  `,
  styles: `
    @use 'tokens' as *;
    :host {
      display: block;
      max-width: 52rem;
      margin: 0 auto;
    }
    .back {
      margin-top: $space-4;
    }
  `,
})
export class ArmoryPage {}
