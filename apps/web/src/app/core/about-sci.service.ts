import { inject, Injectable } from '@angular/core';
import { MatDialog } from '@angular/material/dialog';

/**
 * Opens the "What is the SCI?" walkthrough dialog, from the dashboard
 * sidebar's "About" link and the public footer's "Understand the SCI". The
 * search card's "Understand our metrics" opens `PillarGuideService` instead.
 *
 * A service rather than `inject(MatDialog)` in each trigger, so the dialog's
 * configuration is written once.
 */
@Injectable({ providedIn: 'root' })
export class AboutSciService {
  private readonly dialog = inject(MatDialog);

  /** Loaded on demand, so neither trigger's bundle carries the dialog until someone opens it. */
  async open(): Promise<void> {
    const { AboutSciDialog } =
      await import('../features/dashboard/about-sci/about-sci-dialog');

    this.dialog.open(AboutSciDialog, {
      panelClass: 'sc-dialog',
      width: 'min(28rem, calc(100vw - 2rem))',
      maxHeight: 'calc(100vh - 2rem)',
      ariaLabelledBy: 'about-sci-title',
      autoFocus: 'first-tabbable',
      restoreFocus: true,
    });
  }
}
