#!/bin/bash
# Experiment: make <artifact>-v8 from <artifact>: add v8-cache-loader.cjs as the handler and
# write a V8 code cache taken 3 s after one cold getChallenges call in the Lambda image.
# usage: v8-cache-gen.sh <service> <artifactDir> <outArtifactDir> [cpus]
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
SVC=$1; SRC=$2; OUT=$3; CPUS=${4:-1.16}
HANDLER=$(node -e "import('$here/services.mjs').then(m=>console.log(m.SERVICES['$SVC'].handler))")
EXPORT=${HANDLER#*.}
rm -rf "$OUT"; mkdir -p "$(dirname "$OUT")"; cp -r "$SRC" "$OUT"; rm -f "$OUT/docker-args" "$OUT/handler"
cp "$here/v8-cache-loader.cjs" "$OUT/task/"
mkdir -p "$OUT/cache"; chmod 777 "$OUT/cache"
JWT=$(node -e "console.log(JSON.parse(require('fs').readFileSync('${JWT_FILE:-/home/taylor/dev/work/anvil-ionic-evidence/lambda-cold-start/didauth.json}','utf8')).jwt)")
EV=$(JWT=$JWT node -e "console.log(JSON.stringify({version:'2.0',routeKey:'ANY /trpc/{trpc+}',rawPath:'/trpc/utilities.getChallenges',rawQueryString:'input=%7B%22amount%22%3A1%7D',queryStringParameters:{input:'{\"amount\":1}'},pathParameters:{trpc:'utilities.getChallenges'},headers:{authorization:'Bearer '+process.env.JWT},requestContext:{domainName:'bench.local',http:{method:'GET',path:'/trpc/utilities.getChallenges',sourceIp:'127.0.0.1'}}}))")
NAME=anvil-cs-v8gen-$$
PORT=$(node -e "const s=require('net').createServer().listen(0,()=>{console.log(s.address().port);s.close()})")
docker run -d --rm --name $NAME --network anvil-cs-net --cpus=$CPUS -p 127.0.0.1:$PORT:8080 \
  -v "$OUT/task:/var/task:ro" -v "$OUT/opt:/opt:ro" -v "$here:/bench:ro" -v "$OUT/cache:/cc" \
  -e V8_CACHE_FILE=/cc/v8.bin -e V8_CACHE_WRITE_MS=3000 --env-file "$here/env/$SVC.env" \
  public.ecr.aws/lambda/nodejs:24 "v8-cache-loader.$EXPORT" >/dev/null
sleep 1
curl -s -XPOST localhost:$PORT/2015-03-31/functions/function/invocations -d "$EV" | head -c 60; echo
sleep 4
curl -s -XPOST localhost:$PORT/2015-03-31/functions/function/invocations -d "$EV" >/dev/null
docker rm -f $NAME >/dev/null
ls -la "$OUT/cache/v8.bin"
printf -- "-v\n$OUT/cache:/cc:ro\n-e\nV8_CACHE_FILE=/cc/v8.bin\n" > "$OUT/docker-args"
echo "v8-cache-loader.$EXPORT" > "$OUT/handler"
