# COVE security status — engineering assessment, not certification

**Decision: prototype / staging only.** No penetration test, independent audit, protocol proof or physical-device validation. Never treat a successful build as evidence of confidentiality.

## Inventory and changes

The starting tree was a Next.js/PostgreSQL starter: one database check page, an API health endpoint, a Drizzle client, empty schema, framework config and dependencies. There were no chat, identity, iOS, backup or deployment components to preserve. Health and Drizzle remain. The starter Drizzle configuration with a fixed local database connection was replaced by environment configuration. No new custom message tables, encryption algorithms or production passwords were added.

First controls: isolated preview/live modes, closed account provisioning, restricted session gateway, separate web and native ingress, PostgreSQL roles, no federation and no public database. Then: Rust-backed Matrix encryption, browser IndexedDB crypto storage, invite-only rooms, fingerprint comparison, responsive inbox and deployment scripts. Added offline public assets, local fonts, browser/transport tests, encrypted snapshot tools and a pinned native build customization. See README for operating and testing instructions.

## Trust and guarantees

* Web uses the established Matrix Rust SDK via matrix-js-sdk (Olm/Megolm, Curve25519 identity and Ed25519 fingerprints). Only encrypted joined-room text events are rendered. Encrypted events missing keys display a failure. Ordinary room text sends remain encrypted-only; the web gateway additionally permits only native Matrix key-verification events, while the direct Matrix edge now blocks every plaintext `m.room.message` send (POST with or without a transaction ID, PUT with one, all API prefixes, case- and encoding-aware) with no exception: direct Matrix clients cannot use in-room DM verification requests (`requestVerificationDM`), while to-device verification flows and COVE web SAS are unaffected. Rust crypto now uses the SDK's default browser IndexedDB store; the prior `useIndexedDB: false` setting selected ephemeral in-memory storage and lost device crypto state on reload. This enables persistent crypto storage for a stable Matrix device. COVE now persists a non-secret per-account device ID in localStorage and supplies it to Synapse's documented `device_id` login parameter; passwords, access tokens and encryption keys are not stored there. Synapse/Matrix reuses a known device ID and invalidates the previous access token for that device. However, COVE does not yet verify that the corresponding Rust crypto IndexedDB store exists before initialization, and an unknown/deleted device ID can be recreated by login. Therefore safe storage-loss and revocation continuity are not yet established and must not be claimed. This is documented in CRYPTO-TEST-REPORT.md. IndexedDB is origin-scoped browser storage, not a defence against same-origin script compromise, malicious extensions, OS compromise or physical access. Do not put crypto keys in localStorage/sessionStorage. Browser storage may be cleared or evicted; private browsing and Safari/iOS lifecycle/storage behaviour require device testing. The SDK warns that multiple MatrixClient instances must not share the same IndexedDB concurrently; COVE acquires an account-scoped Web Lock before login and holds it for the client lifetime. On logout, the Matrix client is stopped, the server logout request is awaited, and only then is the browser lock released; failure to confirm server revocation is shown to the user. This sequencing change has passed local ESLint and production build checks; runtime logout/Synapse behaviour remains untested.  the Chromium-only Web Locks regression test has passed locally on macOS using Brave. It verifies same-context exclusivity and lock release when the owning tab closes. It does not test IndexedDB persistence, browser restart, Safari/iOS or Matrix crypto identity continuity. Browsers without Web Locks fail closed. COVE sets the SDK's global unverified-device blacklist default immediately after Rust crypto initialisation and before `startClient()`, via `src/app/device-policy.ts` (unit-tested with a mock crypto object: write, read-back confirmation, idempotence). The SDK documents this flag as the default for rooms without an explicit room-level policy; COVE deliberately uses the global flag only and does not set per-room overrides, so every room shares keys only with SAS-verified (or later cross-signed) devices. Effective enforcement for every existing room and outbound room-key event has not been tested at runtime. The device UI now offers Matrix SAS verification and does not use `setDeviceVerified` as a shortcut. SAS completion still depends on cross-signing, and trust is not a server-wide policy. The SAS state machine has mock tests and static/build checks, but two-device Synapse runtime verification remains untested. A 10-minute timeout guard (spec-aligned) now guarantees exactly one terminal handler call for hung flows and best-effort cancels the SDK request with `m.timeout`. Verification requests emitted between `startClient()` and the panel's React mount are no longer lost: login buffers them in a deduplicating queue drained by the panel on mount. The SDK handles ratchets, event decryption and replay checks; independent replay or cryptographic testing was not performed. Megolm history sharing and retained session keys mean this is **not** a general forward secrecy or post-compromise security guarantee. Group security depends on membership, trusted devices and key rotation.
* One server per family. Synapse is the account, membership, rate-limit and room authorization boundary, not the sidebar. The private network restricts Synapse egress. A local admin, compromised server or TLS terminator may see metadata and credentials and could change delivered web code. Membership, device data, timing, traffic size, room names and notifications are not confidential like message content. Native clients have broader Matrix access than the web gateway. Encryption defaults and one edge restriction are not a protocol-wide enforcement policy for arbitrary clients.
* Web login uses Matrix passwords, HTTP-only Secure Strict cookies (8-hour browser cap), same-origin checks, a matching device header, explicit logout, basic host/proxy checks and login limits. Synapse's own `/login` throttling is the primary rate-limit boundary; COVE additionally applies defense-in-depth fixed-window limits at the session gateway: 10 attempts per 15 minutes per (IP, account) and 50 per 15 minutes per source IP, returning a generic 429 with `Retry-After`. The response shape does not distinguish existing from non-existing accounts. The limiters are in-process memory only: behind multiple load-balanced web instances the counters are not shared, so a shared store (PostgreSQL/Redis) is required before multi-instance scaling. These limits are unit-tested with a mock clock only; no live Synapse throttling test has been run. The cookie contains a bearer credential. Expiry or closing a tab does not revoke the upstream token. The server and administrator must protect it. The gateway hides upstream server errors but relays Matrix client errors. No MFA, passkeys or centralized session revocation UI. The page CSP is nonce-based strict CSP (`script-src 'nonce-…' 'strict-dynamic' 'wasm-unsafe-eval'`): inline scripts and runtime-loaded bundles execute only when the framework emitted them with the per-request nonce; `'unsafe-inline'` is no longer in script-src. Residuals: `style-src` keeps `'unsafe-inline'` (Tailwind/React style attributes; CSS injection only), and CSP is not a substitute for output encoding or XSS review. Web delivery is not a substitute for trusted signed binaries.

## Prioritized release gates

1. **Block production:** the latest local `npm audit` reported four moderate findings in the drizzle-kit / @esbuild-kit / esbuild dependency chain. Treat this as an unresolved dependency report, not a proven application exploit. No forced upgrades or speculative overrides were applied. Obtain a qualified dependency review, update or remove affected components and revalidate. Pin reviewed container digests and confirm supply chain and licensing. Require independent authorization, proxy, backup, retention, tunnel and client-security sign-off. Add server-enforced session lifetime, strong second factor, trusted-device policy, enforced encrypted-only rooms and tested encrypted recovery. If strict forward secrecy and automatic post-compromise recovery are mandatory, select an independently reviewed protocol meeting those properties before release; do not retrofit a custom ratchet.
2. **Block production until recovery is implemented:** bootstrap and test Matrix cross-signing, Secure Secret Storage, encrypted room-key backup, recovery-key/passphrase flows and new-device restore. Confirm backup creation, restore and wrong-key failure with disposable test accounts. Current IndexedDB persistence alone does not recover history on a second device or after browser storage loss.
3. **Block iPhone release:** no native binary has been built. The source customization and Sygnal config are a starting point. Validate actual Keychain and file protection, biometric lock, notification extension, APNs routing/privacy and foreground/background recovery. Eliminate remaining upstream service defaults. Apple delivery is not guaranteed. Verify capture-free telemetry settings on release builds. No other public messaging server is intended.
4. **Block public exposure:** run a real Docker/Portainer/Umbrel rehearsal, inspect permissions and network boundaries, test supported CPU and upgrades, review logs and secrets handling, tighten CSP, validate input limits, server-side authorization and rate controls, and exercise full off-host disaster recovery, including independent client key recovery. Do not expose administrative tools. Set monitoring for failed sync, login throttling, disk exhaustion and backup failures.
5. **Reliability:** web currently uses a live timeline with initial limit 100, not a complete searchable archive. No durable offline outbox, historical pagination, encrypted web attachments or persistent verified-device list. Temporary device accumulation needs cleanup. Direct and group receipt semantics, larger groups, time changes, long outages, concurrent sign-ins, membership rotation and sustained load need more work.

## Recovery — key-only (owner decision 21 December 2026)

Scope: one recovery key, generated once at setup, shown exactly once, and stored
offline by the user. Recovery on a new device = paste the key. A wrong key fails
safe: clear message, nothing created, nothing reset. No passphrase mode, no
escrow, no COVE-side key custody. `src/app/recovery.ts` orchestrates; the UI is
`src/app/recovery-panel.tsx` (Privacy panel).

**Setup.** `createRecoveryKeyFromPassphrase()` (random key, no passphrase) → the
key is displayed once with copy control and re-entry confirmation (the key
returns to the SDK only after the user types it back) →
`bootstrapSecretStorage({ createSecretStorageKey })` → `bootstrapCrossSigning`
with the account password for the UIA key upload → `checkKeyBackupAndEnable()`.
`resetKeyBackup()` runs at most once, only on confirmed first setup when the
server has no backup at all. Cancellation before confirmation leaves the account
completely untouched.

**Restore.** `decodeRecoveryKey` (checksummed — a mistyped key fails here, before
any SDK call) → the decoded key is served to the SDK only through the
`getSecretStorageKey` crypto callback → `bootstrapCrossSigning()` **without any
reset options** to recover the existing cross-signing secrets →
`loadSessionBackupPrivateKeyFromSecretStorage()` → backup trust check
(`trusted` and `matchesDecryptionKey`) → `restoreKeyBackup()`. A wrong key, a
missing backup or an untrusted backup stops the flow with a distinct message;
`resetKeyBackup()`/`deleteKeyBackupVersion()` are never called during restore
(they would strand existing keys).

**Key handling.** The decoded key lives only in an in-memory slot
(`recoveryKeySlot`) for the active session: no localStorage, no IndexedDB, no
cookies, no COVE routes, no logs. The slot is cleared on sign-out. The key never
appears in error messages (tested).

**Honesty label.** 13 orchestration mock tests (`tests/recovery.test.mjs`): setup
order and one-time backup creation, cancel-without-writes, no double setup,
restore order, wrong-key fail-safe with zero SDK calls, mid-flow mismatch mapping,
missing/untrusted backup handling, in-memory-only key slot, key absent from
errors. Against a live Synapse the following remain staging tests: SSSS account
data round trip, cross-signing upload UIA (`m.login.password`), key-backup
creation/upload, full backup restore and decryption of known events.

**Accepted residuals.** Losing the recovery key while losing all devices with
local crypto state means the account's history is unrecoverable — by design;
there is no escrow and support cannot help. The recovery key and the account
password are both root credentials and must be stored with care. SSSS secret
blobs are stored server-side (encrypted with the recovery key) and the server
can delete them (denial of service, not disclosure). Partial restores are
reported as partial, never as complete recovery.

---

## Browser device lifecycle — runbook model (owner decision 21 December 2026)

The earlier proposed `cove_lifecycle` database, tombstones and operator-auth system (see DEVICE-LIFECYCLE-DESIGN.md, retained as reference) were **cut by owner decision** in favour of manageable administration: Synapse is the device registry, and revocation is a runbook.

**Revocation runbook (lost or stolen device):**
1. Remove the device in COVE's device panel (self-service, password re-entry via Synapse UIA). Synapse revokes its access tokens immediately.
2. If the password may be compromised: the family admin resets that member's password with `logout_devices: true` (Synapse admin API `POST /_synapse/admin/v1/reset_password/{user_id}`), then the member re-logs on trusted devices.
3. Re-verify remaining devices with SAS.

**Accepted residuals:** COVE still cannot reject a deleted device ID at login (login with the old ID + password recreates a device) — closed operationally by step 2; UIA failures are throttled by Synapse only; the password remains the root credential (MFA/passkeys are a future replacement, not an addition). No COVE-side registry, enrollment service or operator auth is planned.

## Browser device lifecycle — earlier analysis (superseded by the runbook model)

COVE retains a stable, non-secret browser device ID and sends it as Matrix `device_id` during password login. This is not a device credential. Matrix login can reuse a known ID (invalidating its previous access token) or create a new device when the ID is unknown. A password holder who obtains another browser's ID can therefore displace its active token. COVE has no durable server-side device registry or revoked-device tombstone, so it cannot reject a deleted ID before Synapse login. The session gateway now validates the returned Synapse user/device/token fields and best-effort logs out any returned token if the response is malformed or the device ID differs from the requested ID; this cleanup does not replace registry enforcement.

The deployment's PostgreSQL `health` role is configured for the health check only; the COVE schema is empty and no lifecycle table exists. Do not repurpose that role without a separate reviewed database migration and least-privilege write role. Any lifecycle record must bind the canonical Matrix user ID to the Matrix device ID, preserve revoked tombstones, and contain no passwords, access tokens, refresh tokens, recovery secrets or encryption keys. First registration must be committed only after successful Matrix authentication; a browser-supplied ID alone is never proof of trust. Revocation administration must be authenticated, authorized, CSRF/origin protected and audited.

The public matrix-js-sdk 45.4.0 API supports `initRustCrypto()` with IndexedDB by default and exposes `clearStores()` as a destructive operation. It does not expose a supported read-only preflight proving that an existing Rust crypto IndexedDB store belongs to the expected Matrix device and contains its previous identity keys. The legacy `IndexedDBCryptoStore.containsData()` is not a Rust-store integrity API. COVE must not inspect undocumented IndexedDB internals or initialise replacement keys when continuity is unknown. Missing, corrupted or inaccessible storage must be treated as recovery-required once the required server registry exists. No recovery or cross-signing flow is currently implemented.

Normal logout must revoke only the current access token and retain the local Rust crypto store. Storage loss, browser profile reinstall, password change and device revocation are distinct lifecycle events; none proves old message keys can be restored. A revoked device ID must remain tombstoned in COVE even after Synapse deletes the device. See `CRYPTO-TEST-REPORT.md` for the investigation and test gaps.

## Evidence and limitations

The current feature-branch validation report is `CRYPTO-TEST-REPORT.md`. Stable device ID plumbing is implemented, but fail-closed IndexedDB integrity checks and a server-side revocation tombstone remain release blockers. The SDK does not expose a supported Rust-store preflight; COVE currently has no writable lifecycle database or authenticated revocation authority. No TypeScript, lint, build, npm audit, Chromium lock test or live Matrix crypto persistence test was executed during that work session. Do not interpret source changes or the test harness as a passing test result.

Local Chromium smoke test: filters, preview message, mobile navigation and chat creation. Isolated Synapse 1.167.1 / PostgreSQL 15 integration: role creation, config parse, three generated users over local HTTPS, cookie flags, invite/join, SDK device verification, ciphertext request and decrypted text at both recipients, temporary offline catch-up and ordering in that test, logout cookie removal, fresh device with unavailable keys. The test also encrypts a dump and config with age, restores to an independent database and compares event IDs and config files. Nginx 1.22 syntax tested with local upstream addresses and temp paths. The Compose stack specifies different production versions of PostgreSQL and Nginx. A source fixture check applied the native settings transformation with the git revision check simulated. None of these checks validates Apple, Docker, actual tunnel behavior, production backup schedules, all error paths, multi-family isolation, resistance to attack or end-to-end security of the deployed system.


## Dedicated device-lifecycle database — architecture proposed, not implemented

The approved direction is to use the existing PostgreSQL server with a separate `cove_lifecycle` database and independent credentials. The existing `cove` database, `health` role, Synapse database, homeserver role, current credentials, runtime files and data remain unchanged. The health account receives no lifecycle privileges.

The proposal separates a migration-only, non-runtime owner role from a restricted `cove_lifecycle_app` runtime role. The runtime role must have no DDL, ownership, role-management or cross-database privileges. PUBLIC grants and inherited memberships must be reviewed explicitly. An optional read-only audit role may be added after review. This is logical separation on the same PostgreSQL instance; host root, Docker administrators and PostgreSQL superusers remain common trust boundaries.

The proposed registry binds canonical Matrix user/device IDs immutably, with server timestamps, active/revoked status and a terminal revocation timestamp/reason. A separate append-only event history records registration, revocation requests/results, failures and denied reuse. The application role must not UPDATE or DELETE audit events. No passwords, access/refresh tokens, cookies, encryption keys or recovery secrets belong in lifecycle storage. A device ID must never be rebound to another account.

The proposed login policy accepts a canonical Matrix user ID for the initial lifecycle lookup, because a revoked device must be rejected before Synapse `/login`. Aliases and third-party identifiers need a separate account-resolution design. Unknown IDs require an explicit enrollment flow; browser-supplied IDs cannot establish trust. New enrollment uses a server-issued Synapse device ID and commits the canonical binding only after Synapse authentication. Unique constraints, serialized operations and final status checks ensure revocation wins over an in-flight login.

Administrative revocation requires a real operator identity/permission system, recent re-authentication, CSRF and strict Origin/Host checks, and an audit event. The recommended operation commits the COVE tombstone first, then requests Synapse device deletion using a server-only admin credential. COVE denial remains effective if Synapse is unavailable; upstream deletion is separately reported as pending, failed or confirmed. Do not claim Synapse token/device invalidation until confirmed. Direct homeserver/native access remains outside the COVE gateway.

Deployment would add separate runtime and migration-only secret configuration, a one-shot migration process, new-install bootstrap changes, a distinct existing-volume DBA procedure, and backup/restore reconciliation so stale snapshots cannot resurrect revoked devices. No Compose, setup, init, backup, restore, runtime environment or running deployment changes are part of this phase. Do not edit or rerun the existing init script on a populated PostgreSQL volume.

**Important limitation:** this database records lifecycle policy; it does not attest browser Rust crypto IndexedDB contents, restore lost encryption keys or recover encrypted message history. The matrix-js-sdk public API limitation remains a separate release blocker. See [DEVICE-LIFECYCLE-DESIGN.md](DEVICE-LIFECYCLE-DESIGN.md) for data model, flows, race handling, failure cases, threat analysis and deployment proposal.

This architecture is awaiting review. No application registry, migrations, operator endpoint or Synapse admin integration has been implemented.


## Matrix encryption recovery — architecture proposed, not implemented

The proposed recovery design uses Matrix cross-signing, Secure Secret Storage (SSSS) and signed encrypted room-key backup through the matrix-js-sdk Rust CryptoApi. It does not add a COVE key vault or custom cryptography. Cross-signing establishes account-level trust; SSSS encrypts private cross-signing keys and the backup decryption key; the homeserver stores encrypted Megolm session-key backup data. These are distinct key types and none is the Matrix login password.

The SDK APIs identified include CryptoApi.bootstrapCrossSigning, bootstrapSecretStorage, createRecoveryKeyFromPassphrase, isCrossSigningReady, isSecretStorageReady, getCrossSigningStatus, getSecretStorageStatus, requestOwnUserVerification, requestDeviceVerification, crossSignDevice, checkKeyBackupAndEnable, isKeyBackupTrusted, loadSessionBackupPrivateKeyFromSecretStorage, restoreKeyBackup, resetKeyBackup, and the CryptoCallbacks.getSecretStorageKey/cacheSecretStorageKey callbacks. Verification uses VerificationRequest and Verifier APIs for SAS/QR. The SDK, not COVE, must implement key backup encryption, signature validation, upload/download and import.

A recovery key/passphrase can unlock SSSS. The SDK can then restore private cross-signing keys and the backup decryption key. A new device can restore only Megolm sessions whose keys were successfully backed up or securely shared. Missing backup entries, lost backup decryption keys and keys never uploaded/shared are unrecoverable if no trusted device retains them. Password reset does not restore cryptographic keys. Device deletion does not erase keys or plaintext already copied to a lost device.

The recovery key is a high-value secret: show it once, require confirmation of offline storage, never send it to COVE, persist it in browser storage, or log it. Do not automatically reset SSSS/cross-signing or replace backups after a wrong key or failed restore. Backup metadata must be trusted before enabling/importing. Recovery does not provide forward secrecy or post-compromise security.

The cove_lifecycle database remains a policy registry only. It must never store cryptographic keys or claim that a registered device is cryptographically trusted. Matrix remains authoritative for cross-signing, verification, SSSS and room-key backup. A new recovery device receives a new Matrix device ID and lifecycle row; revoked IDs remain revoked.

**SDK pin caveat:** package.json declares matrix-js-sdk ^45.4.0 and the inspected branch has no lockfile. Exact resolved code is therefore not pinned. Pin and verify actual 45.4.0 declarations/source before implementation. The design and API inventory are in [MATRIX-RECOVERY-ARCHITECTURE.md](MATRIX-RECOVERY-ARCHITECTURE.md).

No recovery feature, native iOS work, dependency change, migration or deployment change has been made. All recovery workflows remain unimplemented and untested.


## Recovery implementation planning — exact dependency and API status

The current feature branch includes package-lock.json (lockfileVersion 3), which resolves matrix-js-sdk 45.4.0 and @matrix-org/matrix-sdk-crypto-wasm 19.3.1. package.json still uses the range ^45.4.0; pin the manifest to 45.4.0 in a later approved implementation change. The earlier statement that no lockfile existed was incorrect.

The proposed recovery APIs include CryptoApi.bootstrapCrossSigning, bootstrapSecretStorage, createRecoveryKeyFromPassphrase, checkKeyBackupAndEnable, isKeyBackupTrusted, loadSessionBackupPrivateKeyFromSecretStorage and restoreKeyBackup. The plan records UIA and secret-storage callback signatures. SDK documentation was reviewed, but local declaration compilation was not performed; require npm ci and a TypeScript API spike before implementation.

The SDK's restoreKeyBackup returns total/imported counts and does not require MSC3814 device dehydration support. isDehydrationSupported is only for dehydrated-device features. Do not use direct passphrase-to-backup-key restore or destructive reset methods as routine recovery.

The existing-device limitation remains: public SDK APIs do not provide a supported read-only pre-init integrity attestation for the Rust crypto IndexedDB store. Post-init status methods cannot prove old local device/room-key continuity. Treat uncertain storage as recovery/new-device flow until supported continuity is available. See RECOVERY-IMPLEMENTATION-PLAN.md.

No application, dependency, configuration, database, secret or deployment changes were made in this planning phase.


## Verification update — 20 December 2026

The feature branch logout sequencing change was pulled and checked locally. Full ESLint completed with zero errors and three existing Next.js image-optimisation warnings. The production build completed successfully using a deliberately unreachable local `DATABASE_URL`; TypeScript and static page generation passed. No production database connection was made. These checks do not establish runtime logout/revocation or crypto-store continuity.

The browser lock test previously passed locally on macOS/Brave. It tests Web Locks exclusivity and tab-close release only. Browser restart, IndexedDB persistence, Safari/iOS and Synapse integration remain unverified. The browser-generated device ID still cannot be safely distinguished as first-time enrolment versus a returning device with lost local storage; do not silently create a replacement identity for an existing account.

## Verification update — 21 December 2026

Workspace isolation for this remediation pass was confirmed before any code change: the working branch is an Arena fork of the PR #1 tip `a3ff6b9`, the tree was clean, the original PR branch is untouched, and this document and `HANDOVER.md` were present. `npm ci` re-established a real local baseline: TypeScript typecheck passed, `test:gateway` passed 3/3, `test:sas` passed 5/5 mock tests (the earlier failures were only missing `node_modules`), and lint reported zero errors with the three pre-existing inbox `<img>` warnings.

The first implemented item is defense-in-depth login rate limiting at the session gateway (per-account and per-IP fixed windows, generic 429 with `Retry-After`, no account-enumeration signal). It is covered by seven unit tests in `tests/rate-limit.test.mjs` using a mock clock. These are unit tests only: no live Synapse login, throttling, or multi-instance behaviour has been tested, and the in-memory store limitation (no shared counters behind a load balancer) is documented in `src/rate-limit.ts`. Device lifecycle (P3) and cross-signing/SSSS/recovery (P5) remain unimplemented and await architectural approval; the CSP, unverified-device, SAS timeout/startup-race and remaining hardening items are next in the approved sequence.

The plaintext-send gate was then hardened after a bypass audit. The previous substring-based checks could be evaded by path-traversal disguises of the encrypted-send skip and by percent-encoded path separators that hide `/send/` from the gate while reaching upstream decoded. The gate now rejects `%2f`/`%5c` anywhere in the proxied path, detects sends case-insensitively, and permits only exact decoded event-type matches (`m.room.encrypted` or the native `m.key.verification.*` events). The `m.room.message` verification-request exception is pinned to the exact content shape the pinned SDK sends — validated against matrix-js-sdk 45.4.0, matrix-sdk-crypto-wasm 19.3.1, matrix-sdk-crypto 0.21.0 and Ruma 0.18 source: exactly `{msgtype, body, methods, from_device, to}` with the fixed request body template; free-text bodies, extra keys (including `formatted_body`), unknown methods and malformed identifiers are rejected. Twelve gateway unit tests cover the accept and reject cases. Not claimed: live two-device Synapse SAS delivery through the hardened gate (integration test pending staging), and two residual metadata channels (user-ID-shaped request fields, verification-cancel reasons) that clients render only as verification metadata.

Finally the page CSP moved to nonce-based strict CSP via the Next 16 proxy convention: `script-src` is `'self' 'nonce-…' 'strict-dynamic' 'wasm-unsafe-eval'` with a fresh nonce per request and no `'unsafe-inline'`; every script tag in served HTML carries the nonce (verified against a local production server). `style-src` retains `'unsafe-inline'` as a documented residual. `npm run audit:deps` (fail on high/critical) and a GitHub Actions workflow now gate the unit suites, typecheck, lint and dependency advisories; the four moderate drizzle-kit chain findings remain open for qualified review. Dependency usage was re-verified: `playwright-core` and `@sparticuz/chromium` are used by the browser test harness and were kept.

The direct Matrix edge restriction was then completed. Prior analysis of stock Synapse source showed the previous edge rule missed `POST /rooms/{id}/send/{event_type}` without a transaction ID (a routed, event-creating endpoint in `register_txn_path`) and every send under the legacy two-segment `api/v1` prefix, both exploitable as plaintext message sends. The rule in `deploy/edge.conf` now blocks `m.room.message` sends across all API prefixes and method/txn shapes with a case-insensitive, `%2f`-aware pattern, and carries no SAS exception — the narrow validated exception remains exclusive to the COVE web gateway. Documented limitation: direct Matrix clients lose in-room DM verification requests (to-device verification is unaffected). Regression tests parse the real config and emulate nginx matching (7 tests); syntax was validated with crossplane and a second regex engine locally, with real `nginx -t` wired into CI via `deploy/validate-edge.sh` (pending its first run). Accepted residual: `PUT /rooms/{id}/state/m.room.message/{key}` state events remain outside the send rule's scope.

Receive-side authenticity indicators were added using the SDK's read-only `getEncryptionInfoForEvent()`: every rendered message from another device carries a visible **Verified**, **Unverified** ("Encrypted by an unverified user") or **Unknown/unsigned** state, derived fail-closed from `EventEncryptionInfo` shield colour/reason codes. This is presentation only — messages are never discarded or hidden, no keys are touched, and no verification status is changed. The mapping is pinned to the 45.4.0 enum values by mock tests with drift detection. Not claimed: live visual verification with real encrypted traffic (staging test remains).
