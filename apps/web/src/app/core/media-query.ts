import { BreakpointObserver } from '@angular/cdk/layout';
import { inject, type Signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { map } from 'rxjs';

/**
 * Below this the private area has no room for the sidenav beside the page, so
 * the sidenav becomes a drawer behind a menu button. The same width the site
 * header folds its own navigation at.
 */
export const DRAWER_NAV_QUERY = '(max-width: 60rem)';

/** A phone held upright. The width the stylesheets' own `40rem` rules use. */
export const PHONE_QUERY = '(max-width: 40rem)';

/**
 * Whether a media query matches, as a signal that follows the viewport.
 *
 * For the cases a stylesheet cannot answer alone: a component that renders
 * different markup, or hands a library an option, at a width. Anything that
 * is only a matter of layout belongs in a `@media` rule instead.
 *
 * Call it in an injection context. It answers synchronously, so the first
 * render is already the right shape rather than flashing the desktop one.
 *
 * @returns Always false outside a browser, where the CDK's matcher matches
 *   nothing. jsdom is one, so a spec sees the desktop layout.
 */
export function mediaQuery(query: string): Signal<boolean> {
  const observer = inject(BreakpointObserver);
  return toSignal(observer.observe(query).pipe(map((state) => state.matches)), {
    initialValue: observer.isMatched(query),
  });
}
