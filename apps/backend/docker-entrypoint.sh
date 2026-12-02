#!/bin/sh
set -eu

mkdir -p /data/artifacts /data/workspaces
chown node:node /data/artifacts /data/workspaces

exec su-exec node "$@"
