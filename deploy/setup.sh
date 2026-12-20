#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
umask 077
for host in "${WEB_HOST:?}" "${MATRIX_HOST:?}"; do [[ $host =~ ^[a-z0-9][a-z0-9.-]+\.[a-z]+$ ]] || exit 2; done
[[ $WEB_HOST != "$MATRIX_HOST" ]]
mkdir runtime
mkdir runtime/{push,synapse}
key(){ openssl rand -hex 32; }
syn=$(key); probe=$(key)
cat > runtime/database.env <<END
POSTGRES_PASSWORD=$(key)
SYNAPSE_PASSWORD=$syn
HEALTH_PASSWORD=$probe
END
cat > runtime/web.env <<END
DATABASE_URL=postgresql://health:$probe@postgres:5432/cove
SYNAPSE_URL=http://synapse:8008
SYNAPSE_SERVER_NAME=$MATRIX_HOST
COVE_ORIGIN=https://$WEB_HOST
END
sed "s/WEB_HOST/$WEB_HOST/g;s/MATRIX_HOST/$MATRIX_HOST/g" deploy/edge.conf > runtime/edge.conf
cat > runtime/synapse/homeserver.yaml <<END
server_name: '$MATRIX_HOST'
public_baseurl: 'https://$MATRIX_HOST/'
report_stats: false
listeners:
  - port: 8008
    type: http
    tls: false
    x_forwarded: false
    resources:
      - names: [client]
        compress: false
database:
  name: psycopg2
  args:
    host: postgres
    database: synapse
    user: homeserver
    password: '$syn'
    cp_min: 2
    cp_max: 10
registration_shared_secret: '$(key)'
macaroon_secret_key: '$(key)'
form_secret: '$(key)'
signing_key_path: /data/server.signing.key
media_store_path: /data/media_store
enable_registration: false
federation_domain_whitelist: []
trusted_key_servers: []
allow_public_rooms_without_auth: false
allow_public_rooms_over_federation: false
allow_guest_access: false
url_preview_enabled: false
encryption_enabled_by_default_for_room_type: all
ip_range_whitelist: ['172.28.90.6/32']
password_config:
  enabled: true
  policy:
    enabled: true
    minimum_length: 16
rc_login:
  address: {per_second: 0.1, burst_count: 8}
  account: {per_second: 0.03, burst_count: 4}
END
chown -R 991:991 runtime/synapse
docker run --rm --network none --user 991:991 -v "$PWD/runtime/synapse:/data" --entrypoint python matrixdotorg/synapse:v1.167.1 -m synapse.app.homeserver --generate-keys -c /data/homeserver.yaml
