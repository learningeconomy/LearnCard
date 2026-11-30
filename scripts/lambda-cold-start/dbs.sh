#!/bin/bash
# usage: dbs.sh up|down
# Local Neo4j, Mongo (single-node replica set) and Redis on a private Docker network, fronted
# by toxiproxy. env/<svc>.env talks to the databases directly; env/<svc>.wan.env goes through
# toxiproxy, which adds an ASSUMED downstream latency (Mongo/Neo4j 20 ms, Redis 1 ms).
set -euo pipefail
NET=anvil-cs-net
case "${1:-}" in
up)
  docker network inspect $NET >/dev/null 2>&1 || docker network create $NET >/dev/null
  docker run -d --name anvil-cs-neo4j --network $NET -e NEO4J_AUTH=neo4j/this-is-the-password neo4j:5 >/dev/null
  docker run -d --name anvil-cs-mongo --network $NET mongo:7.0 --replSet rs0 --bind_ip_all >/dev/null
  docker run -d --name anvil-cs-redis --network $NET redis:alpine >/dev/null
  docker run -d --name anvil-cs-toxi --network $NET ghcr.io/shopify/toxiproxy:2.12.0 -host=0.0.0.0 >/dev/null
  until docker exec anvil-cs-mongo mongosh --quiet --eval 'try { rs.status().ok } catch { rs.initiate({_id:"rs0",members:[{_id:0,host:"anvil-cs-mongo:27017"}]}).ok }' 2>/dev/null | grep -q 1; do sleep 1; done
  until docker exec anvil-cs-neo4j cypher-shell -u neo4j -p this-is-the-password 'RETURN 1' >/dev/null 2>&1; do sleep 2; done
  T="docker exec anvil-cs-toxi /toxiproxy-cli"
  $T create -l 0.0.0.0:27017 -u anvil-cs-mongo:27017 mongo >/dev/null
  $T create -l 0.0.0.0:7687 -u anvil-cs-neo4j:7687 neo4j >/dev/null
  $T create -l 0.0.0.0:6379 -u anvil-cs-redis:6379 redis >/dev/null
  $T toxic add -n lat -t latency -a latency=20 mongo >/dev/null
  $T toxic add -n lat -t latency -a latency=20 neo4j >/dev/null
  $T toxic add -n lat -t latency -a latency=1 redis >/dev/null
  echo up ;;
down)
  docker rm -f anvil-cs-neo4j anvil-cs-mongo anvil-cs-redis anvil-cs-toxi anvil-cs-fakesm >/dev/null 2>&1 || true
  docker network rm $NET >/dev/null 2>&1 || true
  echo down ;;
*) echo "usage: $0 up|down" >&2; exit 1 ;;
esac
