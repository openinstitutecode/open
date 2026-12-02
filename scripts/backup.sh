#!/bin/sh
# Database + evidence backup. Needs: DATABASE_URL, PROCTOR_EVIDENCE_DIR, pg_dump on PATH. NOT run in the batch-4 sandbox (no PostgreSQL there): rehearse it once on your server (docs/OPERATIONS.md).
set -eu
out="${1:?usage: backup.sh <backup-dir>}"; mkdir -p "$out"
pg_dump --format=custom --file="$out/database.dump" "$DATABASE_URL"
node "$(dirname "$0")/backup.js" "$out/evidence-set"
( cd "$out" && sha256sum database.dump > database.dump.sha256 )
echo "backup written to $out; store the master keys SEPARATELY from this backup"
