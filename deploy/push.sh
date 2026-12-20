#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
umask 077
[[ ${APPLE_TEAM:?} =~ ^[A-Z0-9]{10}$ && ${KEY_ID:?} =~ ^[A-Z0-9]{10}$ && ${BUNDLE:?} =~ ^[a-zA-Z0-9.-]+$ && ${TOPIC:?} =~ ^[a-zA-Z0-9.-]+$ ]]
[[ ! -e runtime/push/sygnal.yaml ]]
install -m 400 "${APNS_KEY:?}" runtime/push/key.p8
cat > runtime/push/sygnal.yaml <<END
http:
  bind_addresses: ['0.0.0.0']
  port: 5000
apps:
END
for build in dev prod; do
  platform=production
  if [[ $build == dev ]]; then platform=sandbox; fi
  cat >> runtime/push/sygnal.yaml <<END
  $BUNDLE.ios.$build:
    type: apns
    keyfile: /config/key.p8
    key_id: '$KEY_ID'
    team_id: '$APPLE_TEAM'
    topic: '$TOPIC'
    platform: $platform
    push_type: alert
END
done
chown -R "${SYGNAL_UID:?}" runtime/push
