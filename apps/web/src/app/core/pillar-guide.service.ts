import { inject, Injectable } from '@angular/core';
import { MatDialog } from '@angular/material/dialog';

/**
 * Opens the pillar guide, the list of every pillar with its definition, from
 * the search card's "Understand our metrics".
 *
 * Separate from `AboutSciService`, which opens the four-step walkthrough of
 * how the score works. The two answer different questions, and the
 * walkthrough is still what the footer and the dashboard sidebar open.
 */
@Injectable({ providedIn: 'root' })
export class PillarGuideService {
  private readonly dialog = inject(MatDialog);

  /** Loaded on demand, so the search card's bundle carries none of the dialog. */
  async open(): Promise<void> {
    const { PillarGuideDialog } =
      await import('../features/explore/pillar-guide/pillar-guide-dialog');

    this.dialog.open(PillarGuideDialog, {
      panelClass: 'sc-dialog',
      width: 'min(34rem, calc(100vw - 2rem))',
      maxHeight: 'calc(100vh - 2rem)',
      ariaLabelledBy: 'pillar-guide-title',
      autoFocus: 'first-tabbable',
      restoreFocus: true,
    });
  }
}
