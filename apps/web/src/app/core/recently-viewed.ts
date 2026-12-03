import { Injectable, signal } from '@angular/core';

const STORAGE_KEY = 'sc.recently-viewed';

/** How many municipalities the rail remembers. Four fit the rail at any width. */
const LIMIT = 8;

/**
 * The municipalities this browser has looked at, newest first.
 *
 * Demarcation codes only. Storing the cards themselves would mean a rail of
 * scores that were right whenever the visitor last looked, which after a
 * period is published is a rail of quietly wrong numbers; the codes are
 * re-read through `GET /api/municipalities?codes=` on every visit instead.
 *
 * `localStorage` rather than the account, because this is worth having before
 * anyone signs in and is not worth a table. It is also the reason every access
 * is wrapped: Safari's private mode and a browser with site data blocked both
 * throw on the property itself, not just on `setItem`.
 */
@Injectable({ providedIn: 'root' })
export class RecentlyViewedStore {
  private readonly state = signal<readonly string[]>(read());

  /** Newest first, at most {@link LIMIT} entries. Empty on a first visit. */
  readonly codes = this.state.asReadonly();

  /**
   * Moves a municipality to the front, whether or not it was already there.
   *
   * Called by the municipality profile page. Re-visiting the tenth entry
   * promotes it rather than adding an eleventh, so the rail never shows the
   * same municipality twice.
   *
   * @param code A demarcation code, for example `CPT`.
   */
  record(code: string): void {
    const next = [code, ...this.state().filter((seen) => seen !== code)].slice(
      0,
      LIMIT,
    );

    this.state.set(next);
    write(next);
  }

  /** Empties the rail, for a visitor who would rather it did not follow them. */
  clear(): void {
    this.state.set([]);
    write([]);
  }
}

/**
 * Reads the stored codes, tolerating anything at all in the slot.
 *
 * The key is a string a visitor can edit and an older build may have written
 * in another shape, so the value is filtered down to strings rather than
 * trusted. Anything unreadable is treated as a first visit.
 */
function read(): readonly string[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];

    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];

    return parsed
      .filter((item): item is string => typeof item === 'string')
      .slice(0, LIMIT);
  } catch {
    return [];
  }
}

/** Failing to write is not worth telling anyone about: the rail just forgets. */
function write(codes: readonly string[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(codes));
  } catch {
    // Storage full, blocked or unavailable.
  }
}
