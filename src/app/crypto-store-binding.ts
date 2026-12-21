export const LEGACY_CRYPTO_DATABASE_PREFIX = "matrix-js-sdk";
export const SCOPED_BINDING_VERSION = 1;
export const CRYPTO_STORE_SCHEMA_VERSION = 1;
export const LEGACY_DEVICE_BINDING_KEY_PREFIX = "cove.matrix.device.v1:";
export const SCOPED_DEVICE_BINDING_KEY_PREFIX = "cove.matrix.device.scoped.v1:";
export const PENDING_SCOPED_BINDING_KEY_PREFIX = "cove.matrix.device.scoped-pending.v1:";
export const SCOPED_CRYPTO_STATE_KEY_PREFIX = "cove.matrix.crypto-state.v1:";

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
  | { kind: "pending"; matrixUserId: string; deviceId: string }
  | { kind: "missing" }
  | { kind: "malformed" }
  | { kind: "conflicting" };

export type ResolveCryptoStoreBindingInput = {
  canonicalMatrixUserId: string;
  legacyDeviceId: string | null;
  scopedBindingJson: string | null;
  pendingBindingJson?: string | null;
};

/**
 * Resolve a previously stored device binding without creating an ID, opening
 * IndexedDB, or initializing Matrix crypto.
 */
export function resolveCryptoStoreBinding({
  canonicalMatrixUserId,
  legacyDeviceId,
  scopedBindingJson,
  pendingBindingJson = null,
}: ResolveCryptoStoreBindingInput): CryptoStoreBindingResolution {
  if (!MATRIX_USER_ID_PATTERN.test(canonicalMatrixUserId)) return { kind: "malformed" };
  if (pendingBindingJson !== null) {
    if (legacyDeviceId !== null || scopedBindingJson !== null) return { kind: "conflicting" };
    const pending = parseScopedBinding(pendingBindingJson);
    if (!pending) return { kind: "malformed" };
    if (pending.matrixUserId !== canonicalMatrixUserId) return { kind: "conflicting" };
    return { kind: "pending", matrixUserId: pending.matrixUserId, deviceId: pending.deviceId };
  }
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

  const parsed = parseScopedBinding(scopedBindingJson);
  if (!parsed) return { kind: "malformed" };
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

export function legacyDeviceBindingKey(account: string): string {
  return `${LEGACY_DEVICE_BINDING_KEY_PREFIX}${account}`;
}

export function scopedDeviceBindingKey(canonicalMatrixUserId: string): string {
  if (!MATRIX_USER_ID_PATTERN.test(canonicalMatrixUserId)) {
    throw new Error("Invalid canonical Matrix user ID.");
  }
  return `${SCOPED_DEVICE_BINDING_KEY_PREFIX}${canonicalMatrixUserId}`;
}

export function pendingScopedDeviceBindingKey(canonicalMatrixUserId: string): string {
  if (!MATRIX_USER_ID_PATTERN.test(canonicalMatrixUserId)) {
    throw new Error("Invalid canonical Matrix user ID.");
  }
  return `${PENDING_SCOPED_BINDING_KEY_PREFIX}${canonicalMatrixUserId}`;
}

export function scopedCryptoStateKey(canonicalMatrixUserId: string): string {
  if (!MATRIX_USER_ID_PATTERN.test(canonicalMatrixUserId)) {
    throw new Error("Invalid canonical Matrix user ID.");
  }
  return `${SCOPED_CRYPTO_STATE_KEY_PREFIX}${canonicalMatrixUserId}`;
}

export function serializeScopedDeviceBinding(
  canonicalMatrixUserId: string,
  deviceId: string,
): string {
  if (!MATRIX_USER_ID_PATTERN.test(canonicalMatrixUserId)) {
    throw new Error("Invalid canonical Matrix user ID.");
  }
  if (!DEVICE_ID_PATTERN.test(deviceId)) throw new Error("Invalid Matrix device ID.");
  return JSON.stringify({
    version: SCOPED_BINDING_VERSION,
    schemaVersion: CRYPTO_STORE_SCHEMA_VERSION,
    matrixUserId: canonicalMatrixUserId,
    deviceId,
  });
}

export type BindingStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export type ScopedCryptoState = "initializing" | "ready";
export type ScopedCryptoStateResolution =
  | ScopedCryptoState
  | "missing"
  | "malformed"
  | "conflicting";

type ScopedCryptoStateRecord = {
  version: typeof SCOPED_BINDING_VERSION;
  schemaVersion: typeof CRYPTO_STORE_SCHEMA_VERSION;
  matrixUserId: string;
  deviceId: string;
  state: ScopedCryptoState;
};

/** Persist a pending enrollment marker before contacting Synapse. */
export function writePendingScopedDeviceBinding(
  storage: BindingStorage,
  canonicalMatrixUserId: string,
  deviceId: string,
): string {
  const key = pendingScopedDeviceBindingKey(canonicalMatrixUserId);
  const serialized = serializeScopedDeviceBinding(canonicalMatrixUserId, deviceId);
  const localpart = canonicalMatrixUserId.slice(1, canonicalMatrixUserId.indexOf(":"));
  if (
    storage.getItem(key) !== null ||
    storage.getItem(scopedDeviceBindingKey(canonicalMatrixUserId)) !== null ||
    storage.getItem(legacyDeviceBindingKey(localpart)) !== null
  ) {
    throw new Error("A device binding already exists or registration is already pending.");
  }
  storage.setItem(key, serialized);
  if (storage.getItem(key) !== serialized) {
    throw new Error("Pending device registration could not be confirmed in browser storage.");
  }
  return serialized;
}

/** Mark enrollment established only after Synapse confirms the exact identity. */
export function establishScopedDeviceBinding(
  storage: BindingStorage,
  canonicalMatrixUserId: string,
  deviceId: string,
  expectedPendingBinding: string,
): void {
  const pendingKey = pendingScopedDeviceBindingKey(canonicalMatrixUserId);
  const bindingKey = scopedDeviceBindingKey(canonicalMatrixUserId);
  const localpart = canonicalMatrixUserId.slice(1, canonicalMatrixUserId.indexOf(":"));
  const pendingRecord = parseScopedBinding(expectedPendingBinding);
  if (
    !pendingRecord ||
    pendingRecord.matrixUserId !== canonicalMatrixUserId ||
    pendingRecord.deviceId !== deviceId ||
    storage.getItem(pendingKey) !== expectedPendingBinding ||
    storage.getItem(bindingKey) !== null ||
    storage.getItem(legacyDeviceBindingKey(localpart)) !== null
  ) {
    throw new Error("Device registration state changed before it could be established.");
  }

  storage.setItem(bindingKey, expectedPendingBinding);
  if (storage.getItem(bindingKey) !== expectedPendingBinding) {
    throw new Error("Established device binding could not be confirmed in browser storage.");
  }

  storage.removeItem(pendingKey);
  if (storage.getItem(pendingKey) !== null) {
    throw new Error("Pending device registration could not be cleared safely.");
  }
}

export function resolveScopedCryptoState(
  stateJson: string | null,
  canonicalMatrixUserId: string,
  deviceId: string,
): ScopedCryptoStateResolution {
  if (stateJson === null) return "missing";
  let parsed: unknown;
  try {
    parsed = JSON.parse(stateJson);
  } catch {
    return "malformed";
  }
  if (!isScopedCryptoStateRecord(parsed)) return "malformed";
  if (parsed.matrixUserId !== canonicalMatrixUserId || parsed.deviceId !== deviceId) {
    return "conflicting";
  }
  return parsed.state;
}

export function markScopedCryptoStoreInitializing(
  storage: BindingStorage,
  canonicalMatrixUserId: string,
  deviceId: string,
): void {
  const key = scopedCryptoStateKey(canonicalMatrixUserId);
  if (storage.getItem(key) !== null) {
    throw new Error("Crypto store initialization state already exists.");
  }
  const serialized = serializeScopedCryptoState(canonicalMatrixUserId, deviceId, "initializing");
  storage.setItem(key, serialized);
  if (storage.getItem(key) !== serialized) {
    throw new Error("Crypto store initialization state could not be confirmed.");
  }
}

export function markScopedCryptoStoreReady(
  storage: BindingStorage,
  canonicalMatrixUserId: string,
  deviceId: string,
): void {
  const key = scopedCryptoStateKey(canonicalMatrixUserId);
  if (resolveScopedCryptoState(storage.getItem(key), canonicalMatrixUserId, deviceId) !== "initializing") {
    throw new Error("Crypto store initialization was interrupted or changed.");
  }
  const serialized = serializeScopedCryptoState(canonicalMatrixUserId, deviceId, "ready");
  storage.setItem(key, serialized);
  if (storage.getItem(key) !== serialized) {
    throw new Error("Crypto store readiness could not be confirmed.");
  }
}

export type ScopedCryptoStorePresence = "present" | "missing" | "unavailable";

/** Inspect only the standard IndexedDB database list; never open or mutate a database. */
export async function inspectScopedCryptoStore(
  databasePrefix: string,
  factory?: Pick<IDBFactory, "databases">,
): Promise<ScopedCryptoStorePresence> {
  let indexedDb = factory;
  try {
    indexedDb ??= globalThis.indexedDB;
  } catch {
    return "unavailable";
  }
  if (!indexedDb || typeof indexedDb.databases !== "function") return "unavailable";
  try {
    const databases = await indexedDb.databases();
    return databases.some((database) => database.name?.startsWith(databasePrefix))
      ? "present"
      : "missing";
  } catch {
    return "unavailable";
  }
}

export async function requireExistingScopedCryptoStore(
  databasePrefix: string,
  factory?: Pick<IDBFactory, "databases">,
): Promise<void> {
  const presence = await inspectScopedCryptoStore(databasePrefix, factory);
  if (presence === "missing") {
    throw new Error("This device's crypto store is missing. COVE will not recreate it under the existing device ID.");
  }
  if (presence === "unavailable") {
    throw new Error("COVE cannot verify this device's crypto store in this browser.");
  }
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

function isScopedCryptoStateRecord(value: unknown): value is ScopedCryptoStateRecord {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const record = value as Record<string, unknown>;
  const keys = Object.keys(record).sort();
  return (
    keys.length === 5 &&
    keys[0] === "deviceId" &&
    keys[1] === "matrixUserId" &&
    keys[2] === "schemaVersion" &&
    keys[3] === "state" &&
    keys[4] === "version" &&
    record.version === SCOPED_BINDING_VERSION &&
    record.schemaVersion === CRYPTO_STORE_SCHEMA_VERSION &&
    typeof record.matrixUserId === "string" &&
    MATRIX_USER_ID_PATTERN.test(record.matrixUserId) &&
    typeof record.deviceId === "string" &&
    DEVICE_ID_PATTERN.test(record.deviceId) &&
    (record.state === "initializing" || record.state === "ready")
  );
}

function serializeScopedCryptoState(
  canonicalMatrixUserId: string,
  deviceId: string,
  state: ScopedCryptoState,
): string {
  if (!MATRIX_USER_ID_PATTERN.test(canonicalMatrixUserId)) {
    throw new Error("Invalid canonical Matrix user ID.");
  }
  if (!DEVICE_ID_PATTERN.test(deviceId)) throw new Error("Invalid Matrix device ID.");
  return JSON.stringify({
    version: SCOPED_BINDING_VERSION,
    schemaVersion: CRYPTO_STORE_SCHEMA_VERSION,
    matrixUserId: canonicalMatrixUserId,
    deviceId,
    state,
  });
}

function parseScopedBinding(value: string): ScopedDeviceBinding | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(value);
  } catch {
    return null;
  }
  return isScopedDeviceBinding(parsed) ? parsed : null;
}
