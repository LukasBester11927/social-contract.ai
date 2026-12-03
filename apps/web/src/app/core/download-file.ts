/**
 * How long a download's object URL is left alive after the click.
 *
 * Long enough for the browser to have taken hold of the blob, short enough
 * that a page of downloads does not pin every PDF in memory.
 */
const REVOKE_DELAY_MS = 60_000;

/**
 * Hand a blob to the browser as a file to save.
 *
 * Every file this API serves sits behind a bearer token, and a browser never
 * sends one from an `<a href>`: that does not go through `HttpClient`, which
 * is where `authInterceptor` attaches it. So the bytes are fetched first and
 * the anchor synthesised here purely to give them a name. Nothing is added to
 * the document.
 *
 * @param filename What the file is saved as. The `Content-Disposition` the
 *   API sent goes with the response, so once the bytes are a blob this is the
 *   only thing left naming them.
 */
export function saveBlob(blob: Blob, filename: string): void {
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement('a');

  anchor.href = objectUrl;
  anchor.download = filename;
  anchor.click();

  // Revoked on a later task, not straight after the click. Chromium starts the
  // download asynchronously, so revoking synchronously pulls the blob out from
  // under it and nothing is ever saved.
  setTimeout(() => URL.revokeObjectURL(objectUrl), REVOKE_DELAY_MS);
}
