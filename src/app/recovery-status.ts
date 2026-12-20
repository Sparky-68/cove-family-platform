import type { CryptoApi } from "matrix-js-sdk/lib/crypto-api";

export type EncryptionRecoveryStatus = {
  deviceVerified: boolean | null;
  crossSigning: {
    publicKeysAvailable: boolean;
    privateKeysInSecretStorage: boolean;
    privateKeysCachedLocally: boolean;
  };
  secretStorageReady: boolean;
  backup:
    | { kind: "missing" }
    | { kind: "present"; trusted: boolean; matchesLocalKey: boolean };
};

/** Read-only SDK status. This does not prove browser store continuity or history completeness. */
export async function inspectEncryptionRecoveryStatus(
  crypto: CryptoApi,
  userId: string,
  deviceId: string,
): Promise<EncryptionRecoveryStatus> {
  const [device, crossSigning, secretStorage, backupInfo] = await Promise.all([
    crypto.getDeviceVerificationStatus(userId, deviceId),
    crypto.getCrossSigningStatus(),
    crypto.getSecretStorageStatus(),
    crypto.getKeyBackupInfo(),
  ]);
  const backup = backupInfo
    ? await crypto.isKeyBackupTrusted(backupInfo)
    : null;

  return {
    deviceVerified: device?.isVerified() ?? null,
    crossSigning: {
      publicKeysAvailable: crossSigning.publicKeysOnDevice,
      privateKeysInSecretStorage: crossSigning.privateKeysInSecretStorage,
      privateKeysCachedLocally:
        crossSigning.privateKeysCachedLocally.masterKey === true &&
        crossSigning.privateKeysCachedLocally.selfSigningKey === true &&
        crossSigning.privateKeysCachedLocally.userSigningKey === true,
    },
    secretStorageReady: secretStorage.ready,
    backup: backup
      ? {
          kind: "present",
          trusted: backup.trusted,
          matchesLocalKey: backup.matchesDecryptionKey,
        }
      : { kind: "missing" },
  };
}
