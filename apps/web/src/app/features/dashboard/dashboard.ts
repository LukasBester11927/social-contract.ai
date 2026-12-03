import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  signal,
} from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import {
  ActivatedRoute,
  Router,
  RouterLink,
  RouterLinkActive,
  RouterOutlet,
} from '@angular/router';
import { CurrentMunicipalityService } from '../../core/current-municipality.service';
import { bandColour } from '../../core/score-scale';
import { DASHBOARD_TABS } from './dashboard-tabs';
import { ScoreRing } from './score-ring/score-ring';

/**
 * The authenticated municipality dashboard, for the one municipality the
 * `:code` segment names: its header, the tab bar, and an outlet for whichever
 * tab is open.
 *
 * A page under `DashboardLayout`, so the sidebar beside it is not this
 * component's to draw. Which municipality it shows is
 * {@link CurrentMunicipalityService}'s to decide, for the same reason: it
 * reads the segment off the URL, and the sidebar has to agree with this page
 * about the answer. Nobody arrives here without naming a municipality,
 * because `/dashboard` is `DashboardSelect` and its cards are the only links
 * to this route.
 *
 * Each tab is a child route of `:code` rather than a signal on this
 * component, so a tab can be bookmarked, survives a reload and works with the
 * back button. The list is {@link DASHBOARD_TABS}, which the route table is
 * built from too. The header stays here rather than moving into each tab, so
 * switching tabs does not redraw the score ring.
 */
@Component({
  selector: 'sc-dashboard',
  imports: [MatIconModule, RouterLink, RouterLinkActive, RouterOutlet, ScoreRing],
  templateUrl: './dashboard.html',
  styleUrl: './dashboard.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Dashboard {
  private readonly current = inject(CurrentMunicipalityService);

  protected readonly tabs = DASHBOARD_TABS;

  protected readonly stats = this.current.stats;

  /**
   * Set when the stats request failed, which for this screen usually means a
   * municipality the account has not been assigned: the code is in the URL
   * and nothing stops it being edited.
   */
  protected readonly errorMessage = this.current.errorMessage;
  protected readonly isForbidden = this.current.isForbidden;

  protected readonly scoreDisplay = this.current.displayScore;

  protected readonly scoreColour = computed(() =>
    bandColour(this.stats().score.band?.colourToken ?? ''),
  );

  protected readonly place = computed(() =>
    [this.stats().header.seatTown, this.stats().header.province.name]
      .filter(Boolean)
      .join(', '),
  );

  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);

  /**
   * The open tab's path, for the dropdown that stands in for the tab bar on a
   * narrow screen.
   *
   * Set from the tab bar's own `RouterLinkActive`, which keeps working while
   * the bar is hidden, so the two controls share one notion of which tab is
   * open rather than the dropdown reading the URL a second way. It also gets
   * the first visit right: the navigation has ended before this lazily loaded
   * page exists, so a `NavigationEnd` listener would never hear about it.
   */
  protected readonly openTab = signal('');

  /** Opens the tab the dropdown names, as following its link would. */
  protected selectTab(path: string): void {
    void this.router.navigate(path ? [path] : [], { relativeTo: this.route });
  }
}
