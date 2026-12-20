-- Run only against a disposable cove_lifecycle database after migration 0001.
-- Connect as cove_lifecycle_app. All test rows are rolled back.
BEGIN;

DO $test$
DECLARE
    v_user text := '@cove-lifecycle-test-' || replace(gen_random_uuid()::text, '-', '') || ':test.invalid';
    v_device text := 'COVE_TEST_' || upper(replace(gen_random_uuid()::text, '-', ''));
    v_failed_device text := 'COVE_TEST_' || upper(replace(gen_random_uuid()::text, '-', ''));
    v_failed_count integer;
    v_status text;
    v_registered timestamptz;
    v_event_count integer;
BEGIN
    -- Registration procedure must create both the binding and its audit event.
    PERFORM cove_lifecycle.register_device(
        v_user, v_device, gen_random_uuid()
    );

    SELECT status, registered_at
      INTO v_status, v_registered
      FROM cove_lifecycle.device_registry
     WHERE matrix_user_id = v_user AND matrix_device_id = v_device;

    IF v_status <> 'active' OR v_registered IS NULL THEN
        RAISE EXCEPTION 'registration defaults were not applied';
    END IF;

    SELECT count(*)
      INTO v_event_count
      FROM cove_lifecycle.device_lifecycle_events
     WHERE matrix_user_id = v_user
       AND matrix_device_id = v_device
       AND event_type = 'device_registered';

    IF v_event_count <> 1 THEN
        RAISE EXCEPTION 'registration audit event was not written exactly once';
    END IF;

    -- A duplicate registration must fail without creating another audit event.
    BEGIN
        PERFORM cove_lifecycle.register_device(
            v_user, v_device, gen_random_uuid()
        );
        RAISE EXCEPTION 'TEST_EXPECTED_DENIAL_NOT_RAISED' USING ERRCODE = 'ZX001';
    EXCEPTION WHEN unique_violation THEN
        NULL;
    END;

    SELECT count(*)
      INTO v_failed_count
      FROM cove_lifecycle.device_lifecycle_events
     WHERE matrix_user_id = v_user
       AND matrix_device_id = v_device
       AND event_type = 'device_registered';

    IF v_failed_count <> 1 THEN
        RAISE EXCEPTION 'duplicate registration created an unexpected audit event';
    END IF;

    -- The runtime role cannot rewrite or delete the canonical binding.
    BEGIN
        UPDATE cove_lifecycle.device_registry
           SET matrix_user_id = '@rewritten:test.invalid'
         WHERE matrix_user_id = v_user AND matrix_device_id = v_device;
        RAISE EXCEPTION 'TEST_EXPECTED_DENIAL_NOT_RAISED' USING ERRCODE = 'ZX001';
    EXCEPTION WHEN insufficient_privilege THEN
        NULL;
    END;

    BEGIN
        DELETE FROM cove_lifecycle.device_registry
         WHERE matrix_user_id = v_user AND matrix_device_id = v_device;
        RAISE EXCEPTION 'TEST_EXPECTED_DENIAL_NOT_RAISED' USING ERRCODE = 'ZX001';
    EXCEPTION WHEN insufficient_privilege THEN
        NULL;
    END;

    -- Revocation is deliberately unavailable to the general web runtime.
    BEGIN
        PERFORM cove_lifecycle.revoke_device(
            v_user, v_device, 'lost_device', 'operator', 'test-operator', gen_random_uuid()
        );
        RAISE EXCEPTION 'TEST_EXPECTED_DENIAL_NOT_RAISED' USING ERRCODE = 'ZX001';
    EXCEPTION WHEN insufficient_privilege THEN
        NULL;
    END;

    -- Operational events can be appended only through the constrained function.
    PERFORM cove_lifecycle.append_device_event(
        v_user,
        v_device,
        'login_allowed',
        'system',
        NULL,
        gen_random_uuid(),
        NULL,
        '{"source":"session_gateway"}'::jsonb
    );

    -- The allow-list rejects arbitrary/free-form metadata values.
    BEGIN
        PERFORM cove_lifecycle.append_device_event(
            v_user,
            v_device,
            'login_allowed',
            'system',
            NULL,
            gen_random_uuid(),
            NULL,
            '{"source":null}'::jsonb
        );
        RAISE EXCEPTION 'TEST_EXPECTED_DENIAL_NOT_RAISED' USING ERRCODE = 'ZX001';
    EXCEPTION WHEN check_violation THEN
        NULL;
    END;

    -- The web runtime cannot forge operator identity or Synapse deletion outcomes.
    BEGIN
        PERFORM cove_lifecycle.append_device_event(
            v_user,
            v_device,
            'login_allowed',
            'operator',
            'fake-admin',
            gen_random_uuid(),
            NULL,
            '{"source":"operator_console"}'::jsonb
        );
        RAISE EXCEPTION 'TEST_EXPECTED_DENIAL_NOT_RAISED' USING ERRCODE = 'ZX001';
    EXCEPTION WHEN raise_exception THEN
        NULL;
    END;

    BEGIN
        PERFORM cove_lifecycle.append_device_event(
            v_user,
            v_device,
            'synapse_deletion_confirmed',
            'system',
            NULL,
            gen_random_uuid(),
            NULL,
            '{"synapse_status":"success"}'::jsonb
        );
        RAISE EXCEPTION 'TEST_EXPECTED_DENIAL_NOT_RAISED' USING ERRCODE = 'ZX001';
    EXCEPTION WHEN raise_exception THEN
        NULL;
    END;

    -- Direct audit writes and mutations are not granted to the runtime role.
    BEGIN
        INSERT INTO cove_lifecycle.device_lifecycle_events (
            matrix_user_id, matrix_device_id, event_type, actor_type
        ) VALUES (v_user, v_device, 'device_revoked', 'system');
        RAISE EXCEPTION 'TEST_EXPECTED_DENIAL_NOT_RAISED' USING ERRCODE = 'ZX001';
    EXCEPTION WHEN insufficient_privilege THEN
        NULL;
    END;

    BEGIN
        UPDATE cove_lifecycle.device_lifecycle_events
           SET actor_type = 'operator'
         WHERE matrix_user_id = v_user AND matrix_device_id = v_device;
        RAISE EXCEPTION 'TEST_EXPECTED_DENIAL_NOT_RAISED' USING ERRCODE = 'ZX001';
    EXCEPTION WHEN insufficient_privilege THEN
        NULL;
    END;

    BEGIN
        DELETE FROM cove_lifecycle.device_lifecycle_events
         WHERE matrix_user_id = v_user AND matrix_device_id = v_device;
        RAISE EXCEPTION 'TEST_EXPECTED_DENIAL_NOT_RAISED' USING ERRCODE = 'ZX001';
    EXCEPTION WHEN insufficient_privilege THEN
        NULL;
    END;

    BEGIN
        TRUNCATE cove_lifecycle.device_lifecycle_events;
        RAISE EXCEPTION 'TEST_EXPECTED_DENIAL_NOT_RAISED' USING ERRCODE = 'ZX001';
    EXCEPTION WHEN insufficient_privilege THEN
        NULL;
    END;
END;
$test$;

ROLLBACK;
