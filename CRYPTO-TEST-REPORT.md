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


## Device-lifecycle database architecture review — 2026-12-20

**Decision: architecture documented; implementation explicitly not approved yet.**

The separate-database proposal is in [DEVICE-LIFECYCLE-DESIGN.md](DEVICE-LIFECYCLE-DESIGN.md). It uses the existing PostgreSQL server but proposes a dedicated `cove_lifecycle` database, a migration-only owner role and a separate least-privilege runtime role. The existing health account receives no lifecycle grants. The existing deployment, database contents, runtime secrets and Compose configuration were not changed.

### Design conclusions

- Registry identity is the canonical Matrix user ID plus canonical Matrix device ID, with immutable account binding and unique constraints.
- Revocation is terminal. A separate append-only event table preserves registration, revocation requests/results, failures and denied reuse. Runtime cannot update/delete audit events.
- Browser-supplied device ID is lookup input only. Unknown IDs are denied on ordinary login and can be enrolled only through explicit user action using a server-issued Synapse device ID.
- To reject revoked IDs before Synapse login, the first implementation should accept canonical Matrix user IDs only. Aliases and third-party identifiers require a separate safe resolution flow.
- Registration/login/revocation require serialized operations, uniqueness constraints, fencing/version checks and a final active-state check before issuing a COVE session.
- Revocation commits the COVE tombstone first. Synapse device deletion is a second, independently reported operation. Synapse failure does not undo COVE denial; the UI must report upstream deletion as pending/failed until confirmed.
- A real operator authentication/authorization mechanism is not currently present and is a prerequisite. Admin routes require re-authentication, CSRF and strict Origin/Host checks.
- New secret configuration, migration-only credentials, bootstrap and existing-volume DBA procedures, backup/restore reconciliation and rollback are documented as future deployment work only.

### Critical limitations and unresolved decisions

1. The lifecycle database does not prove that browser Rust crypto IndexedDB is intact and does not restore encryption keys or encrypted history.
2. matrix-js-sdk 45.4.0 still exposes no supported read-only preflight for the Rust crypto store. Existing-device login therefore cannot yet meet the proposed crypto-continuity gate.
3. Confirm whether Synapse device IDs are globally unique before selecting the global uniqueness constraint.
4. Select and test the exact Synapse admin device-deletion endpoint and credential scope.
5. Select operator authentication, backup retention and an independent forward-only revocation reconciliation source.
6. Approve canonical-Matrix-ID-only login or commission a safe account-resolution design.

### Phase 1 review scope / changes

Created `DEVICE-LIFECYCLE-DESIGN.md`; updated this report and `SECURITY.md`. Documentation only. No application code, schema, migration, environment template, Compose/setup/init/backup/restore script, secret or running deployment was changed. Main remains untouched. No native iOS or cross-signing work was started.

### Validation

No migrations or deployment operations were executed. No application tests were run as part of this architecture-only phase. All previous test results and NOT RUN statuses above remain unchanged. The design is not a security certification and is not approval to deploy.


## Matrix encryption recovery investigation — 2026-12-20

**Status: architecture proposed; no implementation or cryptographic tests performed.**

Created [MATRIX-RECOVERY-ARCHITECTURE.md](MATRIX-RECOVERY-ARCHITECTURE.md) and updated SECURITY.md. The proposal covers SDK APIs, Matrix endpoints, key hierarchy, SSSS, cross-signing, encrypted room-key backup, recovery scenarios, threats, lifecycle database boundary and real integration tests.

### Key findings

- Recommended standards-based model: cross-signing + SSSS + signed encrypted room-key backup using matrix-js-sdk Rust crypto.
- The SDK exposes public CryptoApi methods for bootstrapping SSSS/cross-signing, generating recovery keys/passphrase metadata, checking backup trust, loading the backup key from SSSS and restoring the backup.
- New-device verification is supported through requestOwnUserVerification/requestDeviceVerification and VerificationRequest/Verifier SAS or QR flows.
- Room-key backup recovery only restores sessions whose keys were actually uploaded or shared. A Matrix password is not a recovery key.
- Losing the SSSS recovery key is recoverable only if another trusted device retains the relevant private secrets or backup key. If no trusted device/recovery key/backup key exists, old encrypted history may be permanently unavailable.
- Device deletion blocks future server-side use but cannot erase keys or plaintext already copied to a stolen device.
- cove_lifecycle remains a device-policy registry, never a cryptographic key store or source of Matrix trust.
- Recovery does not provide forward secrecy or post-compromise security.

### SDK version caveat

package.json declares matrix-js-sdk ^45.4.0, not an exact pin, and no lockfile was present in the inspected branch. The exact resolved package cannot be certified. The proposal lists public CryptoApi/VerificationRequest APIs and links to the v45.4.0 source tag. Before implementation, pin the exact version and verify all methods against the installed declarations/source.

### Validation and changes

Documentation only: created MATRIX-RECOVERY-ARCHITECTURE.md and updated SECURITY.md and this report. No code, dependencies, config, database, migrations, secrets, main branch or deployment changed. No tests were run. No mocked cryptography was used or counted as evidence. Chromium, Safari/macOS and physical iPhone recovery remain untested. Native iOS work was not started.

### Next approval gate

Approve the recovery model, key-handling UX, verification policy, exact SDK pin, backup freshness/monitoring and acceptance criteria. Then implement only after review, followed by real disposable Synapse + Chromium + Rust crypto integration tests proving historical ciphertext decrypts on a fresh device.


## Recovery implementation planning — 2026-12-20

### Read-only status implementation update

`src/app/recovery-status.ts` and an Encryption recovery status view in Settings use supported matrix-js-sdk 45.4.0 methods for current-device verification, cross-signing status and Secret Storage status. Room-key backup is shown as “Not safely inspectable”: the view does not call `getKeyBackupInfo()` or `isKeyBackupTrusted()` because the former can trigger automatic backup reconciliation. Rust crypto initialization still performs that reconciliation during login. The view explicitly warns that SDK status does not attest the original IndexedDB device identity or guarantee complete historical-message recovery. It performs no bootstrap, reset, secret unlock, restore or device revocation.

Mocked tests are in `tests/recovery-status.mjs`; they cover ready/missing/error reporting and check no mutating API is used. `node tests/recovery-status.mjs`, `npm run typecheck`, and `npm run lint` were executed; lint has the existing three image warnings. No disposable Synapse account, real cross-signing, SSSS, backup/restore, browser restart, IndexedDB loss, wrong-key, or device revocation test was run. Existing crypto stores and Matrix server state were not accessed. Full recovery remains unimplemented; lifecycle login enforcement remains disabled. Exact installed dependencies remain matrix-js-sdk 45.4.0 and @matrix-org/matrix-sdk-crypto-wasm 19.3.1.

No dependency, database, deployment, encryption identity, recovery secret or backup was changed.

### Interactive device verification update

Replaced the local fingerprint `setDeviceVerified()` shortcut with the SDK 45.4.0 request/accept/SAS flow in `src/app/devices.tsx`. Both participants must accept/compare and confirm; COVE checks target-device trust after the verifier resolves. `globalBlacklistUnverifiedDevices = true` is retained. QR rendering/scanning and user-facing device revocation remain unavailable. `node tests/device-verification.mjs`, `node tests/lifecycle-session.mjs`, `node tests/recovery-status.mjs`, `npm run typecheck`, `npm run lint`, and production build with an unreachable loopback `DATABASE_URL` placeholder were executed. Tests/typecheck/build passed; lint has the existing three `<img>` warnings. These are source-contract/unit checks, not a two-account Matrix protocol integration test. No cove-test1/cove-test2 credentials or live devices were accessed. See [DEVICE-VERIFICATION-ASSESSMENT.md](DEVICE-VERIFICATION-ASSESSMENT.md).

Created RECOVERY-IMPLEMENTATION-PLAN.md with the staged build sequence, API inventory/signatures, UI/server/failure/security requirements, existing-device continuity assessment and real integration acceptance tests.

### Exact dependency correction

The branch contains package-lock.json (lockfileVersion 3). It resolves matrix-js-sdk **45.4.0** with tarball integrity recorded in the lockfile and @matrix-org/matrix-sdk-crypto-wasm **19.3.1**. package.json still declares ^45.4.0. The earlier report statement that there was no lockfile was incorrect. Recommend exact package.json pin 45.4.0 in a later implementation commit. No dependency files were changed now.

### API verification limits

Official SDK 45.4.0 package documentation and public API references were checked for Rust crypto, cross-signing, SSSS callbacks, backup trust/restore and verification. The plan records signatures and UIA callback shape. The package was not installed locally and TypeScript was not run; exact declaration files must be inspected after npm ci during Stage 0. This is documentation-level API verification, not compile-time verification.

### Corrected SDK points

- restoreKeyBackup(opts?: KeyBackupRestoreOpts) returns KeyBackupRestoreResult with total/imported counts.
- loadSessionBackupPrivateKeyFromSecretStorage() checks the SSSS backup key against current backup metadata and throws on mismatch.
- isDehydrationSupported() is for MSC3814 dehydration only; it is not a precondition for key backup restore.
- Do not use direct passphrase-to-backup-key restore helpers; use SSSS and the Matrix-standard random backup key.
- resetEncryption() and resetKeyBackup() are destructive; never automatic recovery paths.

### Existing-device continuity remains blocked

No supported public API performs a read-only pre-init integrity attestation of the Rust crypto IndexedDB store. Post-init status methods do not prove original local Olm/Megolm continuity. A localStorage sentinel/fingerprint is not sufficient. The recommended safe policy is new device ID + explicit recovery when storage continuity is uncertain; seamless same-ID fail-closed reuse remains a release blocker pending SDK support or approved product policy.

### Validation

Documentation only. No npm ci, TypeScript, lint, build, browser test, Synapse integration, Safari/macOS or iPhone test was executed. No mocked cryptography was used. No application code, dependencies, configuration, database, migrations, secrets, main branch or deployment changed.


## Local verification and logout sequencing update — 20 December 2026

The user pulled the feature-branch logout sequencing commits and ran local checks:

- `npm run lint`: PASS, zero errors and three existing `@next/next/no-img-element` warnings.
- Initial `npm run build`: compiled and passed TypeScript, then stopped because `DATABASE_URL` was not set during /api/health page-data collection.
- `DATABASE_URL="postgresql://build:build@127.0.0.1:5432/build" npm run build`: PASS, including TypeScript, page-data collection and static page generation. The deliberately unreachable local URL was used only to satisfy build-time configuration; no database connection or production database access was made.

Logout sequencing now stops the Matrix client, waits for the COVE server logout response, and releases the account-scoped browser lock in a `finally` block. If upstream logout cannot be confirmed, the UI warns the user before returning to sign-in. This is source-level change plus lint/build verification only; no runtime Synapse logout, concurrent-tab logout, or token-revocation test has been run.

The Chromium Web Locks regression test passed locally on macOS/Brave, proving lock exclusivity between two tabs and release after the owner tab closes. It does not prove browser restart persistence, IndexedDB crypto identity continuity, or Safari/iOS behaviour.

**Still blocked:** safe distinction between first-time device enrolment and an existing account whose local device ID/storage has been lost. The current SDK has no supported read-only pre-initialisation check proving the Rust crypto IndexedDB contains the expected identity. Do not automatically generate a replacement ID for an existing account. No lifecycle registry, cross-signing, SSSS, room-key backup/recovery or device revocation implementation is complete.
