# COVE crypto persistence and browser test report

**Branch:** `cove-crypto-persistence-recovery-2026-12-20`  
**Assessment date:** 2026-12-20  
**Status:** **NOT CLEARED — fail-closed lifecycle cannot yet be implemented safely with current interfaces**

## Executive result

This investigation deliberately did not invent a crypto-store API or a fake revocation mechanism. The current COVE deployment has no writable application database or server-side device registry. Its only COVE database role is `health`, granted CONNECT to database `cove` for a health-check query; `src/db/schema.ts` is empty. Existing deployment secrets and data were not changed.

The browser-supplied Matrix device ID is an identifier, not proof that the browser owns the device's encryption keys. Matrix permits login to reuse a known device ID, invalidating its previous access token; if the ID is unknown, the homeserver creates a new device. A password holder with a copied ID can therefore displace the active session. COVE needs an independent lifecycle record and first-registration/recovery policy before trusting that ID.

## matrix-js-sdk 45.4.0 API investigation

The repository declares `matrix-js-sdk: ^45.4.0`.

Supported public APIs reviewed:

- `MatrixClient.initRustCrypto({ cryptoDatabasePrefix?, useIndexedDB?, storageKey?, storagePassword? })`: browser IndexedDB is the default. The SDK warns that two MatrixClient instances must not use the same crypto IndexedDB concurrently.
- `MatrixClient.getCrypto()`: exposes Rust `CryptoApi` after initialization; it is not a pre-initialization storage-integrity check.
- `MatrixClient.clearStores({ cryptoDatabasePrefix? })`: destructive clearing API, not a read-only integrity check. Never use it for detection or normal logout.
- The exported legacy `IndexedDBCryptoStore.containsData()` belongs to the legacy `CryptoStore` abstraction. It is not a supported inspection API for the Rust crypto store used by `initRustCrypto()`.
- Rust crypto IndexedDB layout/internal metadata are implementation details, not a supported COVE identity-validation API.

### Required distinction

| State | Supported determination today | Safe action |
|---|---|---|
| First-time browser registration | A future COVE server registry says no prior device record | Explicitly register after authenticated account binding |
| Existing device, intact store | Registry active and local identity continuity independently established | Allow login |
| Existing device, missing store | No supported Rust crypto preflight proves store presence/content before initialization | Recovery required; do not initialise |
| Corrupted/inaccessible store | Init rejection can indicate failure; successful init alone does not prove old keys survived | Recovery required; no silent replacement |
| Revoked device | Durable COVE server tombstone, not a browser value | Reject before Synapse login |

The public SDK API does not expose a supported read-only preflight proving that an existing Rust crypto store belongs to a given Matrix device and contains its prior identity keys. COVE must not inspect undocumented IndexedDB object stores or infer integrity from a database name. A robust solution requires an SDK-supported identity/store attestation or a separately designed, reviewed recovery mechanism. No custom cryptography is appropriate.

## Server-side lifecycle investigation

Current deployment facts:

- `src/db/schema.ts` is empty.
- `src/db/index.ts` uses `DATABASE_URL`.
- `deploy/setup.sh` configures `DATABASE_URL` with the `health` PostgreSQL role.
- `deploy/init.sh` creates `health` and grants it CONNECT to `cove`; it does not grant application table write privileges or create a lifecycle table.
- Current login authenticates the Matrix password, then forwards the browser-supplied device ID to Synapse.
- No Synapse admin access token is configured for COVE. The authenticated public `/devices` API is unavailable before login; Synapse admin APIs require administrator authorization.
- Synapse's admin delete-device endpoint invalidates the device's access token, but deletion alone does not create a durable COVE tombstone. A later login with that now-unknown ID can create it again.

### Security design required before implementation

A future registry should have a unique key on (Matrix user ID, Matrix device ID), immutable account binding, status (active/revoked), created/revoked timestamps, and audit metadata. It must contain no Matrix password, access token, refresh token, recovery secret or encryption key.

The browser-supplied ID alone must never create an active trusted record. First registration must occur only after Matrix password authentication returns a canonical Matrix user ID; the server must atomically bind the requested ID to that user and prevent cross-account reuse. Existing active records may be used only after local storage continuity has been checked. Revoked records must remain as tombstones and reject login before the Synapse `/login` call.

A dedicated write-scoped database role/table migration and protected lifecycle/revocation administration path are required. The current read-only health role must not be expanded casually. Administrative changes require authenticated, authorized operator action with CSRF/origin protection and an audit trail. Any Synapse admin token must remain server-side.

**This design is not implemented.** It requires a deliberate deployment database migration and new server-side configuration. Existing deployment secrets/data were left untouched as instructed.

## Existing login-flow risks

1. A Matrix device ID is public metadata, not a credential or proof of possession.
2. Reusing a known device ID invalidates its previous access token; a password holder who knows the ID can displace the current session.
3. Reusing an unknown/deleted ID can create a new device at Synapse.
4. COVE has no durable active/revoked registry and cannot reject a tombstoned ID before Synapse login.
5. The current SDK public API cannot prove IndexedDB key continuity before Matrix login.
6. Normal logout calls Matrix `/logout`; it must not clear IndexedDB. COVE device revocation must be distinct from normal logout.

## Safe states and current behaviour

Required but not fully implemented:

- **New device:** only when server registry confirms no prior registration and the user explicitly starts registration.
- **Existing device recognised:** registry active and persistent identity continuity independently confirmed.
- **Recovery required:** prior registration exists but IndexedDB is missing, inaccessible, corrupted or cannot be attested. Block login; do not create a replacement.
- **Device revoked:** durable server tombstone exists. Block login even if the browser resubmits the old ID.
- **Browser storage unavailable:** fail before Matrix login.

Current code detects localStorage/Web Locks availability and Matrix login errors only. It cannot reliably distinguish these five lifecycle states. A generic login error is not a recovery implementation.

## Test status

No real disposable Synapse accounts or browser runtime were available through the GitHub source connector. No cryptographic operation was mocked or claimed as tested.

| Required test | Result |
|---|---|
| First device registration | NOT RUN |
| Normal logout and login | NOT RUN |
| Browser restart | NOT RUN |
| Same device ID and keys retained | NOT RUN |
| IndexedDB manually cleared | NOT RUN |
| IndexedDB unavailable | NOT RUN |
| Device revoked on Synapse | NOT RUN |
| Reuse revoked ID | NOT RUN |
| Replacement without recovery | NOT RUN |
| Explicit supported recovery | NOT RUN — recovery process does not exist |

## Quality checks

| Check | Command | Result |
|---|---|---|
| TypeScript | `npm run typecheck` | NOT RUN — no shell/runtime |
| ESLint | `npm run lint` | NOT RUN — no shell/runtime |
| Production build | `npm run build` | NOT RUN — no shell/runtime |
| Chromium integration | `npm run test:browser-locks` and real crypto browser suite | NOT RUN |
| Synapse integration | `bash tests/delivery.sh` plus lifecycle suite | NOT RUN |
| Dependency audit | `npm audit` | NOT RUN — no package install/runtime |

No test is marked passed. There is no lockfile in the inspected repository root, so dependency resolution is not reproducible yet. No GitHub Actions run was available for the preceding commit.

## Browser and recovery limitations

Safari/macOS and Safari/iOS have not been tested. Browser storage can be cleared or evicted. IndexedDB persistence is not a backup. Reinstalling a browser or using a new browser profile creates a new storage boundary and must be treated as a new device/recovery case, not an existing device with intact keys.

Password change does not prove device revocation or restore lost encryption keys. Normal logout retains the browser crypto store. If the Matrix device is deleted/revoked, a COVE tombstone must block re-login with that ID. No supported recovery currently exists to restore old encrypted history after local crypto-store loss.

## Decision / next milestone

**Keep COVE prototype/staging only. Do not deploy and do not begin cross-signing or native iOS.**

Before implementation resumes, provide/approve:
1. A writable, isolated COVE lifecycle database and migration (separate from the health-only role).
2. A server-side device registration/revocation authority and operator authentication mechanism.
3. A supported SDK-level way to distinguish an intact Rust crypto store from a missing/corrupt store, or a reviewed recovery design using supported Matrix key backup mechanisms.
4. An explicit user-approved new-device/recovery process.

Only then add the registry and fail-closed UI, followed by real Chromium + disposable Synapse tests using the unmodified Rust crypto implementation.
