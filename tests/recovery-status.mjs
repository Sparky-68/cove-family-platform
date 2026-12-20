import assert from "node:assert/strict";
import fs from "node:fs";
import ts from "typescript";
import vm from "node:vm";

const source = fs.readFileSync("src/app/recovery-status.ts", "utf8");
const inboxSource = fs.readFileSync("src/app/inbox.tsx", "utf8");
assert.match(
  inboxSource,
  /async function check\(\) \{\s*setResult\(undefined\);\s*setFailed\(false\);/,
  "starting a new status check clears the previous result",
);
assert.match(inboxSource, /Room-key backup: Not safely inspectable/);
assert.match(inboxSource, /Matrix SDK initialisation performs\s+automatic backup reconciliation during login/);
const js = ts.transpile(
  source + "\nthis.inspectEncryptionRecoveryStatus = inspectEncryptionRecoveryStatus;",
  { module: ts.ModuleKind.CommonJS },
);
const sandbox = { exports: {} };
vm.runInNewContext(js, sandbox);
const inspect = sandbox.inspectEncryptionRecoveryStatus;
const calls = [];
const crypto = {
  async getDeviceVerificationStatus(userId, deviceId) {
    calls.push(["device", userId, deviceId]);
    return { isVerified: () => true };
  },
  async getCrossSigningStatus() {
    calls.push(["cross-signing"]);
    return {
      publicKeysOnDevice: true,
      privateKeysInSecretStorage: true,
      privateKeysCachedLocally: { masterKey: true, selfSigningKey: true, userSigningKey: true },
    };
  },
  async getSecretStorageStatus() {
    calls.push(["secret-storage"]);
    return { ready: true, defaultKeyId: "never-returned", secretStorageKeyValidityMap: {} };
  },
  async getKeyBackupInfo() {
    calls.push(["backup-info"]);
    throw new Error("getKeyBackupInfo must not be called");
  },
  async isKeyBackupTrusted(info) {
    calls.push(["backup-trust", info]);
    throw new Error("isKeyBackupTrusted must not be called");
  },
};
const result = await inspect(crypto, "@test:example.org", "COVE_TEST");
assert.equal(result.deviceVerified, true);
assert.equal(result.crossSigning.publicKeysAvailable, true);
assert.equal(result.secretStorageReady, true);
assert.deepEqual(JSON.parse(JSON.stringify(result.backup)), { kind: "not-safely-inspectable" });
assert.equal(calls.some(([name]) => name === "backup-info"), false, "backup metadata API is never called");
assert.equal(calls.some(([name]) => name === "backup-trust"), false, "backup trust API is never called");
assert.equal(calls.some(([name]) => ["bootstrap", "reset", "restore", "delete"].includes(name)), false);

for (const privateKeysCachedLocally of [
  {},
  { masterKey: true, selfSigningKey: true },
  { masterKey: true, selfSigningKey: true, userSigningKey: false },
]) {
  const incomplete = await inspect({
    ...crypto,
    async getCrossSigningStatus() {
      return {
        publicKeysOnDevice: true,
        privateKeysInSecretStorage: true,
        privateKeysCachedLocally,
      };
    },
  }, "@test:example.org", "COVE_TEST");
  assert.equal(incomplete.crossSigning.privateKeysCachedLocally, false);
}

const completeCache = await inspect({
  ...crypto,
  async getCrossSigningStatus() {
    return {
      publicKeysOnDevice: true,
      privateKeysInSecretStorage: true,
      privateKeysCachedLocally: { masterKey: true, selfSigningKey: true, userSigningKey: true },
    };
  },
}, "@test:example.org", "COVE_TEST");
assert.equal(completeCache.crossSigning.privateKeysCachedLocally, true);

await assert.rejects(
  inspect({ ...crypto, async getSecretStorageStatus() { throw new Error("private failure"); } }, "@test:example.org", "COVE_TEST"),
  /private failure/,
);
console.log("read-only encryption recovery status checks passed");
