#!/bin/bash
# Starts the G3 dev server on a seeded database, runs the G3 browser scripts in Chromium, then stops the server.
# Usage: scripts/g3-browser-check.sh [script ...]   (needs python3 + playwright + chromium; default: smoke, invigilator flows, supervisor flows)
cd "$(dirname "$0")/.."
export DEV_OUT=${DEV_OUT:-/tmp/dev-tokens-g3.json}
node --experimental-sqlite --no-warnings scripts/dev-server-g3.js 4311 > /tmp/g3-dev.log 2>&1 &
SP=$!
for i in $(seq 1 40); do sleep 1; curl -s -o /dev/null http://127.0.0.1:4311/healthz && break; done
STATUS=0
SCRIPTS=("$@")
[ ${#SCRIPTS[@]} -eq 0 ] && SCRIPTS=(g3-browser-smoke.py g3-browser-flows.py g3-browser-flows-2.py)
for s in "${SCRIPTS[@]}"; do
  echo "=== $s"
  python3 "scripts/$s" || STATUS=1
  sleep 15   # the dev server limits static files per address; let the allowance refill between scripts
done
kill $SP 2>/dev/null
exit $STATUS
