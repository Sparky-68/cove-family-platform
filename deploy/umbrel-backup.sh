#!/bin/sh
# Umbrel backups, run in the postgres:17-alpine image.
#   umbrel-backup.sh loop            back up now, then every INTERVAL seconds
#   umbrel-backup.sh once            one backup
#   umbrel-backup.sh restore FILE    replace all COVE data with FILE's contents
#                                    (stop the synapse and web containers first)
# Archives go to the Umbrel's Downloads folder because backup apps such as
# Duplicati can read that, but cannot read another app's private data.
# The app's generated secrets are not included: a restore uses the new install's.
set -eu
umask 077
OUT=${OUT:-/backups}
SYNAPSE=${SYNAPSE:-/synapse}
PHOTOS=$OUT/photos
KEEP=${KEEP:-14}
INTERVAL=${INTERVAL:-21600}
export PGHOST=${PGHOST:-cove-postgres} PGUSER=postgres
PGPASSWORD=$(cat "${PASSWORD_FILE:-/secrets/password}")
export PGPASSWORD

backup() (
  set -eu
  chown 1000:1000 "$OUT"
  work=$(mktemp -d)
  part="$OUT/.cove-backup.part"
  trap 'rm -rf "$work" "$part" "$OUT/.photo.part"' EXIT
  # One-time keys must never be reused after a restore, so Synapse's own
  # backup advice is to leave them out. Devices upload fresh ones.
  pg_dump -Fc --exclude-table-data=e2e_one_time_keys_json -d synapse -f "$work/synapse.dump"
  pg_dump -Fc -d cove -f "$work/cove.dump"
  cp "$SYNAPSE/server.signing.key" "$work/"
  # Photos never change once stored, so they are copied once into a folder that
  # all the archives share, not into every archive. Copied after the database,
  # so every file the database names is there. Never deleted from: an older
  # archive may still need it. Each file appears only when complete.
  mkdir -p "$PHOTOS"
  if [ -d "$SYNAPSE/media_store" ]; then
    (cd "$SYNAPSE/media_store" && find . -type f) | while read -r f; do
      [ -e "$PHOTOS/$f" ] && continue
      mkdir -p "$PHOTOS/${f%/*}"
      cp "$SYNAPSE/media_store/$f" "$OUT/.photo.part"
      mv "$OUT/.photo.part" "$PHOTOS/$f"
    done
  fi
  chown -R 1000:1000 "$PHOTOS"
  tar -czf "$part" -C "$work" synapse.dump cove.dump server.signing.key
  # Read it back before it counts as a backup.
  mkdir "$work/check"
  tar -xzf "$part" -C "$work/check"
  pg_restore -f /dev/null "$work/check/synapse.dump"
  pg_restore -f /dev/null "$work/check/cove.dump"
  chown 1000:1000 "$part"
  name="cove-$(date -u +%Y%m%dT%H%M%SZ).tar.gz"
  mv "$part" "$OUT/$name"
  ls -1 "$OUT"/cove-*.tar.gz | sort -r | tail -n +"$((KEEP + 1))" | while read -r old; do rm -f "$old"; done
  echo "Backup complete: $name"
)

restore() (
  set -eu
  [ -f "$1" ] || { echo "No such backup: $1" >&2; exit 1; }
  if [ "$(psql -d postgres -Atc "SELECT count(*) FROM pg_stat_activity WHERE datname IN ('synapse','cove') AND pid <> pg_backend_pid()")" != 0 ]; then
    echo "COVE is still running. Stop its synapse and web containers first." >&2; exit 1
  fi
  work=$(mktemp -d)
  trap 'rm -rf "$work"' EXIT
  tar -xzf "$1" -C "$work"
  pg_restore -f /dev/null "$work/synapse.dump"
  pg_restore -f /dev/null "$work/cove.dump"
  # Archives made before 0.8.0 carry their own photos.
  media="$work/media_store"
  [ -d "$media" ] || media="$(dirname "$1")/photos"
  [ -d "$media" ] || { echo "The photos folder is missing. Put it next to $1 and try again." >&2; exit 1; }
  for db in synapse cove; do
    pg_restore --clean --if-exists --single-transaction --exit-on-error -d "$db" "$work/$db.dump"
  done
  cp "$work/server.signing.key" "$SYNAPSE/server.signing.key"
  rm -rf "$SYNAPSE/media_store"
  cp -R "$media" "$SYNAPSE/media_store"
  chown -R 991:991 "$SYNAPSE/server.signing.key" "$SYNAPSE/media_store"
  echo "Restore complete. Start the synapse and web containers again."
)

case "${1:-}" in
  once) backup ;;
  restore) restore "${2:?backup file}" ;;
  loop)
    trap 'exit 0' TERM INT
    while :; do
      # Run as a separate process: "set -e" is ignored inside an if condition.
      if sh "$0" once; then wait_for=$INTERVAL; else echo "Backup FAILED, trying again in 10 minutes" >&2; wait_for=600; fi
      sleep "$wait_for" & wait $!
    done ;;
  *) echo "usage: $0 loop|once|restore FILE" >&2; exit 2 ;;
esac
