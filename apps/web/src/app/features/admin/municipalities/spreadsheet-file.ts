import {
  METRIC_IMPORT_EXTENSIONS,
  METRIC_IMPORT_MAX_BYTES,
} from '@social-contracts/shared/api-types';

/** For the file input's `accept`, which narrows the picker and enforces nothing. */
export const SPREADSHEET_ACCEPT = METRIC_IMPORT_EXTENSIONS.join(',');

/**
 * Say what is wrong with a chosen spreadsheet, before it is uploaded.
 *
 * `accept` only filters what the picker shows first, and "All files" is one
 * click away, so the type is checked again here. The API makes the same
 * checks and more (it looks inside the file), so this is about not spending
 * a 5MB upload on an answer the browser already knew.
 *
 * @returns The message to show, or null when the file may be sent.
 */
export function spreadsheetFileProblem(file: File): string | null {
  const name = file.name.toLowerCase();

  if (!METRIC_IMPORT_EXTENSIONS.some((extension) => name.endsWith(extension))) {
    return `Choose a ${METRIC_IMPORT_EXTENSIONS.join(', ')} file.`;
  }

  if (file.size === 0) {
    return 'That file is empty.';
  }

  if (file.size > METRIC_IMPORT_MAX_BYTES) {
    return `That spreadsheet is over the ${METRIC_IMPORT_MAX_BYTES / (1024 * 1024)}MB limit.`;
  }

  return null;
}
