import assert from "node:assert/strict";
import { resolveCryptoStoreBinding } from "../src/app/crypto-store-binding.ts";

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

console.log("Crypto store binding resolver checks passed.");
