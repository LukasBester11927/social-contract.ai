/**
 * The public site's navigation, in one place.
 *
 * The header, the mobile menu and the footer all draw from these lists, so a
 * renamed page or a new section is edited once. Every path here is a route
 * that exists. The footer used to carry links to pages that were only
 * designed (`/services/municipal-dashboards`, `/about-sci`), which landed on
 * "Page not found"; they now point at whatever already answers the question,
 * often a section of a page reached through `fragment`.
 */

export interface NavLink {
  readonly label: string;
  /** `null` for a section that is announced but not routable yet. */
  readonly path: string | null;
  /** Rendered as a small pill after the label, e.g. "Coming Soon". */
  readonly badge?: string;
  /**
   * An element id on the target page to scroll to, e.g. `faq` on `/contact`.
   * Relies on `anchorScrolling` in `app.config.ts`.
   */
  readonly fragment?: string;
  /**
   * Opens a dialog instead of navigating, for an entry whose answer is a
   * walkthrough rather than a page. Set `path` to `null` beside it.
   */
  readonly action?: 'about-sci';
}

export interface FooterColumn {
  readonly heading: string;
  readonly links: readonly NavLink[];
}

/** The header, left to right. */
export const PRIMARY_NAV: readonly NavLink[] = [
  { label: 'Explore', path: '/explore' },
  { label: 'AI Governance Lab', path: '/phase-2' },
  { label: 'Publications', path: '/publications' },
  { label: 'Services', path: '/services' },
  { label: 'Contact', path: '/contact' },
];

/**
 * Terms, privacy and cookies.
 *
 * The site footer prints these in its base row and the private area's footer
 * shows them and nothing else, since they are the only public pages a
 * signed-in visitor is still allowed to reach. One list, so a fourth legal
 * page appears in both footers or in neither.
 */
export const LEGAL_LINKS: readonly NavLink[] = [
  { label: 'Terms & Conditions', path: '/terms-of-use' },
  { label: 'Privacy Policy', path: '/privacy-policy' },
  { label: 'Cookies Policy', path: '/cookies-policy' },
];

export const FOOTER_COLUMNS: readonly FooterColumn[] = [
  {
    heading: 'Product',
    links: [
      { label: 'Explore Municipalities', path: '/explore' },
      { label: 'Understand the SCI', path: null, action: 'about-sci' },
      { label: 'Upcoming Features', path: '/phase-2' },
    ],
  },
  {
    heading: 'About',
    links: [
      { label: 'Services', path: '/services' },
      { label: 'Our Vision', path: '/', fragment: 'vision' },
    ],
  },
  {
    heading: 'Support',
    links: [
      { label: 'FAQs', path: '/contact', fragment: 'faq' },
      { label: 'Contact Us', path: '/contact' },
    ],
  },
];
