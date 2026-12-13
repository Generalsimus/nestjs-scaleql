#!/usr/bin/env bash
# Starts a cluster of three nodes for `npm run test:cluster`, on the ports 7101
# to 7103. Stop it with: docker stop cluster-redis
set -euo pipefail

docker run -d --rm --name cluster-redis -p 127.0.0.1:7101-7103:7101-7103 \
  public.ecr.aws/valkey/valkey:8.1-alpine sh -c '
    for port in 7101 7102 7103; do
      mkdir "/data/$port"
      valkey-server --port "$port" --dir "/data/$port" --cluster-enabled yes \
        --cluster-announce-ip 127.0.0.1 --protected-mode no --daemonize yes
    done
    sleep 1
    valkey-cli --cluster create 127.0.0.1:7101 127.0.0.1:7102 127.0.0.1:7103 --cluster-yes
    tail -f /dev/null' >/dev/null

for port in 7101 7102 7103; do
  until docker exec cluster-redis valkey-cli -p "$port" cluster info 2>/dev/null |
    grep -q cluster_state:ok; do sleep 0.5; done
done
