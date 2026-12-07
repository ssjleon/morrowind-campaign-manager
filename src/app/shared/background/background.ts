import { Component, inject } from '@angular/core';
import { BackgroundService } from '../../core/background.service';

/**
 * The full-screen screenshot behind every page that opts in (route data
 * `{ background: true }`). Decorative only, so it's hidden from screen readers.
 * Each image carries its own dark overlay (strength from the manifest), so bright and dark
 * screenshots both stay readable, and the overlay fades in together with its image.
 */
@Component({
  selector: 'app-background',
  host: { 'aria-hidden': 'true' },
  template: `
    @if (background.enabled()) {
      @for (layer of background.layers(); track layer.key) {
        <div
          class="background-layer"
          [style.--image]="'url(' + layer.url + ')'"
          [style.--overlay]="layer.overlay"
        ></div>
      }
    }
  `,
  styleUrl: './background.scss',
})
export class Background {
  protected readonly background = inject(BackgroundService);
}
