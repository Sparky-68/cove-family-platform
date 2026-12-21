/** Return the one lock name shared by every client using the legacy SDK store. */
export function legacyCryptoStoreLockName(origin) {
  return `cove-matrix-crypto:${new URL(origin).origin}:legacy`;
}

/**
 * Acquire the origin-wide lock for the shared legacy Matrix SDK IndexedDB.
 * The returned release function is idempotent and is also released by the
 * browser automatically if the owning document exits.
 */
export function acquireLegacyCryptoStoreLock(origin = globalThis.location?.origin) {
  if (!origin || !globalThis.navigator?.locks?.request) {
    throw new Error("This browser cannot safely coordinate encrypted sessions. Use a supported browser.");
  }

  const name = legacyCryptoStoreLockName(origin);
  return new Promise((resolve, reject) => {
    let release;
    let acquired = false;
    let released = false;
    const held = new Promise((done) => {
      release = done;
    });
    const task = globalThis.navigator.locks.request(
      name,
      { mode: "exclusive", ifAvailable: true },
      async (lock) => {
        if (!lock) throw new Error("The shared Matrix crypto store is already active in another tab.");
        acquired = true;
        resolve(() => {
          if (released) return;
          released = true;
          release();
        });
        await held;
      },
    );
    void task.catch((error) => {
      if (!acquired) reject(error);
    });
  });
}
