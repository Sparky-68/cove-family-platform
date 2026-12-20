# COVE browser crypto storage assessment

**Status:** investigation only. Existing stores and identities were not opened, migrated, modified, or deleted. No dependency or runtime change was made.
**SDK versions inspected:** `matrix-js-sdk` 45.4.0 and `@matrix-org/matrix-sdk-crypto-wasm` 19.3.1. Both are present at these exact versions in `package-lock.json` and `node_modules`.

## Findings from the pinned SDK

Public `MatrixClient.initRustCrypto()` options in the installed 45.4.0 declarations support:

- IndexedDB persistence by default (`useIndexedDB` defaults to true).
- `storagePassword` or a 32-byte `storageKey` to encrypt the Rust crypto store at rest.
- `cryptoDatabasePrefix` to choose a store namespace. The SDK declarations call its default `matrix-js-sdk`.
- In-memory mode when `useIndexedDB: false`; this loses crypto keys when the store handle is dropped and is unsuitable for COVE.

The app passes no storage password/key/prefix, so its current Rust store is persistent and **not encrypted by the SDK storage-encryption option**. Matrix E2EE protects message/session content; it does not mean the local IndexedDB files are encrypted at rest.

The public WASM `StoreHandle.open()`/`openWithKey()` declarations confirm that opening an encrypted store requires the same passphrase/key. Its documentation notes PBKDF work when opening a store; `storagePassword` is processed by the SDK/WASM store implementation, and COVE should not implement its own derivation. The API documentation does not specify a user-facing recovery contract for wrong keys or converting an existing unencrypted database in place. No wrong-key or encrypted-store migration runtime test was run. Treat an open error as fatal and preserve the database. Do not retry with no key, another key, a new prefix, or a newly generated device identity.

Supplying a new key/password to existing default-prefix users cannot be presumed to encrypt or migrate their existing database safely. Changing the prefix points at a different database and can strand the old one. No supported public API was identified that safely migrates the existing Rust device identity and full store into a new encrypted namespace while preserving continuity. A migration therefore needs an SDK-supported migration procedure verified against disposable stores and a recovery/rollback plan. Until then, leave existing init arguments unchanged.

Encryption at rest only protects data while the store is closed and the encryption secret is unavailable. It does not protect an unlocked client from malicious same-origin JavaScript, compromised browser extensions, or a user/session with the password/key in memory.

## Store naming and account isolation

The public API describes `cryptoDatabasePrefix` as a database-name prefix. The installed SDK's `initRustCrypto()` implementation composes the default prefix into the Rust crypto IndexedDB store name and passes the current Matrix user/device to the crypto machine. It does not automatically assign an account-specific prefix in COVE because COVE does not pass one.

The SDK explicitly warns that multiple `MatrixClient` instances connected to the same IndexedDB can corrupt state and cause decryption failures. COVE's Web Lock name is account-scoped, so two different accounts in one browser profile can hold distinct locks and initialize clients concurrently against the same default-prefix store. This does not establish safe multi-account behavior; it is a concurrency risk. Sequentially switching accounts also has no verified identity-isolation/migration behavior.

An account-specific prefix would be a plausible future isolation mechanism only for a fresh installation or a reviewed migration. Applying one now would make current users open a new store instead of the existing default store. That could create a fresh crypto identity under a reused Matrix device ID. No prefix change or lock change was made in this stage.

## Continuity protection

Supported calls such as `initRustCrypto()`, `getOwnDeviceKeys()`, `isCrossSigningReady()` and `getCrossSigningStatus()` describe initialization/public key or cross-signing state; none is a supported pre-init proof that the existing browser store is the previously trusted store for this Matrix device.

Important existing failure mode: if IndexedDB is cleared but the COVE localStorage device ID survives, the login flow reuses that device ID and initializes Rust crypto against the default store name. The app has no continuity sentinel that is both backwards-compatible with existing installs and authoritative about the SDK store. Adding a sentinel now cannot distinguish old valid stores from previously cleared/recreated stores for users that did not have a sentinel before.

If IndexedDB is unavailable, blocked, corrupt, evicted, or the supplied encryption secret is wrong, initialization can fail. COVE's current catch path stops the client, logs out the Matrix token and releases the browser lock. It does not delete local crypto storage or replace keys. Do not convert a failure into a fresh-store retry. A successful initialization alone is not a continuity guarantee.

No supported API was found to safely distinguish a first-ever store from a cleared store before the SDK opens/initializes it. Therefore COVE cannot currently guarantee that it will never initialize replacement crypto material while reusing the old device ID. The safe product response needs a reviewed explicit recovery/new-device decision and a continuity mechanism the SDK can support. Until then, avoid changes that create new database names or reset/replace store material.

## Browser and session behavior

| Environment/event | Practical guarantee and limit |
| --- | --- |
| Chromium normal profile | IndexedDB normally survives restart, but best-effort origin storage can be cleared by user action or browser eviction. Persistent-storage requests can be denied and do not prove crypto continuity. COVE does not restore its app session automatically after restart; users sign in again and the browser device ID is reused if localStorage remains. |
| Safari/macOS and iOS Safari | IndexedDB is subject to WebKit storage policy and quota. WebKit documents ITP deletion of script-writable website data after seven days of Safari use without interaction in covered cases; storage pressure can also evict data. Do not promise durable key retention. |
| iOS Home Screen web app | It has its own storage usage counter/policy context, but WebKit's storage policy still applies. This is not a recovery guarantee. |
| Private/incognito browsing | Storage availability/quota differs by browser; data is usually removed when the private session ends. Do not offer it as a persistent encrypted-device mode. |
| Restart/crash | Web Locks are released when the owning page/process exits. IndexedDB may remain, but restart persistence has not been tested for COVE or the SDK/WASM combination here. |
| Same-account tabs | `navigator.locks` requests an exclusive lock and COVE holds it for the client lifetime. The existing browser-lock test covers exclusivity and tab-close release in Chromium only. |
| Different accounts/tabs | Account-scoped lock names do not serialize different accounts that use the same default SDK prefix. No multiple-account isolation test exists. |

`navigator.storage.persist()` can request a persistent bucket in supported secure contexts, but the browser may deny the request. Even a granted persistence status does not prove the existing device identity or replace backup/recovery. COVE currently does not request it.

## Cross-signing, SSSS and room-key backup implications

Local store encryption does not create a backup, verify a device, or recover history. Cross-signing private keys, SSSS secrets, and backup decryption keys are distinct from the Rust store password and from the Matrix password.

- Existing trusted devices or the correct existing SSSS recovery key are needed to preserve/recover established cross-signing identity.
- SSSS can hold cross-signing private keys and `m.megolm_backup.v1` encrypted server-side. A new device must unlock the existing key; do not bootstrap a replacement when the old key cannot be read.
- Room-key backup restores only keys that were uploaded/shared and whose backup version/key validates. It cannot restore missing backups or sessions never backed up/shared.
- Do not call `bootstrapSecretStorage` with setup/reset flags, `bootstrapCrossSigning` in ambiguous state, or `resetKeyBackup()` during storage repair. These are account/server state operations, not local IndexedDB migration tools.

## Decision and migration plan

No implementation change is safe to make against existing user stores based on the available guarantees. Keep current `initRustCrypto()` arguments and default prefix for now. Do not add a storage password, key, prefix, retry-to-fresh-store behavior, or localStorage sentinel in this stage.

Before a future migration:

1. Build a disposable browser + Synapse environment with disposable accounts and isolated browser profiles.
2. Establish known baseline device IDs/public keys, store contents, cross-signing/SSSS status, and backup version/counts.
3. Test reopening same store with matching password/key across process/browser restart; test wrong key, inaccessible/blocked/cleared IndexedDB, quota errors and crash recovery. Verify failure never deletes or replaces the old database.
4. Test explicit account-separated prefixes with two accounts, sequential and concurrent sessions, while preserving SDK's one-client-per-store constraint. Define how existing default-prefix stores are retained/migrated and how rollback works.
5. Test Chromium, Safari, iOS Safari and private modes. Treat storage persistence APIs as best-effort only.
6. Design an explicit user-held key source and recovery UX. Do not store a store key/password in localStorage/sessionStorage or beside the database. Keep SSSS/backup recovery separate from local-store encryption.
7. Only then propose an opt-in, user-confirmed migration. Never silently switch existing users to a new prefix/key or reuse a Matrix device ID with a fresh store.

## Verification run for this assessment

- Confirmed installed SDK/WASM versions via Node package metadata.
- Inspected supported declarations in `matrix-js-sdk/lib/client.d.ts`, `matrix-js-sdk/lib/rust-crypto/index.d.ts`, and `@matrix-org/matrix-sdk-crypto-wasm/pkg/matrix_sdk_crypto_wasm.d.ts`; reviewed the public `initRustCrypto()` implementation in the exact installed SDK source.
- No encrypted-store runtime tests, browser restart tests, multiple-account crypto tests, or disposable Matrix account tests were run. No crypto database was opened by these checks.

### Sources

- [matrix-js-sdk v45.4.0 CryptoApi](https://matrix-org.github.io/matrix-js-sdk/interfaces/crypto-api.CryptoApi.html)
- [WebKit storage policy update](https://webkit.org/blog/14403/updates-to-storage-policy/) and [Safari ITP storage policy](https://webkit.org/blog/10218/full-third-party-cookie-blocking-and-more/)
- [MDN storage quotas and eviction](https://developer.mozilla.org/en-US/docs/Web/API/Storage_API/Storage_quotas_and_eviction_criteria) and [`StorageManager.persist()`](https://developer.mozilla.org/en-US/docs/Web/API/StorageManager/persist)
