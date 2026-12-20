-- COVE lifecycle database: initial schema.
-- Apply ONLY to a newly provisioned, dedicated cove_lifecycle database.
-- Do not run against the existing COVE application database or Synapse database.
-- Prerequisites: cove_lifecycle_owner (NOLOGIN), cove_lifecycle_app and
-- cove_lifecycle_revoker (NOLOGIN) roles exist.
-- Execute as a migration identity permitted to SET ROLE cove_lifecycle_owner.
-- This file creates schema objects only; it does not create databases or roles.

BEGIN;

SET LOCAL ROLE cove_lifecycle_owner;

CREATE SCHEMA cove_lifecycle AUTHORIZATION cove_lifecycle_owner;
REVOKE ALL ON SCHEMA cove_lifecycle FROM PUBLIC;
GRANT USAGE ON SCHEMA cove_lifecycle TO cove_lifecycle_app;
GRANT USAGE ON SCHEMA cove_lifecycle TO cove_lifecycle_revoker;

-- New objects created by the migration owner must not inherit PostgreSQL's
-- default PUBLIC privileges. Each later migration grants only what it needs.
ALTER DEFAULT PRIVILEGES FOR ROLE cove_lifecycle_owner
    IN SCHEMA cove_lifecycle REVOKE ALL ON TABLES FROM PUBLIC;
ALTER DEFAULT PRIVILEGES FOR ROLE cove_lifecycle_owner
    IN SCHEMA cove_lifecycle REVOKE ALL ON SEQUENCES FROM PUBLIC;
ALTER DEFAULT PRIVILEGES FOR ROLE cove_lifecycle_owner
    IN SCHEMA cove_lifecycle REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;

CREATE TABLE cove_lifecycle.device_registry (
    matrix_user_id       text        NOT NULL,
    matrix_device_id     text        NOT NULL,
    registered_at        timestamptz NOT NULL DEFAULT clock_timestamp(),
    status               text        NOT NULL DEFAULT 'active',
    revoked_at           timestamptz,
    revocation_reason    text,
    updated_at           timestamptz NOT NULL DEFAULT clock_timestamp(),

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
    CONSTRAINT lifecycle_event_actor_id_length
        CHECK (actor_id IS NULL OR length(actor_id) BETWEEN 1 AND 128),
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
                OR COALESCE(
                    metadata->>'source' IN ('registry_function', 'session_gateway', 'operator_console'),
                    false
                )
            )
            AND (
                NOT (metadata ? 'synapse_status')
                OR COALESCE(metadata->>'synapse_status' IN ('pending', 'success', 'failure'), false)
            )
            AND (
                NOT (metadata ? 'operation_version')
                OR COALESCE(
                    length(metadata->>'operation_version') BETWEEN 1 AND 8
                    AND translate(metadata->>'operation_version', '0123456789', '') = '',
                    false
                )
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

-- Registration and revocation are stored procedures so registry changes and
-- their audit events commit or roll back together.
CREATE FUNCTION cove_lifecycle.register_device(
    p_matrix_user_id text,
    p_matrix_device_id text,
    p_request_id uuid
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cove_lifecycle
AS $function$
BEGIN
    INSERT INTO cove_lifecycle.device_registry (matrix_user_id, matrix_device_id)
    VALUES (p_matrix_user_id, p_matrix_device_id);

    INSERT INTO cove_lifecycle.device_lifecycle_events (
        matrix_user_id, matrix_device_id, event_type,
        actor_type, actor_id, request_id, metadata
    ) VALUES (
        p_matrix_user_id, p_matrix_device_id, 'device_registered',
        'account_user', p_matrix_user_id, p_request_id,
        '{"source":"registry_function"}'::jsonb
    );
END;
$function$;

CREATE FUNCTION cove_lifecycle.revoke_device(
    p_matrix_user_id text,
    p_matrix_device_id text,
    p_reason_code text,
    p_actor_id text,
    p_request_id uuid
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cove_lifecycle
AS $function$
BEGIN
    IF p_actor_id IS NULL OR length(p_actor_id) NOT BETWEEN 1 AND 128 THEN
        RAISE EXCEPTION 'authenticated operator identifier is required';
    END IF;

    UPDATE cove_lifecycle.device_registry
       SET status = 'revoked', revocation_reason = p_reason_code
     WHERE matrix_user_id = p_matrix_user_id
       AND matrix_device_id = p_matrix_device_id
       AND status = 'active';

    IF NOT FOUND THEN
        RETURN false;
    END IF;

    INSERT INTO cove_lifecycle.device_lifecycle_events (
        matrix_user_id, matrix_device_id, event_type,
        actor_type, actor_id, request_id, reason_code, metadata
    ) VALUES (
        p_matrix_user_id, p_matrix_device_id, 'device_revoked',
        p_actor_type, p_actor_id, p_request_id, p_reason_code,
        '{"source":"registry_function"}'::jsonb
    );

    RETURN true;
END;
$function$;

-- Other operational events go through this allow-listed append function.
-- Registry-owned event types cannot be forged through this function.
CREATE FUNCTION cove_lifecycle.append_device_event(
    p_matrix_user_id text,
    p_matrix_device_id text,
    p_event_type text,
    p_actor_type text,
    p_actor_id text,
    p_request_id uuid,
    p_reason_code text,
    p_metadata jsonb
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, cove_lifecycle
AS $function$
DECLARE
    v_status text;
BEGIN
    IF p_event_type NOT IN (
        'login_allowed',
        'login_denied_revoked'
    ) THEN
        RAISE EXCEPTION 'event type is not available to the general web runtime';
    END IF;

    IF p_actor_type <> 'system' OR p_actor_id IS NOT NULL THEN
        RAISE EXCEPTION 'general web runtime events must use the system actor';
    END IF;

    SELECT status
      INTO v_status
      FROM cove_lifecycle.device_registry
     WHERE matrix_user_id = p_matrix_user_id
       AND matrix_device_id = p_matrix_device_id
     FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'lifecycle event requires an existing device binding';
    END IF;

    IF (p_event_type = 'login_allowed' AND v_status <> 'active')
       OR (p_event_type = 'login_denied_revoked' AND v_status <> 'revoked') THEN
        RAISE EXCEPTION 'event type is inconsistent with device lifecycle state';
    END IF;

    INSERT INTO cove_lifecycle.device_lifecycle_events (
        matrix_user_id, matrix_device_id, event_type,
        actor_type, actor_id, request_id, reason_code, metadata
    ) VALUES (
        p_matrix_user_id, p_matrix_device_id, p_event_type,
        p_actor_type, p_actor_id, p_request_id, p_reason_code,
        COALESCE(p_metadata, '{}'::jsonb)
    );
END;
$function$;

-- Runtime access is deliberately narrow. No direct table writes or DDL.
REVOKE ALL ON ALL TABLES IN SCHEMA cove_lifecycle FROM PUBLIC;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA cove_lifecycle FROM PUBLIC;

GRANT SELECT ON cove_lifecycle.device_registry TO cove_lifecycle_app;
GRANT SELECT ON cove_lifecycle.device_lifecycle_events TO cove_lifecycle_app;

GRANT EXECUTE ON FUNCTION cove_lifecycle.register_device(text, text, uuid)
    TO cove_lifecycle_app;
-- A separate NOLOGIN group role is reserved for a future revocation service.
-- No login identity is granted membership until operator authentication and
-- authorization, recent re-authentication and CSRF controls are implemented.
GRANT EXECUTE ON FUNCTION cove_lifecycle.revoke_device(text, text, text, text, uuid)
    TO cove_lifecycle_revoker;

GRANT EXECUTE ON FUNCTION cove_lifecycle.append_device_event(text, text, text, text, text, uuid, text, jsonb)
    TO cove_lifecycle_app;

COMMIT;
