import { Injectable, signal } from '@angular/core';

/**
 * A one-off message for the next page, e.g. "Your account was deleted." after the account
 * page sends the user home. The page that shows it calls take(), which also clears it, so
 * it appears once and is gone on the next visit.
 */
@Injectable({ providedIn: 'root' })
export class NoticeService {
  private readonly message = signal<string | null>(null);

  show(text: string): void {
    this.message.set(text);
  }

  /** The waiting message, or null. Clears it. */
  take(): string | null {
    const text = this.message();
    this.message.set(null);
    return text;
  }
}
