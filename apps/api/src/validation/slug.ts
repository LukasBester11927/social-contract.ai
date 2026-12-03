/**
 * A URL-safe slug from a piece of prose.
 *
 * Diacritics are stripped rather than dropped, so "Bitou Municipality's
 * Audit" gives `bitou-municipalitys-audit` and not `bitou-municipality-s`.
 *
 * Shared by the publication library and the municipality register, which
 * both derive a slug rather than asking anybody to invent one. What each
 * does with the result differs: a publication appends a random suffix so two
 * reports that honestly share a title cannot collide, while a municipality
 * name is unique already and a suffix on it would be noise in the URL.
 *
 * @param text The title or name, already trimmed.
 * @param maxLength Room to leave for whatever the caller appends.
 * @returns Empty when the input was entirely punctuation, which every caller
 *   has to have an answer for.
 */
export function slugify(text: string, maxLength = 160): string {
  return text
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/['\u2019]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, maxLength)
    .replace(/-+$/g, '');
}
