import { Dialog, DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { Component, inject, Injectable } from '@angular/core';
import { firstValueFrom } from 'rxjs';

export interface ConfirmOptions {
  title: string;
  message: string;
  /** Shown as a bulleted list under the message, e.g. what a change will clear. */
  items?: string[];
  confirmLabel: string;
  cancelLabel?: string;
}

let nextId = 0;

/** The dialog's content. Open it through ConfirmService, not directly. */
@Component({
  selector: 'app-confirm-dialog',
  templateUrl: './confirm-dialog.html',
  styleUrl: './confirm-dialog.scss',
})
export class ConfirmDialog {
  protected readonly options = inject<DialogData>(DIALOG_DATA);
  protected readonly ref = inject<DialogRef<boolean>>(DialogRef);
}

interface DialogData extends ConfirmOptions {
  titleId: string;
  messageId: string;
}

/**
 * Asks the player to confirm something, in a modal dialog:
 *
 *   if (await confirm.ask({ title: 'Delete draft?', message: '...', confirmLabel: 'Delete' }))
 *
 * Built on the Angular CDK Dialog, which traps focus inside the dialog, closes on Escape
 * (= cancel) and gives focus back to the button that opened it. Cancel is focused first,
 * so pressing Enter by accident never confirms. Tests replace this service through DI.
 */
@Injectable({ providedIn: 'root' })
export class ConfirmService {
  private readonly dialog = inject(Dialog);

  async ask(options: ConfirmOptions): Promise<boolean> {
    const id = nextId++;
    const data: DialogData = {
      ...options,
      titleId: `confirm-title-${id}`,
      messageId: `confirm-message-${id}`,
    };
    const ref = this.dialog.open<boolean, DialogData, ConfirmDialog>(ConfirmDialog, {
      data,
      role: 'alertdialog',
      ariaLabelledBy: data.titleId,
      ariaDescribedBy: data.messageId,
      backdropClass: 'app-dialog-backdrop',
      panelClass: 'app-dialog-panel',
      autoFocus: '.confirm-cancel',
    });
    return (await firstValueFrom(ref.closed)) === true;
  }
}
