import { describe, expect, it, vi } from 'vitest';
import {
  isMissingChunk,
  reloadIntoNewBuild,
  type ReloadEnvironment,
} from './stale-build';

/** An in-memory session store and a clock the test can move. */
function environment(start = 1_000_000) {
  const store = new Map<string, string>();
  let now = start;

  const env: ReloadEnvironment = {
    storage: {
      getItem: (key) => store.get(key) ?? null,
      setItem: (key, value) => void store.set(key, value),
    },
    assign: vi.fn(),
    now: () => now,
  };

  return { env, advance: (ms: number) => (now += ms) };
}

describe('isMissingChunk', () => {
  it.each([
    'Failed to fetch dynamically imported module: https://x.test/chunk-CFIqC9tH.js',
    'Importing a module script failed.',
    'error loading dynamically imported module: https://x.test/chunk-a.js',
  ])('recognises %s', (message) => {
    expect(isMissingChunk(new TypeError(message))).toBe(true);
  });

  it('leaves every other error alone', () => {
    expect(isMissingChunk(new Error('Cannot match any routes'))).toBe(false);
    expect(isMissingChunk('Failed to fetch dynamically imported module')).toBe(false);
  });
});

describe('reloadIntoNewBuild', () => {
  it('loads the page the visitor was going to', () => {
    const { env } = environment();

    expect(reloadIntoNewBuild('/login?returnUrl=%2Fdashboard', env)).toBe(true);
    expect(env.assign).toHaveBeenCalledWith('/login?returnUrl=%2Fdashboard');
  });

  it('will not reload the same URL twice in a row, which would loop', () => {
    const { env, advance } = environment();

    reloadIntoNewBuild('/login', env);
    advance(2_000);

    expect(reloadIntoNewBuild('/login', env)).toBe(false);
    expect(env.assign).toHaveBeenCalledTimes(1);
  });

  it('recovers again after the window, for the next deploy', () => {
    const { env, advance } = environment();

    reloadIntoNewBuild('/login', env);
    advance(60_000);

    expect(reloadIntoNewBuild('/login', env)).toBe(true);
  });

  it('recovers for a different URL straight away', () => {
    const { env } = environment();

    reloadIntoNewBuild('/login', env);

    expect(reloadIntoNewBuild('/dashboard', env)).toBe(true);
  });

  it('does nothing without session storage, rather than risk the loop', () => {
    const { env } = environment();

    expect(reloadIntoNewBuild('/login', { ...env, storage: null })).toBe(false);
    expect(env.assign).not.toHaveBeenCalled();
  });
});
