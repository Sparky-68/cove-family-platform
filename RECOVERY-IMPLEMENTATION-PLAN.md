# COVE Matrix recovery — implementation plan and verification record

**Status: recovery actions remain plan-only; a read-only recovery status check is implemented.**
**Branch:** cove-crypto-persistence-recovery-2026-12-20  
**Locked SDK:** matrix-js-sdk **45.4.0**  
**Locked Rust crypto WASM:** @matrix-org/matrix-sdk-crypto-wasm **19.3.1**

## Executive recommendation

Use Matrix-native recovery through the Rust crypto backend: cross-signing, Secure Secret Storage (SSSS), encrypted room-key backup, and SAS/QR verification or SSSS recovery on a new device. Keep the COVE lifecycle registry as a separate gateway policy control plane.

Do not implement recovery until the existing-device storage-continuity problem is resolved or an explicit fail-closed product policy is approved. The SDK exposes post-initialization status APIs, but no supported read-only preflight that proves the original Rust IndexedDB store exists and still contains its private identity keys before initRustCrypto() can create or alter state.

## Read-only status implementation update

Settings offers an explicit status check using `getDeviceVerificationStatus`, `getCrossSigningStatus`, and `getSecretStorageStatus`. Room-key backup is displayed as “Not safely inspectable”; the UI does not call `getKeyBackupInfo()` or `isKeyBackupTrusted()`, because the former can invoke reconciliation that enables/disables local backup and may start uploads. Matrix SDK initialization still performs automatic reconciliation during login. See [MATRIX-BACKUP-AUTO-ENABLE-ASSESSMENT.md](MATRIX-BACKUP-AUTO-ENABLE-ASSESSMENT.md). The UI does not call bootstrap/reset, load recovery secrets, restore keys or revoke devices. Its results do not prove existing IndexedDB continuity, recovery-key possession, backup completeness, or that all historical messages decrypt. It is diagnostic status, not recovery.

Mocked helper checks exist in `tests/recovery-status.mjs`. They do not replace the disposable Synapse and browser matrix in this plan. Existing stores, Matrix account state and backups were not accessed. Lifecycle enforcement remains disabled.

## 1. Exact dependency verification

### Repository evidence

package.json declares matrix-js-sdk: ^45.4.0. The branch also contains package-lock.json (lockfileVersion 3). Its node_modules/matrix-js-sdk entry resolves exactly to:

- Version: 45.4.0
- Tarball: https://registry.npmjs.org/matrix-js-sdk/-/matrix-js-sdk-45.4.0.tgz
- Integrity: sha512-gwOHtDC8jMfxj/aHxYXwMhEO8mY7gDsOYrQwf+z7872W6/rMwgHgvsNygA+oFqTkhrKe/8aJWJ49hshScht59w==
- Locked @matrix-org/matrix-sdk-crypto-wasm dependency: 19.3.1

The earlier recovery architecture's statement that no package lockfile existed was incorrect; this plan corrects it. The lockfile pins the resolved package for reproducible npm ci, but package.json remains a semver range. Recommendation: change the manifest to exact 45.4.0 in a later implementation commit, regenerate/verify the lockfile with npm install --package-lock-only, and require npm ci in CI. No dependency file was changed in this planning phase.

### Verification limits

The package-lock proves the repository's intended resolved version. The official npm package page identifies 45.4.0 and its README documents Rust crypto initialization and the SSSS/cross-signing/backup workflow. The official generated SDK API reference exposes the signatures listed below. However, this repository inspection did not install the tarball or run TypeScript against its package declarations; exact declarations were not locally compiled. This is documentation/API verification against the locked release, not a successful compile-time compatibility test.

Implementation gate: run npm ci, inspect node_modules/matrix-js-sdk/lib/crypto-api/index.d.ts and keybackup.d.ts, then type-check a small API spike before application work.

### Version recommendation

Pin 45.4.0 for the first implementation because that is the exact reviewed version already locked and it documents the required APIs. Do not upgrade during the first recovery implementation. Keep crypto WASM 19.3.1 resolved through the SDK lockfile; do not override it independently. Any later SDK upgrade requires a separate changelog/API review and full recovery regression suite.

## 2. Public SDK API inventory

The APIs below are documented for the locked SDK release line. Confirm them against installed declarations in the implementation spike.

### Initialization and device identity

- MatrixClient.initRustCrypto(opts?): initializes Rust crypto; browser IndexedDB is the default store. Call once per client and hold COVE's existing account-scoped Web Lock for the full client lifetime.
- MatrixClient.getCrypto(): returns CryptoApi after initialization.
- CryptoApi.getOwnDeviceKeys(): Promise<OwnDeviceKeys>; returns public device keys, not a pre-init store check.
- CryptoApi.getCrossSigningStatus(): Promise<CrossSigningStatus>; includes publicKeysOnDevice, privateKeysInSecretStorage and local private-key availability flags.
- CryptoApi.getSecretStorageStatus(): Promise<SecretStorageStatus>.
- CryptoApi.isSecretStorageReady(): Promise<boolean>.
- CryptoApi.isCrossSigningReady(): Promise<boolean>.
- CryptoApi.getKeyBackupInfo(): Promise<KeyBackupInfo | null>.
- CryptoApi.getActiveSessionBackupVersion(): Promise<string | null>.

### Cross-signing

- CryptoApi.bootstrapCrossSigning(opts: BootstrapCrossSigningOpts): Promise<void>.
- BootstrapCrossSigningOpts.authUploadDeviceSigningKeys?: UIAuthCallback<void>.
- UIAuthCallback<T> signature: (makeRequest: (authData: AuthDict | null) => Promise<T>) => Promise<T>. The callback collects UIA authentication and invokes makeRequest(authData). If omitted, newly generated public signing keys are not uploaded.
- setupNewCrossSigning?: boolean resets existing cross-signing keys; never set during routine setup/recovery.
- CryptoApi.crossSignDevice(deviceId: string): Promise<void>; SDK says call only after the device is genuinely verified.
- CryptoApi.getDeviceVerificationStatus(userId, deviceId): Promise<DeviceVerificationStatus | null>.
- CryptoApi.getUserVerificationStatus(userId): Promise<UserVerificationStatus>.
- CryptoApi.getTrustCrossSignedDevices(): boolean and setTrustCrossSignedDevices(val: boolean): void.
- CryptoApi.requestOwnUserVerification(): Promise<VerificationRequest>.
- CryptoApi.requestDeviceVerification(userId, deviceId): Promise<VerificationRequest>.

### SSSS and recovery key

- CryptoApi.createRecoveryKeyFromPassphrase(password?: string): Promise<GeneratedSecretStorageKey>. No password generates a random key; a password derives the SSSS key using Matrix key-description parameters. Result includes privateKey: Uint8Array, encodedPrivateKey?: string and optional keyInfo. Dispose of raw key after SDK use; display encoded form only during local confirmation.
- CryptoApi.bootstrapSecretStorage(opts: CreateSecretStorageOpts): Promise<void>.
- CreateSecretStorageOpts.createSecretStorageKey?: () => Promise<GeneratedSecretStorageKey>.
- CreateSecretStorageOpts.setupNewKeyBackup?: boolean creates a new backup and stores its private key in SSSS. Use only during confirmed first setup.
- CreateSecretStorageOpts.setupNewSecretStorage?: boolean forces reset even when keys exist. Never set during routine login/recovery.
- CryptoCallbacks.getSecretStorageKey?: (opts: { keys: Record<string, SecretStorageKeyDescription> }, name: string) => Promise<[string, Uint8Array<ArrayBuffer>] | null>.
- CryptoCallbacks.cacheSecretStorageKey?: (keyId: string, keyInfo: SecretStorageKeyDescriptionAesV1, key: Uint8Array<ArrayBuffer>) => void.
- The callback may be called several times in quick succession. SDK guidance permits a temporary in-memory cache; clear on logout, timeout and client teardown. Never persist it.
- CryptoApi.loadSessionBackupPrivateKeyFromSecretStorage(): Promise<void>. Reads m.megolm_backup.v1, checks it against latest server backup metadata, and throws if absent or mismatched.
- isSecretStorageReady() is a readiness check, not proof that the user has a usable offline recovery-key copy.

### Backup

- CryptoApi.checkKeyBackupAndEnable(): Promise<KeyBackupCheck | null>. Fetches current server backup info, checks trust and enables backup only if trusted; null means no backup.
- CryptoApi.isKeyBackupTrusted(info: KeyBackupInfo): Promise<BackupTrustInfo>. Result distinguishes trusted from matchesDecryptionKey.
- CryptoApi.resetKeyBackup(): Promise<void>. Creates a new backup version, replacing the active backup if one exists; when SSSS is configured it stores the new backup decryption key there. Destructive; never use as automatic repair.
- CryptoApi.restoreKeyBackup(opts?: KeyBackupRestoreOpts): Promise<KeyBackupRestoreResult>.
- KeyBackupRestoreOpts.progressCallback?: (progress: ImportRoomKeyProgressData) => void.
- KeyBackupRestoreResult has total and imported counts. These are diagnostic; acceptance requires decrypting known historical events.
- CryptoApi.storeSessionBackupPrivateKey(key: Uint8Array, version: string): Promise<void>. For a key received through a supported trusted-device sharing path; caller must validate the key/version.
- CryptoApi.getSessionBackupPrivateKey(): Promise<Uint8Array | null>. Highly sensitive; never display or log.
- CryptoApi.deleteKeyBackupVersion(version: string): Promise<void> and disableKeyStorage(): Promise<void> are destructive. Never use for ordinary logout or failed recovery.

### Verification UI

- VerificationRequest.accept(): Promise<void>.
- VerificationRequest.startVerification("m.sas.v1"): Promise<Verifier> for SAS/emoji. Do not pass QR methods to this method.
- VerificationRequest.generateQRCode(): Promise<Uint8ClampedArray | undefined>; only available when phase and peer capabilities permit it.
- VerificationRequest.scanQRCode(data: Uint8ClampedArray): Promise<Verifier>.
- Verifier.verify(): Promise<void> completes or rejects/cancels.
- For SAS, handle VerifierEvent.ShowSas and ShowSasCallbacks: display emoji/decimal values and call confirm() only after the user confirms both devices match; call mismatch() if not.
- For QR, handle display/scan/reciprocation callbacks according to SDK guidance. QR is asymmetric; do not assume both clients perform identical steps.
- Observe VerificationRequest.phase. Ready means accepted, not verified. Done means the verification protocol completed.

### Explicitly avoid

- restoreKeyBackupWithPassphrase: not in the current CryptoApi public method list for this SDK reference; older direct passphrase-to-backup-key paths are deprecated/non-standard. Use SSSS to protect the random backup key.
- isDehydrationSupported(): gates MSC3814 device dehydration only; it is not a prerequisite for room-key-backup restore.
- CryptoApi.resetEncryption(authUploadDeviceSigningKeys): destructive reset of cross-signing and key backup/SSSS state. Never routine recovery.
- disableKeyStorage(), deleteKeyBackupVersion(), setupNewSecretStorage: true and setupNewCrossSigning: true: destructive/reset controls.
- Legacy MatrixClient.crypto, legacy crypto-store inspection methods and undocumented Rust IndexedDB object stores.
- Custom cryptography or custom backup formats.

## 3. Staged implementation sequence

### Stage 0 — SDK/API spike and release gate

**SDK:** all APIs above; no production UI.

**Work:** install from lockfile with npm ci; inspect exact declaration files; create an isolated TypeScript proof that callback types compile; record SDK and WASM versions; verify the Synapse version supports required endpoints/UIA.

**Server:** disposable Synapse only.

**Failure:** stop if a method/type differs, docs do not match installed declarations, or Synapse lacks required support. Do not cast types to bypass compiler errors.

**Security:** no real account, recovery key or application change.

### Stage 1 — First-device eligibility and preflight

**SDK:** initRustCrypto(), getOwnDeviceKeys(), getCrossSigningStatus(), getSecretStorageStatus(), getKeyBackupInfo() and readiness methods are post-initialization APIs.

**UI:** explain first-time setup and recovery responsibility. Existing accounts with unknown crypto state must not be shown a button that silently resets anything.

**Server:** Matrix authentication and COVE lifecycle registry distinguish explicit enrollment from ordinary login. Synapse remains authoritative for canonical user/device identity.

**Failure:** if cross-signing/SSSS/backup already exists, do not run first-time bootstrap automatically. Enter recovery/continuity flow. Ambiguous state stops.

**Security:** blocked by the existing-device preflight issue in Section 4.

### Stage 2 — First-device cross-signing bootstrap

**SDK:** bootstrapCrossSigning({ authUploadDeviceSigningKeys }), then getCrossSigningStatus() and isCrossSigningReady().

**UI:** explain account-level trust. If Synapse requires UIA, show a clear re-authentication prompt. Do not send UIA payloads to analytics.

**Server:** SDK publishes public cross-signing keys through POST /_matrix/client/v3/keys/device_signing/upload and signatures through /keys/signatures/upload; UIA may be required. Device/key queries use /keys/query.

**Failure:** failed upload/UIA means setup incomplete. Never retry with setupNewCrossSigning: true.

**Security:** private signing keys stay in Rust crypto storage and SSSS, never COVE server or localStorage.

### Stage 3 — SSSS setup and recovery-key confirmation

**SDK:** configure cryptoCallbacks.getSecretStorageKey and optional cacheSecretStorageKey; call bootstrapSecretStorage({ createSecretStorageKey }); inspect getSecretStorageStatus() and isSecretStorageReady().

**UI:** explain the recovery key once. Prefer SDK-generated random key using createRecoveryKeyFromPassphrase() without a password. Display encodedPrivateKey locally with copy/print controls and no telemetry. Require local confirmation (re-entry) before returning the generated key to the SDK. No automatic clipboard read. Avoid screenshots/cloud notes.

**Server:** SDK writes SSSS key metadata/default-key pointer and encrypted secret account-data events. Raw key must never enter a COVE route.

**Failure:** cancellation means setup incomplete. If account-data writes partially succeed, inspect status and use an explicitly reviewed idempotent continuation; do not silently create a second default key.

**Security:** never persist key in localStorage, sessionStorage, COVE-controlled IndexedDB, lifecycle DB, logs, telemetry or crash reports. Cache only in memory for the active session. Keep key out of React server props and server actions.

### Stage 4 — Backup creation and trust

**Superseded:** do not use `resetKeyBackup()` to create the first backup. It has replacement semantics and the no-backup check/reset sequence is not atomic across devices. See [PHASE-2-RECOVERY-FOUNDATION-ASSESSMENT.md](PHASE-2-RECOVERY-FOUNDATION-ASSESSMENT.md). Backup creation remains blocked until a safe create-only operation or serialized protocol is demonstrated.

**UI:** show backup enabled/not enabled and attention state. Do not claim every historical session is backed up just because a version exists.

**Server:** SDK creates /room_keys/version and uploads encrypted session-key data via /room_keys/keys.

**Failure:** untrusted/mismatched backup stops use. Never call resetKeyBackup() automatically to repair a mismatch; it replaces the active backup and may strand old keys.

**Security:** backup ciphertext is server-side; decryption key is in SSSS. Counts/freshness are operational signals, not proof of completeness.

### Stage 5 — Backup monitoring and steady state

**SDK:** periodically re-check via checkKeyBackupAndEnable(), getActiveSessionBackupVersion() and getKeyBackupInfo(). Do not poll aggressively or invent a last-upload timestamp unsupported by SDK.

**UI:** simple states: Protected, Backup needs attention, Recovery unavailable.

**Server:** Synapse stores encrypted backup metadata and ciphertext. COVE health account gets no backup-content permissions.

**Failure:** if backup disappears/becomes untrusted, preserve local keys and alert user. Do not delete/replace automatically.

**Security:** encryption does not prevent server-side deletion or denial of service.

### Stage 6 — New-device enrolment

**SDK:** use approved COVE lifecycle enrolment to obtain a new Matrix device ID, then initRustCrypto() for that device. Configure SSSS callbacks before recovery.

**UI:** explicit Add this device action, device label and warning that verification/recovery is needed before older messages appear.

**Server:** lifecycle registry binds canonical Synapse identity to the server-issued device ID. Unknown IDs on ordinary login remain denied.

**Failure:** no usable COVE session if enrolment/registry fails. Provisional Synapse device cleanup must be idempotent. No fallback to old ID.

**Security:** password alone does not prove cryptographic trust.

### Stage 7 — SAS/QR verification

**SDK:** new device calls requestOwnUserVerification(); trusted device handles incoming request or calls requestDeviceVerification(userId, newDeviceId). Use accept(), SAS startVerification("m.sas.v1") or QR generateQRCode()/scanQRCode(), then Verifier.verify(). Inspect getDeviceVerificationStatus()/getUserVerificationStatus() after completion.

**UI:** show both device labels/IDs; display SAS or QR; require explicit human comparison/confirmation. Mismatch/cancel stops. Ready is not success; wait for Done.

**Server:** SDK uses /sync, /sendToDevice, /keys/query, /keys/signatures/upload and Matrix to-device verification events.

**Failure:** timeout/cancel/mismatch leaves device unverified. Do not call crossSignDevice() unless the intended device was genuinely verified and approved.

**Security:** no automatic confirmation.

### Stage 8 — Restore SSSS and historical room keys

**SDK:** recovery callback prompts for key. SDK validates SSSS using stored key metadata/MAC. Call bootstrapCrossSigning() without reset options to recover existing private cross-signing keys; inspect isCrossSigningReady(); call loadSessionBackupPrivateKeyFromSecretStorage(); call checkKeyBackupAndEnable() and verify trust/key match; call restoreKeyBackup({ progressCallback }). Record { total, imported }; sync and verify known old events.

**UI:** one recovery-key entry screen, no COVE server round trip. Show progress and distinguish wrong key, missing backup, untrusted backup, partial restore and complete restore.

**Server:** Matrix account-data endpoints provide encrypted SSSS blobs; room-key backup endpoints return encrypted backup entries. COVE must never receive recovery or backup private keys.

**Failure:** wrong key, absent secret, DecryptionKeyDoesNotMatchError, missing backup version or restore failure must not trigger new SSSS/cross-signing/backup creation. Preserve state and allow retry. Partial restore is not complete recovery.

**Security:** never claim complete restore from counts alone. Do not log callback args, recovery key, decoded bytes or backup private key.

### Stage 9 — Safe logout

**SDK:** stop Matrix sync/client and release COVE Web Lock. Use existing explicit logout route. Do not call clearStores(), disableKeyStorage() or deleteKeyBackupVersion().

**UI:** normal sign-out retains browser crypto state for next login unless user separately chooses browser data removal. Do not imply tab close revokes upstream token.

**Server:** Synapse /logout invalidates current access token only; clear COVE cookie; lifecycle record remains active.

**Failure:** clear local COVE session even if upstream logout fails, but report upstream status honestly. Never clear crypto store.

**Security:** local crypto storage persistence is required for ordinary restart continuity.

### Stage 10 — Device revocation/lost device

**SDK:** no local SDK call remotely erases stolen-device keys. Use Synapse authenticated device management (typically DELETE /_matrix/client/v3/devices/{deviceId}, UIA may be required) and COVE lifecycle tombstone. If trust root compromised, resetEncryption(authUploadDeviceSigningKeys) is a deliberate destructive account recovery operation, not routine revocation.

**UI:** distinguish COVE access blocked from Synapse device deletion confirmed. Warn copied keys/plaintext cannot be erased. Encryption reset needs explicit multi-step warning.

**Server:** commit COVE tombstone first, then request Synapse device deletion. Report upstream pending/failed/confirmed separately. Never reactivate old ID.

**Failure:** Synapse outage does not roll back COVE tombstone. No upstream success claim until confirmed.

**Security:** deletion prevents future server-side access but cannot retract decrypted content.

## 4. Critical existing-device continuity problem

### What the public API can tell us

After initRustCrypto():

- getCrossSigningStatus() reports public cross-signing keys, private keys cached locally and private keys in SSSS.
- getSecretStorageStatus() reports SSSS configuration/readiness and key validity information.
- isCrossSigningReady() and isSecretStorageReady() report readiness.
- getOwnDeviceKeys() returns public keys for the initialized device.
- getDeviceVerificationStatus() reports local/cross-signing trust for a known device.

None is documented as a non-mutating preflight proving that the original Rust IndexedDB store exists and contains the same private device keys before initialization.

### Why this matters

COVE currently obtains a stable device ID from localStorage and authenticates to Synapse with that ID before initRustCrypto(). If IndexedDB has been cleared but localStorage remains, the same device ID may be reused while Rust crypto must initialize fresh local state. If the homeserver accepts new device keys for that ID, continuity may be overwritten. A post-init getOwnDeviceKeys() check is too late to guarantee the original identity was preserved.

Cross-signing status is not a substitute: cross-signing keys are account-level and may be restored from SSSS when this device's Olm identity store was lost. SSSS readiness says nothing about local Olm session continuity. Successful initRustCrypto() does not prove old Megolm/Olm state survived.

### Classification and feasibility

| Case | Lifecycle registry | SDK pre-init proof | Safe result |
|---|---|---|---|
| Active device, intact original store | Active binding | No supported store integrity preflight | Block automatic reuse until supported proof/policy exists |
| Active device, missing/corrupt store | Active binding | No reliable pre-init distinction; init may create fresh state | Recovery-required; new device ID + backup restore |
| Genuinely new device | No binding; explicit enrolment requested | Explicit product flow, not inferred from missing localStorage alone | New-device enrolment |
| Revoked device | Durable tombstone | Registry lookup | Reject before Synapse login |

### Recommended safe design

1. Never use browser-supplied ID alone to decide a device is trusted.
2. Lifecycle registry remains authority for active/revoked bindings and explicit enrolment.
3. Until SDK-supported continuity exists, do not reuse an active ID when crypto-store continuity is uncertain. Require explicit new-device enrolment with a new ID and restore via SSSS+backup.
4. Retain local store and device ID for ordinary same-browser return, but do not claim this is fail-closed against partial storage deletion.
5. Ask SDK maintainers for a supported read-only store/identity attestation or documented open-existing-only mode.
6. A COVE sentinel/public-key fingerprint in localStorage is not proof: it may survive while crypto IndexedDB is cleared, be removed independently or be modified by same-origin script. Warning signal only.
7. Do not initialise the old device ID and then compare keys as primary control; initialization may already have created/published replacement keys.

This blocks seamless existing-device login pending SDK support or an approved product policy. New-device recovery can restore backed-up history but does not solve safe reuse of the old local device identity.

## 5. Family-friendly recovery UX

1. "This browser needs to be set up again."
2. Offer two clear paths: enter recovery key; or use another trusted device to verify this one.
3. Recovery key entry stays in browser memory. Use autocomplete=off, spellcheck=false, no analytics/session replay, no clipboard auto-read, no third-party scripts on the recovery screen, and mask after entry.
4. SDK callback returns selected key ID and Uint8Array; it never writes to persistent storage.
5. Wrong key: "That recovery key didn't unlock your backup. Check it and try again." No state reset.
6. Show "Restoring message history…" with SDK progress.
7. Explain some old messages may remain unavailable if their keys were never backed up/shared.

### Recovery key lost

- If another trusted device retains cross-signing private keys and backup decryption key, verify the new device and share/restore secrets through supported Matrix SDK flows. Then establish replacement SSSS and store existing secrets through a tested SDK procedure.
- If all trusted devices are gone and the recovery key is lost, SSSS-encrypted cross-signing and backup secrets cannot be decrypted. A new identity/backup can be created only through destructive reset; old backup/history may be permanently inaccessible.
- COVE support/admin cannot recover the recovery key; the server never possesses it.
- Do not present this as a Matrix password reset.

## 6. Lifecycle database relationship

cove_lifecycle stores policy records only: canonical Matrix user/device IDs, enrolment/revocation status, timestamps, actor/reason and append-only audit events. It controls COVE gateway admission.

It must not store SSSS recovery keys, private cross-signing keys, backup decryption keys, Megolm keys, Matrix passwords or access/refresh tokens. Active lifecycle status does not mean Matrix considers a device verified. Matrix SDK trust APIs/signatures remain authoritative. Recovery creates a new Matrix device ID and lifecycle row; revoked IDs remain tombstoned.

## 7. Real integration test plan

### Environment

- Disposable Synapse and PostgreSQL only; never family deployment.
- Exact matrix-js-sdk 45.4.0 and crypto-WASM 19.3.1 from lockfile.
- Actual Rust crypto WASM, browser IndexedDB and Web Crypto.
- Chromium separate profiles/contexts for Device A and Device B.
- Safari/macOS after Chromium passes; record OS/browser and storage behaviour.
- Physical iPhone is a later gate after native client is separately approved.
- No mocked crypto, fake backup endpoints or synthetic imported keys count as a pass.

### Essential acceptance test

1. Device A registers a disposable Synapse account and initializes Rust crypto.
2. A bootstraps cross-signing and SSSS; test harness holds recovery key only in protected test memory and confirms it can be re-entered.
3. A creates a private encrypted room and sends known messages across multiple Megolm sessions.
4. Wait for backup upload; confirm server backup version and non-zero session count.
5. Device B uses a completely fresh Chromium profile/new Matrix device ID, with no shared storage.
6. B authenticates and initializes Rust crypto; recovery key enters only through getSecretStorageKey.
7. B restores cross-signing secrets, calls loadSessionBackupPrivateKeyFromSecretStorage(), verifies backup trust and calls restoreKeyBackup({ progressCallback }).
8. B syncs the room and decrypts exact historical event IDs/plaintexts from A.
9. Assert actual decryption, restore counts, cross-signing state and verification state. Decryption of known events is decisive.

### Additional required tests

- Correct key, wrong key, whitespace/format errors, cancel at key prompt.
- Missing SSSS secrets, backup version/key, wrong backup key mismatch.
- Untrusted/unsigned metadata, tampered signature, corrupted/truncated/partial ciphertext.
- Backup unavailable/network outage; retry without reset.
- Device A restart with storage intact.
- Clear IndexedDB only while localStorage remains; prove app does not silently reuse old device ID.
- Clear all site storage; explicit new-device path; recover history.
- Revoked ID resubmission, cross-account reuse, concurrent login/enrolment/revocation.
- Synapse device deletion and old token invalidation; COVE tombstone retained if Synapse operation fails.
- Real SAS and QR flows including mismatch/cancel/timeout.
- Password change with/without logout_devices; crypto state remains separate.
- Messages before backup setup, upload lag/offline periods, room membership changes and key rotation.
- Safari/macOS restart, eviction, private mode, profile migration and site-data clearing.
- Compare total/imported counts and actual historical event decryption.

### Acceptance criteria

- Known historical ciphertext decrypts to exact plaintext on fresh Device B.
- Wrong key rejected without new trust roots or backup.
- Untrusted/mismatched backup not enabled/imported.
- Counts recorded but never used alone as proof.
- No recovery/backup private key enters COVE requests, logs, analytics, localStorage, sessionStorage or lifecycle DB.
- Revoked IDs cannot re-enter COVE; Synapse token/device invalidation independently verified.
- Missing keys explicitly reported as unrecoverable if no copy exists.
- Exact versions, browser versions, event IDs and redacted logs retained.

No tests were run in this planning phase.

## 8. Failure matrix

| Failure | Required behaviour |
|---|---|
| npm ci or API type spike fails | Stop; do not code against guessed signatures |
| UIA rejected/abandoned | No cross-signing success; preserve identity |
| SSSS partially succeeds | Show incomplete; no automatic key rotation |
| Recovery key incorrect | No import/reset; allow retry/cancel |
| Backup missing | Preserve local keys; explain absent history cannot be restored |
| Backup untrusted/key mismatch | Do not enable/import; preserve old backup/device |
| Restore partial | Report partial, never complete |
| Browser continuity unknown | Do not reuse old ID; new-device recovery |
| Lifecycle DB unavailable | Fail closed at gateway |
| Synapse deletion fails | COVE tombstone remains; upstream pending/failed |

## 9. Threat analysis

- Recovery-key theft can unlock SSSS secrets, including cross-signing keys and backup key. Use offline custody, memory-only callback, strict CSP and no session replay/third-party scripts on recovery page.
- Compromised COVE origin can capture recovery key at entry or decrypted content. HTTPS/tunnel alone does not protect against malicious delivered JavaScript.
- Homeserver compromise exposes encrypted account-data/backup blobs and metadata and can deny/delete/replace them. It should not directly decrypt soundly encrypted content without secrets.
- A stolen Matrix password can enrol an unverified device. Never auto-cross-sign it.
- Device deletion cannot erase copied keys/plaintext. Root-secret compromise may require destructive reset and sacrifice of old backup access.
- Backup freshness gaps mean sessions before setup/during upload failure may be absent. Do not promise complete history.
- Lifecycle DB compromise affects gateway admission, not Matrix signatures or key recovery.
- No forward-secrecy or post-compromise-security claim: backup deliberately retains old Megolm session keys.

## 10. Decisions before implementation

1. Approve exact SDK pin 45.4.0 and lockfile-driven npm ci validation.
2. Resolve active-device Rust IndexedDB continuity blocker with SDK-supported functionality or approve uncertain storage as new-device recovery.
3. Approve SSSS/recovery-key UX and custody guidance.
4. Approve cross-signing/UIA and partial existing-account setup policy.
5. Approve backup trust/health monitoring and no-auto-reset semantics.
6. Approve SAS/QR UX and recovery-key route when no other device exists.
7. Approve lifecycle enrolment/revocation integration separately.
8. Approve disposable Synapse version and test fixture.
9. Safari and physical iPhone remain later gates; iOS is out of scope.

## 11. References

### Locked package evidence
- package.json and package-lock.json (lockfileVersion 3).
- npm matrix-js-sdk 45.4.0: https://www.npmjs.com/package/matrix-js-sdk/v/45.4.0

### Official SDK API references
- CryptoApi: https://matrix-org.github.io/matrix-js-sdk/interfaces/crypto-api.CryptoApi.html
- CryptoCallbacks: https://matrix-org.github.io/matrix-js-sdk/interfaces/crypto-api.CryptoCallbacks.html
- BootstrapCrossSigningOpts: https://matrix-org.github.io/matrix-js-sdk/interfaces/crypto-api.BootstrapCrossSigningOpts.html
- CreateSecretStorageOpts: https://matrix-org.github.io/matrix-js-sdk/interfaces/crypto-api.CreateSecretStorageOpts.html
- GeneratedSecretStorageKey: https://matrix-org.github.io/matrix-js-sdk/interfaces/crypto-api.GeneratedSecretStorageKey.html
- KeyBackupRestoreOpts: https://matrix-org.github.io/matrix-js-sdk/interfaces/crypto-api.KeyBackupRestoreOpts.html
- KeyBackupRestoreResult: https://matrix-org.github.io/matrix-js-sdk/interfaces/crypto-api.KeyBackupRestoreResult.html
- VerificationRequest: https://matrix-org.github.io/matrix-js-sdk/interfaces/crypto-api.VerificationRequest.html
- Verifier: https://matrix-org.github.io/matrix-js-sdk/interfaces/crypto-api.Verifier.html
- UIAuthCallback: https://matrix-org.github.io/matrix-js-sdk/types/matrix.UIAuthCallback.html
- SDK v45.4.0 source tag: https://github.com/matrix-org/matrix-js-sdk/tree/v45.4.0

### Matrix specification
- Client-Server API: https://spec.matrix.org/v1.18/client-server-api/
- Cross-signing: https://spec.matrix.org/v1.18/client-server-api/#cross-signing
- Secret storage: https://spec.matrix.org/v1.18/client-server-api/#storage
- Server-side key backups: https://spec.matrix.org/v1.18/client-server-api/#server-side-key-backups
- Device management: https://spec.matrix.org/v1.18/client-server-api/#devices

**Approval gate:** documentation only. No application code, dependency, configuration, database, migration, secret or deployment has been changed. Do not implement until the open decisions and storage-continuity blocker are approved.

## Current authorised implementation progress — 20 December 2026

The project owner has authorised continuing the six scoped security tasks on this feature branch, subject to the existing safety restrictions: no merge to main, no production deployment or live database changes, no destructive crypto operations, no replacement of existing keys, no weakening of verification, and no speculative dependency changes.

### Completed in this batch

- Corrected logout sequencing in `src/app/inbox.tsx`: stop the Matrix client, await the server logout request, then release the account-scoped browser lock in `finally`.
- Warn the user when server-side logout/revocation cannot be confirmed, then return to sign-in.
- Local ESLint passed with zero errors and three image-optimisation warnings.
- Production build passed with a deliberately unreachable local DATABASE_URL; no database was contacted.
- Chromium Web Locks regression test had previously passed locally on macOS/Brave.

### Still open

- No supported read-only pre-init SDK check proves that Rust crypto IndexedDB contains the expected identity.
- Missing local device ID remains ambiguous between first enrolment and lost browser storage. Do not silently create a replacement for an existing account.
- Logout runtime behaviour against Synapse and simultaneous tabs is not tested.
- Lifecycle database migrations and the disabled runtime integration exist; production login enforcement remains disabled. Cross-signing bootstrap, SSSS setup, encrypted room-key backup/recovery and SAS/QR recovery flows remain unimplemented.
- Browser restart, IndexedDB persistence, Safari/iOS and real disposable Synapse integration remain untested.

This update records the current work status; it does not authorise destructive recovery, production deployment, live database changes or weakening any security gate.
