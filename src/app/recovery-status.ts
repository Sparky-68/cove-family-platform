import type { MatrixClient } from "matrix-js-sdk";

/** What this account and this device already have set up. */
export type Status = {
  ssss: boolean;
  crossSigning: boolean;
  privateInSsss: boolean;
  privateOnDevice: boolean;
  backupTrusted: boolean | null;
};

/** Null when it could not be read, so callers never mistake that for "not set up". */
export async function readStatus(client: MatrixClient): Promise<Status | null> {
  const api = client.getCrypto();
  if (!api) return null;
  try {
    const ssss = await api.isSecretStorageReady();
    const crossSigning = await api.isCrossSigningReady();
    const cross = await api.getCrossSigningStatus();
    const cached = cross.privateKeysCachedLocally;
    const privateOnDevice =
      cached.masterKey && cached.selfSigningKey && cached.userSigningKey;
    let backupTrusted: boolean | null = null;
    try {
      const check = await api.checkKeyBackupAndEnable();
      backupTrusted = check?.backupInfo ? check.trustInfo?.trusted === true : null;
    } catch {
      backupTrusted = null;
    }
    return {
      ssss,
      crossSigning,
      privateInSsss: cross.privateKeysInSecretStorage,
      privateOnDevice,
      backupTrusted,
    };
  } catch {
    return null;
  }
}

/**
 * Like readStatus, but safe right after opening COVE. Synapse can answer a first
 * sync from a two-minute-old copy, which would make someone who has just saved
 * their key look as if they hadn't. The next sync corrects it, so when the
 * server itself says there is a key, wait for that and look again.
 */
export async function readFreshStatus(client: MatrixClient): Promise<Status | null> {
  for (let tries = 0; ; tries++) {
    const status = await readStatus(client);
    if (!status || status.ssss || tries === 5) return status;
    const stored = await hasStoredKey(client);
    if (stored === null) return null;
    if (!stored) return status;
    await new Promise((resolve) => setTimeout(resolve, 1500));
  }
}

/** Null when the server didn't give a clear answer. */
async function hasStoredKey(client: MatrixClient): Promise<boolean | null> {
  try {
    const { Method } = await import("matrix-js-sdk");
    const user = encodeURIComponent(client.getUserId()!);
    await client.http.authedRequest(
      Method.Get,
      `/user/${user}/account_data/m.secret_storage.default_key`,
    );
    return true;
  } catch (e) {
    return (e as { httpStatus?: number }).httpStatus === 404 ? false : null;
  }
}
