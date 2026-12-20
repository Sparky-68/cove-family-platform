-- Run as cove_lifecycle_app on a disposable database after migrations 0001/0002.
-- All registry and event rows created by this test are rolled back.
BEGIN;

DO $test$
DECLARE
    v_user text := '@audit-test-' || replace(gen_random_uuid()::text, '-', '') || ':test.invalid';
    v_other text := '@audit-other-' || replace(gen_random_uuid()::text, '-', '') || ':test.invalid';
    v_unknown_device text := 'COVE_UNKNOWN_' || replace(gen_random_uuid()::text, '-', '');
    v_bound_device text := 'COVE_BOUND_' || replace(gen_random_uuid()::text, '-', '');
    v_request uuid := gen_random_uuid();
    v_count integer;
    v_status text;
BEGIN
    -- Unknown denial records the submitted binding and does not register it.
    PERFORM cove_lifecycle.audit_unknown_device_denial(v_user, v_unknown_device, v_request);
    SELECT count(*) INTO v_count
      FROM cove_lifecycle.device_lifecycle_events
     WHERE request_id = v_request
       AND event_type = 'login_denied_unknown_device'
       AND matrix_user_id = v_user AND matrix_device_id = v_unknown_device
       AND actor_type = 'system' AND actor_id IS NULL
       AND reason_code = 'unknown_device';
    IF v_count <> 1 THEN RAISE EXCEPTION 'unknown denial audit missing'; END IF;
    IF EXISTS (SELECT 1 FROM cove_lifecycle.device_registry WHERE matrix_device_id = v_unknown_device) THEN
        RAISE EXCEPTION 'unknown denial created a registry row';
    END IF;

    -- A mismatch event may be written only for an ID bound to another account.
    PERFORM cove_lifecycle.register_device(v_other, v_bound_device, gen_random_uuid());
    v_request := gen_random_uuid();
    PERFORM cove_lifecycle.audit_device_mismatch_denial(v_user, v_bound_device, v_request);
    SELECT count(*) INTO v_count
      FROM cove_lifecycle.device_lifecycle_events
     WHERE request_id = v_request
       AND event_type = 'login_denied_device_mismatch'
       AND matrix_user_id = v_user AND matrix_device_id = v_bound_device
       AND actor_type = 'system' AND actor_id IS NULL
       AND reason_code = 'account_device_mismatch';
    IF v_count <> 1 THEN RAISE EXCEPTION 'mismatch denial audit missing'; END IF;
    SELECT status INTO v_status FROM cove_lifecycle.device_registry
     WHERE matrix_user_id = v_other AND matrix_device_id = v_bound_device;
    IF v_status <> 'active' THEN RAISE EXCEPTION 'mismatch changed registry state'; END IF;

    -- State claims are checked by the SECURITY DEFINER functions.
    BEGIN
        PERFORM cove_lifecycle.audit_unknown_device_denial(v_user, v_bound_device, gen_random_uuid());
        RAISE EXCEPTION 'TEST_EXPECTED_DENIAL_NOT_RAISED' USING ERRCODE = 'ZX001';
    EXCEPTION WHEN SQLSTATE 'P0001' THEN NULL;
    END;
    BEGIN
        PERFORM cove_lifecycle.audit_device_mismatch_denial(v_user, v_unknown_device, gen_random_uuid());
        RAISE EXCEPTION 'TEST_EXPECTED_DENIAL_NOT_RAISED' USING ERRCODE = 'ZX001';
    EXCEPTION WHEN SQLSTATE 'P0001' THEN NULL;
    END;

    -- App role cannot supply arbitrary event/actor data or mutate audit rows.
    BEGIN
        INSERT INTO cove_lifecycle.device_lifecycle_events
            (matrix_user_id, matrix_device_id, event_type, actor_type)
        VALUES (v_user, v_unknown_device, 'login_denied_unknown_device', 'operator');
        RAISE EXCEPTION 'TEST_EXPECTED_DENIAL_NOT_RAISED' USING ERRCODE = 'ZX001';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
    BEGIN
        UPDATE cove_lifecycle.device_lifecycle_events SET actor_type = 'operator'
         WHERE request_id = v_request;
        RAISE EXCEPTION 'TEST_EXPECTED_DENIAL_NOT_RAISED' USING ERRCODE = 'ZX001';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
    BEGIN
        DELETE FROM cove_lifecycle.device_lifecycle_events WHERE request_id = v_request;
        RAISE EXCEPTION 'TEST_EXPECTED_DENIAL_NOT_RAISED' USING ERRCODE = 'ZX001';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
END;
$test$;

ROLLBACK;
