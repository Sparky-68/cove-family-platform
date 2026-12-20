# COVE Phase 2 — Secure Secret Storage and room-key backup assessment

**Decision: NO-GO for account-mutating setup in this phase.** The pinned SDK exposes the necessary Matrix operations, but the current COVE client does not have a safe recovery-credential callback/UI, and SDK 45.4.0 does not expose a create-only room-key-backup operation. No setup, backup, restore, or recovery credentials were executed or added by this assessment.

## Environment inspected

- `matrix-js-sdk`: 45.4.0 (`package.json` pins this exact version).
- `@matrix-org/matrix-sdk-crypto-wasm`: 19.3.1 (`package-lock.json`).
- Existing browser crypto initialization: `src/app/messenger.ts` calls `initRustCrypto()` with default IndexedDB store and no explicit crypto callbacks.
- The Settings recovery view is read-only and reports SDK status only. It cannot prove browser-store continuity, user possession of a recovery credential, backup completeness, or complete historical-message recovery.

The installed declarations under `node_modules/matrix-js-sdk/lib/crypto-api` and implementation under `node_modules/matrix-js-sdk/src/rust-crypto` were inspected. No dependency was changed.

## Exact SDK API findings

### Secure Secret Storage

- `CryptoApi.bootstrapSecretStorage(opts: CreateSecretStorageOpts): Promise<void>`.
- `CreateSecretStorageOpts.createSecretStorageKey?: () => Promise<GeneratedSecretStorageKey>` supplies a generated key. The optional `setupNewSecretStorage` explicitly resets/replaces SSSS and is unsafe for routine setup.
- With the default `setupNewSecretStorage` unset, the SDK checks for a default AES SSSS key. If it considers a new key needed, it creates one, writes key metadata to account data and makes it the default. It can also store known cross-signing private keys and, when a matching existing backup key is known, the backup decryption key. This is an account-state mutation, not just local initialization.
- `CryptoApi.createRecoveryKeyFromPassphrase(password?: string): Promise<GeneratedSecretStorageKey>` returns raw `privateKey` bytes and an `encodedPrivateKey` for display. Omitting the password asks the SDK to generate a random key. Passing a password uses the SDK implementation's recovery-key derivation. COVE must not persist either value in browser web storage, app databases, or logs.
- There is no public `CryptoApi.getSecretStorageKey()` method. The supported retrieval interface is optional `CryptoCallbacks.getSecretStorageKey(opts, name)`, which returns `[keyId, Uint8Array] | null`; optional `cacheSecretStorageKey(keyId, keyInfo, key)` can cache a newly created key. COVE currently does not configure these callbacks. A safe UI must provide an ephemeral in-memory bridge, avoid retaining secrets after the operation/session, handle cancellation, and not send the key to COVE servers.
- `getSecretStorageStatus(): Promise<SecretStorageStatus>` and `isSecretStorageReady(): Promise<boolean>` report configured state, including checked secret names and whether they are stored under the default key. They do not prove the user retained or can re-enter the recovery credential.

If setup is interrupted after Matrix account data has been updated but before the user securely retains the displayed credential, the account can be left with secrets protected by a key the user no longer has. The SDK call is not documented as transactional or rollback-safe. COVE cannot safely promise rollback or automatic retry.

### Encrypted room-key backup

- `getKeyBackupInfo(): Promise<KeyBackupInfo | null>` returns latest/cached server backup information or `null` when absent; retrieval can make a server request.
- `isKeyBackupTrusted(info: KeyBackupInfo): Promise<BackupTrustInfo>` checks backup signature trust and whether the currently cached local decryption key matches. The result does not establish backup completeness.
- `checkKeyBackupAndEnable(): Promise<KeyBackupCheck | null>` fetches/checks the current backup and enables upload when trusted; it disables backup otherwise. It is not a read-only status operation.
- `resetKeyBackup(): Promise<void>` creates a new version and the SDK documentation explicitly says existing backups are replaced. `bootstrapSecretStorage({ setupNewKeyBackup: true })` calls this reset operation.
- No create-only API was found in the public `CryptoApi` declarations. Checking for `null` and then calling reset is still vulnerable to another device creating a backup between those operations, and reset itself has replacement semantics. It cannot meet the no-overwrite requirement.
- `loadSessionBackupPrivateKeyFromSecretStorage(): Promise<void>` retrieves a key through Secret Storage callbacks, validates it against the latest backup, and stores a matching key in the local crypto store. It throws when no backup/key is available or when the key does not match. It writes local crypto state and is not a status check.
- `restoreKeyBackup(opts?: KeyBackupRestoreOpts): Promise<KeyBackupRestoreResult>` downloads and imports keys after a matching decryption key/version is present in the crypto store. It returns `total` and `imported` counts and supports progress callbacks. It changes local crypto state. It cannot recover sessions never present in the backup.

The SDK calls `checkKeyBackupAndEnable()` in the Rust crypto initialization path. As detailed in [MATRIX-BACKUP-AUTO-ENABLE-ASSESSMENT.md](MATRIX-BACKUP-AUTO-ENABLE-ASSESSMENT.md), this can reconcile local backup state and enable uploads to an existing usable backup. The earlier recovery status implementation also called `getKeyBackupInfo()` and could trigger that behavior; the follow-up UI correction removed that lookup. SDK initialization behavior was not changed.

## Safe implementation boundary

No setup UI or mutation was added. A recovery-secret display flow cannot be considered safe until COVE can coordinate the SDK callback and the user's explicit retention confirmation around an operation that may write account data and may be interrupted. More critically, new backup creation cannot currently satisfy the requirement to never overwrite an existing backup through a documented public create-only API.

The existing recovery status screen remains diagnostic and does not inspect remote backup state. Existing cross-signing keys, SSSS, backups, crypto stores, room keys, login behavior, Synapse configuration, and dependency versions were not modified. No recovery credentials were generated, transmitted, stored, or logged.

## Required next phase before implementation

1. Obtain a disposable Synapse environment and accounts; characterize actual 45.4.0 SSSS and backup behavior, including interruption and multi-device races.
2. Design an ephemeral `CryptoCallbacks` key prompt/cache lifecycle that proves no secret reaches COVE application servers or persistent browser storage. Define cancel, timeout, tab close, and partial-server-write outcomes.
3. Resolve backup creation with a supported server/SDK create-only operation or an approved, tested serialization protocol that cannot replace another device's backup. If neither is available, leave backup creation disabled.
4. Define explicit preconditions that stop on any pre-existing, incomplete, untrusted, or ambiguous SSSS/cross-signing/backup state. Never use reset flags as a repair.
5. Test duplicate setup, interrupted setup, wrong keys, existing SSSS, existing trusted/untrusted backup, and confirmation that no existing version or identity changes.
6. Only after those gates, implement SSSS and backup as separately reviewable changes. Do not combine either with cross-signing reset, crypto-store migration, device enrolment, or lifecycle login enforcement.

## Corrections to the earlier plan

The earlier suggestion in `RECOVERY-IMPLEMENTATION-PLAN.md` to call `resetKeyBackup()` after observing no backup is not approved: the observation/reset pair is not atomic across devices, and reset has documented replacement behavior. Do not implement that sequence. The earlier proposal must not be treated as authorization to replace an existing backup.

## Verification status

This is a source/declaration assessment, not a runtime integration test. No disposable Synapse account was used, and no SSSS, backup, restore, cross-signing or recovery-key operation was executed. The status-check mocked tests do not prove server-side behavior or recovery success.
