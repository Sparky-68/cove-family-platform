#!/usr/bin/env bash
set -euo pipefail
export TESTDIR=$(mktemp -d)
export TEST_PASS=$(openssl rand -hex 24)
export PGHOST=$TESTDIR PGUSER=postgres
root=$PWD
cd "$TESTDIR"
cleanup(){
 if [[ -n ${hs:-} ]]; then kill "$hs" || :; wait "$hs" || :; fi
 if [[ -f db/postmaster.pid ]]; then pg_ctl -D db -m fast stop; fi
 rm -rf "$TESTDIR"
}
trap 'cd "$TESTDIR"; cleanup' EXIT
initdb -D db --locale=C --encoding=UTF8 -U postgres --auth-local=trust --auth-host=reject >/dev/null
pg_ctl -D db -l pg.log -o "-k $TESTDIR -h ''" start
cp -r "$root/deploy" .
sed -i '/^chown/d;/^docker run/d' deploy/setup.sh
WEB_HOST=web.test MATRIX_HOST=localhost.test bash deploy/setup.sh
source runtime/database.env
export SYNAPSE_PASSWORD HEALTH_PASSWORD
bash deploy/init.sh
sed "s|/data/|$TESTDIR/runtime/synapse/|g;s|host: postgres|host: $TESTDIR|;s/localhost.test/localhost/g;/^    type: http/a\\    bind_addresses: ['127.0.0.1']" runtime/synapse/homeserver.yaml > homeserver.yaml
python -m synapse.app.homeserver --generate-keys -c homeserver.yaml
python -m synapse.config -c homeserver.yaml
openssl req -x509 -newkey rsa:2048 -nodes -keyout key.pem -out cert.pem -days 1 -subj /CN=localhost 2>/dev/null
python -m synapse.app.homeserver -c homeserver.yaml >server.log 2>&1 & hs=$!
for i in {1..30};do kill -0 "$hs" || { tail server.log; exit 1; }; curl -sf http://127.0.0.1:8008/health >/dev/null && break; sleep 1;done
for name in alice bob carol;do register_new_matrix_user -c homeserver.yaml -u "$name" -p "$TEST_PASS" --no-admin http://127.0.0.1:8008;done
cd "$root"
timeout 65 node tests/delivery.mjs
cd "$TESTDIR"
kill "$hs"; wait "$hs" || :; unset hs
age-keygen -o identity 2>/dev/null
recipient=$(age-keygen -y identity)
pg_dump -U postgres -Fc synapse | age -r "$recipient" >db.age
tar -cf - runtime | age -r "$recipient" >config.age
mkdir restored
age -d -i identity config.age | tar -C restored -xf -
diff -qr runtime restored/runtime
createdb -U postgres -O homeserver recovered
age -d -i identity db.age | pg_restore --single-transaction -U postgres -d recovered
for dbname in synapse recovered;do psql -At -d "$dbname" -c 'SELECT event_id FROM events ORDER BY event_id' >"$dbname.ids";done
test -s synapse.ids
cmp synapse.ids recovered.ids
echo 'Encrypted backup data round trip passed'
mkdir logs
echo "pid $TESTDIR/nginx.pid; error_log stderr; events {} http {" > test.conf
echo "client_body_temp_path body; proxy_temp_path proxy; fastcgi_temp_path fastcgi; uwsgi_temp_path uwsgi; scgi_temp_path scgi;" >> test.conf
sed 's/http:\/\/web:3000/http:\/\/127.0.0.1:3000/g;s/http:\/\/synapse:8008/http:\/\/127.0.0.1:8008/g' runtime/edge.conf >> test.conf
echo '}' >> test.conf
nginx -p "$TESTDIR/" -e stderr -c "$TESTDIR/test.conf" -t
