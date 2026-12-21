// COVE recovery — key-only recovery, owner decision 21 December 2026.
//
// The recovery key is generated once at setup, shown exactly once, and stored
// offline by the user. Recovery on a new device = paste the key. A wrong key
// fails safe: clear message, nothing created, nothing reset.
//
// No custom cryptography: every cryptographic operation is matrix-js-sdk's
// (pinned 45.4.0). The key never touches a COVE route or any storage — it
// exists only in this page's memory for the active session (cleared on sign
// out and page unload). Mock-tested at the orchestration layer
// (tests/recovery.test.mjs); SSSS/cross-signing/backup behaviour against a
// live Synapse remains a staging test (see HANDOVER.md).

import { decodeRecoveryKey } from "matrix-js-sdk/lib/crypto-api/recovery-key.js";

export type GeneratedKey = {
  encodedPrivateKey?: string;
  privateKey: Uint8Array;
};

export type SecretStorageKeyRequest = { keys: Record<string, unknown> };

export type BackupCheck = {
  backupInfo?: unknown;
  trustInfo?: { trusted?: boolean; matchesDecryptionKey?: boolean } | null;
} | null;

export type RestoreResult = { total?: number; imported?: number };

// Structural subset of the SDK's CryptoApi — mocks implement the same shape.
export type RecoveryCrypto = {
  createRecoveryKeyFromPassphrase(): Promise<GeneratedKey>;
  bootstrapSecretStorage(opts: {
    createSecretStorageKey: () => Promise<GeneratedKey>;
    setupNewKeyBackup?: boolean;
    setupNewSecretStorage?: boolean;
  }): Promise<void>;
  bootstrapCrossSigning(opts: {
    setupNewCrossSigning?: boolean;
    authUploadDeviceSigningKeys?: (
      makeRequest: (auth: unknown) => Promise<void>,
    ) => Promise<void>;
  }): Promise<void>;
  isSecretStorageReady(): Promise<boolean>;
  isCrossSigningReady(): Promise<boolean>;
  getCrossSigningStatus(): Promise<{
    publicKeysOnDevice: boolean;
    privateKeysInSecretStorage: boolean;
    privateKeysCachedLocally: {
      masterKey: boolean;
      selfSigningKey: boolean;
      userSigningKey: boolean;
    };
  }>;
  checkKeyBackupAndEnable(): Promise<BackupCheck>;
  resetKeyBackup(): Promise<void>;
  loadSessionBackupPrivateKeyFromSecretStorage(): Promise<void>;
  restoreKeyBackup(opts?: {
    progressCallback?: (progress: unknown) => void;
  }): Promise<RestoreResult>;
};

export type RecoveryErrorKind =
  | "wrong-key"
  | "cancelled"
  | "incomplete"
  | "not-ready"
  | "untrusted-backup"
  | "already-setup";

export class RecoveryError extends Error {
  kind: RecoveryErrorKind;
  constructor(message: string, kind: RecoveryErrorKind) {
    super(message);
    this.name = "RecoveryError";
    this.kind = kind;
  }
}

// In-memory only slot for the decoded recovery key. Never persisted anywhere:
// no localStorage, no IndexedDB, no cookies, no COVE routes.
export class RecoveryKeySlot {
  private raw: Uint8Array<ArrayBuffer> | null = null;
  private keyId: string | null = null;

  set(raw: Uint8Array<ArrayBuffer>, keyId?: string | null): void {
    this.raw = raw;
    this.keyId = keyId ?? null;
  }

  clear(): void {
    this.raw = null;
    this.keyId = null;
  }

  get loaded(): boolean {
    return this.raw !== null;
  }

  // CryptoCallbacks.getSecretStorageKey — the only channel through which the
  // recovery key may enter the SDK (RECOVERY-IMPLEMENTATION-PLAN.md). Fails
  // closed on ambiguity: unknown or multiple candidate keys return null.
  serve(request: SecretStorageKeyRequest): [string, Uint8Array<ArrayBuffer>] | null {
    if (!this.raw) return null;
    const ids = Object.keys(request?.keys ?? {});
    if (this.keyId && ids.includes(this.keyId)) return [this.keyId, this.raw];
    if (ids.length === 1) return [ids[0], this.raw];
    return null;
  }
}

// The active session's slot. Cleared on sign-out (inbox.tsx) and on unload.
export const recoveryKeySlot = new RecoveryKeySlot();

// CryptoCallbacks wiring for createClient({ cryptoCallbacks }).
export function makeSecretStorageCallbacks(slot: RecoveryKeySlot) {
  return {
    getSecretStorageKey: (request: SecretStorageKeyRequest) =>
      Promise.resolve(slot.serve(request)),
    cacheSecretStorageKey: (
      keyId: string,
      _info: unknown,
      key: Uint8Array<ArrayBuffer>,
    ) => {
      // Session-memory cache only; the SDK may call back repeatedly.
      slot.set(key, keyId);
    },
  };
}

// Checksum-aware comparison for the setup re-entry confirmation: accepts the
// same key regardless of spacing, rejects anything that fails the checksum.
export function recoveryKeyMatches(a: string, b: string): boolean {
  try {
    const ka = decodeRecoveryKey(a.trim());
    const kb = decodeRecoveryKey(b.trim());
    return ka.length === kb.length && ka.every((x, i) => x === kb[i]);
  } catch {
    return false;
  }
}

/**
 * Recovery setup: generate the key, show it once, require local confirmation,
 * then bootstrap SSSS, cross-signing (password UIA) and key backup.
 *
 * Nothing is written to the account before the user confirms the key, so a
 * cancelled setup leaves the account untouched (plan: cancellation means
 * setup incomplete, not a partial state).
 */
export async function setupRecovery(
  crypto: RecoveryCrypto,
  opts: {
    confirmKey: (encoded: string) => Promise<boolean>;
    authUploadDeviceSigningKeys: (
      makeRequest: (auth: unknown) => Promise<void>,
    ) => Promise<void>;
  },
): Promise<void> {
  if (await crypto.isSecretStorageReady()) {
    throw new RecoveryError(
      "Recovery is already set up for this account. Nothing was changed.",
      "already-setup",
    );
  }

  const key = await crypto.createRecoveryKeyFromPassphrase();
  const encoded = key.encodedPrivateKey ?? "";
  const confirmed = await opts.confirmKey(encoded);
  if (!confirmed) {
    throw new RecoveryError(
      "Recovery setup was cancelled before anything was saved. Nothing was changed.",
      "cancelled",
    );
  }

  await crypto.bootstrapSecretStorage({
    createSecretStorageKey: () => Promise.resolve(key),
  });
  await crypto.bootstrapCrossSigning({
    authUploadDeviceSigningKeys: opts.authUploadDeviceSigningKeys,
  });

  let check = await crypto.checkKeyBackupAndEnable();
  if (!check?.backupInfo) {
    // Confirmed first setup: create the first backup version exactly once.
    await crypto.resetKeyBackup();
    check = await crypto.checkKeyBackupAndEnable();
  }
  if (!check?.backupInfo) {
    throw new RecoveryError(
      "Key backup could not be enabled. Keep your recovery key safe and review setup before retrying.",
      "incomplete",
    );
  }
  if (check.trustInfo?.trusted !== true || check.trustInfo?.matchesDecryptionKey !== true) {
    throw new RecoveryError(
      "Key backup is enabled but not trusted. Keep your recovery key safe and review setup before retrying.",
      "untrusted-backup",
    );
  }
}

/**
 * Recovery restore: paste the recovery key to unlock SSSS, recover
 * cross-signing secrets and restore history from key backup.
 *
 * Wrong key fails safe: nothing is created and nothing is reset — in
 * particular resetKeyBackup()/deleteKeyBackupVersion() are never called here
 * (they would strand existing keys).
 */
export async function restoreRecovery(
  crypto: RecoveryCrypto,
  slot: RecoveryKeySlot,
  pasted: string,
): Promise<RestoreResult> {
  // Checksummed encoding: an invalid or mistyped key fails here, before any
  // SDK call has been made.
  let raw: Uint8Array<ArrayBuffer>;
  try {
    raw = decodeRecoveryKey(pasted.trim());
  } catch {
    throw new RecoveryError(
      "That recovery key is not valid. Nothing was changed — check the key and try again.",
      "wrong-key",
    );
  }

  if (!(await crypto.isSecretStorageReady())) {
    throw new RecoveryError(
      "No recovery is set up for this account, so there is nothing to restore.",
      "not-ready",
    );
  }
  const cross = await crypto.getCrossSigningStatus();
  if (!cross.privateKeysInSecretStorage) {
    throw new RecoveryError(
      "This account has no saved secrets to restore. Nothing was changed.",
      "not-ready",
    );
  }

  slot.set(raw);

  try {
    // Recover existing private cross-signing keys from SSSS — never with
    // reset options (a wrong key must not create new keys).
    await crypto.bootstrapCrossSigning({});
    if (!(await crypto.isCrossSigningReady())) {
      throw new RecoveryError(
        "The recovery key did not unlock this account's secrets. Nothing was changed.",
        "wrong-key",
      );
    }
    await crypto.loadSessionBackupPrivateKeyFromSecretStorage();
    const check = await crypto.checkKeyBackupAndEnable();
    if (!check?.backupInfo) {
      throw new RecoveryError(
        "No key backup is available on the server, so history cannot be restored. Nothing was changed.",
        "not-ready",
      );
    }
    if (check.trustInfo?.trusted !== true || check.trustInfo?.matchesDecryptionKey !== true) {
      throw new RecoveryError(
        "The key backup on the server is not trusted, so it was not used. Nothing was changed — do not reset the backup.",
        "untrusted-backup",
      );
    }
    return await crypto.restoreKeyBackup({});
  } catch (err) {
    if (err instanceof RecoveryError) throw err;
    const message = err instanceof Error ? String(err.message) : String(err);
    if (/match|does not|invalid|MAC|decrypt/i.test(message)) {
      throw new RecoveryError(
        "The recovery key did not unlock this account's secrets. Nothing was changed.",
        "wrong-key",
      );
    }
    throw new RecoveryError(
      `Recovery did not complete (${message}). Nothing was reset — you can try again with the same key.`,
      "incomplete",
    );
  }
}
