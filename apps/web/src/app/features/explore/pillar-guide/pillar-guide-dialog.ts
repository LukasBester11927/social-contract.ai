import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { MatDialogRef } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { LookupsService } from '../../../core/lookups.service';
import { pillarIcon } from '../../../core/pillar-icons';

/**
 * Every pillar of the index with its one-line definition, opened from the
 * search card's "Understand our metrics".
 *
 * The walkthrough in `AboutSciDialog` only names the pillars, in a banner
 * with the definitions tucked behind info tips, and a visitor who asked to
 * understand the metrics had to hover over eight icons to do it. This lays
 * them out as a list instead.
 *
 * The names and definitions are `pillar.name` and `pillar.description` from
 * `/lookups`, the rows the scores are computed against, so a pillar renamed
 * or reworded in the register is renamed here too. Nothing is written into
 * the copy but the framing sentence.
 */
@Component({
  selector: 'sc-pillar-guide-dialog',
  imports: [MatIconModule],
  templateUrl: './pillar-guide-dialog.html',
  styleUrl: './pillar-guide-dialog.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PillarGuideDialog {
  private readonly dialogRef = inject(MatDialogRef<PillarGuideDialog>);
  protected readonly lookups = inject(LookupsService);

  /** Register order, which is the order the dashboard lists them in. */
  protected readonly pillars = computed(() =>
    this.lookups.pillars().map((pillar) => ({
      code: pillar.code,
      name: pillar.name,
      description: pillar.description,
      icon: pillarIcon(pillar.code),
    })),
  );

  /**
   * "The 8 pillars", once the count is known. Worded to stand without it
   * while the request is in flight or after it failed.
   */
  protected readonly title = computed(() => {
    const count = this.pillars().length;
    return count > 0 ? `The ${count} pillars of the SCI` : 'The pillars of the SCI';
  });

  protected close(): void {
    this.dialogRef.close();
  }
}
