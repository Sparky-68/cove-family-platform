import assert from "node:assert/strict";
import fs from "node:fs";
import ts from "typescript";
import vm from "node:vm";

const source = fs.readFileSync("src/app/recovery-status.ts", "utf8");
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
    return { version: "hidden", algorithm: "hidden" };
  },
  async isKeyBackupTrusted(info) {
    calls.push(["backup-trust", info]);
    return { trusted: true, matchesDecryptionKey: false };
  },
};
const result = await inspect(crypto, "@test:example.org", "COVE_TEST");
assert.equal(result.deviceVerified, true);
assert.equal(result.crossSigning.publicKeysAvailable, true);
assert.equal(result.secretStorageReady, true);
assert.deepEqual(JSON.parse(JSON.stringify(result.backup)), {
  kind: "present",
  trusted: true,
  matchesLocalKey: false,
});
assert.equal(JSON.stringify(result).includes("hidden"), false, "raw backup metadata is omitted");
assert.equal(calls.filter(([name]) => name === "backup-trust").length, 1);
assert.equal(calls.some(([name]) => ["bootstrap", "reset", "restore", "delete"].includes(name)), false);

const noBackup = await inspect({
  ...crypto,
  async getKeyBackupInfo() { return null; },
}, "@test:example.org", "COVE_TEST");
assert.deepEqual(JSON.parse(JSON.stringify(noBackup.backup)), { kind: "missing" });

await assert.rejects(
  inspect({ ...crypto, async getSecretStorageStatus() { throw new Error("private failure"); } }, "@test:example.org", "COVE_TEST"),
  /private failure/,
);
console.log("read-only encryption recovery status checks passed");
