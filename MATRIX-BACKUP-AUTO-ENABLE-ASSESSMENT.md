# Matrix Rust crypto backup auto-enable assessment

**Scope:** source/declaration review of the installed matrix-js-sdk 45.4.0 and COVE's current initialization call. No runtime crypto operations, backup changes, or disposable/live account tests were performed.

**Pinned versions:** matrix-js-sdk 45.4.0; `package-lock.json` pins `@matrix-org/matrix-sdk-crypto-wasm` 19.3.1. No dependencies were changed.

## Executive findings

1. Ordinary COVE login calls `MatrixClient.initRustCrypto()` and therefore constructs the SDK Rust crypto backend.
2. The Rust crypto backend constructor immediately starts `checkKeyBackupAndEnable()` asynchronously. It is not gated on an explicit COVE recovery action.
3. If the server has an existing backup that SDK considers usable, login can enable uploads to that backup. A later same-account cross-signing identity update triggers another check.
4. The check does not create or replace a server backup version. It can change local Rust crypto backup state, start or stop upload work, and upload room keys to an existing server backup. If server and local active versions differ, it switches to the currently discovered usable version and starts backup work.
5. A missing backup does not create one. If a local active backup version is stale while the server reports no backup, SDK disables local backup. An untrusted/incompatible backup is not enabled unless the cached decryption key matches its public key; if an old version is active, SDK disables that local backup. A trusted or key-matching backup may be enabled.
6. COVE cannot safely suppress this behavior through a supported `initRustCrypto()` option. Avoiding Rust crypto initialization would break encrypted messaging. No runtime change was made.
7. The public `getKeyBackupInfo()` looks observational in its declaration, but its Rust implementation can call the same check-and-enable routine as a side effect. The recovery status implementation at the time of the original assessment called this method; the follow-up correction removes both backup APIs from the status inspection.

## Exact COVE to SDK initialization path

1. `src/app/messenger.ts:92-99` creates the authenticated Matrix client and calls `await c.initRustCrypto()` on ordinary login.
2. In pinned SDK source, `node_modules/matrix-js-sdk/src/client.ts:2067-2129` resolves user/device IDs and calls `RustCrypto.initRustCrypto(...)` with default IndexedDB storage when `useIndexedDB` is unset.
3. `node_modules/matrix-js-sdk/src/rust-crypto/index.ts:145-179` initializes the WASM module, opens the store, initializes the `OlmMachine`, and constructs `RustCrypto` at lines 221-230 (`:181-235`).
4. `node_modules/matrix-js-sdk/src/rust-crypto/rust-crypto.ts:151-238` constructs the backup manager and, at lines 230-237, starts `void this.checkKeyBackupAndEnable()` without awaiting it. Errors are caught and logged.
5. `RustCrypto.checkKeyBackupAndEnable()` at `rust-crypto.ts:1414-1421` calls `backupManager.checkKeyBackupAndEnable(true)`. `RustBackupManager` coalesces concurrent checks and runs `doCheckKeyBackup()` (`backup.ts:174-185`).
6. `RustCrypto.onUserIdentityUpdated()` also invokes `checkKeyBackupAndEnable()` when the updated identity is the current user's (`rust-crypto.ts:2085-2102`).

Because the constructor call is fire-and-forget, `initRustCrypto()` can resolve before the backup check completes. COVE's session startup does not wait for backup status before starting the Matrix client.

## `doCheckKeyBackup()` effects

The exact branch logic is in `node_modules/matrix-js-sdk/src/rust-crypto/backup.ts:339-380`:

- The SDK requests the current `/room_keys/version` (`:342-344`, endpoint helper `:988-1004`). `M_NOT_FOUND` becomes `null`; other request errors return `null` from the check and set cached server info to `undefined` (`:345-349`). A transient error is not proof that no backup exists.
- It records server backup info and reads the active local backup version (`:350-353`).
- **No remote version:** if a local active version exists, it calls `disableKeyBackup()` (`:355-362`, implementation `:439-443`). This is local Rust crypto state; it does not delete a server backup in this branch. With no local active version, it does nothing further.
- **Remote version present:** it checks signature trust and local-key match (`:365`). If neither `trusted` nor `matchesDecryptionKey` is true, it does not enable the backup and disables an already-active local version (`:369-375`).
- **Remote version usable:** if no local version is active, it enables that backup. If a different version is active, it disables the old local backup state and enables the discovered version (`:377`, `:392-405`). SDK source says switching resets per-room backup state and triggers re-upload (`:382-405`).
- Enabling calls Rust `enableBackupV1()` and starts the key upload loop (`:414-426`, `:445-500`). New or eligible local room keys may be uploaded to the existing server version. This updates backup contents but does not create a new version.
- During upload, server `M_NOT_FOUND` or `M_WRONG_ROOM_KEYS_VERSION` causes local backup disable followed by another forced check (`:531-555`).

`setupKeyBackup()` is materially different and destructive: `backup.ts:609-683` explicitly deletes all existing versions at `:628-629`, creates and posts a new version, enables it and stores its private key. It is reached by `resetKeyBackup()` (`rust-crypto.ts:1431-1442`), not by the ordinary constructor check.

## Missing, untrusted, and incompatible cases

| Observed state | Pinned SDK behavior during automatic check | Risk/meaning |
| --- | --- | --- |
| No server backup; no active local version | No enable or creation | No automatic first backup is created. |
| No server backup; stale active local version | Calls local `disableBackup()` and marks inactive | Local backup configuration changes; no server version exists to delete. |
| Present, neither trusted nor key-matching; no active version | Leaves it inactive | It is not automatically enabled. |
| Present, neither trusted nor key-matching; an active version exists | Disables local backup | Uploading stops; no remote version replacement occurs in this branch. |
| Present and trusted, or key matches; no active version | Enables and begins upload loop | Login can begin uploading local room keys to the existing backup. |
| Present and usable, but version differs from active local version | Disables old local version, enables latest and re-uploads | Local active version changes and remote backup contents may grow. |
| Request failure | Logs and returns without setting a definitive no-backup state | Status may be unknown; callers must not interpret it as absence. |

SDK trust/key matching here answers whether backup signatures are trusted or the cached decryption key matches the backup's public key. It does not prove the backup contains every historical room key.

## Observation APIs and current COVE status UI

Public pinned declarations are in `node_modules/matrix-js-sdk/lib/crypto-api/index.d.ts:528-559`:

- `getActiveSessionBackupVersion(): Promise<string | null>` reports the locally active version. It is suitable for reading local enablement state, but alone does not report the latest server backup or its trust.
- `isKeyBackupTrusted(info): Promise<BackupTrustInfo>` evaluates the supplied metadata against identity trust and cached local decryption key. It does not itself fetch the remote version. It is only useful after obtaining `info`.
- `getKeyBackupInfo(): Promise<KeyBackupInfo | null>` is documented as returning the latest/cached information (`:540-549`). However, its Rust implementation at `rust-crypto.ts:1398-1403` calls `backupManager.getServerBackupInfo()`; `backup.ts:143-147` calls `checkKeyBackupAndEnable(false)` when it has not already checked. Therefore, this API can enable or disable local backup and start uploads. It is **not a safe read-only observer** on a fresh client.
- `checkKeyBackupAndEnable()` explicitly fetches, checks, enables if usable, and disables otherwise (`index.d.ts:551-559`). It is not observational.

At the time of this assessment, `src/app/recovery-status.ts` called `getKeyBackupInfo()` and then `isKeyBackupTrusted()`, so clicking the UI could race with or await the constructor check, or itself cause the check if it ran first. The later correction removes both calls and displays “Not safely inspectable”; the current status inspection no longer invokes either method. SDK initialization itself still performs the automatic reconciliation described above. The status view does not call `resetKeyBackup()` or `restoreKeyBackup()`.

There is no public Rust `CryptoApi` method found that fetches current server backup metadata without the check-and-enable behavior. Calling private SDK internals, using an undocumented client HTTP property, or adding a parallel custom endpoint is not recommended as a workaround. COVE should avoid promising a pure remote backup-status check until the SDK provides one or an approved supported Matrix API is identified.

## Can COVE prevent automatic behavior?

The inspected `MatrixClient.initRustCrypto()` options contain storage/crypto options but no backup auto-enable switch (`client.ts:2067-2080`). The SDK constructor invokes its check unconditionally. Skipping `initRustCrypto()` would remove the Rust crypto backend required for COVE's encrypted room processing, and calling stop/private methods to suppress a backup manager would depend on unsupported internals and risk normal encryption/decryption.

Therefore, COVE cannot safely prevent the check using supported APIs in pinned 45.4.0 while retaining the current Rust crypto initialization path. A supported SDK option or upstream behavior change would be required. Existing automatic behavior should be treated as an explicit SDK characteristic and assessed for product acceptance; no local workaround is advised.

## Recommended approach

1. Keep the current login and Rust crypto initialization unchanged pending an explicit product/security decision; this assessment makes no runtime changes.
2. Keep the recovery UI from calling `getKeyBackupInfo()` as a status lookup. The current UI displays “Not safely inspectable” and explains initialization reconciliation. `getActiveSessionBackupVersion()` can report local active state only; it cannot establish current server state/trust.
3. Do not call `checkKeyBackupAndEnable()` manually, `resetKeyBackup()`, backup restore, or SSSS bootstrap as an attempted fix.
4. If automatic upload must be gated, request or adopt a supported SDK API/configuration option that separates server metadata discovery from reconciliation/enablement, then test it using disposable Synapse accounts and browser stores before integration.
5. Test missing, trusted, untrusted, key-matching, version-mismatch, server-race and request-failure branches only against disposable accounts. This assessment deliberately did not execute them.

## Verification and limitations

This assessment is based on the exact installed 45.4.0 TypeScript declarations and source call paths listed above, plus COVE source. No runtime Matrix call was made; no family account, crypto store, backup, key or recovery credential was accessed or modified. `crypto-wasm` behavior is not used to infer the JS backup-manager decision branches; those branches are in the pinned JS SDK source.
