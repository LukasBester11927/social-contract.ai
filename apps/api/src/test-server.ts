import type { Server } from 'node:http';
import type { Express } from 'express';

/**
 * Start `app` on a loopback-only port and hand back the server for supertest
 * to drive.
 *
 * `request(app)` looks equivalent and is not. Supertest calls `app.listen(0)`
 * once per request, and a bare `listen(0)` binds every interface. macOS grants
 * that bind even when another process already holds 127.0.0.1 on the same
 * port, and the more specific loopback binding is the one that wins the
 * connection supertest then makes to `127.0.0.1:<port>`. So any editor,
 * database tool or password manager sitting on a loopback port in the
 * ephemeral range 49152-65535 answers the occasional request in the app's
 * place. It happened to roughly one request in 1500 on a developer machine
 * with thirteen such listeners, which is a failing test every few runs and
 * never the same one twice: a JetBrains 404 page, a bare 403, a socket hang
 * up, an empty body. Binding to 127.0.0.1 draws only from ports that are free
 * on loopback, so the collision cannot happen.
 *
 * One server for the whole file rather than one per request, which is also
 * the faster way round: the same 4000 requests take about a quarter of the
 * time.
 *
 * Asynchronous because it has to be. `listen` with a host resolves that host
 * before it binds, so `server.address()` is null until `listening` fires, and
 * supertest reads the port straight off `address()`: hand it a server that is
 * not up yet and it quietly calls `listen(0)` itself, which is the bind this
 * function exists to avoid.
 *
 * @returns A listening server. Pass it to `request()` in place of the app,
 *   and close it with `closeTestServer`.
 */
export function testServer(app: Express): Promise<Server> {
  return new Promise((resolve, reject) => {
    const server = app.listen(0, '127.0.0.1', () => resolve(server));
    server.on('error', reject);
  });
}

/**
 * Close a server started by `testServer`.
 *
 * Idle keep-alive sockets are dropped first. Node keeps a free socket in the
 * client agent after a response, and `close` waits for every connection to
 * end, so without this the hook sits there until the server's own five second
 * keep-alive timeout expires.
 */
export function closeTestServer(server: Server): Promise<void> {
  return new Promise((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
    server.closeIdleConnections();
  });
}
