import { ChangeDetectionStrategy, Component } from '@angular/core';
import { RouterLink } from '@angular/router';

/**
 * `/publications` while the library has nothing in it.
 *
 * `Publications`, the real page, is intact next door and is one
 * `loadComponent` line away in `app.routes.ts`, along with the category rail,
 * the pager and the card it draws. Nothing about it is broken: there are no
 * documents yet, and a rail of empty categories over "no publications match
 * that" invites a visitor to keep searching for something that does not
 * exist.
 *
 * The page stays on the nav rather than disappearing from it, because the
 * library is the product the marketing site keeps promising, and a header
 * link that vanishes says less than a page that says when.
 */
@Component({
  selector: 'sc-publications-coming-soon',
  imports: [RouterLink],
  templateUrl: './publications-coming-soon.html',
  styleUrl: './publications-coming-soon.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PublicationsComingSoon {}
