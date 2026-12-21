import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const messenger = await readFile(new URL("../src/app/messenger.ts", import.meta.url), "utf8");
const sessionRoute = await readFile(new URL("../src/app/api/session/route.ts", import.meta.url), "utf8");
const inbox = await readFile(new URL("../src/app/inbox.tsx", import.meta.url), "utf8");
const page = await readFile(new URL("../src/app/page.tsx", import.meta.url), "utf8");

const canonicalLookup = messenger.indexOf("buildCanonicalMatrixUserId(user, matrixServerName)");
const bindingLock = messenger.indexOf("acquireDeviceBindingLock(canonicalMatrixUserId");
const legacyLookup = messenger.indexOf("legacyDeviceBindingKey(account)");
const pendingWrite = messenger.indexOf("writePendingScopedDeviceBinding(");
const explicitEnrollmentCheck = messenger.indexOf("if (!registerNewDevice)");
const deviceIdGeneration = messenger.indexOf("createNewMatrixDeviceId()");
const sessionLogin = messenger.indexOf('fetch("/api/session", {');
const sessionIdentityCheck = messenger.indexOf(
  "response.user_id !== canonicalMatrixUserId || response.device_id !== deviceId",
);
const establishBinding = messenger.indexOf("establishScopedDeviceBinding(");
const initializingMarker = messenger.indexOf("markScopedCryptoStoreInitializing(");
const readyMarker = messenger.indexOf("markScopedCryptoStoreReady(");
const scopedStoreCheck = messenger.indexOf("requireExistingScopedCryptoStore(databasePrefix)");
const cryptoInit = messenger.indexOf("await c.initRustCrypto");
const initializationReady = messenger.indexOf("markScopedCryptoStoreReady(localStorage, canonicalMatrixUserId, deviceId)");

assert.ok(canonicalLookup >= 0 && canonicalLookup < bindingLock);
assert.ok(bindingLock < legacyLookup && legacyLookup < sessionLogin);
assert.ok(pendingWrite < sessionLogin);
assert.ok(explicitEnrollmentCheck >= 0 && explicitEnrollmentCheck < deviceIdGeneration);
assert.ok(sessionLogin < sessionIdentityCheck && sessionIdentityCheck < establishBinding);
assert.ok(establishBinding < initializingMarker && initializingMarker < cryptoInit);
assert.ok(cryptoInit < readyMarker, "a new store is ready only after SDK init and own-device key read");
assert.ok(initializationReady > cryptoInit);
const postInitScopedValidation = messenger.slice(cryptoInit, messenger.indexOf("function refresh()", cryptoInit));
assert.ok(
  postInitScopedValidation.indexOf("getOwnDeviceKeys()") < postInitScopedValidation.indexOf("if (!legacyStore)"),
  "the SDK public device key is still retrieved before scoped post-initialization checks",
);
assert.match(
  postInitScopedValidation,
  /if \(!legacyStore\) \{[\s\S]*?typeof keys\.ed25519[\s\S]*?if \(newRegistration\) \{[\s\S]*?markScopedCryptoStoreReady/,
  "established scoped devices still validate their public key but do not repeat the enrollment-only ready transition",
);
assert.ok(scopedStoreCheck >= 0 && scopedStoreCheck < sessionLogin && scopedStoreCheck < cryptoInit);
assert.match(messenger, /if \(cryptoState !== "ready"\)/);
assert.match(messenger, /if \(!registerNewDevice\)[\s\S]*?Confirm new-device setup first/);
assert.match(messenger, /if \(legacyStore\) await c\.initRustCrypto\(\);/);
assert.match(messenger, /else await c\.initRustCrypto\(\{ cryptoDatabasePrefix: databasePrefix \}\);/);
assert.match(messenger, /response\.user_id !== canonicalMatrixUserId \|\| response\.device_id !== deviceId/);

assert.match(sessionRoute, /enforcementEnabled: false/);

assert.match(inbox, /name="registerNewDevice"/);
assert.match(inbox, /String\(data\.get\("registerNewDevice"\)\) === "on"/);
assert.match(inbox, /If prior\s+browser storage was cleared, stop instead of registering a replacement\./);
assert.match(page, /matrixServerName=\{process\.env\.SYNAPSE_SERVER_NAME/);

console.log("Scoped device registration and storage routing checks passed.");
