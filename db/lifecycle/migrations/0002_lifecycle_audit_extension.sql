-- Controlled denial auditing for the general lifecycle application role.
-- Apply only after migration 0001 in the dedicated lifecycle database.
BEGIN;

SET LOCAL ROLE cove_lifecycle_owner;

ALTER TABLE cove_lifecycle.device_lifecycle_events
    DROP CONSTRAINT lifecycle_event_type_check,
    ADD CONSTRAINT lifecycle_event_type_check
        CHECK (event_type IN (
            'device_registered',
            'login_allowed',
            'login_denied_revoked',
            'login_denied_unknown_device',
            'login_denied_device_mismatch',
            'revocation_requested',
            'device_revoked',
            'synapse_deletion_confirmed',
            'synapse_deletion_failed'
        )),
    DROP CONSTRAINT lifecycle_event_reason_check,
    ADD CONSTRAINT lifecycle_event_reason_check
        CHECK (
            reason_code IS NULL OR reason_code IN (
                'user_requested', 'lost_device', 'suspected_compromise',
                'administrator_action', 'account_recovery',
                'unknown_device', 'account_device_mismatch'
            )
        );

CREATE FUNCTION cove_lifecycle.audit_unknown_device_denial(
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
    IF p_matrix_user_id IS NULL OR length(p_matrix_user_id) NOT BETWEEN 1 AND 255
       OR p_matrix_device_id IS NULL OR length(p_matrix_device_id) NOT BETWEEN 1 AND 255 THEN
        RAISE EXCEPTION 'invalid attempted device binding';
    END IF;
    IF EXISTS (
        SELECT 1 FROM cove_lifecycle.device_registry
         WHERE matrix_device_id = p_matrix_device_id
    ) THEN
        RAISE EXCEPTION 'device identifier is already bound';
    END IF;

    INSERT INTO cove_lifecycle.device_lifecycle_events (
        matrix_user_id, matrix_device_id, event_type, actor_type,
        actor_id, request_id, reason_code, metadata
    ) VALUES (
        p_matrix_user_id, p_matrix_device_id, 'login_denied_unknown_device',
        'system', NULL, p_request_id, 'unknown_device',
        '{"source":"session_gateway"}'::jsonb
    );
END;
$function$;

CREATE FUNCTION cove_lifecycle.audit_device_mismatch_denial(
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
    IF p_matrix_user_id IS NULL OR length(p_matrix_user_id) NOT BETWEEN 1 AND 255
       OR p_matrix_device_id IS NULL OR length(p_matrix_device_id) NOT BETWEEN 1 AND 255 THEN
        RAISE EXCEPTION 'invalid attempted device binding';
    END IF;
    IF NOT EXISTS (
        SELECT 1 FROM cove_lifecycle.device_registry
         WHERE matrix_device_id = p_matrix_device_id
           AND matrix_user_id <> p_matrix_user_id
    ) THEN
        RAISE EXCEPTION 'device identifier is not bound to another account';
    END IF;

    INSERT INTO cove_lifecycle.device_lifecycle_events (
        matrix_user_id, matrix_device_id, event_type, actor_type,
        actor_id, request_id, reason_code, metadata
    ) VALUES (
        p_matrix_user_id, p_matrix_device_id, 'login_denied_device_mismatch',
        'system', NULL, p_request_id, 'account_device_mismatch',
        '{"source":"session_gateway"}'::jsonb
    );
END;
$function$;

REVOKE ALL ON FUNCTION cove_lifecycle.audit_unknown_device_denial(text, text, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION cove_lifecycle.audit_device_mismatch_denial(text, text, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cove_lifecycle.audit_unknown_device_denial(text, text, uuid) TO cove_lifecycle_app;
GRANT EXECUTE ON FUNCTION cove_lifecycle.audit_device_mismatch_denial(text, text, uuid) TO cove_lifecycle_app;

COMMIT;
