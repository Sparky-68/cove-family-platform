export const LEGACY_CRYPTO_DATABASE_PREFIX = "matrix-js-sdk";
export const SCOPED_BINDING_VERSION = 1;
export const CRYPTO_STORE_SCHEMA_VERSION = 1;

const DEVICE_ID_PATTERN = /^COVE_[A-F0-9]{32}$/;
const MATRIX_USER_ID_PATTERN = /^@[a-z0-9._=-]{1,64}:[a-z0-9.-]{1,253}$/;

export type ScopedDeviceBinding = {
  version: typeof SCOPED_BINDING_VERSION;
  schemaVersion: typeof CRYPTO_STORE_SCHEMA_VERSION;
  matrixUserId: string;
  deviceId: string;
};

export type CryptoStoreBindingResolution =
  | { kind: "legacy"; deviceId: string; databasePrefix: typeof LEGACY_CRYPTO_DATABASE_PREFIX }
  | {
      kind: "scoped";
      matrixUserId: string;
      deviceId: string;
      schemaVersion: typeof CRYPTO_STORE_SCHEMA_VERSION;
      databasePrefix: string;
    }
  | { kind: "missing" }
  | { kind: "malformed" }
  | { kind: "conflicting" };

export type ResolveCryptoStoreBindingInput = {
  canonicalMatrixUserId: string;
  legacyDeviceId: string | null;
  scopedBindingJson: string | null;
};

/**
 * Resolve a previously stored device binding without creating an ID, opening
 * IndexedDB, or initializing Matrix crypto.
 */
export function resolveCryptoStoreBinding({
  canonicalMatrixUserId,
  legacyDeviceId,
  scopedBindingJson,
}: ResolveCryptoStoreBindingInput): CryptoStoreBindingResolution {
  if (!MATRIX_USER_ID_PATTERN.test(canonicalMatrixUserId)) return { kind: "malformed" };
  if (legacyDeviceId !== null && scopedBindingJson !== null) return { kind: "conflicting" };

  if (legacyDeviceId !== null) {
    if (!DEVICE_ID_PATTERN.test(legacyDeviceId)) return { kind: "malformed" };
    return {
      kind: "legacy",
      deviceId: legacyDeviceId,
      databasePrefix: LEGACY_CRYPTO_DATABASE_PREFIX,
    };
  }

  if (scopedBindingJson === null) return { kind: "missing" };

  let parsed: unknown;
  try {
    parsed = JSON.parse(scopedBindingJson);
  } catch {
    return { kind: "malformed" };
  }
  if (!isScopedDeviceBinding(parsed)) return { kind: "malformed" };
  if (parsed.matrixUserId !== canonicalMatrixUserId) return { kind: "conflicting" };

  return {
    kind: "scoped",
    matrixUserId: parsed.matrixUserId,
    deviceId: parsed.deviceId,
    schemaVersion: parsed.schemaVersion,
    databasePrefix: createScopedCryptoDatabasePrefix(
      parsed.matrixUserId,
      parsed.deviceId,
      parsed.schemaVersion,
    ),
  };
}

/**
 * Build an unambiguous, deterministic SDK database prefix. Length-prefixed
 * fields avoid delimiter ambiguity and contain identifiers only, never secrets.
 */
export function createScopedCryptoDatabasePrefix(
  canonicalMatrixUserId: string,
  deviceId: string,
  schemaVersion: number = CRYPTO_STORE_SCHEMA_VERSION,
): string {
  if (!MATRIX_USER_ID_PATTERN.test(canonicalMatrixUserId)) {
    throw new Error("Invalid canonical Matrix user ID.");
  }
  if (!DEVICE_ID_PATTERN.test(deviceId)) throw new Error("Invalid Matrix device ID.");
  if (!Number.isSafeInteger(schemaVersion) || schemaVersion < 1) {
    throw new Error("Invalid crypto store schema version.");
  }

  return `cove-rust-crypto:v1:u${canonicalMatrixUserId.length}:${canonicalMatrixUserId}:d${deviceId.length}:${deviceId}:s${schemaVersion}`;
}

function isScopedDeviceBinding(value: unknown): value is ScopedDeviceBinding {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const record = value as Record<string, unknown>;
  const keys = Object.keys(record).sort();
  if (
    keys.length !== 4 ||
    keys[0] !== "deviceId" ||
    keys[1] !== "matrixUserId" ||
    keys[2] !== "schemaVersion" ||
    keys[3] !== "version"
  ) {
    return false;
  }
  return (
    record.version === SCOPED_BINDING_VERSION &&
    record.schemaVersion === CRYPTO_STORE_SCHEMA_VERSION &&
    typeof record.matrixUserId === "string" &&
    MATRIX_USER_ID_PATTERN.test(record.matrixUserId) &&
    typeof record.deviceId === "string" &&
    DEVICE_ID_PATTERN.test(record.deviceId)
  );
}
