import assert from "node:assert/strict";
import fs from "node:fs";

const devices = fs.readFileSync("src/app/devices.tsx", "utf8");
const messenger = fs.readFileSync("src/app/messenger.ts", "utf8");

assert.match(messenger, /globalBlacklistUnverifiedDevices\s*=\s*true/);
assert.match(devices, /requestDeviceVerification\(userId, deviceId\)/);
assert.match(devices, /VerificationRequestReceived/);
assert.match(devices, /request\.accept\(\)/);
assert.match(devices, /Start verification/);
assert.match(devices, /Reject verification request/);
assert.match(devices, /Verification timed out/);
assert.match(devices, /startVerification\("m\.sas\.v1"\)/);
assert.match(devices, /sas\.confirm\(\)/);
assert.match(devices, /sas\.mismatch\(\)/);
assert.match(devices, /request\?\.cancel\(/);
assert.match(devices, /getDeviceVerificationStatus\(verificationRequest\.otherUserId, otherDeviceId\)/);
assert.doesNotMatch(devices, /setDeviceVerified\(/, "verification must use an interactive Matrix flow");
assert.doesNotMatch(devices, /bootstrapCrossSigning|bootstrapSecretStorage|resetKeyBackup|restoreKeyBackup/);
assert.match(devices, /Verification failed or was cancelled\. Device trust was not granted\./);
assert.match(devices, /QR display and scanning are not available in this COVE UI/);

console.log("interactive device verification safety checks passed");
