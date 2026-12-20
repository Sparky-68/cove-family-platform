#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
export COVE_DIR=$PWD
umask 077
out=${BACKUP_DIR:?}/$(date -u +%Y%m%dT%H%M%SZ)
mkdir "$out"
stack(){ docker compose -p cove "$@"; }
trap 'stack start synapse' EXIT
stack stop synapse
stack exec -T postgres pg_dump -U postgres -Fc synapse | age -r "${AGE_RECIPIENT:?}" > "$out/db.age"
tar -cf - runtime | age -r "$AGE_RECIPIENT" > "$out/config.age"
touch "$out/complete"
