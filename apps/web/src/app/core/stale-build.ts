/**
 * Recovery for a tab still running a build that has since been replaced.
 *
 * Every route is lazy, so the first visit to one fetches a chunk named by
 * content hash, and the hash is baked into the `main` bundle the tab loaded.
 * A deploy publishes new hashes and `deploy-web.sh` deletes the old ones, so a
 * tab opened before the deploy asks for a chunk that is no longer there.
 * CloudFront answers a missing key with `index.html` and a 200 (that is what
 * makes deep links work), the browser refuses HTML as a module, and the
 * navigation dies with "Failed to fetch dynamically imported module". Signing
 * out and pressing Log in was the usual way to hit it, the login chunk being
 * the one a signed-in visitor never needed until then.
 *
 * A full page load of the URL they were going to fetches the new
 * `index.html`, which names the new chunks. That is the whole fix.
 */

/**
 * The messages Chromium, Safari and Firefox each give for a dynamic import
 * that could not be loaded. Matched on text because none of them gives the
 * error a distinguishing name: it is a plain `TypeError`.
 */
const MISSING_CHUNK =
  /Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module/i;

/** Where the last recovery is remembered, so it is tried only once. */
const RELOAD_KEY = 'sc-stale-build-reload';

/**
 * How long a recovery for one URL is remembered. Long enough to cover the
 * reload itself; short enough that the next deploy, an hour later, recovers
 * too.
 */
const RELOAD_WINDOW_MS = 30_000;

/** True when `error` is a lazy chunk that could not be loaded. */
export function isMissingChunk(error: unknown): boolean {
  return error instanceof Error && MISSING_CHUNK.test(error.message);
}

/** What `reloadIntoNewBuild` touches, passed in so the spec can watch it. */
export interface ReloadEnvironment {
  storage: Pick<Storage, 'getItem' | 'setItem'> | null;
  assign(url: string): void;
  now(): number;
}

/**
 * Load `url` from the server, unless that was already tried moments ago.
 *
 * The guard is what keeps a chunk that is genuinely broken, rather than
 * merely replaced, from reloading the page forever: the second failure for
 * the same URL inside the window is left to surface as the error it is. With
 * no session storage (a private window that refuses it) the guard cannot be
 * kept, so nothing is reloaded at all rather than risk the loop.
 *
 * @param url The URL the failed navigation was going to, as the router gives
 *   it: root-relative, query string included.
 * @returns True when a reload was started.
 */
export function reloadIntoNewBuild(url: string, env: ReloadEnvironment): boolean {
  const { storage } = env;

  if (!storage) {
    return false;
  }

  try {
    const last = JSON.parse(storage.getItem(RELOAD_KEY) ?? 'null') as {
      url: string;
      at: number;
    } | null;

    if (last?.url === url && env.now() - last.at < RELOAD_WINDOW_MS) {
      return false;
    }

    storage.setItem(RELOAD_KEY, JSON.stringify({ url, at: env.now() }));
  } catch {
    return false;
  }

  env.assign(url);
  return true;
}

/** The browser's own `ReloadEnvironment`, with storage access guarded. */
export function browserReloadEnvironment(): ReloadEnvironment {
  let storage: Storage | null = null;

  try {
    storage = window.sessionStorage;
  } catch {
    // Blocked site data throws on access rather than returning null.
  }

  return {
    storage,
    assign: (url) => window.location.assign(url),
    now: () => Date.now(),
  };
}
