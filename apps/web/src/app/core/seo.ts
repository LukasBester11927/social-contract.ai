import { DOCUMENT } from '@angular/common';
import { Injectable, inject } from '@angular/core';
import { Meta, Title } from '@angular/platform-browser';
import {
  type ActivatedRouteSnapshot,
  type RouterStateSnapshot,
  TitleStrategy,
} from '@angular/router';

export const SITE_NAME = 'Social Contract';

/**
 * What a page says about itself when its route names nothing. Also the
 * `description` in index.html, which is all a crawler that runs no script
 * ever reads, so change the two together.
 */
export const DEFAULT_DESCRIPTION =
  'Social Contract Index scores for South African municipalities: financial ' +
  'management, service delivery and governance, measured and compared in one place.';

/** The social card image, under `public/` by way of the `previews` asset glob. */
const SHARE_IMAGE = '/previews/dashboard.png';

/**
 * What a route may put in its `data` for the head of the page.
 *
 * `indexable` goes on a parent, `SiteLayout` in practice, and covers every
 * page below it. A route may set `description` at any depth, and the deepest
 * one wins, which is what lets the shared legal routes describe themselves
 * under either shell.
 */
export interface SeoRouteData {
  description?: string;
  indexable?: boolean;
}

/** The parts of the head that change from one page to the next. */
export interface SeoPage {
  title: string;
  description: string;
}

/**
 * Keeps the title, description, canonical link, social card tags and robots
 * directive in the head in step with the page on screen.
 *
 * There is no server rendering, so this is what Google sees once it has run
 * the bundle. Crawlers that run no script (link previews in chat apps,
 * mostly) get the static tags in index.html instead, which is why those exist
 * with the same names: `Meta.updateTag` rewrites them in place rather than
 * adding a second copy.
 */
@Injectable({ providedIn: 'root' })
export class Seo {
  private readonly title = inject(Title);
  private readonly meta = inject(Meta);
  private readonly document = inject(DOCUMENT);

  /**
   * The robots tag index.html shipped with: none in production, `noindex,
   * nofollow` in the sandbox build. Read once, before anything here has
   * touched it, so leaving a private page can put the sandbox's tag back
   * rather than delete it and let the QA copy into search results.
   */
  private readonly shippedRobots =
    this.meta.getTag('name="robots"')?.getAttribute('content') ?? null;

  constructor() {
    this.addStructuredData();
  }

  /**
   * Describes the page at `url` and says whether search engines may list it.
   *
   * @param url The router URL. Its query string and fragment are dropped
   *   from the canonical link, so `/explore?province=EC` counts as `/explore`
   *   rather than as one more page with the same heading.
   */
  describe(page: SeoPage, url: string, indexable: boolean): void {
    this.update(page);

    const href = this.absolute(url.split(/[?#]/)[0] || '/');
    this.canonical().setAttribute('href', href);
    this.meta.updateTag({ property: 'og:url', content: href });

    if (indexable) {
      this.restoreRobots();
    } else {
      this.excludeFromIndex();
    }
  }

  /**
   * Replaces the title and description without touching the rest, for a page
   * that only knows what it is about once its data has loaded.
   */
  update({ title, description }: SeoPage): void {
    this.title.setTitle(title);
    this.meta.updateTag({ name: 'description', content: description });
    this.meta.updateTag({ property: 'og:title', content: title });
    this.meta.updateTag({ property: 'og:description', content: description });
    this.meta.updateTag({ property: 'og:image', content: this.absolute(SHARE_IMAGE) });
    this.meta.updateTag({ name: 'twitter:title', content: title });
    this.meta.updateTag({ name: 'twitter:description', content: description });
  }

  /**
   * Asks search engines to leave this page out. For the private area, the
   * auth screens, and a public URL that turned out to name nothing: the CDN
   * answers every path with index.html and a 200, so without this a dead
   * profile link is listed as a page.
   *
   * Leaves the sandbox's own `noindex, nofollow` alone, which is stricter.
   */
  excludeFromIndex(): void {
    if (this.shippedRobots === null) {
      this.meta.updateTag({ name: 'robots', content: 'noindex' });
    }
  }

  private restoreRobots(): void {
    if (this.shippedRobots === null) {
      this.meta.removeTag('name="robots"');
    } else {
      this.meta.updateTag({ name: 'robots', content: this.shippedRobots });
    }
  }

  private canonical(): HTMLLinkElement {
    const existing = this.document.head.querySelector<HTMLLinkElement>(
      'link[rel="canonical"]',
    );
    if (existing) return existing;

    const link = this.document.createElement('link');
    link.setAttribute('rel', 'canonical');
    this.document.head.appendChild(link);
    return link;
  }

  /**
   * The origin comes from the page, not from configuration, because one
   * build serves every environment and the production hostname is only known
   * to the deploy (see `infra/scripts/deploy-web.sh`).
   */
  private absolute(path: string): string {
    return new URL(path, this.document.location.origin).href;
  }

  /** The schema.org `Organization` and `WebSite` Google reads for the brand. */
  private addStructuredData(): void {
    const origin = this.absolute('/');
    const script = this.document.createElement('script');
    script.type = 'application/ld+json';
    script.text = JSON.stringify({
      '@context': 'https://schema.org',
      '@graph': [
        {
          '@type': 'Organization',
          '@id': `${origin}#organization`,
          name: SITE_NAME,
          url: origin,
          logo: this.absolute('/brand/social-contract-ai-mark.svg'),
        },
        {
          '@type': 'WebSite',
          '@id': `${origin}#website`,
          name: SITE_NAME,
          url: origin,
          publisher: { '@id': `${origin}#organization` },
        },
      ],
    });
    this.document.head.appendChild(script);
  }
}

/**
 * The router's title strategy, widened to the rest of the head.
 *
 * A `TitleStrategy` rather than a `NavigationEnd` subscription, because the
 * router already calls it once per completed navigation with the final
 * snapshot, redirects and backtracking settled, and it is where the title it
 * replaces was being set anyway.
 */
@Injectable({ providedIn: 'root' })
export class SeoTitleStrategy extends TitleStrategy {
  private readonly seo = inject(Seo);

  override updateTitle(snapshot: RouterStateSnapshot): void {
    const descriptions = routeChain(snapshot.root).map(
      (route) => routeData(route).description,
    );

    this.seo.describe(
      {
        title: this.buildTitle(snapshot) ?? SITE_NAME,
        description: descriptions.findLast(Boolean) ?? DEFAULT_DESCRIPTION,
      },
      snapshot.url,
      isIndexable(snapshot.root),
    );
  }
}

/**
 * Whether the route that matched sits under one marked `indexable`.
 *
 * Walked by hand rather than read off the leaf's `data`: the router only
 * passes a parent's data down through an empty path or a componentless
 * parent, and `/explore` is neither of those under `SiteLayout`.
 */
export function isIndexable(root: ActivatedRouteSnapshot): boolean {
  return routeChain(root).some((route) => routeData(route).indexable === true);
}

function routeChain(root: ActivatedRouteSnapshot): ActivatedRouteSnapshot[] {
  const chain: ActivatedRouteSnapshot[] = [];
  for (
    let route: ActivatedRouteSnapshot | null = root;
    route;
    route = route.firstChild
  ) {
    chain.push(route);
  }
  return chain;
}

const routeData = (route: ActivatedRouteSnapshot): SeoRouteData => route.data;
