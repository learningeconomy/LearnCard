#!/bin/bash
# Proves the dedupe plugin doesn't change AWS SDK behavior: bundles the same SDK calls with and
# without it and runs both against local mocks. Expect two identical lines of "*-ok" values.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
OUT=$(mktemp -d); export OUT
trap 'kill $(jobs -p) 2>/dev/null; rm -rf "$OUT"' EXIT
node "$here/build.cjs"
node "$here/mock.cjs" > "$OUT/port" & node "$here/mock-h2.cjs" > "$OUT/port2" &
sleep 1
for v in plain dedupe; do
  echo "$v: $(AWS_ACCESS_KEY_ID=x AWS_SECRET_ACCESS_KEY=y AWS_REGION=us-east-1 \
    SMOKE_ENDPOINT=http://127.0.0.1:$(cat "$OUT/port") SMOKE_H2_ENDPOINT=http://127.0.0.1:$(cat "$OUT/port2") \
    node "$OUT/$v.js")"
done
