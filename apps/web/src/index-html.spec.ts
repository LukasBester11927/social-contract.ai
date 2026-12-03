import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Keeps the sandbox's index page identical to production's apart from the one
 * tag that keeps it out of search engines.
 *
 * The sandbox build swaps in index.sandbox.html (apps/web/project.json), so a
 * production SEO change made only to index.html would quietly never reach the
 * sandbox, and the client would review a page that is not the one going live.
 * The other direction is worse: a noindex that reaches index.html takes the
 * production site out of every search engine with nothing visibly broken.
 */
const ROBOTS =
  /\n *<!--\n(?: {6}.*\n)+? *-->\n *<meta name="robots" content="noindex, nofollow" \/>\n/;

const read = (name: string): string => readFileSync(join(__dirname, name), 'utf8');

describe('index.html and index.sandbox.html', () => {
  it('keeps every search engine directive out of the production page', () => {
    expect(read('index.html')).not.toMatch(/name="robots"|noindex/i);
  });

  it('marks the sandbox page noindex, nofollow', () => {
    expect(read('index.sandbox.html')).toMatch(ROBOTS);
  });

  it('differs between the two by that tag and nothing else', () => {
    expect(
      read('index.sandbox.html').replace(ROBOTS, '\n'),
      'index.sandbox.html has drifted from index.html. Run `make sync-sandbox-index` and commit both.',
    ).toBe(read('index.html'));
  });
});
