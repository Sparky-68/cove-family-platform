# COVE encryption identity and recovery assessment

**Status:** investigation only; no crypto identity, SSSS, backup or deployment changes made.
**Branch reviewed:** `cove-crypto-persistence-recovery-2026-12-20` at `37e910d1dbbc84666376f5b367f547abd4024e70`.
**Installed versions:** `matrix-js-sdk` 45.4.0 and `@matrix-org/matrix-sdk-crypto-wasm` 19.3.1, verified from `node_modules` and `package-lock.json`. The manifest still says `^45.4.0`; do not change it as part of this investigation.

## Assessment of current behavior

`src/app/messenger.ts` creates a Matrix client with a COVE-generated device ID, the gateway session, and a same-origin Matrix proxy. It calls `initRustCrypto()` with no arguments, sets `globalBlacklistUnverifiedDevices = true`, reads `getOwnDeviceKeys()`, and starts sync. It does not configure crypto callbacks, cross-signing, Secret Storage, backup setup/check, backup restore, or recovery UI. The public API defines IndexedDB as the Rust crypto store default; with no storage key/password supplied, the SDK declarations say that store is unencrypted.

The COVE device ID lives in `localStorage` under an account-scoped key. It is an identifier, not a crypto key or proof of identity. `getOwnDeviceKeys()` returns public Ed25519 and Curve25519 keys. The supported API has no read-only preflight that compares the browser's persisted Rust store with the previously trusted device identity. Successful `initRustCrypto()` proves initialization succeeded, not continuity.

Expected cases and what COVE can establish:

| Situation | Current behavior / limit |
| --- | --- |
| Same browser profile restarts with storage intact | The COVE device ID is expected to persist in localStorage and the SDK reopens its IndexedDB store. This has not been runtime-tested here. Initialization does not attest that the recovered store is the old store. |
| IndexedDB is cleared/corrupt but localStorage survives | COVE can reuse the old Matrix device ID while the Rust SDK may initialize a new store and new crypto identity. COVE has no supported check to detect this. Treat as a possible identity mismatch; do not proceed on an assumption of continuity. |
| localStorage is cleared but IndexedDB survives | COVE generates another device ID. Public APIs reviewed here do not let COVE prove that the remaining store belongs to the ID it just generated. Do not reuse or bind it automatically. |
| New browser/profile/computer | Browser storage is separate; a new COVE device ID is generated. Synapse account login can succeed, but that is account access only. No existing COVE verification or recovery workflow restores encryption identity or history. |
| Safari/iOS storage eviction | Browser storage is not a durable key backup. WebKit documents deletion of script-writable storage, including IndexedDB, after seven days of Safari use without site interaction under ITP, and storage quota pressure can cause eviction. Treat the client store as potentially lost. This is policy-specific and is not a promise that every Safari session is erased. |
| Multiple tabs | `navigator.locks` provides an exclusive account-scoped lock and is held for the client lifetime; the lock is released on teardown/process exit. It fails closed if Web Locks are unavailable. This protects same-account tabs, but distinct accounts can hold distinct locks while the SDK's default store prefix is not explicitly account-scoped. Confirm multi-account behavior with isolated browser testing before supporting concurrent accounts. |
| Logout | The Matrix client is stopped, then the server logout is requested and the lock is released. No code deletes the Rust IndexedDB store or the localStorage device ID. The cookie is cleared by the route even when upstream logout is uncertain. The persisted browser crypto material therefore remains. |

The SDK warns that multiple clients connected to the same IndexedDB can corrupt state or cause decryption failures. The current lock is useful but does not establish behavior for multiple accounts sharing one origin/default crypto store. No undocumented store internals were inspected.

## Supported SDK capabilities

The inspected public declarations are in `node_modules/matrix-js-sdk/lib/client.d.ts` and `lib/crypto-api/index.d.ts` for the exact installed 45.4.0 package.

### Cross-signing and verification

- `isCrossSigningReady()`, `getCrossSigningStatus()` and `getCrossSigningKeyId()` inspect SDK-visible readiness and cached/public key state. They do not prove browser-store continuity.
- `bootstrapCrossSigning({ authUploadDeviceSigningKeys })` can restore available private keys through Secret Storage or create/publish keys when absent. Do not call it as an unconditional repair: a missing private identity can lead to a replacement trust identity. Never use `setupNewCrossSigning` without a separately approved, explicit reset process.
- `requestOwnUserVerification()` supports asking an existing device to verify a new device. `requestDeviceVerification()`, device verification status, and `crossSignDevice()` are also public. The SDK explicitly says to cross-sign only after genuine device verification.
- Device listing/deletion APIs exist (`getDevices()`, `deleteDevice()` with UIA). COVE currently has no reviewed UIA/device-revocation workflow. Lifecycle registry revocation is separate and does not invalidate Synapse sessions or cryptographic keys.

Safe initial direction: do not create or reset cross-signing keys during ordinary login. For accounts with an established identity, require verification/recovery from an existing trusted device or successful recovery of the existing SSSS keys. A first-time identity bootstrap must be a separate, explicit user flow with UIA, recovery setup and user confirmation. If state is ambiguous, stop rather than bootstrap a new identity.

### Secure Secret Storage (SSSS)

- `isSecretStorageReady()` and `getSecretStorageStatus()` report setup and whether the expected cross-signing/backup secrets are stored under the default key. These checks are status, not proof that the user possesses the recovery key or that browser device continuity is intact.
- `bootstrapSecretStorage()` creates a key when needed and stores known cross-signing/backup secrets. The `setupNewSecretStorage` option explicitly requests replacement and is unsafe as routine recovery. Never set it automatically.
- `getSecretStorageKey` is the supported callback for obtaining an SSSS key. It may be called repeatedly and should prompt only when needed, with a short-lived in-memory cache if needed. `cacheSecretStorageKey` is also in-memory callback surface. COVE currently supplies neither callback.
- `createRecoveryKeyFromPassphrase()` is available, and `GeneratedSecretStorageKey` contains raw key bytes plus an encoded display form. The SDK's direct `restoreKeyBackupWithPassphrase()` is deprecated and non-standard. Prefer the Matrix SSSS key workflow, not a custom passphrase scheme.

Any future creation UI must display the recovery key in memory once, explain that it is not the Matrix password, require a user confirmation step, and clear references after completion. Never place it in localStorage, sessionStorage, logs, telemetry, COVE databases, or URLs. Existing SSSS must be inspected before any creation flow; a wrong key or missing secret is not permission to replace it.

### Encrypted room-key backup

- `getKeyBackupInfo()` and `isKeyBackupTrusted(info)` provide backup metadata and SDK trust information. `checkKeyBackupAndEnable()` checks the current server backup and enables it only when trusted; `null` means no backup. Do not call `resetKeyBackup()` as a repair because the SDK documents that it replaces existing backups.
- `loadSessionBackupPrivateKeyFromSecretStorage()` loads the backup key from SSSS and checks it against the latest backup. A mismatch throws. A missing key/backup also fails; neither case should trigger reset.
- `restoreKeyBackup()` requires a backup decryption key and version already in the crypto store, including one loaded from SSSS. It returns total and imported key counts and supports progress callbacks. Restoration cannot recover keys never backed up/shared, deleted backups, or sessions omitted from backup.
- Recovery after a new device can work when the backup is present, trusted, the correct SSSS/recovery key is available, and restore completes. This assessment has not tested that flow against Synapse; it does not claim history recovery currently works in COVE.

Do not enable a backup merely because one exists. Verify its signatures/trust and key match first. Keep the original backup/version untouched until an explicit migration plan and successful disposable test exist.

## Recovery workflow recommendation

Present account authentication, device verification, crypto identity recovery and historical-message recovery as separate statuses and decisions.

1. **Existing trusted device available:** keep using it; verify any new device with SAS/QR or the SDK's own-user verification flow. Recover existing cross-signing/SSSS keys; only then sign the new device. Never approve a device merely because its account password worked.
2. **New browser on an existing computer:** first check whether the original browser profile/storage can be restored. Otherwise treat this as a new device and require verification or recovery. Do not reuse an old device ID with an empty store.
3. **New computer/replacement phone:** authenticate the account, then verify from an existing trusted device or unlock the existing SSSS key. Inspect and trust-check the backup, load the matching backup key, restore and report imported/total counts. Device verification alone does not restore history.
4. **Lost recovery key:** if a trusted device retains the existing private cross-signing and backup keys, use supported verification/secret-sharing and a carefully reviewed SSSS re-protection flow. If no trusted device or key remains, stop; do not reset keys and claim recovery. Historical sessions may be unrecoverable.
5. **Lost/corrupted IndexedDB:** treat device crypto continuity as unverified. Preserve the old Matrix device record until the user chooses a verified recovery path. A fresh store with the same device ID is not continuity.
6. **Suspected compromise:** separate password/account containment from device deletion and cross-signing recovery. Use Matrix UIA device deletion and the existing verified identity to assess/recover. Deletion cannot retract keys or plaintext already copied by an attacker. A suspected compromised cross-signing identity needs a separately designed identity-rotation procedure; it is not ordinary recovery.
7. **Lost-device revocation:** authenticate the operator/user, require re-authentication and UIA where applicable, revoke the Synapse device and the COVE lifecycle binding, and report these as separate outcomes. Do not claim global invalidation until upstream revocation is confirmed.

## Migration and implementation risks

- Introducing SSSS/cross-signing on an account with existing keys can alter account-level trust if code assumes keys are absent. Read-only status review and explicit approval must precede bootstrap.
- Creating a new backup can replace an existing backup; never auto-reset it.
- Enabling IndexedDB encryption later requires a stable secret supplied at every initialization. No safe key source exists in current COVE. Storing the key beside the database in localStorage defeats that protection; changing storage key/prefix without a tested migration can make existing data inaccessible.
- Switching device ID behavior, crypto database prefix, or account scoping may strand or collide with existing stores. Inventory and test migration/rollback on disposable accounts and browser profiles first.
- Safari/iOS eviction, browser profile copying, storage denial and concurrent multi-account clients need real-browser tests. Unit tests cannot prove persistence.
- Matrix account-data and key-backup operations are server-side state changes. New SSSS, cross-signing, backup, or device-delete operations require deliberate user interaction and should be independently reviewed.

## Validation status

No disposable Matrix accounts, browser restart/eviction simulations, backup restore, cross-signing flow or device-revocation flow were run in this investigation. No runtime continuity claim is made. Local SDK declarations and package versions were inspected only.

### Sources

- Local exact package declarations: `node_modules/matrix-js-sdk/lib/client.d.ts`, `node_modules/matrix-js-sdk/lib/crypto-api/index.d.ts`, and `node_modules/matrix-js-sdk/lib/crypto-api/keybackup.d.ts`.
- [matrix-js-sdk CryptoApi](https://matrix-org.github.io/matrix-js-sdk/interfaces/crypto-api.CryptoApi.html) and [CryptoCallbacks](https://matrix-org.github.io/matrix-js-sdk/interfaces/crypto-api.CryptoCallbacks.html).
- [WebKit storage policy update](https://webkit.org/blog/14403/updates-to-storage-policy/) and [Safari ITP storage policy](https://webkit.org/blog/10218/full-third-party-cookie-blocking-and-more/).
