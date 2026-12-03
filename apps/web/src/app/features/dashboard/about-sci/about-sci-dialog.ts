import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  signal,
} from '@angular/core';
import { MatDialogRef } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { InfoTip } from '@social-contracts/shared/ui';
import { LookupsService } from '../../../core/lookups.service';
import { pillarIcon } from '../../../core/pillar-icons';
import { bandColour, bandDisplayRange } from '../../../core/score-scale';
import { ScoreRing } from '../score-ring/score-ring';

interface Step {
  readonly title: string;
  readonly body: string;
}

/**
 * Short labels for the pillars, for step two's banner.
 *
 * The names and the list itself come from `/lookups`; this only shortens
 * what would not fit beside the ring. A pillar added later still appears,
 * under its full name.
 */
const PILLAR_SHORT_LABELS: Readonly<Record<string, string>> = {
  financial_management: 'Financial Mgmt.',
  audit_outcomes: 'Audit Outcomes',
  procurement_scm: 'Procurement & SCM',
  service_delivery: 'Service Delivery',
  administrative_capacity: 'Admin. Capacity',
  transparency_accountability: 'Transparency',
  economic_competitiveness: 'Economy',
  spatial_equity: 'Livability & Equity',
};

/** Step three's glyph per band, strongest first. Unknown bands get a dot. */
const BAND_ICONS: Readonly<Record<string, string>> = {
  exceptional: 'star',
  strong: 'check_circle',
  functional: 'warning',
  at_risk: 'error',
};

/**
 * The "About" walkthrough, opened from the dashboard sidebar and the public
 * footer: what the SCI score means, how it is calculated, what its bands
 * mean, and why it matters, one step per screen.
 *
 * The pillars and the bands are read from `/lookups`, the same rows the
 * scores are computed and banded against, rather than written into the
 * copy. The dialog used to describe ten equally weighted metrics that were
 * never the model and three categories with ranges of its own, and that is
 * how an explainer comes to disagree with every score beside it. The ring
 * and the trend line stay illustrative: this explains the metric itself
 * rather than reporting on anyone's result.
 *
 * The close button in the corner exists alongside `Next` for the same
 * reason the "verify your email" screen has one: a visitor should not have
 * to discover that `Escape` is the only way out.
 */
@Component({
  selector: 'sc-about-sci-dialog',
  imports: [InfoTip, MatIconModule, ScoreRing],
  templateUrl: './about-sci-dialog.html',
  styleUrl: './about-sci-dialog.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AboutSciDialog {
  private readonly dialogRef = inject(MatDialogRef<AboutSciDialog>);
  private readonly lookups = inject(LookupsService);

  /** Index order, split into two columns either side of the ring. */
  private readonly pillars = computed(() =>
    this.lookups.pillars().map((pillar) => ({
      code: pillar.code,
      label: PILLAR_SHORT_LABELS[pillar.code] ?? pillar.name,
      icon: pillarIcon(pillar.code),
      name: pillar.name,
      description: pillar.description,
    })),
  );
  protected readonly leftPillars = computed(() =>
    this.pillars().slice(0, Math.ceil(this.pillars().length / 2)),
  );
  protected readonly rightPillars = computed(() =>
    this.pillars().slice(Math.ceil(this.pillars().length / 2)),
  );

  /** Strongest first, which is how a reader expects a scale to run. */
  protected readonly bands = computed(() =>
    [...this.lookups.scoreBands()]
      .sort((a, b) => b.minScore - a.minScore)
      .map((band) => ({
        code: band.code,
        name: band.name,
        range: `SCI ${bandDisplayRange(band)}`,
        colour: bandColour(band.colourToken),
        icon: BAND_ICONS[band.code] ?? 'circle',
      })),
  );

  /**
   * The copy, with the counts filled in from the lookups. Worded to stand
   * without them ("its pillars") while the request is still in flight.
   */
  protected readonly steps = computed((): readonly Step[] => {
    const pillarCount = this.pillars().length;
    const bandCount = this.bands().length;
    const pillars = pillarCount > 0 ? `${pillarCount} pillars` : 'pillars';
    const bands = bandCount > 0 ? `${bandCount} bands` : 'bands';

    return [
      {
        title: 'What is the SCI?',
        body: 'The Social Contract Index (SCI) is a data-driven score out of 100 that measures how well a municipality is governed, drawn from audited financial statements, annual reports, audit outcomes and other public-sector data.',
      },
      {
        title: 'How is it calculated?',
        body: `The SCI is built from ${pillars} of governance. Each pillar is scored from the metrics beneath it, each out of 10, and the pillars are weighted by how much they bear on governance before being combined into one score out of 100.`,
      },
      {
        title: 'What do the scores mean?',
        body: `Every score falls into one of ${bands}, from where government is performing well to where urgent action is needed, so a result can be read at a glance.`,
      },
      {
        title: 'Why does it matter?',
        body: 'The SCI helps citizens, leaders, businesses and investors see how a municipality is performing, follow its score from one period to the next and compare it with provincial and national averages.',
      },
    ];
  });

  protected readonly currentStep = signal(0);
  protected readonly step = computed(() => this.steps()[this.currentStep()]);
  protected readonly isLastStep = computed(
    () => this.currentStep() === this.steps().length - 1,
  );

  /** Advances to the next step, or closes the dialog from the last one. */
  protected next(): void {
    if (this.isLastStep()) {
      this.close();
      return;
    }

    this.currentStep.update((step) => step + 1);
  }

  protected close(): void {
    this.dialogRef.close();
  }
}
