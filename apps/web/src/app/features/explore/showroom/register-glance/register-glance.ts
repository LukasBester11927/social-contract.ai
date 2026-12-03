import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { LookupsService } from '../../../../core/lookups.service';
import { ProvincesService } from '../../../../core/provinces.service';
import { toDisplayScore } from '../../../../core/score-scale';
import { nationalAverage } from '../showroom-data';

interface GlanceFigure {
  readonly icon: string;
  readonly label: string;
  readonly value: string;
}

/** Shown in place of a figure until the request behind it lands. */
const PENDING = '...';

/**
 * Four headline figures about the register as a whole, straight off
 * `/provinces/stats` and `/lookups`.
 *
 * Both are root resources the page has already asked for, so this strip
 * costs no request of its own. Every figure is summed rather than written
 * down, for the reason Explore's lead gives: the Demarcation Board redraws
 * boundaries and a hard-coded 257 goes stale without anybody noticing.
 */
@Component({
  selector: 'sc-register-glance',
  imports: [MatIconModule],
  template: `
    <ul class="glance" [attr.aria-busy]="provinces.isLoading()">
      @for (figure of figures(); track figure.label) {
        <li class="glance__figure">
          <span class="glance__icon" aria-hidden="true">
            <mat-icon>{{ figure.icon }}</mat-icon>
          </span>
          <span class="glance__value">{{ figure.value }}</span>
          <span class="glance__label">{{ figure.label }}</span>
        </li>
      }
    </ul>
  `,
  styles: `
    :host {
      display: block;
    }

    .glance {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(11rem, 1fr));
      margin: 0;
      padding: 0;
      overflow: hidden;
      border-radius: var(--sc-radius-lg);
      background: var(--sc-line);
      box-shadow: var(--sc-shadow-card);
      gap: 1px;
      list-style: none;
    }

    .glance__figure {
      display: grid;
      grid-template-columns: auto 1fr;
      align-items: center;
      column-gap: 1rem;
      padding: 1.5rem;
      background: var(--sc-surface);
    }

    .glance__icon {
      display: grid;
      grid-row: span 2;
      place-items: center;
      width: 3rem;
      height: 3rem;
      border-radius: 50%;
      background: var(--sc-blue-050);
      color: var(--sc-blue-600);
    }

    .glance__value {
      color: var(--sc-ink);
      font-size: 1.75rem;
      font-weight: 600;
      line-height: 1.2;
      letter-spacing: -0.01em;
    }

    .glance__label {
      color: var(--sc-subtle);
      font: var(--mat-sys-body-medium);
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class RegisterGlance {
  protected readonly provinces = inject(ProvincesService);
  private readonly lookups = inject(LookupsService);

  protected readonly figures = computed<readonly GlanceFigure[]>(() => {
    const provinces = this.provinces.provinces();
    const loaded = provinces.length > 0;

    const total = provinces.reduce((sum, p) => sum + p.municipalityCount, 0);
    const scored = provinces.reduce((sum, p) => sum + p.scoredMunicipalityCount, 0);
    const average = nationalAverage(provinces);
    const pillars = this.lookups.pillars().length;

    return [
      {
        icon: 'location_city',
        label: 'Municipalities in the register',
        value: loaded ? String(total) : PENDING,
      },
      {
        icon: 'task_alt',
        label: 'Municipalities scored',
        value: loaded ? String(scored) : PENDING,
      },
      {
        icon: 'speed',
        label: 'Average municipal SCI',
        // A dash rather than 0 once loaded with nothing scored: zero is a
        // score a municipality can have, and this is the absence of one.
        value: !loaded
          ? PENDING
          : average === null
            ? '-'
            : String(toDisplayScore(average)),
      },
      {
        icon: 'account_tree',
        label: 'Weighted governance pillars',
        value: pillars > 0 ? String(pillars) : PENDING,
      },
    ];
  });
}
