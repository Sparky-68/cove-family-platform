// Recovery key-only — orchestration mock tests (no live homeserver).
// Honesty label: these tests verify the recovery orchestration (order, fail-safe
// behaviour, error mapping) against a mock CryptoApi. SSSS/cross-signing/key
// backup behaviour against a live Synapse remains a staging test.

import test from "node:test";
import assert from "node:assert/strict";
import { encodeRecoveryKey } from "matrix-js-sdk/lib/crypto-api/recovery-key.js";
import {
  RecoveryError,
  RecoveryKeySlot,
  makeSecretStorageCallbacks,
  recoveryKeyMatches,
  setupRecovery,
  restoreRecovery,
} from "../src/app/recovery.ts";

const VALID_KEY = encodeRecoveryKey(new Uint8Array(32).fill(7));
const OTHER_VALID_KEY = encodeRecoveryKey(new Uint8Array(32).fill(9));

function makeCrypto(overrides = {}) {
  const calls = [];
  const record = (name, ret) => async (...args) => {
    calls.push([name, ...args]);
    return typeof ret === "function" ? ret(...args) : ret;
  };
  const crypto = {
    calls,
    createRecoveryKeyFromPassphrase: record("createRecoveryKeyFromPassphrase", {
      encodedPrivateKey: VALID_KEY,
      privateKey: new Uint8Array(32).fill(7),
    }),
    bootstrapSecretStorage: record("bootstrapSecretStorage", undefined),
    bootstrapCrossSigning: record("bootstrapCrossSigning", undefined),
    isSecretStorageReady: record("isSecretStorageReady", false),
    isCrossSigningReady: record("isCrossSigningReady", true),
    getCrossSigningStatus: record("getCrossSigningStatus", {
      publicKeysOnDevice: false,
      privateKeysInSecretStorage: true,
      privateKeysCachedLocally: {
        masterKey: false,
        selfSigningKey: false,
        userSigningKey: false,
      },
    }),
    checkKeyBackupAndEnable: record("checkKeyBackupAndEnable", {
      backupInfo: { version: "1" },
      trustInfo: { trusted: true, matchesDecryptionKey: true },
    }),
    resetKeyBackup: record("resetKeyBackup", undefined),
    loadSessionBackupPrivateKeyFromSecretStorage: record(
      "loadSessionBackupPrivateKeyFromSecretStorage",
      undefined,
    ),
    restoreKeyBackup: record("restoreKeyBackup", { total: 10, imported: 10 }),
    ...overrides,
  };
  // Re-record any overrides so calls stay consistent.
  for (const key of Object.keys(overrides)) {
    const fn = overrides[key];
    crypto[key] = async (...args) => {
      calls.push([key, ...args]);
      return fn(...args);
    };
  }
  return crypto;
}

const names = (calls) => calls.map((c) => c[0]);

test("setup: happy path generates one key, confirms it, then bootstraps and creates first backup once", async () => {
  const seen = [];
  let backupEnabled = false;
  const crypto = makeCrypto({
    checkKeyBackupAndEnable: async () => {
      if (!backupEnabled) return { backupInfo: null, trustInfo: null };
      return {
        backupInfo: { version: "1" },
        trustInfo: { trusted: true, matchesDecryptionKey: true },
      };
    },
    resetKeyBackup: async () => {
      backupEnabled = true;
    },
  });
  await setupRecovery(crypto, {
    confirmKey: async (encoded) => {
      seen.push(encoded);
      return true;
    },
    authUploadDeviceSigningKeys: async (makeRequest) => makeRequest({}),
  });
  assert.equal(seen.length, 1);
  assert.equal(seen[0], VALID_KEY);
  const order = names(crypto.calls);
  const expected = [
    "isSecretStorageReady",
    "createRecoveryKeyFromPassphrase",
    "bootstrapSecretStorage",
    "bootstrapCrossSigning",
    "checkKeyBackupAndEnable",
    "resetKeyBackup",
    "checkKeyBackupAndEnable",
  ];
  assert.deepEqual(order, expected);
  // createSecretStorageKey returns the generated key, not a new one.
  const bs = crypto.calls.find((c) => c[0] === "bootstrapSecretStorage");
  const generated = await bs[1].createSecretStorageKey();
  assert.equal(generated.encodedPrivateKey, VALID_KEY);
});

test("setup: user cancels at confirmation — nothing is written to the account", async () => {
  const crypto = makeCrypto();
  await assert.rejects(
    setupRecovery(crypto, {
      confirmKey: async () => false,
      authUploadDeviceSigningKeys: async (makeRequest) => makeRequest({}),
    }),
    (err) => err instanceof RecoveryError && err.kind === "cancelled",
  );
  assert.ok(!names(crypto.calls).includes("bootstrapSecretStorage"));
  assert.ok(!names(crypto.calls).includes("resetKeyBackup"));
});

test("setup: refuses to run twice — no second default key is created", async () => {
  const crypto = makeCrypto({ isSecretStorageReady: async () => true });
  await assert.rejects(
    setupRecovery(crypto, {
      confirmKey: async () => true,
      authUploadDeviceSigningKeys: async (makeRequest) => makeRequest({}),
    }),
    (err) => err instanceof RecoveryError && err.kind === "already-setup",
  );
  assert.ok(!names(crypto.calls).includes("createRecoveryKeyFromPassphrase"));
  assert.ok(!names(crypto.calls).includes("bootstrapSecretStorage"));
});

test("setup: untrusted backup after enable is reported, not silently accepted", async () => {
  const crypto = makeCrypto({
    checkKeyBackupAndEnable: async () => ({
      backupInfo: { version: "1" },
      trustInfo: { trusted: false, matchesDecryptionKey: false },
    }),
  });
  await assert.rejects(
    setupRecovery(crypto, {
      confirmKey: async () => true,
      authUploadDeviceSigningKeys: async (makeRequest) => makeRequest({}),
    }),
    (err) => err instanceof RecoveryError && err.kind === "untrusted-backup",
  );
});

test("restore: happy path — recover cross-signing, load backup key, verify trust, restore", async () => {
  const crypto = makeCrypto({ isSecretStorageReady: async () => true });
  const slot = new RecoveryKeySlot();
  const result = await restoreRecovery(crypto, slot, `  ${VALID_KEY}  `);
  assert.deepEqual(result, { total: 10, imported: 10 });
  const order = names(crypto.calls);
  assert.deepEqual(order, [
    "isSecretStorageReady",
    "getCrossSigningStatus",
    "bootstrapCrossSigning",
    "isCrossSigningReady",
    "loadSessionBackupPrivateKeyFromSecretStorage",
    "checkKeyBackupAndEnable",
    "restoreKeyBackup",
  ]);
  // bootstrapCrossSigning is called WITHOUT any reset options.
  const bcs = crypto.calls.find((c) => c[0] === "bootstrapCrossSigning");
  assert.deepEqual(bcs[1], {});
  // The key is now servable to the SDK through the callback, in memory only.
  const served = slot.serve({ keys: { abc: {} } });
  assert.equal(served[0], "abc");
  assert.ok(served[1] instanceof Uint8Array);
  assert.equal(served[1].length, 32);
});

test("restore: wrong key (bad checksum) fails safe — zero SDK calls, clear message", async () => {
  const crypto = makeCrypto({ isSecretStorageReady: async () => true });
  const slot = new RecoveryKeySlot();
  await assert.rejects(
    restoreRecovery(crypto, slot, "this is not a recovery key"),
    (err) => err instanceof RecoveryError && err.kind === "wrong-key",
  );
  assert.equal(crypto.calls.length, 0);
  assert.equal(slot.loaded, false);
});

test("restore: SSSS mismatch mid-flow maps to wrong-key and never creates or resets anything", async () => {
  const crypto = makeCrypto({
    isSecretStorageReady: async () => true,
    bootstrapCrossSigning: async () => {
      throw new Error("Secret storage key does not match");
    },
  });
  const slot = new RecoveryKeySlot();
  await assert.rejects(
    restoreRecovery(crypto, slot, OTHER_VALID_KEY),
    (err) => err instanceof RecoveryError && err.kind === "wrong-key",
  );
  const order = names(crypto.calls);
  assert.ok(!order.includes("resetKeyBackup"));
  assert.ok(!order.includes("restoreKeyBackup"));
  assert.ok(!order.includes("deleteKeyBackupVersion"));
});

test("restore: no key backup on server — clear message, restore not attempted", async () => {
  const crypto = makeCrypto({
    isSecretStorageReady: async () => true,
    checkKeyBackupAndEnable: async () => null,
  });
  const slot = new RecoveryKeySlot();
  await assert.rejects(
    restoreRecovery(crypto, slot, VALID_KEY),
    (err) => err instanceof RecoveryError && err.kind === "not-ready",
  );
  assert.ok(!names(crypto.calls).includes("restoreKeyBackup"));
  assert.ok(!names(crypto.calls).includes("resetKeyBackup"));
});

test("restore: untrusted backup stops the restore and is never reset", async () => {
  const crypto = makeCrypto({
    isSecretStorageReady: async () => true,
    checkKeyBackupAndEnable: async () => ({
      backupInfo: { version: "1" },
      trustInfo: { trusted: false, matchesDecryptionKey: true },
    }),
  });
  const slot = new RecoveryKeySlot();
  await assert.rejects(
    restoreRecovery(crypto, slot, VALID_KEY),
    (err) => err instanceof RecoveryError && err.kind === "untrusted-backup",
  );
  assert.ok(!names(crypto.calls).includes("restoreKeyBackup"));
  assert.ok(!names(crypto.calls).includes("resetKeyBackup"));
});

test("restore: refused when the account has no secrets in secret storage", async () => {
  const crypto = makeCrypto({
    isSecretStorageReady: async () => true,
    getCrossSigningStatus: async () => ({
      publicKeysOnDevice: true,
      privateKeysInSecretStorage: false,
      privateKeysCachedLocally: {
        masterKey: true,
        selfSigningKey: true,
        userSigningKey: true,
      },
    }),
  });
  const slot = new RecoveryKeySlot();
  await assert.rejects(
    restoreRecovery(crypto, slot, VALID_KEY),
    (err) => err instanceof RecoveryError && err.kind === "not-ready",
  );
  assert.equal(crypto.calls.length, 2); // isSecretStorageReady + getCrossSigningStatus only
});

test("callbacks: serve fails closed and cache is in-memory only", async () => {
  const slot = new RecoveryKeySlot();
  const cb = makeSecretStorageCallbacks(slot);
  // No key loaded: no unlock.
  assert.equal(await cb.getSecretStorageKey({ keys: { a: {}, b: {} } }), null);
  // Load via cache callback, then ambiguous requests still fail closed.
  cb.cacheSecretStorageKey("kid", {}, new Uint8Array(32).fill(3));
  assert.equal(await cb.getSecretStorageKey({ keys: { a: {}, b: {} } }), null);
  // The known key id is served; a single unknown id is served too.
  const served = await cb.getSecretStorageKey({ keys: { kid: {} } });
  assert.equal(served[0], "kid");
  // clear() empties the slot (sign-out path).
  slot.clear();
  assert.equal(slot.loaded, false);
  assert.equal(await cb.getSecretStorageKey({ keys: { kid: {} } }), null);
});

test("key never appears in error messages", async () => {
  const crypto = makeCrypto({
    isSecretStorageReady: async () => true,
    bootstrapCrossSigning: async () => {
      throw new Error("secret does not match");
    },
  });
  const slot = new RecoveryKeySlot();
  try {
    await restoreRecovery(crypto, slot, VALID_KEY);
    assert.fail("should have thrown");
  } catch (err) {
    assert.ok(!err.message.includes(VALID_KEY));
  }
});

test("recoveryKeyMatches: checksum-aware confirmation comparison", async () => {
  assert.equal(recoveryKeyMatches(VALID_KEY, VALID_KEY), true);
  // Spacing variants of the same key still match; a different key or garbage does not.
  assert.equal(
    recoveryKeyMatches(VALID_KEY.replace(/ /g, ""), VALID_KEY),
    true,
  );
  assert.equal(recoveryKeyMatches(VALID_KEY, OTHER_VALID_KEY), false);
  assert.equal(recoveryKeyMatches("nonsense", VALID_KEY), false);
});
