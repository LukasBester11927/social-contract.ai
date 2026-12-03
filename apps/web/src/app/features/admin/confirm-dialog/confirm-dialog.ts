import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';

/** One labelled value in the dialog's summary of what is about to change. */
export interface ConfirmFact {
  label: string;
  value: string | number;
}

/**
 * What a confirmation says. Everything is the caller's words: the dialog
 * knows the shape of the question and nothing about the action behind it.
 */
export interface ConfirmOptions {
  /** A question, naming the action: "Suspend this account?". */
  title: string;
  /** What happens if they go ahead, and whether it can be undone. */
  body: string;
  /**
   * The row the action is about, so that the confirmation is a chance to
   * notice the wrong one was clicked. "This user" names nobody.
   */
  facts?: readonly ConfirmFact[];
  /** The way out when there is a gentler action, such as archiving instead of deleting. */
  note?: string;
  /** The verb on the button, never "OK": "Suspend account", "Send email". */
  confirmLabel: string;
  /**
   * `danger` for anything that takes something away from somebody. Defaults
   * to `primary`.
   */
  tone?: 'primary' | 'danger';
}

/**
 * The one confirmation every admin action asks through.
 *
 * Open it with `ConfirmService.ask` rather than directly, which also sets the
 * panel class and the label a screen reader announces. It closes with true
 * only from the confirm button; Escape, the backdrop and Cancel all close
 * with false, so a caller can treat anything but true as "do nothing".
 */
@Component({
  selector: 'sc-confirm-dialog',
  imports: [MatIconModule],
  templateUrl: './confirm-dialog.html',
  styleUrl: '../admin-dialog.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ConfirmDialog {
  private readonly dialogRef =
    inject<MatDialogRef<ConfirmDialog, boolean>>(MatDialogRef);

  protected readonly options = inject<ConfirmOptions>(MAT_DIALOG_DATA);

  protected confirm(): void {
    this.dialogRef.close(true);
  }

  protected cancel(): void {
    this.dialogRef.close(false);
  }
}
