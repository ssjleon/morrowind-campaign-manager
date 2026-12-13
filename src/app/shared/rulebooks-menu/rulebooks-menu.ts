import { Component, ElementRef, inject, signal, viewChild } from '@angular/core';
import { RULEBOOKS } from './rulebooks';

/**
 * The header's "Rulebooks" button: a small list of the five rulebook PDFs to download.
 * Plain links in a show/hide list, without the CDK, because the header is in the first
 * download. Escape, a click elsewhere, tabbing away or choosing a book closes it.
 */
@Component({
  selector: 'app-rulebooks-menu',
  template: `
    <button
      #button
      type="button"
      class="button"
      aria-controls="rulebooks-list"
      [attr.aria-expanded]="open()"
      (click)="open.set(!open())"
    >
      Rulebooks
    </button>
    <ul id="rulebooks-list" aria-label="Download a rulebook (PDF)" [hidden]="!open()">
      @for (book of books; track book.file) {
        <li>
          <a
            [href]="'/rulebooks/' + book.file"
            [attr.download]="'Morrowind TTRPG - ' + book.name + '.pdf'"
            (click)="open.set(false)"
          >
            <span>{{ book.name }}</span>
            <span class="size">PDF, {{ book.size }}</span>
          </a>
        </li>
      }
    </ul>
  `,
  styleUrl: './rulebooks-menu.scss',
  host: {
    '(keydown.escape)': 'onEscape()',
    '(focusout)': 'onFocusOut($event)',
    '(document:click)': 'onDocumentClick($event)',
  },
})
export class RulebooksMenu {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly button = viewChild.required<ElementRef<HTMLButtonElement>>('button');
  protected readonly books = RULEBOOKS;
  protected readonly open = signal(false);

  protected onEscape(): void {
    if (!this.open()) return;
    this.open.set(false);
    this.button().nativeElement.focus();
  }

  /** relatedTarget is what gets the focus next: null for a click on plain text. */
  protected onFocusOut(event: FocusEvent): void {
    const next = event.relatedTarget as Node | null;
    if (next && !this.host.contains(next)) this.open.set(false);
  }

  protected onDocumentClick(event: Event): void {
    if (!this.host.contains(event.target as Node)) this.open.set(false);
  }
}
