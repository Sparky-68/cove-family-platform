# COVE crypto persistence and browser test report

**Branch:** `cove-crypto-persistence-recovery-2026-12-20`  
**Assessment date:** 2026-12-20  
**Status:** **NOT CLEARED — identity parameter implemented; recovery and runtime verification incomplete**

## Executive result

The code initializes Rust crypto with the browser SDK default (IndexedDB), acquires an account-scoped Web Lock before login, and now persists a non-secret COVE device ID in localStorage. The session route forwards that ID to Synapse's supported `device_id` login parameter and checks that Synapse returns the same ID. A Chromium Web Locks regression test has been added.

No repository command or browser test was executed in this environment. The GitHub connector can inspect and commit source, but it does not provide a shell/runtime for npm, Playwright, Synapse or browser execution. Therefore every build, lint, typecheck, audit and integration result below is explicitly **NOT RUN**, not passed.

The original missing `device_id` defect is corrected in source. This is not yet proof of end-to-end continuity: IndexedDB availability, stored device-key continuity, message decryption and revocation recovery remain untested. Matrix specifies that a supplied unknown device ID creates a new device; therefore a previously deleted/revoked ID could be recreated by login unless COVE adds an independent server-side tombstone/authorization check. That protection is not implemented.

## Changes on this branch

- `src/app/messenger.ts`: removed `useIndexedDB: false`; uses `initRustCrypto()`.
- `src/app/messenger.ts`: acquires an exclusive Web Lock scoped to origin and Matrix username before login; holds it for the Matrix client lifetime; releases on logout or failed login/client initialization. Generates and reuses a per-account `COVE_<32 hex>` device ID in localStorage. This value is an identifier only, not a credential or encryption secret.
- `src/app/api/session/route.ts`: validates the COVE device-ID format, forwards it as Matrix `device_id`, and rejects a response with a different ID. Matrix's documented behaviour is to reuse a known device ID and invalidate the previous access token assigned to it; an unknown ID creates a device.
- `src/app/inbox.tsx`: warns users to preserve browser storage and not self-register a replacement after storage loss/revocation.
- `src/app/inbox.tsx`: releases the lock during explicit logout and updates the browser storage warning.
- `src/app/messenger.ts`: sets the SDK `globalBlacklistUnverifiedDevices` policy to true for the client.
- `src/app/devices.tsx`: UI wording distinguishes local fingerprint trust from interactive SAS/cross-signing.
- `tests/browser-locks.mjs`: added Chromium Web Locks exclusivity/tab-close test.
- `package.json`: added `test:browser-locks` script.
- `SECURITY.md` and `README.md`: updated security and operational notes.

## Code quality checks

| Check | Exact command | Result |
|---|---|---|
| TypeScript | `npx next typegen && npm exec tsc -- --noEmit` | NOT RUN — no shell/runtime |
| ESLint | `npm run lint` | NOT RUN — no shell/runtime |
| Production build | `npm run build` | NOT RUN — no shell/runtime |
| Existing browser smoke test | `node tests/browser.mjs` | NOT RUN — no shell/runtime |
| Existing Matrix delivery integration | `bash tests/delivery.sh` | NOT RUN — requires isolated Synapse/PostgreSQL/OpenSSL/nginx/age environment |
| New browser lock test | `npm run test:browser-locks` | NOT RUN — Chromium not launched |
| Dependency audit | `npm audit --omit=dev` and `npm audit` | NOT RUN — no package install/audit network/runtime |

No pass/fail claim is made for these commands. The prior SECURITY.md dependency note (13 moderate and one critical advisory) remains historical evidence only; it is not a current audit result. There is no lockfile in the inspected branch root, so a reproducible dependency audit/install is also not yet established. Do not run `npm audit fix` automatically; review the report and lock dependency versions deliberately.

## IndexedDB and device identity

### Confirmed from source and upstream SDK documentation

- The installed dependency declaration is `matrix-js-sdk: ^45.4.0`.
- The SDK documentation states that browser `initRustCrypto()` uses IndexedDB by default.
- The SDK explicitly warns that multiple MatrixClient instances connected to the same IndexedDB can corrupt data and cause decryption failures; application-level coordination is required.
- The previous `useIndexedDB: false` setting selected an ephemeral store and was incorrect for browser persistence.

### Not verified

No real Matrix login, Rust crypto initialization, encrypted send/receive, browser restart, device-key continuity, historical decryption or storage-clear test ran.

### Blocking defect

The COVE route now sends a stable, validated device ID. Matrix Client-Server API documentation confirms that a supplied known ID reuses that device, while an unknown ID creates a device; supplying the ID also invalidates any previous access token assigned to it. This gives the browser a stable server-side device name, but does not itself prove that the IndexedDB store is present or belongs to that identity.

**Still blocking:** no preflight check currently proves that the Rust crypto IndexedDB store exists and contains this device's keys before `initRustCrypto()` runs. A first-time store and a cleared store therefore are not yet distinguished safely. Also, Matrix login's documented unknown-ID behaviour can recreate a deleted device ID; COVE needs a server-side revocation tombstone or an equivalent authenticated device lifecycle check before it can guarantee that revoked IDs are not silently recreated. Do not clear local storage or IndexedDB as a recovery step. A disposable Synapse test must prove identity continuity and storage-loss handling before release.

## Multiple tabs

The Web Locks API implementation uses an exclusive lock scoped to the origin and Matrix username, acquired before login. This is important because the current login route can create a new Matrix device for each login; locking only by returned device ID would not coordinate concurrent logins.

The lock is held until explicit logout/client initialization failure. Browsers release Web Locks when a tab or its execution context terminates, which supports crashed-tab recovery. The test added in `tests/browser-locks.mjs` exercises exclusivity and lock availability after tab closure in Chromium.

**Not tested:** simultaneous real COVE logins, a hard browser/process crash, reload, network loss, multiple browser profiles, or Safari/iOS. Web Locks availability must be checked in supported browser versions; COVE fails closed when the API is unavailable.

## Device trust

The client sets `globalBlacklistUnverifiedDevices = true`. The SDK documents this as the default for rooms which do not specify a room-level policy. It is not sufficient evidence that every room's effective key-sharing policy blocks every unverified device, because room-level settings and existing room state must also be checked.

The device UI still uses a manually compared fingerprint followed by the SDK's local `setDeviceVerified` state. This is **local trust**, not interactive Matrix SAS verification and not cross-signing. The code does not yet provide:
- a proper interactive SAS/QR verification flow;
- a persistent cross-signing trust chain;
- automatic device-list change alerts;
- an administrator/device revocation workflow;
- proof that a revoked device is excluded from future key sharing.

Matrix SDK exposes `OnlySignedDevicesIsolationMode` for sharing room keys only with owner-cross-signed devices. This requires a deliberate cross-signing/bootstrap UX and should not be switched on blindly before that work exists; otherwise family users may be unable to share room keys.

## Browser compatibility

| Browser | Evidence |
|---|---|
| Desktop Chromium | New Web Locks test source added; NOT RUN. No crypto integration test run. |
| Safari macOS | NOT TESTED. |
| Safari iOS | NOT TESTED on physical hardware. |
| Other iOS browsers | NOT TESTED; iOS browser engines and storage lifecycle are platform constrained. |

Safari/iOS may suspend or terminate background tabs and may evict website storage under OS/storage pressure. IndexedDB durability is not equivalent to a backup. Physical-device testing is mandatory.

## Security risks still open

1. Stable Matrix device ID is now passed through login, but IndexedDB ownership/key continuity is unverified; missing/corrupt store detection is not implemented.
2. A deleted/revoked Matrix device ID can be recreated by Matrix login if supplied as an unknown ID; COVE has no server-side tombstone yet.
3. No recovery flow for cleared/evicted IndexedDB or a second device.
4. Web Locks test is unexecuted; no real multi-tab Matrix integration evidence.
5. Global unverified-device blacklist policy has not been tested against room-level overrides and actual outbound room-key events.
6. Manual fingerprint trust is not SAS/cross-signing.
7. No automated device-change notification or safe lost-device revocation workflow.
8. No current dependency audit or reproducible lockfile evidence.
9. No runtime typecheck, lint, production build, browser test or Synapse integration result.
10. No physical Safari/iOS storage tests.

## Recommended next milestone

**Do not proceed to native iOS.** Next implement fail-closed IndexedDB identity checks and a server-side revocation tombstone, then run a disposable Synapse-backed Playwright test that uses the real installed matrix-js-sdk Rust crypto implementation (no crypto mocks). Prove first registration, encrypted send/receive, close/reopen, same device ID and keys, historical decryption, storage-loss handling, and concurrent-tab exclusion. Separately test the effective unverified-device key-sharing policy and revocation behaviour using actual Matrix devices.

Only after those tests pass should the team review this report and decide whether to begin cross-signing, Secure Secret Storage and encrypted key backup.
