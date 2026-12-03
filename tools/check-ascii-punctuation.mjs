#!/usr/bin/env node
/**
 * Fails when a file contains typographic punctuation that has a plain ASCII
 * equivalent. Em-dashes are banned outright as a house style rule; the rest are
 * included because they arrive from the same copy-paste and render badly in
 * terminals, logs and diffs.
 *
 * Runs on staged files via lint-staged, and across the repo with
 * `npm run lint:punctuation`.
 */
import { readFile } from 'node:fs/promises';
import { relative } from 'node:path';
import { argv, cwd, exit, stdout } from 'node:process';

// Written as escape sequences, not literals, so this file stays pure ASCII and
// does not flag itself when the check runs across the whole repo.
const NBSP = '\u00a0';

const BANNED = [
  {
    char: '\u2014',
    name: 'em-dash',
    suggestion: 'rewrite the sentence, or use a colon, comma or full stop',
  },
  { char: '\u2013', name: 'en-dash', suggestion: "use '-', or 'to' for ranges" },
  { char: '\u2026', name: 'ellipsis', suggestion: "use '...'" },
  { char: '\u2018', name: 'left single quote', suggestion: "use '" },
  { char: '\u2019', name: 'right single quote', suggestion: "use '" },
  { char: '\u201c', name: 'left double quote', suggestion: 'use a double quote' },
  { char: '\u201d', name: 'right double quote', suggestion: 'use a double quote' },
  { char: NBSP, name: 'non-breaking space', suggestion: 'use a normal space' },
];

const BANNED_BY_CHAR = new Map(BANNED.map((entry) => [entry.char, entry]));

/**
 * draw.io writes the padding between a column name and its type as literal
 * non-breaking spaces, because HTML collapses runs of ordinary spaces and the
 * alignment inside each table cell would be lost. Those characters are layout
 * data rather than prose typography, so the non-breaking-space rule is not
 * applied to diagram files. Every other banned character still is, including
 * in diagram labels and note boxes.
 */
const DIAGRAM = /\.drawio$/i;

/** Which rules apply to a given file. */
function bannedFor(file) {
  return DIAGRAM.test(file) ? BANNED.filter((entry) => entry.char !== NBSP) : BANNED;
}

/**
 * Build a fresh matcher per file. A shared global regex carries `lastIndex`
 * between calls, which is not safe while several files are scanned at once.
 */
function matcher(entries) {
  return new RegExp(`[${entries.map((e) => e.char).join('')}]`, 'g');
}

/** Binary and vendored files have no business being scanned. */
const SKIP = /(^|\/)(node_modules|dist|coverage|\.nx|\.angular|\.git|tmp)\//;
// The office formats are zip containers, so reading one as UTF-8 gives
// compressed noise that reliably contains a few of the banned code points.
// A spreadsheet sitting in the repo as an import fixture would otherwise fail
// this check with several screens of binary quoted back at you.
const SKIP_EXT =
  /\.(ico|png|jpe?g|gif|svg|webp|woff2?|ttf|eot|pdf|zip|lock|xlsx?|xlsm|docx?|pptx?)$|package-lock\.json$/i;

// lint-staged passes absolute paths, so match the skip list against the path
// relative to the repo. The directory list names repo directories, so it only
// applies to files inside the repo: otherwise a checkout under /tmp, or any
// ancestor directory called `dist`, would skip everything.
function isSkipped(file) {
  const rel = relative(cwd(), file).split('\\').join('/');
  if (SKIP_EXT.test(rel)) return true;
  const insideRepo = !rel.startsWith('../');
  return insideRepo && SKIP.test(`${rel}/`);
}

const files = argv.slice(2).filter((file) => !isSkipped(file));
const problems = [];

await Promise.all(
  files.map(async (file) => {
    let content;
    try {
      content = await readFile(file, 'utf8');
    } catch {
      return; // deleted, or not readable as text
    }

    const pattern = matcher(bannedFor(file));
    if (!pattern.test(content)) return;
    pattern.lastIndex = 0;

    content.split('\n').forEach((line, index) => {
      for (const match of line.matchAll(pattern)) {
        const entry = BANNED_BY_CHAR.get(match[0]);
        problems.push({
          file,
          line: index + 1,
          column: match.index + 1,
          name: entry.name,
          suggestion: entry.suggestion,
          text: line.trim(),
        });
      }
    });
  }),
);

if (problems.length === 0) {
  exit(0);
}

stdout.write(`\nFound ${problems.length} banned character(s):\n\n`);
for (const p of problems) {
  stdout.write(`  ${p.file}:${p.line}:${p.column}  ${p.name}\n`);
  stdout.write(`    ${p.text}\n`);
  stdout.write(`    fix: ${p.suggestion}\n\n`);
}
stdout.write('House style: no em-dashes. See CLAUDE.md.\n\n');
exit(1);
