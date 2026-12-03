/** One panel of the sign-in carousel. */
export interface ShowcaseSlide {
  readonly heading: string;
  readonly body: string;
}

/**
 * The four claims the blue panel rotates through.
 *
 * Copy rather than template markup so the carousel is a loop over data and the
 * wording can be edited without touching the component. The headings break
 * across two lines in the design; where that break falls is left to the
 * measure rather than forced with markup, so a translation is not stuck with
 * English line lengths.
 */
export const SHOWCASE_SLIDES: readonly ShowcaseSlide[] = [
  {
    heading: 'Exclusive Access to Municipal Data',
    body: 'Gain insights no one else can offer. Our portal brings together municipal data from multiple trusted sources, all in one place.',
  },
  {
    heading: 'AI-Powered Insights & Recovery Pathways',
    body: 'We leverage advanced AI to turn this exclusive data into clear, actionable insights for better decision-making and action plans.',
  },
  {
    heading: 'Regular Updates & Meaningful Context',
    body: 'Benefit from monthly data updates and clear provincial context. Monitor progress, identify gaps and make decisions with confidence.',
  },
  {
    heading: 'Built on Trusted, Open and Citizen First Data',
    body: 'We follow AGSA guidelines and open data principles, ensuring the information you access is reliable, transparent and meets high standards.',
  },
];
