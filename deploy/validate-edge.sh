#!/usr/bin/env bash
# Validate deploy/edge.conf with a real nginx binary. No deployment: the
# config is rendered into a temporary directory with placeholder hosts and
# checked with `nginx -t` only. Used by CI and pre-deploy reviews.
set -euo pipefail
cd "$(dirname "$0")/.."
command -v nginx >/dev/null || { echo "validate-edge: nginx binary required" >&2; exit 2; }
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
mkdir -p "$tmp/logs"
# Docker service names don't resolve outside the stack, so stand in localhost.
sed 's/WEB_HOST/cove.example.test/g; s/MATRIX_HOST/matrix.example.test/g; s#//web:#//127.0.0.1:#g; s#//synapse:#//127.0.0.1:#g' deploy/edge.conf > "$tmp/edge.conf"
cat > "$tmp/nginx.conf" <<END
events {}
pid $tmp/nginx.pid;
error_log $tmp/logs/error.log;
http {
  include $tmp/edge.conf;
}
END
nginx -t -c "$tmp/nginx.conf"
echo "validate-edge: edge.conf syntax OK"
