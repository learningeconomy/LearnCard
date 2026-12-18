# Lambda cold-start bench

Times the cold start of the lca-api, brain and learn-cloud `trpcHandler` Lambdas on your machine. Each run starts a fresh `public.ecr.aws/lambda/nodejs:24` container (the AWS Runtime Interface Emulator) with a CPU cap matching the deployed `memorySize` (`memoryMb / 1769` vCPU). It then times the first two invocations: an `OPTIONS` preflight and a real `utilities.getChallenges` call, in both orders.

It doesn't call AWS. The env files point `AWS_ENDPOINT_URL` at a closed port and use fake credentials and secrets, and `LAMBDA_STAGE=dev` skips the Secrets Manager bundle.

## What it captures and what it doesn't

It captures the bundle compile, module init, didkit native load, DB connects (with an optional assumed latency) and the first request's code path.

It doesn't capture the Lambda code download, VPC and ENI attach, Secrets Manager over NAT, real Atlas/Aura TLS round trips, or Lambda's slower per-vCPU speed. Three services gave live ≈ 0.6 s + 2.9 × local, but that's a fit, not a model.

## Run it

Needs Docker and Bun or Node 24, from the repo root:

```bash
# 1. Databases (Neo4j, Mongo replica set, Redis, toxiproxy) on a private network
scripts/lambda-cold-start/dbs.sh up

# 2. Build an artifact the way serverless-esbuild does, plus the didkitNative layer
node scripts/lambda-cold-start/build.mjs lca-api .bench/artifacts/main/lca-api

# 3. A DID-auth bearer token for the real call
(cd services/learn-card-network/lca-api && bun ../../../scripts/lambda-cold-start/gen-jwt.mjs) > .bench/didauth.json

# 4. n cold runs per mode per variant; compare as many label=dir pairs as you like
scripts/lambda-cold-start/bench.sh lca-api 10 main=.bench/artifacts/main/lca-api
ENV_PROFILE=wan scripts/lambda-cold-start/bench.sh lca-api 10 main=.bench/artifacts/main/lca-api   # through toxiproxy

# 5. Median [min–max] per variant and mode
node scripts/lambda-cold-start/summarize.mjs .bench/results/lca-api.jsonl

scripts/lambda-cold-start/dbs.sh down
```

The services are `lca-api`, `brain` and `learn-cloud`. The native didkit binary has to be present (`lib/didkit` built, or `index.linux-x64-gnu.node` in `packages/plugins/didkit-plugin-node`) and linked against glibc ≤ 2.34 so it loads on AL2023. If you build it on a newer distro, it won't load on Lambda either.

## Columns

`summarize.mjs` prints `init`, `first invoke`, `init+first` and `wall` (docker start to first response), then the second invoke. All values are in milliseconds. `init+first` is the number that lines up with live cold TTFB.

## Digging in

- `phase.cjs` is preloaded with `NODE_OPTIONS=--require`. It logs slow `require`s, `dlopen`, WebAssembly compiles, socket connects and outbound hosts.
- `profile.sh <svc> <artifactDir> <envFile> <outDir>` captures an inspector CPU profile of init and the first call. `attribute.mjs` then maps self-time to packages through the source map.
- `ENV_PROFILE=sm` exercises the runtime secrets step: `env/<svc>.sm.env` sets `RUNTIME_SECRETS_ID` and points the AWS SDK at `fake-sm/server.cjs`, a stand-in for Secrets Manager `GetSecretValue`. Start it on the bench network and put an assumed latency in front of it with toxiproxy:

    ```bash
    docker run -d --name anvil-cs-fakesm --network anvil-cs-net -v "$PWD/scripts/lambda-cold-start/fake-sm:/fake:ro" --entrypoint /var/lang/bin/node public.ecr.aws/lambda/nodejs:24 /fake/server.cjs
    docker exec anvil-cs-toxi /toxiproxy-cli create -l 0.0.0.0:4566 -u anvil-cs-fakesm:4566 sm
    docker exec anvil-cs-toxi /toxiproxy-cli toxic add -n lat -t latency -a latency=30 sm
    ```

    It's plain HTTP, so it doesn't model TLS or a NAT gateway.

- `BENCH_ALIAS='{"pkg":"/abs/stub.cjs"}'` makes `build.mjs` swap a package for a stub, to measure the most that removing it could save. Never ship an artifact built this way.
- `v8-cache-gen.sh` and `v8-cache-loader.cjs` are an experiment: they load the bundle from a V8 code cache made after a warm-up call. They're not wired into any deploy.

Optional per-variant files in an artifact dir: `docker-args` (one `docker run` argument per line) and `handler` (overrides `lambda.trpcHandler`).
