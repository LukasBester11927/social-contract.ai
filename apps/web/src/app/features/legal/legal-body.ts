import type { ContentBlock } from '@social-contracts/shared/api-types';

/** Anything that can sit under a heading: a paragraph or a bulleted list. */
export type LegalProse = Exclude<ContentBlock, { type: 'heading' }>;

/**
 * A heading and the prose under it.
 *
 * The flat block list the API sends becomes this so the template can draw a
 * `<section>` per heading. Doing it in the template instead would mean
 * tracking "am I still inside the last heading" across an `@for`, which is
 * exactly the sort of thing a template cannot say clearly.
 */
export interface LegalSection {
  readonly heading: string;
  readonly blocks: readonly LegalProse[];
}

/** A legal page, split into the part above the first heading and the rest. */
export interface LegalBody {
  /** Prose before the first heading. Drawn large and centred. */
  readonly intro: readonly LegalProse[];
  readonly sections: readonly LegalSection[];
}

export const EMPTY_LEGAL_BODY: LegalBody = { intro: [], sections: [] };

const hasText = (value: unknown): value is string =>
  typeof value === 'string' && value.trim() !== '';

/**
 * Narrows a value from the API to a block this page knows how to draw.
 *
 * `ContentPageResponse.body` is `unknown`, and deliberately so: the column is
 * jsonb and nothing between the editor and here checks its shape. An unknown
 * block type is dropped rather than thrown on, because a legal page missing
 * one paragraph is still a legal page, whereas one that refuses to render is
 * a blank screen where the terms should be. A list loses its blank items the
 * same way, and is dropped once it has none left, since an empty `<ul>` still
 * takes up a paragraph's worth of space.
 *
 * @returns Null for anything that is not a drawable block.
 */
function toBlock(value: unknown): ContentBlock | null {
  if (typeof value !== 'object' || value === null) return null;

  const block = value as { type?: unknown; text?: unknown; items?: unknown };

  if (block.type === 'heading' || block.type === 'paragraph') {
    return hasText(block.text) ? { type: block.type, text: block.text } : null;
  }

  if (block.type === 'list' && Array.isArray(block.items)) {
    const items = block.items.filter(hasText);
    return items.length > 0 ? { type: 'list', items } : null;
  }

  return null;
}

/**
 * Reads a page body into an intro and its sections.
 *
 * Prose before the first heading is the intro, which is what the design
 * draws: the opening sentence of a legal page sits under the title, centred
 * and larger, and everything after the first heading is ordinary prose. That
 * is a rule rather than a flag in the data so an editor writes the page in
 * reading order and gets the right thing.
 *
 * @param body The `body` field as it arrived, untrusted and unnarrowed.
 * @returns Empty when the body is missing, malformed, or holds no text. The
 *   page shows its own notice in that case rather than an empty measure.
 */
export function legalBody(body: unknown): LegalBody {
  const blocks = (body as { blocks?: unknown })?.blocks;
  if (!Array.isArray(blocks)) return EMPTY_LEGAL_BODY;

  const intro: LegalProse[] = [];
  const sections: LegalSection[] = [];

  for (const value of blocks) {
    const block = toBlock(value);
    if (!block) continue;

    if (block.type === 'heading') {
      sections.push({ heading: block.text, blocks: [] });
      continue;
    }

    // Prose belongs to the heading above it, or to the intro when there has
    // not been one yet.
    const current = sections.at(-1);
    if (current) {
      (current.blocks as LegalProse[]).push(block);
    } else {
      intro.push(block);
    }
  }

  return { intro, sections };
}
