import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { RouterLink } from '@angular/router';

/** One signpost: an icon, a promise and the thing that keeps it. */
export interface QuickLink {
  /** A Material icon ligature, for example `emoji_events`. */
  readonly icon: string;
  readonly title: string;
  readonly body: string;
  readonly linkLabel: string;
  /**
   * A router path, or null for an item that opens something in place.
   *
   * An item with a path is an anchor and behaves like one: middle click,
   * copy link address, all of it. An item without a path is a button, because
   * "open a dialog" is not a destination and dressing it as a link would
   * promise a URL that does not exist.
   */
  readonly path: string | null;
  /**
   * Identifies a pathless item to the parent, which is what `selected` emits.
   * Ignored when `path` is set.
   */
  readonly action?: string;
}

/**
 * A row of signposts, used to close a page with somewhere to go next.
 *
 * The home page and the awards page draw the same band with different
 * destinations, so the items are an input rather than a constant in here. The
 * heading is an input too: on the home page the band is the first thing under
 * the hero and wants no label, on the awards page it follows the awards.
 */
@Component({
  selector: 'sc-quick-links',
  imports: [MatIconModule, RouterLink],
  templateUrl: './quick-links.html',
  styleUrl: './quick-links.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class QuickLinks {
  readonly items = input.required<readonly QuickLink[]>();
  /** Names the band for screen readers. Never drawn. */
  readonly label = input('Where to start');

  /**
   * A pathless item was activated, carrying its `action`.
   *
   * The component stays presentational: it says what was pressed and the page
   * decides what that means.
   */
  readonly selected = output<string>();

  protected activate(item: QuickLink): void {
    this.selected.emit(item.action ?? item.title);
  }
}
