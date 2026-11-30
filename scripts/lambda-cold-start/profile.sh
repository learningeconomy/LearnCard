#!/bin/bash
# Unreported diagnostic run: one cold OPTIONS invoke with --cpu-prof, then attribute
# CPU self-time to original source packages via the bundle's source map.
# usage: profile.sh <service> <artifactDir> <envFile> <outDir>
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
SVC=$1; ART=$2; ENVF=$3; OUT=$4
HANDLER=$(node -e "import('$here/services.mjs').then(m=>console.log(m.SERVICES['$SVC'].handler))")
mkdir -p "$OUT"; chmod 777 "$OUT"
NAME=anvil-cs-prof-$$
PORT=$(node -e "const s=require('net').createServer().listen(0,()=>{console.log(s.address().port);s.close()})")
docker run -d --rm --name $NAME --network anvil-cs-net --cpus=${CPUS:-1.16} -p 127.0.0.1:$PORT:8080 \
  -v "$ART/task:/var/task:ro" -v "$ART/opt:/opt:ro" -v "$here:/bench:ro" -v "$OUT:/prof" \
  -e NODE_OPTIONS=--require=/bench/phase.cjs -e BENCH_CPU_PROFILE_MS=${PROFILE_MS:-5000} \
  --env-file "$ENVF" public.ecr.aws/lambda/nodejs:24 "$HANDLER" >/dev/null
sleep 1
# First invoke: a real getChallenges call (needs JWT=<didauth.json>) or, without JWT, OPTIONS.
EVENT=$(METHOD=$([ -n "${JWT:-}" ] && echo GET || echo OPTIONS) node -e "
const jwt = process.env.JWT ? JSON.parse(require('fs').readFileSync(process.env.JWT,'utf8')).jwt : '';
const m = process.env.METHOD;
console.log(JSON.stringify({version:'2.0',routeKey:'ANY /trpc/{trpc+}',rawPath:'/trpc/utilities.getChallenges',
 rawQueryString:'input=%7B%22amount%22%3A1%7D',queryStringParameters:{input:'{\"amount\":1}'},
 pathParameters:{trpc:'utilities.getChallenges'},headers:m==='GET'?{authorization:'Bearer '+jwt}:{},
 requestContext:{domainName:'bench.local',http:{method:m,path:'/trpc/utilities.getChallenges',sourceIp:'127.0.0.1'}}}))")
curl -s -XPOST localhost:$PORT/2015-03-31/functions/function/invocations -d "$EVENT" | head -c 120; echo
sleep $(( ${PROFILE_MS:-5000} / 1000 + 1 ))
curl -s -m 5 -XPOST localhost:$PORT/2015-03-31/functions/function/invocations -d '{"requestContext":{"http":{"method":"OPTIONS"}}}' >/dev/null || true
sleep 1
docker logs $NAME 2>&1 | rg "profile.written|INIT REPORT|RTDONE" || true
docker rm -f $NAME >/dev/null || true
node "$here/attribute.mjs" "$OUT"/profile.cpuprofile "$ART/task/lambda.js.map"
