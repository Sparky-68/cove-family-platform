import assert from "node:assert/strict";
import fs from "node:fs";

const devices = fs.readFileSync("src/app/devices.tsx", "utf8");
const messenger = fs.readFileSync("src/app/messenger.ts", "utf8");
const inbox = fs.readFileSync("src/app/inbox.tsx", "utf8");
const styles = fs.readFileSync("src/app/globals.css", "utf8");
const shield = fs.readFileSync("src/app/device-trust-shield.tsx", "utf8");
const trustState = fs.readFileSync("src/app/device-trust.ts", "utf8");

assert.match(messenger, /globalBlacklistUnverifiedDevices\s*=\s*true/);
assert.match(devices, /requestDeviceVerification\(userId, deviceId\)/);
assert.match(devices, /VerificationRequestReceived/);
assert.match(devices, /request\.accept\(\)/);
assert.match(devices, /Start verification/);
assert.match(devices, /Reject request/);
assert.match(devices, /Verification timed out/);
assert.match(devices, /startVerification\("m\.sas\.v1"\)/);
assert.match(devices, /sas\.confirm\(\)/);
assert.match(devices, /sas\.mismatch\(\)/);
assert.match(devices, /request\?\.cancel\(/);
assert.match(devices, /getDeviceVerificationStatus\(verificationRequest\.otherUserId, otherDeviceId\)/);
assert.doesNotMatch(devices, /setDeviceVerified\(/, "verification must use an interactive Matrix flow");
assert.doesNotMatch(devices, /bootstrapCrossSigning|bootstrapSecretStorage|resetKeyBackup|restoreKeyBackup/);
assert.match(devices, /Verification failed or was cancelled\. Device trust was not granted\./);
assert.match(devices, /QR verification is not available in this COVE interface/);
assert.match(devices, /Verified devices/);
assert.match(devices, /Unverified devices/);
assert.match(devices, /Incoming requests/);
assert.match(devices, /Active verification/);
assert.match(devices, /Compare the emojis shown on both devices\. They must match exactly and appear in the same order\./);
assert.match(shield, /className=\{`verify-devices-control trust-\$\{trustState\}`\}/);
assert.match(inbox, /panel === "Verify devices"/);
assert.match(styles, /@media \(max-width: 720px\)[\s\S]*?\.verify-devices-control/);
assert.match(styles, /\.overlay \.verify-dialog/);
assert.match(shield, /CryptoEvent\.DevicesUpdated/);
assert.match(shield, /CryptoEvent\.UserTrustStatusChanged/);
assert.match(shield, /CryptoEvent\.VerificationRequestReceived/);
assert.match(shield, /VerificationRequestEvent\.Change/);
assert.match(shield, /getDeviceVerificationStatus\(userId, deviceId\)/);
assert.match(shield, /aria-label=\{`Verify devices\./);
assert.match(shield, /title=\{copy\.tooltip\}/);
assert.match(trustState, /verified === false/);
assert.match(trustState, /verified === null/);
assert.match(shield, /active: request\.phase === VerificationPhase\.Ready \|\| request\.phase === VerificationPhase\.Started/);
assert.match(styles, /\.trust-red/);
assert.match(styles, /\.trust-amber/);
assert.match(styles, /\.trust-green/);
assert.match(styles, /\.trust-grey/);
for (const [state, color, background] of [
  ["red", "#a62235", "#fff0f2"],
  ["amber", "#865400", "#fff7df"],
  ["green", "#17683c", "#eaf7ef"],
  ["grey", "#505c68", "#f0f2f4"],
]) {
  const rule = styles.match(new RegExp(`\\.verify-devices-control\\.trust-${state} \\{([^}]+)\\}`))?.[1] ?? "";
  assert.match(rule, new RegExp(`--trust-color: ${color}`), `${state} state defines its shield color`);
  assert.match(rule, new RegExp(`background: ${background}`), `${state} state defines its button background`);
}
assert.match(styles, /\.verify-devices-control\.trust-green > svg/);
assert.match(styles, /\.verify-devices-control\.trust-red > svg/);
assert.match(styles, /\.verify-devices-control\.trust-amber > svg/);
assert.match(styles, /\.verify-devices-control\.trust-grey > svg/);
assert.match(styles, /stroke: var\(--trust-color\)/);
assert.match(shield, /label: "Verified"/);
assert.match(shield, /label: "Status unknown"/);

console.log("interactive device verification safety checks passed");
