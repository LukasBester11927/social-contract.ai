import { Injectable, inject } from '@angular/core';
import { MatDialog } from '@angular/material/dialog';
import { firstValueFrom } from 'rxjs';
import { ConfirmDialog, type ConfirmOptions } from './confirm-dialog';

/**
 * Ask an admin to confirm an action before it is sent.
 *
 * A service rather than a dialog each screen opens itself, because every
 * screen used to: two delete dialogs with the same template and the same
 * buttons, and the actions that mattered just as much (suspending somebody,
 * mailing them a reset link, taking a municipality off the register) asked
 * nothing at all. One call site shape is what makes adding the next one
 * cheaper than leaving it out.
 */
@Injectable({ providedIn: 'root' })
export class ConfirmService {
  private readonly dialog = inject(MatDialog);

  /**
   * @returns True only when the confirm button was pressed. Cancel, Escape
   *   and a click on the backdrop are all false.
   */
  async ask(options: ConfirmOptions): Promise<boolean> {
    const ref = this.dialog.open<ConfirmDialog, ConfirmOptions, boolean>(
      ConfirmDialog,
      {
        panelClass: 'sc-dialog',
        width: 'min(32rem, calc(100vw - 2rem))',
        maxHeight: 'calc(100vh - 2rem)',
        autoFocus: 'first-tabbable',
        restoreFocus: true,
        ariaLabelledBy: 'confirm-dialog-title',
        data: options,
      },
    );

    return (await firstValueFrom(ref.afterClosed())) === true;
  }
}
