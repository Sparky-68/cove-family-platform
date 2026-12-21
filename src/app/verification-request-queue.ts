/**
 * Startup buffering for incoming Matrix verification requests.
 *
 * The React panel subscribes to `VerificationRequestReceived` only when it
 * mounts, but the client sync loop starts earlier (messenger.login() calls
 * startClient() before the session state renders the panel). Requests emitted
 * in that window — typically DM requests discovered during initial sync — were
 * previously lost and never shown to the user.
 *
 * login() creates this queue and pushes every request into it from a listener
 * attached BEFORE startClient(). The panel drains the queue on mount and then
 * relies on its own live subscription. Pushes are deduplicated by object
 * identity so a request seen by both paths is shown once.
 *
 * This module is deliberately dependency-free so it can be unit-tested
 * without the matrix-js-sdk or React runtimes.
 */

export class VerificationRequestQueue<T> {
  private items: T[] = [];
  private seen = new Set<T>();

  /** Buffer a request; repeats of the same object are ignored. */
  push(item: T): void {
    if (this.seen.has(item)) return;
    this.seen.add(item);
    this.items.push(item);
  }

  /** Return everything buffered so far, in arrival order, and clear it. */
  drain(): T[] {
    const out = this.items;
    this.items = [];
    return out;
  }

  /** Number of buffered (not yet drained) requests. */
  get size(): number {
    return this.items.length;
  }
}
