import {
  PUBLICATION_CATEGORY_CODES,
  PUBLICATION_STATUSES,
  PUBLICATION_TYPE_CODES,
} from '@social-contracts/shared/api-types';
import { describe, expect, it } from 'vitest';
import {
  PUBLICATION_CATEGORY_CODES_SQL,
  PUBLICATION_STATUSES_SQL,
  PUBLICATION_TYPE_CODES_SQL,
} from './publication';

/**
 * The schema file cannot import the shared lists, so it keeps copies. These
 * are the thing that notices when someone adds a value to one and not the
 * other: without them the API offers a code the check constraint rejects, and
 * the failure surfaces as a 500 on insert rather than here.
 */
describe('publication code lists', () => {
  it('categories match the shared taxonomy, in order', () => {
    expect([...PUBLICATION_CATEGORY_CODES_SQL]).toEqual([
      ...PUBLICATION_CATEGORY_CODES,
    ]);
  });

  it('types match the shared list, in order', () => {
    expect([...PUBLICATION_TYPE_CODES_SQL]).toEqual([...PUBLICATION_TYPE_CODES]);
  });

  it('statuses match the shared list, in order', () => {
    expect([...PUBLICATION_STATUSES_SQL]).toEqual([...PUBLICATION_STATUSES]);
  });
});
