import assert from "node:assert/strict";
import {
  establishScopedDeviceBinding,
  inspectScopedCryptoStore,
  legacyDeviceBindingKey,
  markScopedCryptoStoreInitializing,
  markScopedCryptoStoreReady,
  pendingScopedDeviceBindingKey,
  requireExistingScopedCryptoStore,
  resolveCryptoStoreBinding,
  resolveScopedCryptoState,
  scopedDeviceBindingKey,
  scopedCryptoStateKey,
  writePendingScopedDeviceBinding,
} from "../src/app/crypto-store-binding.ts";
import { canonicalMatrixUserId } from "../src/app/matrix-user-id.ts";

const user1 = "@cove-test1:matrix.familychat.uk";
const user2 = "@cove-test2:matrix.familychat.uk";
const device1 = `COVE_${"A".repeat(32)}`;
const device2 = `COVE_${"B".repeat(32)}`;

const legacy = resolveCryptoStoreBinding({
  canonicalMatrixUserId: user1,
  legacyDeviceId: device1,
  scopedBindingJson: null,
});
assert.deepEqual(legacy, {
  kind: "legacy",
  deviceId: device1,
  databasePrefix: "matrix-js-sdk",
});

const scopedRecord = JSON.stringify({
  version: 1,
  schemaVersion: 1,
  matrixUserId: user1,
  deviceId: device1,
});
const scoped = resolveCryptoStoreBinding({
  canonicalMatrixUserId: user1,
  legacyDeviceId: null,
  scopedBindingJson: scopedRecord,
});
const scopedAgain = resolveCryptoStoreBinding({
  canonicalMatrixUserId: user1,
  legacyDeviceId: null,
  scopedBindingJson: scopedRecord,
});
assert.equal(scoped.kind, "scoped");
assert.equal(scopedAgain.kind, "scoped");
assert.equal(scoped.databasePrefix, scopedAgain.databasePrefix);
assert.match(scoped.databasePrefix, /@cove-test1:matrix\.familychat\.uk/);
assert.match(scoped.databasePrefix, /COVE_A{32}/);
assert.match(scoped.databasePrefix, /:s1$/);

const scopedForOtherAccount = resolveCryptoStoreBinding({
  canonicalMatrixUserId: user2,
  legacyDeviceId: null,
  scopedBindingJson: JSON.stringify({
    version: 1,
    schemaVersion: 1,
    matrixUserId: user2,
    deviceId: device1,
  }),
});
const scopedForOtherDevice = resolveCryptoStoreBinding({
  canonicalMatrixUserId: user1,
  legacyDeviceId: null,
  scopedBindingJson: JSON.stringify({
    version: 1,
    schemaVersion: 1,
    matrixUserId: user1,
    deviceId: device2,
  }),
});
assert.equal(scopedForOtherAccount.kind, "scoped");
assert.equal(scopedForOtherDevice.kind, "scoped");
assert.notEqual(scoped.databasePrefix, scopedForOtherAccount.databasePrefix);
assert.notEqual(scoped.databasePrefix, scopedForOtherDevice.databasePrefix);

assert.deepEqual(
  resolveCryptoStoreBinding({
    canonicalMatrixUserId: user1,
    legacyDeviceId: null,
    scopedBindingJson: null,
  }),
  { kind: "missing" },
);
assert.deepEqual(
  resolveCryptoStoreBinding({
    canonicalMatrixUserId: user1,
    legacyDeviceId: "not-a-device-id",
    scopedBindingJson: null,
  }),
  { kind: "malformed" },
);
assert.deepEqual(
  resolveCryptoStoreBinding({
    canonicalMatrixUserId: user1,
    legacyDeviceId: null,
    scopedBindingJson: "{invalid-json",
  }),
  { kind: "malformed" },
);
assert.deepEqual(
  resolveCryptoStoreBinding({
    canonicalMatrixUserId: user1,
    legacyDeviceId: null,
    scopedBindingJson: JSON.stringify({
      version: 1,
      schemaVersion: 1,
      matrixUserId: user1,
      deviceId: device1,
      password: "must-not-be-accepted",
    }),
  }),
  { kind: "malformed" },
);
assert.deepEqual(
  resolveCryptoStoreBinding({
    canonicalMatrixUserId: user1,
    legacyDeviceId: device1,
    scopedBindingJson: scopedRecord,
  }),
  { kind: "conflicting" },
);
assert.deepEqual(
  resolveCryptoStoreBinding({
    canonicalMatrixUserId: user2,
    legacyDeviceId: null,
    scopedBindingJson: scopedRecord,
  }),
  { kind: "conflicting" },
);

assert.equal(canonicalMatrixUserId("cove-test1", "matrix.familychat.uk"), user1);
assert.equal(canonicalMatrixUserId("COVE-test1", "matrix.familychat.uk"), null);
assert.equal(canonicalMatrixUserId("cove-test1", "matrix.familychat.uk:8448"), null);

const values = new Map();
const storage = {
  getItem: (key) => values.get(key) ?? null,
  setItem: (key, value) => values.set(key, String(value)),
  removeItem: (key) => values.delete(key),
};
const pending = writePendingScopedDeviceBinding(storage, user1, device2);
assert.equal(values.get(scopedDeviceBindingKey(user1)), undefined);
assert.equal(values.get(pendingScopedDeviceBindingKey(user1)), pending);
assert.deepEqual(
  resolveCryptoStoreBinding({
    canonicalMatrixUserId: user1,
    legacyDeviceId: null,
    scopedBindingJson: null,
    pendingBindingJson: pending,
  }),
  { kind: "pending", matrixUserId: user1, deviceId: device2 },
  "an interrupted registration remains pending and cannot resolve to a new ID",
);
assert.throws(() => writePendingScopedDeviceBinding(storage, user1, device1));
assert.throws(
  () => establishScopedDeviceBinding(storage, user1, device1, pending),
  /state changed/,
  "server-confirmed device ID must match the pending binding before establishment",
);
const legacyValues = new Map([[legacyDeviceBindingKey("cove-test2"), device1]]);
const legacyStorage = {
  getItem: (key) => legacyValues.get(key) ?? null,
  setItem: (key, value) => legacyValues.set(key, String(value)),
  removeItem: (key) => legacyValues.delete(key),
};
assert.throws(
  () => writePendingScopedDeviceBinding(legacyStorage, user2, device2),
  /binding already exists/,
  "an existing plain ID cannot be silently upgraded to scoped storage",
);

establishScopedDeviceBinding(storage, user1, device2, pending);
assert.equal(values.get(pendingScopedDeviceBindingKey(user1)), undefined);
assert.equal(values.get(scopedDeviceBindingKey(user1)), pending);
assert.equal(
  resolveCryptoStoreBinding({
    canonicalMatrixUserId: user1,
    legacyDeviceId: null,
    scopedBindingJson: values.get(scopedDeviceBindingKey(user1)),
  }).kind,
  "scoped",
);
assert.equal(values.get(scopedCryptoStateKey(user1)), undefined);
markScopedCryptoStoreInitializing(storage, user1, device2);
assert.equal(resolveScopedCryptoState(values.get(scopedCryptoStateKey(user1)), user1, device2), "initializing");
assert.equal(resolveScopedCryptoState(values.get(scopedCryptoStateKey(user1)), user2, device2), "conflicting");
assert.equal(resolveScopedCryptoState("{bad", user1, device2), "malformed");
assert.throws(() => markScopedCryptoStoreInitializing(storage, user1, device2));
markScopedCryptoStoreReady(storage, user1, device2);
assert.equal(resolveScopedCryptoState(values.get(scopedCryptoStateKey(user1)), user1, device2), "ready");
const establishedReadyState = values.get(scopedCryptoStateKey(user1));
assert.throws(
  () => markScopedCryptoStoreReady(storage, user1, device2),
  /interrupted or changed/,
  "the enrollment-only ready transition must not be repeated for an established scoped device",
);
assert.equal(
  values.get(scopedCryptoStateKey(user1)),
  establishedReadyState,
  "a rejected repeated transition must leave the established ready marker untouched",
);

const prefix = scoped.databasePrefix;
assert.equal(
  await inspectScopedCryptoStore(prefix, {
    databases: async () => [{ name: `${prefix}::matrix-sdk-crypto` }],
  }),
  "present",
);
assert.equal(await inspectScopedCryptoStore(prefix, { databases: async () => [] }), "missing");
assert.equal(await inspectScopedCryptoStore(prefix, {}), "unavailable");
assert.equal(
  await inspectScopedCryptoStore(prefix, { databases: async () => Promise.reject(new Error("blocked")) }),
  "unavailable",
);
let cryptoInitCalls = 0;
await assert.rejects(async () => {
  await requireExistingScopedCryptoStore(prefix, { databases: async () => [] });
  cryptoInitCalls += 1;
});
assert.equal(cryptoInitCalls, 0, "a missing scoped store stops before crypto initialisation");
await assert.rejects(
  () => requireExistingScopedCryptoStore(prefix, {}),
  /cannot verify/,
  "unsupported database enumeration fails closed",
);

console.log("Crypto store binding resolver checks passed.");
