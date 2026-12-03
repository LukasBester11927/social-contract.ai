import { ChangeDetectionStrategy, Component } from '@angular/core';
import { ServiceGrid } from './service-grid/service-grid';
import { StatsStrip } from './stats-strip/stats-strip';

/**
 * What a client can buy, then the case for the data underneath it.
 *
 * The order is deliberate: the grid is the page's job, and everything after it
 * (where the data comes from, the coverage figures) is the answer to "why
 * you". The vision statement used to sit between those two; it moved to the
 * home page because it describes the whole site rather than one service.
 * Split into one component per band, as the home page is, so no single
 * stylesheet approaches the 4 kB per-component budget.
 */
@Component({
  selector: 'sc-services',
  imports: [ServiceGrid, StatsStrip],
  templateUrl: './services.html',
  styleUrl: './services.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Services {}
