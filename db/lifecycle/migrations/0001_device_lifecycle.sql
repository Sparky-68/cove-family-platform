-- COVE lifecycle database: initial schema.
-- Apply ONLY to a newly provisioned, dedicated cove_lifecycle database.
-- Do not run against the existing COVE application database or Synapse database.
-- Prerequisites: cove_lifecycle_owner (NOLOGIN) and cove_lifecycle_app roles exist.
-- Execute as a migration identity permitted to SET ROLE cove_lifecycle_owner.
-- This file creates schema objects only; it does not create databases or roles.

BEGIN;

SET LOCAL ROLE cove_lifecycle_owner;

CREATE SCHEMA cove_lifecycle AUTHORIZATION cove_lifecycle_owner;
REVOKE ALL ON SCHEMA cove_lifecycle FROM PUBLIC;
GRANT USAGE ON SCHEMA cove_lifecycle TO cove_lifecycle_app;

CREATE TABLE cove_lifecycle.device_registry (
    matrix_user_id       text        NOT NULL,
    matrix_device_id     text        NOT NULL,
    registered_at       timestamptz NOT NULL DEFAULT clock_timestamp(),
    status              text        NOT NULL DEFAULT 'active',
    revoked_at          timestamptz,
    revocation_reason   text,
    updated_at          timestamptz NOT NULL DEFAULT clock_timestamp(),

    CONSTRAINT device_registry_pk
        PRIMARY KEY (matrix_user_id, matrix_device_id),
    CONSTRAINT device_registry_user_id_nonempty
        CHECK (length(matrix_user_id) BETWEEN 1 AND 255),
    CONSTRAINT device_registry_device_id_nonempty
        CHECK (length(matrix_device_id) BETWEEN 1 AND 255),
    CONSTRAINT device_registry_status_check
        CHECK (status IN ('active', 'revoked')),
    CONSTRAINT device_registry_revocation_state_check
        CHECK (
            (status = 'active' AND revoked_at IS NULL AND revocation_reason IS NULL)
            OR
            (status = 'revoked' AND revoked_at IS NOT NULL AND revocation_reason IS NOT NULL)
        ),
    CONSTRAINT device_registry_reason_check
        CHECK (
            revocation_reason IS NULL OR revocation_reason IN (
                'user_requested',
                'lost_device',
                'suspected_compromise',
                'administrator_action',
                'account_recovery'
            )
        )
);

CREATE INDEX device_registry_status_idx
    ON cove_lifecycle.device_registry (status, registered_at);

CREATE TABLE cove_lifecycle.device_lifecycle_events (
    event_id             uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
    matrix_user_id       text        NOT NULL,
    matrix_device_id     text        NOT NULL,
    event_type           text        NOT NULL,
    occurred_at          timestamptz NOT NULL DEFAULT clock_timestamp(),
    actor_type           text        NOT NULL,
    actor_id             text,
    request_id           uuid,
    reason_code          text,
    metadata             jsonb       NOT NULL DEFAULT '{}'::jsonb,

    CONSTRAINT lifecycle_event_user_id_nonempty
        CHECK (length(matrix_user_id) BETWEEN 1 AND 255),
    CONSTRAINT lifecycle_event_device_id_nonempty
        CHECK (length(matrix_device_id) BETWEEN 1 AND 255),
    CONSTRAINT lifecycle_event_type_check
        CHECK (event_type IN (
            'device_registered',
            'login_allowed',
            'login_denied_revoked',
            'revocation_requested',
            'device_revoked',
            'synapse_deletion_confirmed',
            'synapse_deletion_failed'
        )),
    CONSTRAINT lifecycle_event_actor_type_check
        CHECK (actor_type IN ('system', 'account_user', 'operator')),
    CONSTRAINT lifecycle_event_reason_check
        CHECK (
            reason_code IS NULL OR reason_code IN (
                'user_requested',
                'lost_device',
                'suspected_compromise',
                'administrator_action',
                'account_recovery'
            )
        ),
    CONSTRAINT lifecycle_event_metadata_allowlist
        CHECK (
            jsonb_typeof(metadata) = 'object'
            AND metadata - ARRAY['source', 'synapse_status', 'operation_version']::text[] = '{}'::jsonb
            AND (
                NOT (metadata ? 'source')
                OR COALESCE(metadata->>'source' IN ('registry_trigger', 'session_gateway', 'operator_console'), false)
            )
            AND (
                NOT (metadata ? 'synapse_status')
                OR COALESCE(metadata->>'synapse_status' IN ('pending', 'success', 'failure'), false)
            )
            AND (
                NOT (metadata ? 'operation_version')
                OR metadata->>'operation_version' ~ '^[0-9]{1,8}

CREATE INDEX lifecycle_events_device_time_idx
    ON cove_lifecycle.device_lifecycle_events
       (matrix_user_id, matrix_device_id, occurred_at DESC);

CREATE INDEX lifecycle_events_request_idx
    ON cove_lifecycle.device_lifecycle_events (request_id)
    WHERE request_id IS NOT NULL;

-- Registry identity and registration time are immutable. Revocation is terminal.
CREATE FUNCTION cove_lifecycle.enforce_device_registry_transition()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, cove_lifecycle
AS $function$
BEGIN
    IF TG_OP = 'DELETE' THEN
        RAISE EXCEPTION 'device registry rows cannot be deleted';
    END IF;

    IF TG_OP = 'INSERT' THEN
        IF NEW.status <> 'active'
           OR NEW.revoked_at IS NOT NULL
           OR NEW.revocation_reason IS NOT NULL THEN
            RAISE EXCEPTION 'new device registrations must start active and unrevoked';
        END IF;
        RETURN NEW;
    END IF;

    IF NEW.matrix_user_id IS DISTINCT FROM OLD.matrix_user_id
       OR NEW.matrix_device_id IS DISTINCT FROM OLD.matrix_device_id
       OR NEW.registered_at IS DISTINCT FROM OLD.registered_at THEN
        RAISE EXCEPTION 'device identity binding and registration time are immutable';
    END IF;

    IF OLD.status = 'revoked' THEN
        RAISE EXCEPTION 'revoked device records are terminal';
    END IF;

    IF NEW.status NOT IN ('active', 'revoked') THEN
        RAISE EXCEPTION 'invalid device lifecycle status';
    END IF;

    IF NEW.status = 'revoked' THEN
        NEW.revoked_at := clock_timestamp();
        IF NEW.revocation_reason IS NULL THEN
            RAISE EXCEPTION 'revocation reason is required';
        END IF;
    ELSE
        IF NEW.revoked_at IS NOT NULL OR NEW.revocation_reason IS NOT NULL THEN
            RAISE EXCEPTION 'active device cannot contain revocation fields';
        END IF;
    END IF;

    NEW.updated_at := clock_timestamp();
    RETURN NEW;
END;
$function$;

CREATE TRIGGER device_registry_transition_guard
BEFORE INSERT OR UPDATE OR DELETE ON cove_lifecycle.device_registry
FOR EACH ROW EXECUTE FUNCTION cove_lifecycle.enforce_device_registry_transition();

-- The audit stream is append-only for runtime roles, including TRUNCATE.
CREATE FUNCTION cove_lifecycle.reject_audit_mutation()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, cove_lifecycle
AS $function$
BEGIN
    RAISE EXCEPTION 'device lifecycle audit events are append-only';
END;
$function$;

CREATE TRIGGER lifecycle_events_no_update_delete
BEFORE UPDATE OR DELETE ON cove_lifecycle.device_lifecycle_events
FOR EACH ROW EXECUTE FUNCTION cove_lifecycle.reject_audit_mutation();

CREATE TRIGGER lifecycle_events_no_truncate
BEFORE TRUNCATE ON cove_lifecycle.device_lifecycle_events
FOR EACH STATEMENT EXECUTE FUNCTION cove_lifecycle.reject_audit_mutation();

-- Runtime access is deliberately narrow. No DDL, ownership, DELETE or TRUNCATE.
REVOKE ALL ON ALL TABLES IN SCHEMA cove_lifecycle FROM PUBLIC;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA cove_lifecycle FROM PUBLIC;

GRANT SELECT ON cove_lifecycle.device_registry TO cove_lifecycle_app;
GRANT INSERT (matrix_user_id, matrix_device_id)
    ON cove_lifecycle.device_registry TO cove_lifecycle_app;
GRANT UPDATE (status, revoked_at, revocation_reason)
    ON cove_lifecycle.device_registry TO cove_lifecycle_app;

GRANT SELECT ON cove_lifecycle.device_lifecycle_events TO cove_lifecycle_app;
GRANT INSERT (
    matrix_user_id,
    matrix_device_id,
    event_type,
    actor_type,
    actor_id,
    request_id,
    reason_code,
    metadata
) ON cove_lifecycle.device_lifecycle_events TO cove_lifecycle_app;

COMMIT;

            )
        )
);

CREATE INDEX lifecycle_events_device_time_idx
    ON cove_lifecycle.device_lifecycle_events
       (matrix_user_id, matrix_device_id, occurred_at DESC);

CREATE INDEX lifecycle_events_request_idx
    ON cove_lifecycle.device_lifecycle_events (request_id)
    WHERE request_id IS NOT NULL;

-- Registry identity and registration time are immutable. Revocation is terminal.
CREATE FUNCTION cove_lifecycle.enforce_device_registry_transition()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, cove_lifecycle
AS $function$
BEGIN
    IF TG_OP = 'DELETE' THEN
        RAISE EXCEPTION 'device registry rows cannot be deleted';
    END IF;

    IF TG_OP = 'INSERT' THEN
        IF NEW.status <> 'active'
           OR NEW.revoked_at IS NOT NULL
           OR NEW.revocation_reason IS NOT NULL THEN
            RAISE EXCEPTION 'new device registrations must start active and unrevoked';
        END IF;
        RETURN NEW;
    END IF;

    IF NEW.matrix_user_id IS DISTINCT FROM OLD.matrix_user_id
       OR NEW.matrix_device_id IS DISTINCT FROM OLD.matrix_device_id
       OR NEW.registered_at IS DISTINCT FROM OLD.registered_at THEN
        RAISE EXCEPTION 'device identity binding and registration time are immutable';
    END IF;

    IF OLD.status = 'revoked' THEN
        RAISE EXCEPTION 'revoked device records are terminal';
    END IF;

    IF NEW.status NOT IN ('active', 'revoked') THEN
        RAISE EXCEPTION 'invalid device lifecycle status';
    END IF;

    IF NEW.status = 'revoked' THEN
        NEW.revoked_at := clock_timestamp();
        IF NEW.revocation_reason IS NULL THEN
            RAISE EXCEPTION 'revocation reason is required';
        END IF;
    ELSE
        IF NEW.revoked_at IS NOT NULL OR NEW.revocation_reason IS NOT NULL THEN
            RAISE EXCEPTION 'active device cannot contain revocation fields';
        END IF;
    END IF;

    NEW.updated_at := clock_timestamp();
    RETURN NEW;
END;
$function$;

CREATE TRIGGER device_registry_transition_guard
BEFORE INSERT OR UPDATE OR DELETE ON cove_lifecycle.device_registry
FOR EACH ROW EXECUTE FUNCTION cove_lifecycle.enforce_device_registry_transition();

-- The audit stream is append-only for runtime roles, including TRUNCATE.
CREATE FUNCTION cove_lifecycle.reject_audit_mutation()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, cove_lifecycle
AS $function$
BEGIN
    RAISE EXCEPTION 'device lifecycle audit events are append-only';
END;
$function$;

CREATE TRIGGER lifecycle_events_no_update_delete
BEFORE UPDATE OR DELETE ON cove_lifecycle.device_lifecycle_events
FOR EACH ROW EXECUTE FUNCTION cove_lifecycle.reject_audit_mutation();

CREATE TRIGGER lifecycle_events_no_truncate
BEFORE TRUNCATE ON cove_lifecycle.device_lifecycle_events
FOR EACH STATEMENT EXECUTE FUNCTION cove_lifecycle.reject_audit_mutation();

-- Runtime access is deliberately narrow. No DDL, ownership, DELETE or TRUNCATE.
REVOKE ALL ON ALL TABLES IN SCHEMA cove_lifecycle FROM PUBLIC;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA cove_lifecycle FROM PUBLIC;

GRANT SELECT ON cove_lifecycle.device_registry TO cove_lifecycle_app;
GRANT INSERT (matrix_user_id, matrix_device_id)
    ON cove_lifecycle.device_registry TO cove_lifecycle_app;
GRANT UPDATE (status, revoked_at, revocation_reason)
    ON cove_lifecycle.device_registry TO cove_lifecycle_app;

GRANT SELECT ON cove_lifecycle.device_lifecycle_events TO cove_lifecycle_app;
GRANT INSERT (
    matrix_user_id,
    matrix_device_id,
    event_type,
    actor_type,
    actor_id,
    request_id,
    reason_code,
    metadata
) ON cove_lifecycle.device_lifecycle_events TO cove_lifecycle_app;

COMMIT;
