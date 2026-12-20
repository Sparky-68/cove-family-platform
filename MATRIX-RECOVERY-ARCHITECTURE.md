# COVE Matrix encryption recovery architecture

**Status: investigation and proposal only — not implemented or tested.**  
**SDK target:** matrix-js-sdk 45.4.0. The repository declares ^45.4.0 in package.json. package-lock.json (lockfileVersion 3) resolves matrix-js-sdk exactly to 45.4.0 and @matrix-org/matrix-sdk-crypto-wasm to 19.3.1. The manifest is still a range, so exact pinning is recommended. See RECOVERY-IMPLEMENTATION-PLAN.md.

## Recommendation

Adopt the established Matrix model: cross-signing + Secure Secret Storage (SSSS) + signed encrypted room-key backup, implemented by the matrix-js-sdk Rust crypto backend. Do not build a COVE key vault or custom cryptographic protocol.

Cross-signing establishes an account-level trust identity across devices. SSSS stores private cross-signing keys and the room-key-backup decryption key encrypted under a user-held recovery key. The homeserver stores encrypted room-session keys, not plaintext message keys. A new device unlocks SSSS, validates the backup, restores room keys, and verifies/cross-signs its device. Recovery only covers sessions whose keys were actually backed up or securely transferred.

Never silently create replacement SSSS/cross-signing keys or a new backup when recovery fails. Resetting encryption creates a new trust identity; it does not restore old history.

## 1. Current COVE state and SDK version caveat

Current COVE calls initRustCrypto() with browser IndexedDB by default. It retrieves own device keys but does not configure SSSS callbacks, bootstrap cross-signing, create/check a room-key backup, expose recovery UI or restore backup keys. Login currently supplies a stable browser-generated device ID.

The package manifest uses ^45.4.0, not an exact pin, and no package lockfile was present. The public API names below are documented by matrix-js-sdk. Before implementation, pin the exact reviewed SDK version and commit a lockfile; compile against its actual TypeScript declarations and inspect the corresponding v45.4.0 source tag. Do not infer exact installed code from a semver range.

No undocumented Rust IndexedDB internals are used in this design.

## 2. Key types — distinct roles

| Material | Purpose | Location |
|---|---|---|
| Matrix device keys (Olm identity, device Ed25519/Curve25519) | Identify one client device and establish Olm sessions | Private part in that device's Rust crypto store; public part on homeserver |
| Cross-signing master key | Account-level identity anchor | Public key on homeserver; private key on trusted device and encrypted in SSSS |
| Self-signing key (SSK) | Signs the user's own device keys | Private key on trusted device/SSSS; public key on homeserver |
| User-signing key (USK) | Signs other users' master keys | Private key on trusted device/SSSS; public key on homeserver |
| SSSS recovery key | Encrypts/decrypts account secrets stored in Matrix account data | Held by user; encrypted secret blobs and key metadata on homeserver |
| Megolm room-session key | Decrypts messages in one room encryption session | Device crypto store; optionally encrypted in room-key backup |
| Backup decryption key | Decrypts server-side room-key backup | Device crypto store and, when configured, encrypted in SSSS as m.megolm_backup.v1 |
| Matrix password/access token | Account/session authentication | Homeserver/client session; not an encryption recovery key |

A successful Matrix password login does not imply that a device can decrypt old messages.

## 3. Cross-signing and device trust

Matrix cross-signing uses three Ed25519 keypairs:
- Master signing key: the account identity anchor.
- Self-signing key: signs the user's own device keys.
- User-signing key: signs other users' master keys.

The homeserver publishes public keys and signatures. Private cross-signing keys stay on trusted devices and/or encrypted in SSSS. A device signed by the trusted self-signing key can be recognized as belonging to that Matrix identity.

### Public SDK APIs

- MatrixClient.getCrypto(): public CryptoApi after initRustCrypto().
- CryptoApi.bootstrapCrossSigning({ authUploadDeviceSigningKeys }): create/publish keys when absent; can recover private keys from SSSS. UIA callback completes required homeserver authentication.
- CryptoApi.isCrossSigningReady(): checks cross-signing is enabled/trusted and private keys are locally cached or available through SSSS.
- CryptoApi.getCrossSigningStatus(): reports public keys present, private keys cached locally and private keys stored in SSSS.
- CryptoApi.getCrossSigningKeyId(type?): returns a key ID only when matching public/private material is available locally.
- CryptoApi.getDeviceVerificationStatus(userId, deviceId) and getUserVerificationStatus(userId): inspect SDK trust state.
- CryptoApi.crossSignDevice(deviceId): signs one of the user's own devices. SDK explicitly warns to call only after genuine device verification.
- CryptoApi.requestOwnUserVerification(): new device asks the user's other devices to verify it.
- CryptoApi.requestDeviceVerification(userId, deviceId): existing device asks to verify a specific device.
- VerificationRequest.accept(), startVerification("m.sas.v1"), generateQRCode(), scanQRCode(data), and returned Verifier.verify(): supported SAS/QR verification workflow. Follow request phases and user confirmations; sending or accepting a request alone does not complete verification.

Do not automatically trust every device that authenticates with the account password. A malicious device enrolled with a stolen password must not be cross-signed without user verification or recovery of the established cross-signing identity.

### Relevant Matrix endpoints

- POST /_matrix/client/v3/keys/device_signing/upload — publish cross-signing public keys; may require User-Interactive Authentication.
- POST /_matrix/client/v3/keys/query — query device and cross-signing public keys.
- POST /_matrix/client/v3/keys/signatures/upload — publish signatures.
- GET /_matrix/client/v3/devices and GET /_matrix/client/v3/devices/{deviceId} — authenticated device listing/details.
- Verification uses to-device messages and/or room events (m.key.verification.*), delivered through /sync and sent through /sendToDevice. The SDK should manage this protocol.

## 4. Secure Secret Storage (SSSS)

SSSS stores encrypted secrets in Matrix account data. The homeserver stores encrypted blobs and metadata, not plaintext secrets. Key metadata is stored under account-data event type m.secret_storage.key.<keyId>; the default-key pointer is m.secret_storage.default_key. Encrypted secrets are stored under their own account-data event names. The standard algorithm is m.secret_storage.v1.aes-hmac-sha2.

Relevant secrets:
- m.cross_signing.master
- m.cross_signing.self_signing
- m.cross_signing.user_signing
- m.megolm_backup.v1

The recovery key is the user-held SSSS encryption key. It is distinct from the Matrix password. Key metadata includes algorithm and optional passphrase derivation parameters and may include an IV/MAC validation check. When present, the MAC lets the client reject an incorrect key. If validation metadata is absent, do not treat the key as proven correct merely because no MAC check is available.

### Public SDK APIs

- CryptoApi.createRecoveryKeyFromPassphrase(password?): generate a random recovery key when omitted, or derive one from a user passphrase using Matrix-defined PBKDF2 metadata. Returns GeneratedSecretStorageKey with privateKey, encodedPrivateKey and optional keyInfo.
- CryptoApi.bootstrapSecretStorage({ createSecretStorageKey, setupNewKeyBackup?, setupNewSecretStorage? }): create SSSS if absent, set key metadata/default key, store known cross-signing private keys and store the backup decryption key when available. setupNewSecretStorage is a reset option, not routine recovery.
- CryptoCallbacks.getSecretStorageKey({ keys }, name): ask user for recovery key/passphrase and return [keyId, Uint8Array] or null. Never log or persist the key.
- CryptoCallbacks.cacheSecretStorageKey(keyId, keyInfo, key): optional temporary in-memory cache callback. Clear on logout/session teardown; never store in localStorage, sessionStorage, COVE database, analytics or logs.
- CryptoApi.getSecretStorageStatus() / isSecretStorageReady(): inspect SSSS status/readiness.
- CryptoApi.loadSessionBackupPrivateKeyFromSecretStorage(): load m.megolm_backup.v1 into the crypto store after unlocking SSSS.
- CryptoApi.disableKeyStorage(): destructive; deletes the current backup and SSSS data. Never call during normal logout or recovery error handling.

### Passphrase semantics

The passphrase is an alternative input from which the SSSS key is derived using the salt and PBKDF2 parameters stored in Matrix key metadata. It is not the Matrix login password. Prefer a random recovery key over a human-selected passphrase, which may be weak or reused. If passphrase entry is offered, SDK validation must fail closed on mismatch.

The current public CryptoApi lists createRecoveryKeyFromPassphrase; it does not list restoreKeyBackupWithPassphrase. Older SDK API material describes direct passphrase-to-backup-key restore as deprecated because that is not the Matrix-standard recovery design. COVE should protect a random backup key with SSSS rather than invent a separate direct passphrase backup scheme.

## 5. Encrypted room-key backup

Matrix room-key backup is per-user server-side storage of encrypted Megolm session keys. It does not upload plaintext message content or raw room keys. The client creates a backup version with public auth_data describing the backup algorithm/key. The private backup decryption key stays with the user/device and should be stored in SSSS as m.megolm_backup.v1.

### Public SDK APIs

- CryptoApi.checkKeyBackupAndEnable(): fetch current backup, verify trust and enable only if trusted; null means no backup.
- CryptoApi.getKeyBackupInfo(): latest known backup metadata.
- CryptoApi.isKeyBackupTrusted(info): verify backup signature/trust and key match.
- CryptoApi.resetKeyBackup(): create a new backup version and, if SSSS is configured, store its decryption key there. This replaces the active backup; not a casual repair button.
- CryptoApi.getActiveSessionBackupVersion(): active automatic backup version or null.
- CryptoApi.restoreKeyBackup({ progressCallback }): download and restore full backup after private key and version are in the crypto store; returns { total, imported }.
- CryptoApi.loadSessionBackupPrivateKeyFromSecretStorage(): restore backup key from SSSS.
- CryptoApi.storeSessionBackupPrivateKey(key, version): store a backup key received through a supported trusted path; never accept arbitrary browser input as trusted.
- CryptoApi.getSessionBackupPrivateKey(): returns sensitive local backup key; never display/log it.
- CryptoApi.deleteKeyBackupVersion(version): destructive deletion; require explicit confirmation.
- CryptoApi.exportRoomKeys() / exportRoomKeysAsJson() and importRoomKeys() / importRoomKeysAsJson(): supported manual key export/import. Export data is highly sensitive and must be encrypted before writing/transferring. Prefer automatic Matrix backup for normal use.

### Matrix backup endpoints

- POST /_matrix/client/v3/room_keys/version — create backup version.
- GET /_matrix/client/v3/room_keys/version — discover latest backup.
- GET /_matrix/client/v3/room_keys/version/{version} — retrieve version metadata.
- PUT /_matrix/client/v3/room_keys/keys and per-room/session variants — upload encrypted session key data.
- GET /_matrix/client/v3/room_keys/keys and per-room/session variants — retrieve encrypted session key data.
- DELETE /_matrix/client/v3/room_keys/version/{version} — delete backup version.
- DELETE /_matrix/client/v3/room_keys/keys and variants — delete selected key data.

The SDK owns backup encryption, signatures, trust checks, upload, download and import. COVE must not implement the backup format or cryptography. Backup auth_data must be validated against trusted cross-signing/device material or a public key derived from a trusted private key. A compromised homeserver can delete, withhold, replay or corrupt backup data; it cannot decrypt soundly encrypted backup contents without the private key.

## 6. Recovery scenarios

### A. Browser closes/reopens; same profile and origin retained

Rust crypto IndexedDB and device ID remain. initRustCrypto() reopens local state; sync resumes with existing Olm/Megolm state. SSSS recovery normally is not needed.

**Historical messages:** yes, to the extent local crypto storage still contains their keys.

### B. Browser storage cleared/evicted

Treat as a new device, not a continuation of the old device ID. Explicitly enroll a new server-issued Matrix device ID. Initialize Rust crypto, prompt through getSecretStorageKey, unlock SSSS, restore cross-signing private keys and load m.megolm_backup.v1. Validate backup trust, call restoreKeyBackup(), then verify/cross-sign the new device. Re-sync and prove known historical events decrypt.

**Historical messages:** recoverable only for sessions whose keys were backed up or securely shared. Never-backed-up keys unavailable elsewhere cannot be recreated.

### C. Mac replaced

Same as browser storage loss unless a secure browser profile migration genuinely preserves the crypto store. Do not assume it does. New Mac/browser device is enrolled and verified; restore the backup.

**Historical messages:** same limits as scenario B.

### D. iPhone replaced

Future native client must use the same Matrix cross-signing, SSSS and room-key-backup model, with recovery secrets protected by platform secure storage (Keychain). This is a future requirement only; no native work is authorized here.

**Historical messages:** recoverable only if backup/SSSS or another trusted device is available and the future client implements these Matrix protocols.

### E. Second device added while first trusted device remains

New device enrols with a new ID and calls requestOwnUserVerification(). Existing device confirms the request and completes SAS or QR verification. The trusted device signs the new device and can share backup secrets through Matrix's verified-device secret-sharing path. New device restores the backup and confirms cross-signing/SSSS readiness.

Alternative: user enters recovery key/passphrase on new device; SDK restores SSSS secrets and backup. Do not create new cross-signing keys when established keys can be recovered.

**Historical messages:** yes for backed-up/shared sessions.

### F. Device lost or stolen

Use another trusted device or secure administrative process to delete the device with DELETE /_matrix/client/v3/devices/{deviceId} (UIA may be required), and create the COVE lifecycle tombstone. Review whether cross-signing private keys or recovery key may have been exposed. Device deletion invalidates server-side access but cannot erase keys copied locally or plaintext already decrypted.

If the trust root itself may be compromised, use the SDK reset path only after understanding consequences. CryptoApi.resetEncryption(authUploadDeviceSigningKeys) resets cross-signing, deletes existing backup versions and SSSS, then creates a new backup. It breaks prior trust continuity and does not restore old keys. Rotate room sessions/membership as appropriate; removal cannot protect messages already decrypted by the lost device.

**Historical messages:** remaining trusted devices/backups retain access. A thief with copied Megolm keys may retain access to past sessions. Revocation cannot make learned plaintext secret again.

### G. Matrix password changed

Password change affects account authentication, not cross-signing, SSSS, device identity or room keys. Existing sessions may remain valid unless the account-management operation explicitly logs out devices. Verify Synapse logout_devices semantics and revoke unwanted sessions. Do not regenerate crypto keys because a password changed.

**Historical messages:** yes if local crypto state or SSSS+backup remains intact. Password reset cannot restore lost keys.

### H. SSSS recovery key lost

If another trusted device retains private cross-signing keys and backup decryption key, verify the new device and transfer/share secrets; then establish replacement SSSS and store the secrets using supported SDK flows. If all trusted devices are gone and the recovery key/passphrase is lost, encrypted SSSS secrets cannot be decrypted. A reset creates a new trust identity but cannot recover the old backup key.

**Historical messages:** only if another trusted device retains room keys or another valid copy of the backup decryption key exists. If the only backup key is inaccessible inside SSSS, the backup is effectively unrecoverable.

### I. Backup unavailable, corrupted or untrusted

- Network outage: retry; do not reset/delete the backup.
- Backup version missing (404): no restore from that version; check another trusted device/local key store/export.
- Backup signature/trust failure: do not import; investigate replacement or signing identity change.
- Wrong recovery key: SSSS MAC validation should reject it when present. Import nothing; do not create replacement keys/backup automatically.
- Corrupted/partial backup: SDK may fail or import fewer keys. Report counts and failures; retain source backup and trusted device; never claim complete recovery.
- Backup deleted by server: restore only if another trusted device/export retains the missing keys.

**Historical messages:** only if the relevant session key is present in a valid backup or on another trusted device.

## 7. Security assessment

### Recovery-key handling
The recovery key is a high-value account secret. Display once during setup, require confirmation that it was saved, provide offline copy/print guidance, and warn against screenshots, cloud notes or sharing in family chat. Never send it to COVE servers, logs, analytics, crash reports or support. Do not persist it in browser storage. Any callback cache must be short-lived and cleared on logout/timeout. A passphrase is more memorable but may be guessable/reused; prefer a random recovery key.

### Server compromise
A homeserver attacker can read encrypted SSSS and backup blobs, account metadata, device lists and traffic metadata. Proper client-side encryption should prevent direct plaintext access without secrets, but the server can delete/withhold/replace data, disrupt verification or replay stale metadata. A compromised COVE web origin/tunnel can capture a recovery key when entered or exfiltrate decrypted content. Trusted code delivery is therefore critical.

### Malicious enrolment
A stolen Matrix password can enrol an unverified device. Cross-signing must not automatically trust every password-authenticated device. Require user verification or recovery of the established cross-signing identity. A lifecycle registry row is not cryptographic proof.

### Backup authenticity/integrity
Verify backup auth_data using trusted cross-signing/device material or a public key derived from a trusted private key. Require SDK trust and key-match checks before enable/restore. Server can still withhold or corrupt ciphertext. Restore counts alone do not prove correct recovery; tests must decrypt known historical messages.

### Revocation and rotation
Device deletion stops future authenticated use at the homeserver but cannot erase local keys or plaintext. If device private cross-signing keys or SSSS key are exposed, deletion alone is insufficient. Reset the compromised trust root with supported Matrix SDK flows, verify devices afresh and re-establish backup. Resetting can make old backup inaccessible unless the old backup key remains with a trusted device.

### No forward-secrecy claim
Room-key backup deliberately preserves old Megolm session keys. Cross-signing and SSSS are trust/recovery mechanisms, not forward secrecy or post-compromise security. They do not erase historical key material already delivered to devices.

## 8. Relationship to cove_lifecycle

The proposed cove_lifecycle database is a policy/control-plane registry only. It stores canonical Matrix user/device IDs, enrollment/revocation status, timestamps and audit events. It decides whether COVE gateway login/enrollment is permitted.

It must not store cross-signing private keys, SSSS recovery keys, backup decryption keys, Megolm room keys, passwords, access tokens or recovery secrets. An active registry row does not mean the device is cryptographically trusted. Matrix remains authoritative for cross-signing, signatures, verification, SSSS and backup.

On revocation, COVE tombstones the device and requests Synapse deletion. The tombstone blocks COVE gateway login; Synapse deletion invalidates upstream sessions. Neither retroactively removes keys from the device. Recovery creates a new Matrix device ID and lifecycle row; never reactivate a revoked ID.

The registry does not attest Rust crypto IndexedDB contents. SSSS+backup provides supported key recovery after local storage loss, but COVE still needs explicit enrollment and end-to-end tests before claiming successful recovery.

## 9. Real integration test plan

No mocked crypto, mocked backup responses or fake keys count as passing evidence.

### Environment
- Pin exact matrix-js-sdk version and lockfile; record package integrity hash.
- Disposable Synapse + PostgreSQL, isolated from family deployment; no real accounts/data.
- Actual matrix-js-sdk Rust crypto WASM and real IndexedDB.
- Chromium with separate browser profiles/contexts for devices.
- Safari/macOS manual or WebDriver coverage when available.
- Physical iPhone is a later platform gate only; no iOS development in this phase.
- Redact secrets from logs and CI artifacts.

### Required scenarios
1. Bootstrap disposable account; init Rust crypto; bootstrap SSSS and cross-signing; verify isSecretStorageReady() and isCrossSigningReady().
2. Create/check backup; verify backup metadata trust and active version.
3. Create encrypted room and send known historical messages across multiple Megolm sessions; wait for backup upload completion; record event IDs and expected plaintext.
4. Fresh browser profile/new device: enter recovery key through callback, restore SSSS and backup key, check backup trust, call restoreKeyBackup({ progressCallback }), sync and assert known historical event IDs decrypt to exact plaintext.
5. Real second-device SAS and QR verification; assert both sides complete and SDK trust state updates.
6. Wrong recovery key: expect validation/decryption failure; assert no replacement cross-signing identity, SSSS or backup and no plaintext recovery.
7. Missing/corrupt backup: assert failure/partial status; existing source device keys remain usable.
8. Alter backup metadata/signature in disposable environment: assert backup is not enabled/imported as trusted.
9. Clear browser IndexedDB/localStorage: explicit new-device flow, restore old history via SSSS+backup, and assert revoked device ID cannot be reused through COVE.
10. Password change with and without logout_devices: crypto identity/backup unchanged; session revocation matches Synapse behaviour.
11. Delete lost device through Synapse and COVE tombstone: old gateway login rejected, old Synapse token rejected, remaining trusted device still decrypts history.
12. Test pre-backup messages, upload-in-progress, offline periods, room membership changes and keys never shared to device; document expected unrecoverable gaps.
13. Browser restart/crash with storage intact: same device ID, cross-signing state and room keys persist.
14. Safari/macOS repeat reload, storage eviction, private browsing, profile migration and recovery entry.
15. Compare SDK total/imported counts, restored session IDs and actual historical event decryption; counts alone are insufficient.

### Acceptance criteria
- Known historical ciphertext decrypts on a genuinely fresh profile after recovery.
- Wrong recovery key fails without mutating trust roots or deleting/resetting backup.
- Untrusted backup metadata is not enabled/imported.
- New device is not cross-signed until user verification or recovery of established cross-signing identity.
- No secret enters COVE database, localStorage/sessionStorage, logs or CI artifacts.
- Revoked device cannot re-enter COVE; Synapse token/device invalidation independently verified.
- Missing keys produce explicit unrecoverable-history status.
- Suite runs against pinned SDK, real Synapse and real Rust crypto with exact versions recorded.

No such suite was run during this investigation.

## 10. Data flows

### Initial setup
    Trusted browser        Matrix SDK                 Synapse
         | initRustCrypto() |
         | bootstrapSecretStorage() |
         | createRecoveryKeyFromPassphrase() |
         | show recovery key; user confirms offline storage |
         | bootstrapCrossSigning(UIA) -----------> device_signing/upload
         |                                        account_data SSSS metadata/secrets
         | resetKeyBackup() --------------------> room_keys/version
         |                                        encrypted room_keys/keys uploads
         | checkKeyBackupAndEnable()
         | isSecretStorageReady/isCrossSigningReady

### Fresh-device recovery
    New browser             Matrix SDK                Synapse
         | new device login |
         | initRustCrypto() |
         | fetch account data / backup metadata |
         | prompt recovery key/passphrase |
         | getSecretStorageKey callback |
         | decrypt SSSS; restore cross-signing secrets |
         | loadSessionBackupPrivateKeyFromSecretStorage()
         | checkKeyBackupAndEnable()/isKeyBackupTrusted()
         | restoreKeyBackup() --------------------> GET room_keys/keys
         | <---------------- encrypted backup data
         | SDK decrypts/imports keys locally
         | verify/cross-sign new device
         | sync and decrypt historical events

## 11. Implementation gates / open decisions

1. Keep matrix-js-sdk pinned exactly to 45.4.0 and preserve the reviewed lockfile; repeat declaration checks before any SDK upgrade.
2. Confirm Synapse version supports all required Matrix endpoints and UIA flows.
3. Support both trusted-device verification and recovery-key route; recovery key is essential when the only device is lost.
4. Design recovery-key display, confirmation and offline storage UX without sending the key to server components.
5. Define backup freshness/health status and alert users if backup uploads fail or no trusted backup exists.
6. Design explicit SSSS/cross-signing reset UX with warnings that old trust/history may be lost.
7. Integrate COVE lifecycle enrollment/revocation separately.
8. Complete disposable Synapse + Chromium tests before implementation approval.
9. Safari/macOS and physical iPhone remain separate acceptance gates.

## 12. References

### Matrix JS SDK public API and source
- CryptoApi: https://matrix-org.github.io/matrix-js-sdk/interfaces/crypto-api.CryptoApi.html
- CryptoCallbacks: https://matrix-org.github.io/matrix-js-sdk/interfaces/crypto-api.CryptoCallbacks.html
- CreateSecretStorageOpts: https://matrix-org.github.io/matrix-js-sdk/interfaces/crypto-api.CreateSecretStorageOpts.html
- GeneratedSecretStorageKey: https://matrix-org.github.io/matrix-js-sdk/interfaces/crypto-api.GeneratedSecretStorageKey.html
- BootstrapCrossSigningOpts: https://matrix-org.github.io/matrix-js-sdk/interfaces/crypto-api.BootstrapCrossSigningOpts.html
- VerificationRequest: https://matrix-org.github.io/matrix-js-sdk/interfaces/crypto-api.VerificationRequest.html
- Verifier: https://matrix-org.github.io/matrix-js-sdk/interfaces/crypto-api.Verifier.html
- KeyBackupRestoreOpts: https://matrix-org.github.io/matrix-js-sdk/interfaces/crypto-api.KeyBackupRestoreOpts.html
- KeyBackupRestoreResult: https://matrix-org.github.io/matrix-js-sdk/interfaces/crypto-api.KeyBackupRestoreResult.html
- SDK v45.4.0 source tag: https://github.com/matrix-org/matrix-js-sdk/tree/v45.4.0
- SDK README at v45.4.0: https://github.com/matrix-org/matrix-js-sdk/blob/v45.4.0/README.md
- CryptoApi source at v45.4.0: https://github.com/matrix-org/matrix-js-sdk/blob/v45.4.0/src/crypto-api/index.ts
- Rust crypto implementation at v45.4.0: https://github.com/matrix-org/matrix-js-sdk/blob/v45.4.0/src/rust-crypto/rust-crypto.ts

### Matrix specification
- Client-Server API v1.18: https://spec.matrix.org/v1.18/client-server-api/
- Cross-signing: https://spec.matrix.org/v1.18/client-server-api/#cross-signing
- Secret storage: https://spec.matrix.org/v1.18/client-server-api/#storage
- Passphrase derivation: https://spec.matrix.org/v1.18/client-server-api/#deriving-keys-from-passphrases
- Server-side key backups: https://spec.matrix.org/v1.18/client-server-api/#server-side-key-backups
- Device management: https://spec.matrix.org/v1.18/client-server-api/#devices

**Approval gate:** proposal only. No COVE code, dependency, config, database, migration, secret or deployment has been changed. Do not implement until recovery UX, trust policy, SDK pin, backup lifecycle and integration test plan are approved.


## SDK version and implementation-plan correction

The repository does contain package-lock.json. It resolves matrix-js-sdk 45.4.0 and @matrix-org/matrix-sdk-crypto-wasm 19.3.1; package.json still declares ^45.4.0. The earlier statement that no lockfile existed was incorrect. See RECOVERY-IMPLEMENTATION-PLAN.md for the lockfile evidence, public API signatures, stage sequence and validation limitations.

The earlier draft also incorrectly associated isDehydrationSupported() with room-key-backup restore. It is only a gate for MSC3814 device dehydration; it is not required for CryptoApi.restoreKeyBackup(). The SDK API exposes restoreKeyBackup(opts?: KeyBackupRestoreOpts): Promise<KeyBackupRestoreResult>, where the result includes total and imported counts.

No local npm ci or TypeScript declaration check was run. Documentation/API references were reviewed, but exact installed declarations must be confirmed by the implementation spike before coding.


## Implementation progress update — 20 December 2026

The SDK dependency is now exactly pinned at 45.4.0, with Crypto WASM 19.3.1 retained. Local compile-only API checks, full ESLint and production build have passed; see STAGE-0-SDK-VERIFICATION.md for the precise scope and limitations. The browser Web Locks regression test passed on macOS/Brave. Logout sequencing has been adjusted so the browser lock is not released until the server logout request resolves. These checks do not prove runtime crypto persistence, Synapse revocation or recovery.

The primary blocker remains unresolved: there is no supported read-only pre-initialisation API to attest that an existing Rust crypto IndexedDB store contains the expected identity. A missing local device ID cannot safely be treated as proof of first-time enrolment. No recovery keys, existing crypto stores, lifecycle database or production services have been changed.
