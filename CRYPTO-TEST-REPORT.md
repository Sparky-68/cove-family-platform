# COVE crypto persistence and browser test report

**Branch:** `cove-crypto-persistence-recovery-2026-12-20`  
**Assessment date:** 2026-12-20  
**Status:** **NOT CLEARED — runtime verification incomplete**

## Executive result

The code now initializes Rust crypto with the browser SDK default (IndexedDB) and acquires an account-scoped Web Lock before login, holding it for the client lifetime. A Chromium Web Locks regression test has been added.

No repository command or browser test was executed in this environment. The GitHub connector can inspect and commit source, but it does not provide a shell/runtime for npm, Playwright, Synapse or browser execution. Therefore every build, lint, typecheck, audit and integration result below is explicitly **NOT RUN**, not passed.

A significant persistence blocker was identified: `src/app/api/session/route.ts` calls Synapse `/login` with `initial_device_display_name` but does not send a stable `device_id`. Synapse therefore creates a new Matrix device on each fresh login. IndexedDB persistence alone cannot restore the previous Matrix device's crypto identity if the next login uses a different device ID. This must be corrected and tested before claiming browser identity continuity.

## Changes on this branch

- `src/app/messenger.ts`: removed `useIndexedDB: false`; uses `initRustCrypto()`.
- `src/app/messenger.ts`: acquires an exclusive Web Lock scoped to origin and Matrix username before login; holds it for the Matrix client lifetime; releases on logout or failed login/client initialization.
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

The COVE login route does not provide a stable Matrix device ID on login. Each login may create a new device. Consequently the current implementation does **not** prove that a browser reload reconnects to the same crypto identity. This is a code-level finding, not a runtime test result.

Next implementation should define a stable, non-secret browser device identifier and pass it through the server login route to Synapse's supported `device_id` login parameter. It must also define safe handling for IndexedDB loss: never silently replace keys under an existing device identity. A disposable test account must prove reload continuity and a deliberate storage-loss/new-device recovery path before release.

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

1. No stable Matrix device ID across fresh logins: IndexedDB crypto identity continuity is not established.
2. No recovery flow for cleared/evicted IndexedDB or a second device.
3. Web Locks test is unexecuted; no real multi-tab Matrix integration evidence.
4. Global unverified-device blacklist policy has not been tested against room-level overrides and actual outbound room-key events.
5. Manual fingerprint trust is not SAS/cross-signing.
6. No automated device-change notification or safe lost-device revocation workflow.
7. No current dependency audit or reproducible lockfile evidence.
8. No runtime typecheck, lint, production build, browser test or Synapse integration result.
9. No physical Safari/iOS storage tests.

## Recommended next milestone

**Do not proceed to native iOS.** First implement stable per-browser Matrix device identity and safe IndexedDB-loss handling, then run a disposable Synapse-backed Playwright test that uses the real installed matrix-js-sdk Rust crypto implementation (no crypto mocks). Prove first registration, encrypted send/receive, close/reopen, same device ID and keys, historical decryption, storage-loss handling, and concurrent-tab exclusion. Separately test the effective unverified-device key-sharing policy and revocation behaviour using actual Matrix devices.

Only after those tests pass should the team review this report and decide whether to begin cross-signing, Secure Secret Storage and encrypted key backup.
