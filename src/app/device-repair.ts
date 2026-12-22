import type { MatrixClient } from "matrix-js-sdk";

/**
 * Put this device's public keys back on the server if they are missing.
 *
 * Signing out makes Synapse delete the device and its keys. COVE signs back in
 * as the same device with the same local key store, and the SDK remembers having
 * uploaded the keys, so it never does it again. Nobody else can then see the
 * device: it gets no new messages and the emoji check can't reach it.
 *
 * This only ever publishes the key this device already holds, for itself, and
 * only when the server has none. A different key on the server is left alone.
 */
export async function restoreDeviceKeys(client: MatrixClient): Promise<boolean> {
  const { Method } = await import("matrix-js-sdk");
  const user = client.getUserId()!;
  const device = client.getDeviceId()!;
  const published = await client.http.authedRequest<{
    device_keys?: Record<string, Record<string, unknown>>;
  }>(Method.Post, "/keys/query", undefined, { device_keys: { [user]: [device] } });
  if (!published.device_keys || published.device_keys[user]?.[device]) return false;

  const crypto = client.getCrypto()!;
  const { ed25519, curve25519 } = await crypto.getOwnDeviceKeys();
  // The SDK has no public call for this, so sign with its key machine directly.
  const machine = (crypto as unknown as { olmMachine: Signer }).olmMachine;
  const keys = deviceKeys(user, device, ed25519, curve25519);
  const signed = JSON.parse((await machine.sign(canonicalJson(keys))).asJSON());
  const signature = signed[user]?.[`ed25519:${device}`];
  if (!signature) throw new Error("This device could not sign its own keys.");
  await client.http.authedRequest(Method.Post, "/keys/upload", undefined, {
    device_keys: { ...keys, signatures: { [user]: { [`ed25519:${device}`]: signature } } },
  });
  // Others only share messages with devices their owner has signed. Before the
  // spare key is set up there is nothing to sign with, and set-up does it.
  if ((await crypto.getCrossSigningStatus()).privateKeysCachedLocally.selfSigningKey)
    await crypto.crossSignDevice(device);
  return true;
}

type Signer = { sign(message: string): Promise<{ asJSON(): string }> };

export function deviceKeys(user: string, device: string, ed25519: string, curve25519: string) {
  return {
    user_id: user,
    device_id: device,
    algorithms: ["m.olm.v1.curve25519-aes-sha2", "m.megolm.v1.aes-sha2"],
    keys: { [`curve25519:${device}`]: curve25519, [`ed25519:${device}`]: ed25519 },
  };
}

/** Matrix canonical JSON: sorted keys, no spaces. Enough for strings and lists. */
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value && typeof value === "object")
    return `{${Object.entries(value)
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`)
      .join(",")}}`;
  return JSON.stringify(value);
}
