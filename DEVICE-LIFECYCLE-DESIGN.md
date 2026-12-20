# COVE device lifecycle architecture (proposal)

**Status: design plus isolated SQL migration draft — not deployed or runtime-tested.** The initial schema is in `db/lifecycle/migrations/0001_device_lifecycle.sql`; provisioning and test requirements are in `db/lifecycle/README.md`. No database was created or modified. This work does not solve browser crypto-store integrity or encrypted-history recovery.

## 1. Architecture decisions

Use the existing PostgreSQL server/container, but create a separate 'cove_lifecycle' database. Keep the existing 'cove' database, 'health' role, Synapse database, homeserver role, credentials and data unchanged. The health account receives no lifecycle grants.

Proposed roles:

| Role | Purpose | Permissions |
|---|---|---|
| cove_lifecycle_owner | Schema/object owner; migration-only | DDL and ownership; no runtime login |
| cove_lifecycle_app | Web runtime | CONNECT to the lifecycle database only (verified against effective PostgreSQL grants), schema USAGE, SELECT and EXECUTE on login-event/registration procedures; no direct table writes, DDL, ownership or role membership |
| cove_lifecycle_revoker | Revocation capability group | NOLOGIN; EXECUTE only on the revocation procedure; no member until operator authentication is designed |
| cove_lifecycle_auditor (optional) | Audit review | SELECT only on approved audit views/tables |

PostgreSQL roles are cluster-wide. Revoke PUBLIC database/schema/table defaults, restrict CONNECT, explicitly grant privileges, and verify there are no inherited memberships or PUBLIC grants. The app role must not own tables and must not have SUPERUSER, CREATEDB, CREATEROLE, replication privileges or membership in the owner role. The migration owner credential is never mounted into the web container.

This is logical isolation on one PostgreSQL server, not a separate compromise/failure domain. PostgreSQL's default PUBLIC CONNECT grant may let the runtime role connect to other databases unless effective privileges are checked. Verify `has_database_privilege` for every other database before using a shared cluster; do not revoke existing PUBLIC grants without an impact review. If access cannot be safely isolated, use a separate PostgreSQL instance/cluster. PostgreSQL superuser, host root, Docker administrator or database-container compromise can cross the boundary.

## 2. Data model and invariants

Use version-controlled SQL migrations and a separate lifecycle migration journal/config. Do not use schema push in production.

### device_registry

- Canonical Matrix user ID returned by Synapse.
- Canonical Matrix device ID returned by Synapse.
- Server-generated registration timestamp.
- Status: active or revoked.
- Nullable server-generated revocation timestamp.
- Controlled revocation reason code.
- Composite primary key on (Matrix user ID, Matrix device ID).
- Registration and revocation are recorded in the separate append-only event table by the application transaction.

Matrix device IDs are opaque and must be treated as case-sensitive. The current schema deliberately does not assume device IDs are globally unique across different Matrix users; the immutable binding is the account/device pair. Confirm Synapse's deployed semantics before considering any stronger global constraint.

### device_lifecycle_events

Append-only event history: UUID, canonical user/device IDs, event type, server timestamp, actor type and stable operator identifier, correlation ID, controlled reason code and allow-listed metadata. The current migration allows device_registered, login_allowed, login_denied_revoked, revocation_requested, device_revoked, synapse_deletion_confirmed and synapse_deletion_failed. Keep application event names aligned with the database constraint; add new types only through a reviewed migration.

Do not store passwords, access/refresh tokens, cookies, encryption keys, recovery secrets, request bodies or arbitrary headers. The runtime role receives SELECT only on the audit table. Event creation goes through a SECURITY DEFINER append procedure restricted to login outcome events, hard-coded to the system actor, and checked against the locked device state. It cannot create operator events or claim Synapse deletion succeeded. Registration uses a separate procedure that derives the account actor from the canonical Matrix user ID and writes the registry row and registration event atomically. The owner role remains migration-only. This protects against the application role, not a PostgreSQL superuser; stronger tamper evidence needs an external immutable audit sink.

### Optional lifecycle_operations

A separate mutable operational table can track retries, leases, fencing versions and last error categories. It is not the audit log. Keep its update grants narrow.

### Invariants

1. Account/device binding is immutable.
2. A canonical account/device pair cannot be rebound or reactivated; equal opaque device-ID strings on different accounts are not treated as a collision.
3. Revoked is terminal; no reactivation or reuse.
4. Audit events are append-only.
5. A browser-supplied ID is a lookup hint only and cannot create a trusted row.
6. Only authenticated Synapse responses establish canonical user/device values.
7. No credentials or cryptographic key material are stored.

## 3. Login and explicit registration

### Canonical account resolution

To reject a revoked ID before calling Synapse /login, COVE must know the canonical Matrix user ID for the lookup. The safest initial scope is to accept only a canonical Matrix user ID as the login identifier, validate its homeserver domain against the configured deployment, and reject aliases, email/phone identifiers and ambiguous forms. Synapse remains authoritative: its returned user_id must exactly match the validated account. Supporting other Matrix login identifiers requires a separate safe account-resolution design; do not guess from a username or alias.

### Existing-device login (target sequence)

1. Browser submits canonical Matrix user ID, password and persisted device ID over same-origin HTTPS. All are untrusted input.
2. COVE validates Origin/CSRF, format, account domain, rate limits and session policy.
3. COVE checks the global device binding and account/device record. A binding to another account is denied. A revoked row is denied before Synapse login, with a denial event. An unknown ID is not silently treated as an existing device.
4. An active row may proceed only if a separate browser crypto-continuity gate passes. That gate is not currently available through the reviewed matrix-js-sdk public API. Until a supported attestation or reviewed recovery design exists, production fail-closed login cannot satisfy this condition.
5. Serialize login and revocation for this account/device using a bounded lock/lease with fencing version. Do not hold a database transaction open across an unbounded network call.
6. Call Synapse login with the approved ID. Verify returned canonical user_id and device_id exactly. On mismatch, reject and best-effort log out the returned token.
7. Recheck active status under the same serialized operation immediately before issuing the COVE session cookie. If revocation won the race, issue no cookie and best-effort invalidate the upstream token.
8. Return the protected COVE session cookie only after every check succeeds.

The current implementation stores the upstream access token in a protected cookie. The session gateway now validates the Synapse response fields and, if Synapse returns an unexpected device ID or malformed identity/token fields, best-effort calls `/logout` for any returned token before rejecting the login. This cleanup is not a substitute for lifecycle registry enforcement; it remains a separate security-review item.

### Explicit first-device enrollment

Unknown IDs must be denied on ordinary login. New-device enrollment is a separate explicit user action:

1. Browser requests a short-lived, one-use enrollment challenge.
2. COVE authenticates the Matrix account through Synapse without accepting the browser's proposed device ID as an established identity.
3. Synapse returns canonical user_id and a server-issued device_id. COVE ignores any browser-supplied ID for enrollment.
4. COVE atomically creates the immutable binding, active registry row and registration event. Only then may it issue a COVE session and return the server-issued ID for browser persistence.
5. If database commit fails after Synapse creates a provisional device, do not report success or issue a COVE cookie. Best-effort invalidate the provisional session/device and record an idempotent cleanup operation.

Enrollment requires explicit user intent, a one-use challenge bound to the canonical account and short expiry, strict Origin/CSRF checks, rate limits and anti-automation controls. A password authorizes Matrix account access; it does not prove continuity with old encryption keys.

### Race control

- Unique constraints are the final arbiter; SELECT-then-INSERT alone is unsafe.
- Serialize registration, login and revocation for the same binding.
- Use operation IDs, expiry and monotonically increasing fencing versions so stale workers cannot finish after a newer revocation.
- Concurrent enrollments: exactly one binding wins; losers fail closed and clean up provisional Synapse sessions/devices.
- Recheck active status immediately before issuing a cookie.
- Revocation wins over in-flight login once its durable tombstone commits.
- Use idempotency keys without allowing them to bypass authorization.

## 4. Administrative revocation

No operator identity provider or admin role currently exists. A NOLOGIN database group role (`cove_lifecycle_revoker`) holds the revocation-procedure grant, but no login role is a member. This deliberately separates the capability from the general web runtime without pretending that a database role proves a human operator's identity.

**Interim decision: do not build a browser-based admin endpoint.** The safest first operator workflow is an explicitly invoked, host-local administrative command, protected by the Umbrel host's existing administrator access. It must run as a separate one-shot process, not inside the public web request handler, and receive its database/Synapse credentials only through protected secret files or an equivalent secret manager. Do not put credentials in Portainer stack text, Git, command-line arguments or logs. This is a proposed direction only; no CLI or operator credential has been created.

If a browser admin console is considered later, select an identity provider and require all of the following before implementation: authenticated operator identity, explicit role/permission check, recent re-authentication, CSRF token and strict Origin/Host validation, HTTPS, rate limits and an audit event. If Cloudflare Access is used, the application must independently validate the Access assertion and ensure the origin cannot be reached around the Access policy. Never rely on a hidden URL, an unverified identity header or a shared query parameter.

### Recommended two-stage operation

1. Authorize operator and validate target binding.
2. Under a serialized transaction, append revocation_requested, transition the registry row to revoked, set server timestamp/reason and append the durable revoked event. Commit this COVE tombstone first. It immediately blocks future COVE gateway logins.
3. Call the supported Synapse admin device-deletion endpoint using a server-held admin credential. Keep it out of browser code, logs, health credentials and Portainer stack text. Use a dedicated narrowly privileged admin identity if Synapse supports it.
4. Append synapse_device_deleted only after confirmed success. On timeout/error/ambiguous result, append a failure event and retain a pending retry operation.
5. Report separate states: **COVE access revoked** and **Synapse device deletion pending/failed/confirmed**. Never claim upstream deletion until confirmed.

Do not roll back the COVE tombstone because Synapse is unavailable. This is the safe fail-closed semantic: COVE denial is durable first; upstream token/device invalidation is a separately tracked operation. Existing Synapse tokens may remain valid until Synapse invalidates them. Direct homeserver/native access is outside the COVE gateway and requires Synapse-side revocation. Do not claim global revocation until that operation succeeds.

## 5. Failure handling

| Failure | Required result |
|---|---|
| Lifecycle DB unavailable | Fail closed before Synapse login; no health-DB fallback |
| Unknown ID on ordinary login | Deny; explicit enrollment required |
| Revoked ID | Deny before Synapse login |
| ID bound to another account | Deny; never rebind |
| Synapse returns different canonical IDs | Reject; best-effort upstream logout; no COVE cookie |
| DB commit fails after provisional Synapse login | No success; best-effort invalidate and track cleanup |
| Concurrent enrollment | Constraint/lock selects one winner; others fail closed |
| Revocation races with login | Tombstone wins; no cookie after commit |
| Synapse unavailable during revocation | COVE tombstone remains; upstream deletion pending |
| Synapse deletion fails/times out | Do not claim deletion; append failure and retry |
| Audit append fails | Do not perform privileged mutation |
| Operator auth or CSRF fails | No mutation |
| Browser crypto continuity unknown | Recovery required; no replacement identity/login |

## 6. Data-flow diagrams

### Existing device (crypto continuity remains a blocker)

    Browser             COVE API          Lifecycle DB          Synapse
       | canonical ID, password, device ID |
       |------------------>|                    |                   |
       |                   | validate origin    |                   |
       |                   | lookup binding --->|                   |
       |                   |<--- active/revoked/unknown              |
       |                   | revoked/unknown: deny; no /login        |
       |                   | crypto continuity gate (not available) |
       |                   | lock + recheck ---->|                   |
       |                   |---------------- Matrix /login --------->|
       |                   |<--------------- canonical IDs/token ----|
       |                   | verify + recheck active                  |
       |<------------------| set COVE cookie only if all checks pass |

### Explicit enrollment

    Browser             COVE API          Lifecycle DB          Synapse
       | explicit begin --->| create one-use challenge                |
       |                   | authenticate / request new device ------>|
       |                   |<---------------- canonical user + device |
       |                   | atomic binding + registration event ---->|
       |<------------------| server-issued ID and session             |
       |                   | DB failure: no success; cleanup provisional|

### Revocation

    Operator            Admin API          Lifecycle DB        Synapse Admin
       | authenticated + CSRF |
       |--------------------->| authorize/lock  |                    |
       |                      | append tombstone>| COMMIT             |
       |<---------------------| COVE revoked    |                    |
       |                      |---------------- delete request ------>|
       |                      |<--------------- result ---------------|
       |                      | append success/failure event           |
       |<---------------------| report upstream deletion state         |

## 7. Deployment and operations (design only)

### Proposed server-side configuration

- LIFECYCLE_DATABASE_URL: runtime URL for cove_lifecycle_app; required in live mode; never reuse DATABASE_URL.
- LIFECYCLE_MIGRATION_DATABASE_URL: owner URL supplied only to a one-shot migration process/operator shell; never to the web service.
- SYNAPSE_ADMIN_BASE_URL and SYNAPSE_ADMIN_TOKEN: only if required by the selected supported Synapse admin endpoint; server-side only.
- Administrative authentication configuration and CSRF/session signing configuration, after the operator-auth design is approved.

Generate secrets with a cryptographically secure OS generator. Store in root-readable runtime secret files or a secret manager; exclude from Git, images, command lines, logs and screenshots. Define rotation with an overlap window. Exact secret delivery and names require approval.

### Initialization and migrations

For new installations only, PostgreSQL bootstrap would create the lifecycle database and roles, revoke PUBLIC access, grant CONNECT narrowly and set restrictive default privileges. The existing PostgreSQL bootstrap superuser remains the bootstrap authority.

For an existing installation, a separate DBA procedure must create the database and roles on the current server without modifying cove, synapse, existing users, passwords or data. Require target-instance confirmation, verified backup and maintenance approval. Do not edit or rerun the current init script against an existing volume: init scripts run only on an empty PostgreSQL data directory.

The initial checked-in SQL migration is a draft and has not been applied. Before deployment, test it on disposable PostgreSQL, review SQL and grants, test backups/restores, and use a one-shot migration identity. The web runtime must receive only the separate lifecycle runtime credential. Permission tests must prove the app cannot DDL, access other databases, read migration credentials or alter/delete audit history. No migration is included or run in this phase.

### Backup and restore

Back up cove_lifecycle as a separately named database alongside Synapse/configuration using encrypted off-host storage. Restore lifecycle data consistently with Synapse. A stale lifecycle snapshot can resurrect access: before reopening login, reconcile forward-only revocations from the latest available independent audit/revocation export. Never silently downgrade revoked to active. Test grants, migration version, append-only protections and pending Synapse deletion operations.

### Rollback

Do not drop the database or reverse destructive migrations as an application rollback. Prefer forward-fix migrations. For code rollback, stop lifecycle traffic, restore the prior compatible app image and leave lifecycle schema/data intact. For a defective migration, use a reviewed corrective migration or restore a verified snapshot while login remains offline; reconcile revocations before reopening. Database unavailable means live login remains closed.

### Umbrel / Portainer impact

The current Compose stack has one PostgreSQL service, one runtime database env file and a health-only DATABASE_URL. A future deployment change would need:
- protected lifecycle runtime env/secret file mounted only into web;
- migration-only secret file mounted only into a one-shot migration job/operator process;
- bootstrap changes for new installs and a distinct DBA upgrade procedure for existing volumes;
- a migration service/profile not automatically run by normal web startup;
- lifecycle connectivity health checks without granting health access to lifecycle data;
- backup/restore scripts including cove_lifecycle;
- Portainer instructions keeping secret values out of the stack editor/Git and preserving host permissions.

No Compose, setup, init, backup, restore, runtime env or running service is changed in this phase.

## 8. Threat analysis

### Runtime integration preparation update (2026-12-20)

The application has an isolated lifecycle pool configured only from
`COVE_LIFECYCLE_DATABASE_URL`. The login route's lifecycle gate remains
hard-disabled pending crypto continuity and explicit enrollment review.
Its route tests use mocked lifecycle and Synapse dependencies; they do not
prove PostgreSQL function permissions or production enforcement.

Migration 0001 supports only `login_allowed` and `login_denied_revoked` in
`append_device_event`, and requires the referenced binding to exist in the
matching state. It therefore cannot audit unknown-device attempts,
account/device mismatches, or lifecycle database failures. The application
must not write those events directly to the audit table. Those outcomes remain
unaudited until a separately reviewed migration defines event semantics,
guards, and grants. A failure to append an allowed/revoked decision fails the
login closed before Synapse.

The pinned matrix-js-sdk 45.4.0 public `CryptoApi.getOwnDeviceKeys()` method
returns the current device's public Ed25519 and Curve25519 keys. Its API does
not attest that an existing browser crypto store belongs to an expected
registered Matrix device identity. This is not a supported continuity
preflight; do not infer encryption continuity from registry membership or key
availability.

| Threat | Control | Residual risk |
|---|---|---|
| Forged/borrowed device ID | Canonical account lookup and immutable binding | Password compromise still enables account access |
| Revoked ID reuse | Durable tombstone before Synapse login | Direct Synapse/native access is outside gateway |
| Account/device binding substitution | Immutable composite account/device key; registry lookup must use canonical user ID and device ID together | Login must resolve canonical user ID safely before lookup |
| Concurrent login/revocation | Locks, fencing, unique constraints, final status check | Crash recovery and lease expiry need tests |
| App compromise | Runtime role lacks DDL and audit mutation | App can still exercise granted privileges |
| Health account compromise | Separate database and credentials; no lifecycle grants | Host/DB superuser compromise crosses boundary |
| Operator compromise | MFA/re-authentication, least privilege, CSRF and audit | Authorized operator can revoke devices |
| Synapse admin token theft | Server-only secret, restricted use and rotation | Admin API may be broadly privileged |
| Stale database restore | Reconcile forward-only revocations before login | Needs independent latest revocation source |
| XSS/same-origin compromise | CSP and supply-chain controls | Script may act through authenticated user session |
| Browser crypto storage loss | Recovery-required; no automatic replacement | Existing SDK lacks supported preflight; history remains unavailable |
| Malicious DB administrator | Restricted app role and append-only events | Superuser can rewrite data; external immutable audit needed |

## 9. Decisions required before implementation

1. Approve canonical-Matrix-ID-only login initially, or commission safe account resolution for aliases/3PID.
2. Select and test the Synapse admin device-deletion endpoint and credential scope.
3. Select operator authentication/authorization and operator account recovery.
4. Confirm device ID uniqueness semantics for this Synapse deployment.
5. Approve backup retention and independent forward-only revocation reconciliation.
6. Resolve the SDK/browser crypto-continuity blocker. A lifecycle DB neither attests IndexedDB nor restores encryption keys.
7. Approve environment/secret delivery and the existing-volume DBA migration runbook.

## 10. Approval gate

Historical status note, superseded by Section 8: an isolated SQL migration draft and disposable-runtime test script have since been added. No database, application code, environment template, Compose/setup/init/backup/restore script or live deployment has been changed. Runtime integration remains blocked on login semantics, operator authorization, Synapse deletion, backup/restore and crypto-continuity limitations.


## 8. Schema migration draft — 20 December 2026

A first isolated PostgreSQL migration has been added under `db/lifecycle/migrations/0001_device_lifecycle.sql`. It creates a dedicated `cove_lifecycle` schema containing:

- `device_registry`: canonical Matrix user/device binding, server-default registration timestamp, active/revoked state, terminal revocation fields and update timestamp.
- `device_lifecycle_events`: UUID event ID, server-default timestamp, event/actor classifications, request correlation ID, controlled reason code and JSON object metadata.
- Registry trigger: new rows must begin active; account/device identity and registration timestamp cannot be changed; revoked records cannot be changed or deleted; revocation requires a controlled reason.
- Audit triggers: UPDATE, DELETE and TRUNCATE are rejected.
- Runtime role has SELECT only on the two tables and EXECUTE on `register_device` and the constrained operational-event append function. It has no direct table-write, DDL, DELETE or TRUNCATE privileges.
- Default privileges for future tables, sequences and functions created by the migration owner revoke PUBLIC access; later migrations must grant only explicitly reviewed privileges.
- `register_device` creates the registry row and registration audit event in one transaction, and derives the actor identity from the canonical Matrix user ID. The general web role cannot forge operator actors or Synapse-deletion outcome events through the login-event procedure.
- The general web role cannot execute `revoke_device`; its grant belongs to the separate `cove_lifecycle_revoker` NOLOGIN group role. No login role is a member. A future isolated revocation service may receive membership only after operator authentication, recent re-authentication, CSRF and audit controls are designed and reviewed.

The schema uses a composite primary key for (Matrix user ID, Matrix device ID). Device IDs are treated as opaque and case-sensitive; no global uniqueness assumption is made across different Matrix users.

### Migration safety and limitations

- The migration expects `cove_lifecycle_owner` and `cove_lifecycle_app` to exist. It does not create roles, databases, passwords or deployment configuration.
- It is intentionally non-idempotent. Duplicate-object errors are stop conditions, not a reason to drop objects or retry destructively.
- It must be applied only to a newly provisioned, separate `cove_lifecycle` database after review and disposable-PostgreSQL testing. Never apply it to the existing COVE or Synapse database.
- The migration and provisioning guide have not been executed against PostgreSQL. SQL syntax, trigger behaviour, role grants, concurrent transactions and rollback behaviour remain unverified.
- No application connection pool, API route, login check, enrollment flow or revocation workflow uses this schema yet. The existing `DATABASE_URL` and deployment settings are unchanged.
- Database append-only triggers protect against the runtime role, not a database owner or PostgreSQL superuser. Stronger tamper evidence requires an external audit sink.

The current phase is therefore **schema draft only**, not a functioning device lifecycle control. Do not enable production enforcement until disposable integration tests and the separate browser identity-continuity gate are resolved.
