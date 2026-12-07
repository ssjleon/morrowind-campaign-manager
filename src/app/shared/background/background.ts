import { Component, inject } from '@angular/core';
import { BackgroundService } from '../../core/background.service';

/**
 * The full-screen screenshot behind every page that opts in (route data
 * `{ background: true }`). Decorative only, so it's hidden from screen readers.
 * A dark gradient on top keeps text readable on bright and dark images alike.
 */
@Component({
  selector: 'app-background',
  host: { 'aria-hidden': 'true' },
  template: `
    @if (background.enabled()) {
      @for (layer of background.layers(); track layer.key) {
        <div class="background-layer" [style.background-image]="'url(' + layer.url + ')'"></div>
      }
      <div class="background-overlay"></div>
    }
  `,
  styleUrl: './background.scss',
})
export class Background {
  protected readonly background = inject(BackgroundService);
}
