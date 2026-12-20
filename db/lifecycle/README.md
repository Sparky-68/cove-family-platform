# COVE lifecycle database

**Status: migration drafted; not applied or runtime-tested.**

This directory defines a separate `cove_lifecycle` PostgreSQL database for COVE device admission and revocation records. It is intentionally not wired into the current application database client.

## Hard safety boundary

- Do not apply this migration to the existing COVE application database or Synapse database.
- Do not edit or rerun an existing PostgreSQL volume's initialization scripts.
- Do not run this against production/Umbrel until the SQL has been reviewed and tested against a disposable PostgreSQL instance.
- Do not put passwords in this repository, shell history, compose files, Portainer stack text, or migration files.
- The application must not receive the migration-owner credential.
- No Matrix passwords, access/refresh tokens, cookies, private keys, recovery keys, message content or request bodies belong in this database.

## Intended role separation

Create the database and roles through an administrator-controlled, one-time provisioning operation. The names below are reserved for this purpose; check for existing roles/databases first and stop if any already exist rather than modifying them.

- `cove_lifecycle_owner`: `NOLOGIN`, owns schema and objects, migration-only.
- `cove_lifecycle_app`: login role used by the COVE lifecycle runtime; no DDL, role membership, database creation or superuser privileges.
- `cove_lifecycle_revoker`: `NOLOGIN` group role with permission to call only the revocation procedure. No login role is a member yet; do not grant membership until a separate operator-authenticated revocation service has been designed and reviewed.
- A separate migration login may be granted membership in `cove_lifecycle_owner` so it can `SET ROLE` while applying migrations. It is never mounted into the web runtime.

Illustrative provisioning statements (run only after confirming the names do not already exist):

```sql
CREATE ROLE cove_lifecycle_owner
  NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION;

CREATE ROLE cove_lifecycle_app
  LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION;

CREATE ROLE cove_lifecycle_revoker
  NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION;

CREATE DATABASE cove_lifecycle OWNER cove_lifecycle_owner;
REVOKE ALL ON DATABASE cove_lifecycle FROM PUBLIC;
GRANT CONNECT ON DATABASE cove_lifecycle TO cove_lifecycle_app;
GRANT CONNECT ON DATABASE cove_lifecycle TO cove_lifecycle_revoker;
```

**Important:** PostgreSQL's default `PUBLIC CONNECT` grant can allow the app role to connect to other databases on the same cluster. Do not globally revoke existing grants as part of this change. Before using a shared cluster, inspect effective access:

```sql
SELECT datname,
       has_database_privilege('cove_lifecycle_app', datname, 'CONNECT') AS app_can_connect
FROM pg_database
WHERE datallowconn
  AND datname <> 'cove_lifecycle'
ORDER BY datname;
```

If any existing database is accessible, stop. Have an administrator assess the impact of changing that database's PUBLIC grants and explicitly grant CONNECT to its required roles, or use a separate PostgreSQL instance/cluster for lifecycle data. A separate database name alone does not prove database-level isolation.

Set the app role's password out-of-band using the approved secret-management process (for example, connect interactively with `psql`, then enter `\password cove_lifecycle_app` at the psql prompt). Never use a literal password in SQL or commit it. If using a migration login, grant it membership in the owner role using your approved database administration process. Restrict network access so only the COVE server can reach this database; do not publish PostgreSQL externally.

## Migration

The initial schema is `migrations/0001_device_lifecycle.sql`. It expects `cove_lifecycle_owner`, `cove_lifecycle_app` and `cove_lifecycle_revoker` to exist, plus a migration connection permitted to `SET ROLE cove_lifecycle_owner`.

Before any real deployment:

1. Use PostgreSQL 13 or later (for the core `gen_random_uuid()` function); create a disposable instance/database with the intended deployment major version.
2. Apply the migration there with `psql -v ON_ERROR_STOP=1 -d cove_lifecycle -f db/lifecycle/migrations/0001_device_lifecycle.sql`.
3. Inspect schema ownership, table grants, function grants, trigger definitions and role memberships.
4. Connect as `cove_lifecycle_app`; prove SELECT and the approved stored procedures work; direct table writes, registry mutation, audit mutation and DDL fail; forged operator events and Synapse-deletion claims are rejected; and the revocation procedure is not executable by the general web role.
5. Run the runtime permission/invariant checks as `cove_lifecycle_app` against the disposable database:
   `psql -v ON_ERROR_STOP=1 -d cove_lifecycle -U cove_lifecycle_app -f db/lifecycle/tests/0001_runtime_invariants.sql`.
   The script wraps all test records in a transaction and rolls them back.
6. Test concurrent registration/revocation and transaction rollback behaviour; the supplied script does not cover concurrency.
7. Have the SQL reviewed before considering a production migration.

For the denial-audit extension, apply `migrations/0002_lifecycle_audit_extension.sql`
only after migration 0001 on the same disposable database, then run
`tests/0002_audit_extension.sql` as `cove_lifecycle_app`. The extension records
attempted account/device identifiers in the existing audit columns; restrict
audit-table readers accordingly. It provides no database event for a database
outage, because PostgreSQL cannot record while unavailable. The application
emits only a structured category and generated request UUID to its existing
server log for lifecycle lookup/audit failures. Logging errors and identifiers
are not returned to clients.

The migration is intentionally not idempotent. A duplicate-object error is a stop condition: investigate the target database; do not drop objects or rerun with destructive cleanup.

## Runtime integration is not included yet

The current `src/db/index.ts` uses `DATABASE_URL` for the existing application database. This migration does not change that client or its credentials. A future implementation must add a separate lifecycle pool using a dedicated `COVE_LIFECYCLE_DATABASE_URL`, fail closed if lifecycle enforcement is enabled but unavailable, and ensure the app role connects only to `cove_lifecycle`.

Do not enable the new environment variable or change deployment configuration as part of this schema-only phase.

## Data and state rules

- The primary key binds the canonical Matrix user ID and device ID together. Device IDs are opaque and case-sensitive; do not assume global uniqueness across Matrix users.
- A browser-supplied device ID is only a lookup hint. Only values returned by an authenticated Synapse response may be recorded as canonical.
- Registry rows are created only through `register_device`, which derives the account actor from the canonical Matrix user ID and inserts the binding and registration audit event in the same transaction.
- The general web role has no direct table-write privileges. It can append only login outcome events through `append_device_event`, which hard-codes the system actor, locks and validates the referenced device state, and rejects operator/Synapse-deletion claims.
- Revocation is implemented as a security-definer procedure, but execution is deliberately NOT granted to the general web role. A separate revocation service identity must be designed after operator authentication and authorization are implemented.
- Registry identity fields and registration timestamp are immutable. Revocation is terminal.
- Audit rows are append-only for the runtime role. PostgreSQL superusers and the object owner can still alter data; this is not an independently immutable external audit service.
- `metadata` must contain only a small allow-listed set of non-secret operational fields. Never place raw request data, headers, tokens, credentials, keys, secrets or message content in it.
- The schema does not itself prove crypto-store continuity, authenticate operators, perform Synapse device deletion, or safely distinguish first-time enrolment from lost browser storage. The general web role cannot create an operator audit event or mark upstream Synapse deletion as successful. The `cove_lifecycle_revoker` group role can call the revocation procedure, but it is `NOLOGIN` and has no login member. Do not grant membership to any service until its operator identity proof, recent re-authentication and audit design have been reviewed. The stored procedures are not yet wired into COVE; the revocation procedure intentionally has no grant to the web role.
