#!/bin/bash
# usage: bench.sh <service> <n> <label=artifactDir>... ; appends to $RESULTS/<service>.jsonl
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
SVC=$1; N=$2; shift 2
V=$(IFS=,; echo "$*")
RESULTS=${RESULTS:-/home/taylor/dev/work/anvil-ionic-evidence/lambda-cold-start/results}
JWT=${JWT:-/home/taylor/dev/work/anvil-ionic-evidence/lambda-cold-start/didauth.json}
for mode in options-first real-first; do
  node "$here/run.mjs" --service "$SVC" --variants "$V" --n "$N" --mode $mode \
    --env-file "$here/env/$SVC${ENV_PROFILE:+.$ENV_PROFILE}.env" --jwt "$JWT" --out "$RESULTS/$SVC${ENV_PROFILE:+.$ENV_PROFILE}.jsonl" | cut -c1-160
done
