import assert from "node:assert/strict";
import fs from "node:fs";
import {
  canVerifyOwnDevice,
  DeviceListRequestGate,
  getOwnDeviceIdentities,
  includesOwnDeviceListUpdate,
  isOwnAccountVerificationRequest,
} from "../src/app/device-list-scope.ts";

const test1 = "@cove-test1:matrix.familychat.uk";
const test2 = "@cove-test2:matrix.familychat.uk";
const test1Device = "COVE_11111111111111111111111111111111";
const test1Current = "COVE_22222222222222222222222222222222";
const test2Device = "COVE_33333333333333333333333333333333";
const test2Current = "COVE_44444444444444444444444444444444";

const device = (fingerprint) => ({ getFingerprint: () => fingerprint });
const fixture = new Map([
  [test1, new Map([[test1Device, device("key-1")], [test1Current, device("key-1-current")]])],
  [test2, new Map([[test2Device, device("key-2")], [test2Current, device("key-2-current")]])],
]);

assert.deepEqual(
  getOwnDeviceIdentities(fixture, test1, test1Current),
  [{ user: test1, id: test1Device, key: "key-1" }],
  "test1 receives only test1 devices and not its current device",
);
assert.deepEqual(
  getOwnDeviceIdentities(fixture, test2, test2Current),
  [{ user: test2, id: test2Device, key: "key-2" }],
  "test2 receives only test2 devices and not its current device",
);
assert.deepEqual(
  getOwnDeviceIdentities(new Map([[test2, fixture.get(test2)], [test1, fixture.get(test1)]]), test2, test2Current)
    .map(({ user }) => user),
  [test2],
  "unexpected extra server response users cannot cross the account boundary on refresh",
);

const test2Devices = getOwnDeviceIdentities(fixture, test2, test2Current);
assert.equal(canVerifyOwnDevice(test2, test2, test2Device, test2Devices), true);
assert.equal(canVerifyOwnDevice(test2, test1, test1Device, test2Devices), false);
assert.equal(canVerifyOwnDevice(test2, test2, test1Device, test2Devices), false);
assert.equal(isOwnAccountVerificationRequest(test2, test2), true);
assert.equal(isOwnAccountVerificationRequest(test2, test1), false);
assert.equal(includesOwnDeviceListUpdate([test2], test2), true);
assert.equal(includesOwnDeviceListUpdate([test1], test2), false);

const profileADevice = "COVE_AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";
const profileBDevice = "COVE_BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB";
const olderDevice = "COVE_CCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCC";
const profileAView = new Map([[test1, new Map([[olderDevice, device("old")]])]]);
const profileBView = new Map([[test1, new Map([
  [profileADevice, device("profile-a")],
  [olderDevice, device("old")],
])]]);
assert.deepEqual(
  getOwnDeviceIdentities(profileAView, test1, profileADevice).map(({ id }) => id),
  [olderDevice],
  "an asymmetric tracked snapshot remains account-scoped and does not invent the missing device",
);
assert.deepEqual(
  getOwnDeviceIdentities(profileBView, test1, profileBDevice).map(({ id }) => id),
  [profileADevice, olderDevice],
  "a fresh snapshot can discover the other same-account device",
);

let visible = [];
const gate = new DeviceListRequestGate();
let resolvePrevious;
let resolveCurrent;
const previous = new Promise((resolve) => { resolvePrevious = resolve; });
const current = new Promise((resolve) => { resolveCurrent = resolve; });
async function applyLatest(userId, currentDeviceId, response) {
  const token = gate.begin();
  const result = await response;
  if (gate.isCurrent(token)) visible = getOwnDeviceIdentities(result, userId, currentDeviceId);
}
const previousLoad = applyLatest(test1, test1Current, previous);
const currentLoad = applyLatest(test2, test2Current, current);
resolveCurrent(fixture);
await currentLoad;
assert.deepEqual(visible.map(({ user }) => user), [test2], "switching accounts clears and replaces prior list state");
resolvePrevious(fixture);
await previousLoad;
assert.deepEqual(visible.map(({ user }) => user), [test2], "delayed previous-session responses cannot overwrite the current account list");

const devicesSource = fs.readFileSync("src/app/devices.tsx", "utf8");
const inboxSource = fs.readFileSync("src/app/inbox.tsx", "utf8");
const shieldSource = fs.readFileSync("src/app/device-trust-shield.tsx", "utf8");
const sdkCryptoSource = fs.readFileSync("node_modules/matrix-js-sdk/src/rust-crypto/rust-crypto.ts", "utf8");
const sdkClientSource = fs.readFileSync("node_modules/matrix-js-sdk/src/client.ts", "utf8");
const sdkCryptoApiSource = fs.readFileSync("node_modules/matrix-js-sdk/src/crypto-api/index.ts", "utf8");
assert.match(devicesSource, /getUserDeviceInfo\(\[currentUserId\], true\)/);
assert.match(devicesSource, /getOwnDeviceIdentities\(users, currentUserId, client\.getDeviceId\(\)\)/);
assert.match(devicesSource, /canVerifyOwnDevice\(currentUserId, userId, deviceId, devices\)/);
assert.match(devicesSource, /isOwnAccountVerificationRequest\(currentUserId, incoming\.otherUserId\)/);
assert.match(devicesSource, /loadGeneration\.current\.isCurrent\(generation\)/);
assert.match(devicesSource, /watchCrossAccountRequest\(incoming\)/, "cross-account incoming requests are surfaced");
assert.match(devicesSource, /Incoming cross-account verification request from \$\{crossRequest\.otherUserId\}/);
assert.match(devicesSource, /Cross-account verification is not currently supported through this panel/);
assert.match(devicesSource, /The notice is dismissed; the request remains pending/);
assert.match(devicesSource, /if \(!request \|\| !currentUserId \|\| !isOwnAccountVerificationRequest\(currentUserId, request\.otherUserId\)\) return;/);
assert.match(devicesSource, /request\.phase !== VerificationPhase\.Ready/);
assert.match(devicesSource, /await request\.accept\(\)/, "same-account requests remain actionable");
const crossNoticeRender = devicesSource.slice(
  devicesSource.indexOf("{crossAccountRequests.map"),
  devicesSource.indexOf("{request && !request.initiatedByMe", devicesSource.indexOf("{crossAccountRequests.map")),
);
assert.doesNotMatch(crossNoticeRender, /\.accept\(|\.confirm\(|startVerification\(/);
const dismissFunction = devicesSource.slice(
  devicesSource.indexOf("function dismissCrossAccountNotice"),
  devicesSource.indexOf("async function begin", devicesSource.indexOf("function dismissCrossAccountNotice")),
);
assert.match(dismissFunction, /setCrossAccountRequests/);
assert.doesNotMatch(dismissFunction, /\.accept\(|\.confirm\(|startVerification\(|requestDeviceVerification\(/);
assert.match(shieldSource, /getVerificationRequestsToDeviceInProgress\(currentUserId\)/);
assert.doesNotMatch(shieldSource, /people\.flatMap\(\(userId\) => crypto\.getVerificationRequestsToDeviceInProgress/);
assert.match(devicesSource, /getVerificationRequestsToDeviceInProgress\(currentUserId\)/);
assert.match(devicesSource, /client\.on\(CryptoEvent\.DevicesUpdated, onDevicesUpdated\)/);
assert.match(devicesSource, /client\.off\(CryptoEvent\.DevicesUpdated, onDevicesUpdated\)/);
assert.match(devicesSource, /includesOwnDeviceListUpdate\(userIds, currentUserId\)/);
assert.match(inboxSource, /<Devices key=\{`\$\{session\.user\}:\$\{session\.device\}`\} client=\{session\.client\} \/>/);

const getUserDeviceInfoSource = sdkCryptoSource.slice(
  sdkCryptoSource.indexOf("public async getUserDeviceInfo("),
  sdkCryptoSource.indexOf("private async getUserDevices(", sdkCryptoSource.indexOf("public async getUserDeviceInfo(")),
);
assert.match(getUserDeviceInfoSource, /if \(trackedUsers\.has\(userId\)\)[\s\S]*?this\.getUserDevices\(userId\)/,
  "tracked users use the Rust SDK's synchronized device list");
assert.match(getUserDeviceInfoSource, /if \(downloadUncached && untrackedUsers\.size >= 1\)[\s\S]*?this\.downloadDeviceList\(untrackedUsers\)/,
  "downloadUncached fetches only users that are not tracked");
assert.doesNotMatch(getUserDeviceInfoSource, /downloadDeviceList\(new Set\(userIds\)\)/,
  "getUserDeviceInfo does not force a server query for tracked users");
assert.match(sdkCryptoApiSource, /getUserDeviceInfo\(userIds: string\[\], downloadUncached\?: boolean\)/,
  "the public crypto API exposes no force-refresh option");
assert.match(sdkClientSource, /public downloadKeysForUsers\([\s\S]*?return this\.http\.authedRequest\(Method\.Post, "\/keys\/query"/,
  "the separate public key-query API returns a server query rather than updating Rust device state");

console.log("account-scoped device-list and verification isolation checks passed");
