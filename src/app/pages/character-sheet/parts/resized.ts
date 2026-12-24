import { DestroyRef, Directive, ElementRef, inject, output } from '@angular/core';

/**
 * Tells when the element's size changes, so an overlay that grew (a roll's result, "Enter my
 * own dice") can be placed again instead of running off the screen.
 */
@Directive({ selector: '[appResized]' })
export class Resized {
  readonly appResized = output<void>();

  constructor() {
    if (typeof ResizeObserver === 'undefined') return; // jsdom
    const observer = new ResizeObserver(() => this.appResized.emit());
    observer.observe(inject<ElementRef<HTMLElement>>(ElementRef).nativeElement);
    inject(DestroyRef).onDestroy(() => observer.disconnect());
  }
}
