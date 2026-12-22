import type { MatrixClient } from "matrix-js-sdk";
import { CryptoEvent } from "matrix-js-sdk/lib/crypto-api/CryptoEvent.js";

/**
 * Whether the emoji check with someone has taken effect. The check ends a
 * moment before the new signature comes back from the server, so allow it time
 * rather than telling people it failed.
 */
export async function personConfirmed(
  client: MatrixClient,
  user: string,
  timeoutMs = 20_000,
): Promise<boolean> {
  const check = () =>
    client
      .getCrypto()!
      .getUserVerificationStatus(user)
      .then((s) => s.isCrossSigningVerified())
      .catch(() => false);
  return new Promise((resolve) => {
    const finish = (ok: boolean) => {
      clearTimeout(timer);
      client.off(CryptoEvent.UserTrustStatusChanged, changed);
      resolve(ok);
    };
    const changed = () => void check().then((ok) => ok && finish(true));
    const timer = setTimeout(() => void check().then(finish), timeoutMs);
    // Listen first, so a change during the first look isn't missed.
    client.on(CryptoEvent.UserTrustStatusChanged, changed);
    changed();
  });
}
