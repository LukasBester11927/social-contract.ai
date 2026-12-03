/**
 * Regenerate apps/web/src/index.sandbox.html from index.html.
 *
 * The sandbox build ships its own index page so that it can carry a noindex
 * robots tag production must never have. Everything else has to be identical,
 * and apps/web/src/index-html.spec.ts fails the moment it is not, which is
 * every time somebody edits index.html (a font, a meta tag, an SEO change).
 * This is the fix: run it, commit both files.
 *
 *   make sync-sandbox-index
 */
import { readFileSync, writeFileSync } from 'node:fs';

const SOURCE = 'apps/web/src/index.html';
const TARGET = 'apps/web/src/index.sandbox.html';

// The tag goes straight after the viewport meta. If that line ever changes, fail
// loudly rather than writing a sandbox page with no noindex at all.
const ANCHOR = /^( *)<meta name="viewport"[^\n]*\/>\n/m;

const TAG = (indent) =>
  [
    '<!--',
    "  SANDBOX ONLY. The sandbox is for QA and the client's review, and must not",
    '  compete with production in search results or be found from them. Built in',
    '  by the `sandbox` configuration in apps/web/project.json, which swaps this',
    '  file in for index.html. Everything else must match index.html exactly;',
    '  index-html.spec.ts fails the build if the two drift apart. Regenerate it',
    '  with `make sync-sandbox-index` rather than editing it by hand.',
    '-->',
    '<meta name="robots" content="noindex, nofollow" />',
  ]
    .map((line) => indent + line)
    .join('\n') + '\n';

const source = readFileSync(SOURCE, 'utf8');

if (/name="robots"|noindex/i.test(source)) {
  console.error(
    `${SOURCE} carries a robots directive. Production must stay indexable; remove it.`,
  );
  process.exit(1);
}

const match = source.match(ANCHOR);

if (!match) {
  console.error(
    `No <meta name="viewport" ... /> line in ${SOURCE} to put the robots tag after.`,
  );
  process.exit(1);
}

writeFileSync(
  TARGET,
  source.replace(ANCHOR, (line, indent) => line + TAG(indent)),
);
console.log(`Wrote ${TARGET} from ${SOURCE}`);
