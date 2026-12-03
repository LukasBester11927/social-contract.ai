/**
 * Lazy loader for `jose`.
 *
 * jose v6 ships as ESM only, and `apps/api` builds to CommonJS
 * (`format: ["cjs"]` in project.json, which the Docker image depends on).
 * A static `import` therefore fails to compile with TS1479.
 *
 * A dynamic `import()` is the supported bridge: esbuild leaves it untouched in
 * CJS output and Node resolves the ESM module at runtime. The promise is
 * memoised so the module is evaluated once rather than on every token
 * operation.
 *
 * The `resolution-mode: import` attribute on the type import tells TypeScript
 * to resolve jose's types as ESM rather than assuming the CJS view, which it
 * has none of.
 *
 * If the API ever moves to ESM output, this file collapses back into a plain
 * `import { SignJWT, jwtVerify } from 'jose'` at the call sites.
 */
type JoseModule = typeof import('jose', { with: { 'resolution-mode': 'import' } });

let cached: Promise<JoseModule> | undefined;

/**
 * Load `jose`, evaluating the module at most once per process.
 *
 * @returns The jose module namespace. Callers destructure what they need,
 *   for example `const { SignJWT } = await jose()`.
 */
export function jose(): Promise<JoseModule> {
  cached ??= import('jose');
  return cached;
}
