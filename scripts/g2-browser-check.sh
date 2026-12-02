#!/bin/bash
# Starts the dev server on a seeded database, runs the two G2 browser scripts in Chromium with a fake camera and microphone, then stops it.
# Usage: scripts/g2-browser-check.sh        (needs python3 + playwright + chromium)
cd "$(dirname "$0")/.."
export DEV_OUT=${DEV_OUT:-/tmp/dev-tokens.json}
node --experimental-sqlite --no-warnings scripts/dev-server.js 4310 > /tmp/g2-dev.log 2>&1 &
SP=$!
for i in $(seq 1 30); do sleep 1; curl -s -o /dev/null http://127.0.0.1:4310/healthz && break; done
python3 scripts/g2-browser-flows.py
python3 scripts/g2-browser-flows-2.py
kill $SP 2>/dev/null
