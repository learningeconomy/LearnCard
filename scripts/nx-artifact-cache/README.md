# Trusted Nx build artifacts in CI

The required `Test` job can restore native Nx build outputs from a successful
workflow on `main`. The allowlist is `core:build`, `helpers:build` and
`types:build`. The `Run tests` step has a 25-minute limit.

## Publish and verify a cache

1. After the consumer changes are on `main`, manually dispatch
   `nx-artifact-producer.yml` there and wait for a successful run. The artifact
   expires after seven days. Redispatch on `main` when the artifact expires or
   when a change to the build inputs or cache implementation makes it
   incompatible.
2. Run Test on a same-repository PR targeting `main` with an affected graph
   that includes an eligible build. Set the repository variable
   `LC_NX_PR_BUILD_CACHE` to `false` to disable consumption for PRs. Merge
   queue runs use their own opt-in and require `LC_NX_ARTIFACT_PILOT` set to
   `true`. Fork PRs, PRs targeting other branches, and manually dispatched
   Test jobs use the ordinary affected command.
3. Inspect `nx-pilot-pr-evidence` or `nx-pilot-queue-evidence` and the Test
   step summary. Check the event, tested base and head, producer run and
   attempt, artifact ID, matching task hashes, HTTP cache hits and fresh
   successful test targets. A report with `liveConsumed: true` records a
   verified build hit and successful fresh tests. Check the retry reports and
   complete required workflow for the overall result.

Producer selection checks successful same-repository manual runs of the
producer workflow on `main`, up to seven days old. The producer commit must
equal or precede the PR event's base commit or the merge group's base commit.
For a PR it must also equal or precede the frozen test base, which can differ
from the event base when `main` moves before the job starts.
Lookup has a 20-second total budget and a five-second limit per request.
Artifact download and diagnostic upload each have a one-minute step limit.

## Correctness and evidence

The downloaded manifest must match the separately selected run ID, attempt and
source SHA, runtime/platform/architecture, lockfile, relevant environment and
pilot implementation. It must contain exactly the three audited task archives
with matching byte counts and SHA-256 digests. Only these native archives are
transferred, including their native build terminal output. No local Nx database,
cached test verdict, raw test/session logs or credentials are exported.

Nx accesses them through an authenticated, runner-local HTTP adapter that
discards consumer writes. A PR without a successful artifact download runs the
ordinary affected command. An incompatible payload or adapter startup failure
falls back to uncached execution. Failed tests remain failures.
Planning is limited to 30 seconds; a failure restores the original configuration
and executes the exact affected command once with caching disabled. A failed
test command is never rerun as a cache fallback. Missing/malformed observation
files and consumer evidence writes are advisory and cannot establish live proof.
A valid observation contradicting fresh successful execution (for example a
cached test, missing scheduled task or failed task despite Nx success) still
fails the check. Evidence upload is advisory; a missing evidence artifact is an
unverified observation, even if Test passed.

Both producer and consumer install the same temporary observation hook at a
stable relative path. This changes hashed `nx.json` identically without changing
production target/input definitions. These are instrumented hashes, not a claim
of compatibility with old uninstrumented payloads. Both native cache files and
the Nx workspace database use fresh directories; local metadata cannot masquerade
as a remote hit. The original configuration is restored afterward.

Test uses the frozen `NX_BASE` and `NX_HEAD` for the affected command. The
checked-out head must match the PR head or merge group SHA for its event. The
cache changes which eligible build tasks Nx can restore. It leaves the
affected test selection and merge-queue proof intact.

Record complete producer and consumer job time, lookup/download/graph/command
cost, actual runner CPU/image, fresh-test counts, and enqueue-to-merge latency.
One successful live hit demonstrates consumption, not a dependable speedup.
Compare repeated complete jobs before claiming savings, and keep producer cost
and the independent E2E critical path visible.

## Local checks

```sh
node --test scripts/nx-artifact-cache/pilot.test.mjs
node --test scripts/nx-artifact-cache/native.test.mjs
```

The native fixture invokes the producer and consumer with Nx in a local
workspace. It checks build cache hits, fresh tests, fallback, source
invalidation, output restoration and a deliberately failing test. Use a
hosted Test run to verify live cache consumption.
