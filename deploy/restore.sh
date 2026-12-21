#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
export COVE_DIR=$PWD
umask 077
[[ -f ${1:?}/complete && ! -e runtime && -f ${AGE_IDENTITY:?} ]]
age -d -i "$AGE_IDENTITY" "$1/config.age" | tar -xf -
docker compose -p cove up -d --wait postgres
docker compose -p cove exec -T postgres psql -U postgres -d synapse -c 'SELECT 1'
age -d -i "$AGE_IDENTITY" "$1/db.age" | docker compose -p cove exec -T postgres pg_restore --single-transaction -U postgres -d synapse
