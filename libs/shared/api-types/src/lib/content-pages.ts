/**
 * A run of text in a page body.
 *
 * Three kinds, and no more. The legal pages are prose under headings, and
 * every extra block type (tables, callouts, embeds) is a renderer to write, a
 * style to maintain and a way for one page to stop looking like the next. Add
 * one when a page actually needs it.
 *
 * `list` is the one that was added that way. The privacy policy has a dozen
 * bulleted lists, and writing each item as a paragraph draws a wall of
 * one-line paragraphs nobody can tell from the prose around them.
 */
export type ContentBlock =
  | { type: 'heading'; text: string }
  | { type: 'paragraph'; text: string }
  | { type: 'list'; items: string[] };

/**
 * The body shape the legal pages use.
 *
 * Blocks in reading order, headings included. There is no nesting and no
 * section object: a heading opens a section and the paragraphs after it belong
 * to it, which is how the text reads anyway and means an editor writing one
 * cannot produce a heading with no body or a body with two headings.
 */
export interface ContentPageBody {
  blocks: ContentBlock[];
}

/**
 * An editorial page: Services, About, the legal pages.
 *
 * `body` is `unknown` rather than {@link ContentPageBody}. The column is jsonb
 * and there is no editor yet, so a `home` page body could be anything; only
 * the legal pages have agreed a shape. A client that expects blocks should
 * narrow the value it gets rather than trust this field, because nothing
 * between here and the database enforces it.
 */
export interface ContentPageResponse {
  slug: string;
  title: string;
  /** `home`, `content` or `legal`. */
  pageType: string;
  body: unknown;
  meta: {
    title: string | null;
    description: string | null;
    ogImage: {
      /**
       * Where to fetch the image from.
       *
       * Durable whenever a public base URL is configured, which matters here
       * more than anywhere else: an og:image is read by a crawler days after
       * the page was shared, so a link that expires would leave every shared
       * card blank.
       */
      url: string;
      altText: string | null;
      width: number | null;
      height: number | null;
    } | null;
  };
  nav: {
    show: boolean;
    label: string | null;
    order: number;
  };
  publishedAt: string | null;
  updatedAt: string;
}
