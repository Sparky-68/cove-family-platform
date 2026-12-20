# COVE encrypted browser crypto storage migration plan

**Decision: NO-GO for migrating existing stores now.** Preserve the current default-prefix IndexedDB stores unchanged. The installed supported SDK surface does not provide a demonstrated operation to re-encrypt or move an existing Rust crypto store while preserving its exact Matrix device identity and offering an interruption-safe rollback. Do not set `storagePassword`, `storageKey`, or a new prefix for existing users until a disposable end-to-end migration proves otherwise and receives a separate review.

This is a design-only document. No runtime crypto, Matrix account, database, deployment, dependency, identity, recovery key, or encrypted history was changed.

## 1. Installed SDK findings

Verified in the workspace and lockfile:

- `matrix-js-sdk`: **45.4.0**
- `@matrix-org/matrix-sdk-crypto-wasm`: **19.3.1**

The manifest/lockfile versions were not changed. Relevant declarations are in `node_modules/matrix-js-sdk/lib/client.d.ts`, `node_modules/matrix-js-sdk/lib/crypto-api/index.d.ts`, `node_modules/matrix-js-sdk/lib/crypto-api/keybackup.d.ts`, and `node_modules/@matrix-org/matrix-sdk-crypto-wasm/pkg/matrix_sdk_crypto_wasm.d.ts`.

The public `MatrixClient.initRustCrypto()` options support persistent IndexedDB (default), `storagePassword`, a 32-byte `storageKey`, and `cryptoDatabasePrefix`. Without either encryption option, the SDK store is unencrypted at rest. A storage password/key must remain the same when reopening that encrypted store. The SDK/WASM owns the password KDF; COVE must not implement one. The API describes PBKDF work for passphrase store opens, but does not define an app-level wrong-key recovery or in-place conversion contract.

The public SDK migration support is for **legacy crypto-store to Rust crypto** migration using legacy store inputs (`cryptoStore`/pickle key and Rust migration routines). COVE already uses Rust crypto. That is not a Rust-store-to-encrypted-store migration. Rust WASM migration methods that import base data, Olm sessions, or Megolm sessions into a Rust store are not a supported full-store cloning/re-encryption workflow for this existing application.

The public `CryptoApi.exportRoomKeys()` / `exportRoomKeysAsJson()` and corresponding import methods transfer room-session keys. They do not expose an export/import of the full Rust store or private Olm device identity. Re-importing room keys into another client therefore cannot prove preservation of the existing device identity, Olm sessions, cross-signing trust cache, account/device association, or all crypto-store state. Room-key export also creates highly sensitive key material that needs a separate design; it is not an acceptable silent store migration.

### Existing unencrypted store conversion

There is no supported API documented as “encrypt this existing Rust store in place,” no transaction/atomic swap contract, and no public full-store clone API. Setting a password/key against an existing default-prefix database has unverified behavior; do not infer that this encrypts the existing database safely. Choosing a new prefix points at a different store. Opening a second client/store during migration is also unsafe if both clients use the same IndexedDB: SDK declarations warn that multiple clients connected to the same IndexedDB can corrupt state and cause decryption failures.

Accordingly, these questions are **not proven safe** by the installed SDK surface:

- whether an existing unencrypted Rust store can be encrypted in place;
- whether the same private device identity can be copied to a second encrypted store;
- whether such a migration is atomic or interruption-safe;
- whether a partial migration leaves the source fully usable;
- whether an incorrect key leaves the store unchanged and gives an error suitable for COVE to distinguish from corruption.

The `StoreHandle` API requires the same key/password for an encrypted store. It is reasonable to expect a wrong secret to prevent useful opening/decryption, but this plan does not claim an exact error or non-mutation guarantee without runtime testing. COVE must preserve the original store and stop on any open/migration error.

## 2. Existing COVE behavior and isolation

`src/app/messenger.ts` calls `initRustCrypto()` without encryption arguments or a prefix. The SDK default prefix is shared by Matrix clients on this origin. The stable COVE Matrix device ID is stored separately in localStorage. These values do not prove that the device ID and Rust store still refer to the same crypto identity.

The current Web Lock is account-scoped. The SDK warns against concurrent MatrixClient instances on the same IndexedDB; two accounts can acquire different locks while both use the default prefix. Do not claim safe concurrent multi-account use. A global lock would reduce simultaneous clients but would not isolate sequential account stores, distinguish an old store from a missing store, or coordinate with already-open tabs running older code. It is not a complete account-isolation solution.

`cryptoDatabasePrefix` is supported for separate stores, but changing the existing default prefix would cause existing users to open an empty/new store. That can initialize a replacement crypto identity while the browser reuses its old Matrix device ID. Keep current prefix behavior for existing installs. A new prefix is only suitable after a proven migration or a separately explicit new-device/recovery flow.

## 3. Storage key management design

### User-entered store passphrase

The least platform-dependent future option is a user-entered local store passphrase supplied to `storagePassword` on every client initialization. Let the SDK perform its documented KDF. Keep the passphrase only in memory for the open session and clear references on teardown. Never store it in localStorage, sessionStorage, IndexedDB, logs, telemetry, cookies, URL parameters, or the COVE database.

This option has material usability/recovery constraints: users must remember/re-enter it after restart; a lost passphrase can make that local store inaccessible; changing it requires a supported store re-encryption operation that has not been demonstrated. Do not equate it with the Matrix password or silently reuse the Matrix password. A forgotten local passphrase must not trigger a fresh-store retry under the same Matrix device ID.

### `storageKey`

The SDK accepts a 32-byte key, but COVE has no portable, reviewed secure key source today. Placing it beside IndexedDB in browser storage defeats the protection. Do not generate/store a COVE key using custom cryptography. Native OS keychains are not available as a consistent browser API across COVE's supported platforms. WebAuthn PRF or platform authenticators would require separate browser support, user-verification, device migration and recovery analysis; do not treat them as a ready cross-browser key vault.

### Secure Secret Storage and recovery key

Matrix SSSS is for Matrix secrets (including cross-signing private keys and room-key backup decryption key) encrypted for storage in Matrix account data. It is not automatically the Rust IndexedDB encryption key source. Reusing an SSSS recovery key as the local store password/key is not part of the identified SDK flow and would couple separate security domains; do not do this without a supported, reviewed design. `getSecretStorageKey` can obtain a key for SSSS operations, but it does not make that key a safe persistent local-storage credential.

### Multiple devices and rotation

Each device needs a clear local-store key availability story. A local store passphrase/key must not be copied through COVE services to other devices. New devices should use Matrix verification/SSSS/backup recovery independently. No supported local-store key rotation/migration preserving this store identity has been demonstrated. Do not rotate by changing the argument; treat key rotation as blocked until a verified SDK operation exists.

## 4. Identity continuity and fail-safe behavior

The current app cannot reliably distinguish first initialization from a cleared/recreated SDK store before crypto initialization. A localStorage sentinel is not sufficient: it can survive when IndexedDB is cleared, and adding one now cannot classify existing installations. `initRustCrypto()` success and `getOwnDeviceKeys()` do not prove the opened store is the old store.

Future safe policy should be:

1. If a known store is missing, inaccessible, corrupt, or fails to open, stop. Do not call SDK initialization against an empty replacement store under the old Matrix device ID.
2. If a user-entered storage passphrase is wrong, report a generic local-store unlock failure; do not retry without encryption, with another prefix, or with a new identity.
3. If COVE can establish a genuinely new device only after explicit user intent, use a distinct server-issued Matrix device ID and preserve the old store/device record. This is a new-device flow, not continuity recovery.
4. Account access, device verification, local-store continuity, cross-signing recovery and historical-room-key recovery must be reported separately.

The supported API gap means COVE cannot presently implement an authoritative “store missing versus first use” continuity check for existing users. If this cannot be resolved with a documented SDK feature, preserve existing stores and use an explicit verified recovery/enrollment path for a new device. Never silently reuse the old ID with a fresh store.

## 5. Matrix recovery architecture

- **Account authentication:** Matrix password/session proves account access. It does not prove a device is trusted or recover encryption keys.
- **Device trust:** cross-signing and interactive verification establish a trust relationship. Do not bootstrap/reset established cross-signing keys just because a local store is absent.
- **SSSS/recovery key:** unlocks encrypted account secrets such as existing cross-signing private keys and the backup decryption key. It is not the local IndexedDB key by default.
- **Encrypted room-key backup:** holds encrypted Megolm session keys. Only backed-up/shared sessions can be restored; verify backup trust/version and key match before restore. Never reset/replace a backup during recovery.
- **Device revocation:** Synapse device deletion/session invalidation and COVE lifecycle tombstones are separate operations. Neither retracts material already copied from a compromised device.

Recovery for a new device should first verify it from an existing trusted device or recover the existing cross-signing/SSSS identity. Then validate the existing backup, load its matching backup decryption key from SSSS, restore keys, and report the SDK's imported/total counts. If no trusted device, recovery key, or usable backup remains, some history may be permanently unavailable. No recovery bootstrap/reset is part of the storage migration.

## 6. Failure scenarios

| Scenario | Required outcome | Recoverable / loss risk |
| --- | --- | --- |
| A. Normal browser restart | Reopen the same existing store with the same account/device and, if later adopted, same local-store secret. Do not create a fallback store on error. | IndexedDB and localStorage commonly persist in a normal profile, but COVE has not tested this with disposable Matrix data. COVE session itself is not automatically restored. |
| B. Browser storage lost/evicted | Stop ordinary continuation if a previously established store is known to be missing. Preserve the old Matrix device record and enter explicit recovery/new-device UX. | Existing local Olm/session state can be lost. History may return from trusted-device sharing or trusted room-key backup; otherwise it can be permanently lost. |
| C. New computer | Create a distinct new device only through explicit onboarding; verify from an existing device or recover existing cross-signing via SSSS, then validate/restore backup. | Account access is likely; trusted identity/history require their separate keys and verification. No local store is copied from another machine. |
| D. Forgotten storage password | Stop; do not try unencrypted open or reset. Preserve IndexedDB. Offer verified Matrix recovery/new device only if the supported path succeeds. | Local store may remain inaccessible permanently. SSSS/backup may recover some history but do not recreate the original local device identity. |
| E. Lost Matrix recovery key | If a trusted existing device retains private cross-signing/backup keys, use a separately reviewed verified-device process to re-protect them. Otherwise stop before bootstrap/reset. | Without trusted device or key, identity/history recovery may be permanently impossible. A new recovery key does not decrypt old SSSS data. |
| F. Compromised device | Contain account/session access, delete/revoke the Synapse device via authenticated supported flow, and assess cross-signing compromise separately. | Revocation cannot retract copied keys/plaintext; suspected signing-key compromise may require identity rotation with explicit trust consequences. |
| G. Interrupted migration | Do not run one until atomicity/rollback is demonstrated. If a future tested migration is interrupted, preserve source and target untouched, mark migration incomplete, and reopen source only under the verified old config. | If the SDK cannot guarantee source remains intact and identifiable, migration is a no-go; restore from an independently verified backup/recovery path. |

## 7. Testing matrix

All crypto migration cases require disposable Matrix accounts, disposable browser profiles, and recorded baseline device IDs/public keys, cross-signing status, backup version/count, and decryptable test messages. No production account should be used.

| Test | Automation | Required assertions |
| --- | --- | --- |
| Existing unencrypted Rust store | Browser automation + disposable Synapse; seed under current app config | Reopen without changing identity/public device keys; test messages decrypt; baseline store remains usable. |
| Encrypted store creation | SDK/browser integration | SDK-supported passphrase/key only; no secret persistence in local/session storage, logs or requests; verify documented open status. |
| Encrypted store reopen | Browser restart automation | Same secret reopens exact store; device keys and decryptable room sessions remain identical. |
| Wrong storage password/key | Browser/SDK integration | Open fails safely; no fallback, mutation, rekey, new device ID, or lost access to source. Exact error behavior recorded for SDK version. |
| Interrupted migration | Fault injection at every step with source snapshots | Prove source is preserved, target is not selected as complete, and rollback reopens source. If no API can meet this, retain no-go. |
| IndexedDB deletion | Browser automation | With device ID present, app stops and does not initialize a replacement under the old identity. This currently lacks a supported detection mechanism. |
| Multiple accounts | Two disposable accounts, same origin/profile | Sequential and concurrent clients use isolated stores and correct device IDs; no key/state crossover. Test current default-prefix behavior before proposing change. |
| Multiple tabs | Chromium automation | One MatrixClient per store; lock contention rejects second tab; release on crash/close; test different-account tabs too. |
| Browser restart | Persistent profile automation | Same store, ID and keys reopen; cookie/session behavior is tested separately; crash during initialization does not alter store. |
| Safari/macOS and iOS Safari | Manual device/profile testing plus automation where supported | Normal/private modes, force quit/restart, storage denial/eviction, home-screen app and recovery UX. Automated Chromium is not evidence for WebKit behavior. |
| Storage eviction/quota | Manual/device lab and browser fault simulation | Failure is surfaced without fallback; after data clear, recovery path is explicit and does not silently reuse identity. Browser policy cannot be fully simulated by unit tests. |

## 8. Phased implementation roadmap

Do not combine storage migration, recovery bootstrap, and lifecycle login enforcement.

### Phase 0 — SDK migration spike (current no-go)

- **Preconditions:** disposable Synapse, disposable accounts/profiles, no user data; exact SDK versions locked as above.
- **Changes:** test harness only; no production/runtime code. Ask upstream/documented SDK maintainers whether Rust store re-encryption/relocation preserving device identity is supported.
- **Security checks:** confirm source store/device keys and room decryption before/after; wrong-key and fault injection; no reset/bootstrap.
- **Rollback:** delete disposable test environment only; no real stores touched.
- **Acceptance:** documented SDK-supported procedure with exact identity preservation and proven interruption rollback. If absent, close with no-go and proceed only to separate new-device recovery design.

### Phase 1 — continuity and account-isolation design

- **Preconditions:** Phase 0 result; verified SDK behavior for missing store and account prefixes.
- **Changes:** propose a supported store-presence/identity check and lock model; no prefix changes until migration exists.
- **Security checks:** account isolation, same-origin concurrency, old-tab compatibility, localStorage/IndexedDB mismatch behavior.
- **Rollback:** design-only; no store changes.
- **Acceptance:** deterministic tests distinguish first enrollment from established-store loss without relying solely on browser storage sentinels. If impossible, require explicit new-device recovery path and never claim continuity.

### Phase 2 — explicit key-management and recovery UX

- **Preconditions:** Matrix recovery architecture approved independently; existing account state inspection and consent flow defined.
- **Changes:** user prompts/callbacks for store password and SSSS recovery, cross-sign verification, backup trust/restore progress; no automatic bootstrap/reset.
- **Security checks:** secrets only in memory, UIA, wrong-secret fail closed, account/device/identity/history states separate.
- **Rollback:** UI feature flag/off switch; no deletion or reset; tested return to existing store configuration.
- **Acceptance:** new-device recovery works on disposable accounts and existing identities/backups remain unchanged on cancellation/error.

### Phase 3 — new-install encrypted-store policy

- **Preconditions:** supported secret input/reopen behavior, account isolation, recovery and device identity flows passed Phase 0–2.
- **Changes:** opt-in or new-install-only SDK storage encryption with stable secret source and explicit per-account prefix policy. Existing installs remain on legacy store pending migration.
- **Security checks:** data-at-rest verification, secret handling review, no unverified fallback, browser compatibility matrix.
- **Rollback:** keep legacy store untouched and accessible under old configuration. Do not downgrade/reopen target with no secret.
- **Acceptance:** fresh accounts pass restart, wrong-key, recovery, multi-account and browser matrix tests.

### Phase 4 — existing-store migration (only if supported)

- **Preconditions:** explicit SDK-supported in-place/clone migration, exact identity preservation proven, backups and rollback proven, user-consented UI.
- **Changes:** isolated migration code with versioned state and source/target; never run during ordinary login. Do not run two clients on one IndexedDB.
- **Security checks:** interruption at every boundary, key handling, old/new identity equality, backup/history decryption, no partial success session.
- **Rollback:** reopen untouched source with old SDK config; retain source until user confirms new store and recovery. If source cannot remain untouched, do not migrate.
- **Acceptance:** repeatable disposable end-to-end migration with exact device/public identity and history checks, independent review, explicit user confirmation.

### Phase 5 — independent lifecycle enforcement review

- **Preconditions:** crypto continuity and explicit enrolment/recovery designs resolved; separate lifecycle SQL and race tests completed.
- **Changes:** separate proposal and review; not part of storage migration.
- **Security checks:** fail-closed admission, audit, revocation race controls and recovery continuity.
- **Rollback:** leave login enforcement disabled until all checks and deployment review are approved.
- **Acceptance:** independent security approval; no coupling of account authentication with unproven crypto continuity.

## 9. Explicit go/no-go

**NO-GO for existing-store encrypted migration, prefix changes, or automatic continuity enforcement.** Current SDK support is insufficiently demonstrated for a full Rust store copy/re-encryption preserving the exact device identity with interruption-safe rollback. Preserve existing stores and IDs. Implement only a separately explicit, verified new-device recovery/enrolment path if the continuity gap cannot be closed through documented SDK APIs. Never label such a path as continuity with the lost local store.

### Sources checked

- Exact installed SDK declarations and source: `node_modules/matrix-js-sdk/lib/client.d.ts`, `node_modules/matrix-js-sdk/src/client.ts`, `node_modules/matrix-js-sdk/src/rust-crypto/index.ts`, `node_modules/matrix-js-sdk/lib/crypto-api/index.d.ts`.
- Exact installed WASM declarations: `node_modules/@matrix-org/matrix-sdk-crypto-wasm/pkg/matrix_sdk_crypto_wasm.d.ts`.
- Browser persistence references: [WebKit storage policy](https://webkit.org/blog/14403/updates-to-storage-policy/), [MDN storage quotas/eviction](https://developer.mozilla.org/en-US/docs/Web/API/Storage_API/Storage_quotas_and_eviction_criteria), and [StorageManager.persist](https://developer.mozilla.org/en-US/docs/Web/API/StorageManager/persist).
