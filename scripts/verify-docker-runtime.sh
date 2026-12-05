#!/usr/bin/env bash
set -euo pipefail

status=0

require_command() {
  local command_name="$1"
  if ! command -v "$command_name" >/dev/null 2>&1; then
    echo "missing command: $command_name" >&2
    status=1
  fi
}

require_command formal-ai
require_command node
require_command npm
require_command npx
require_command docker
require_command dockerd
require_command curl
require_command "$"

if [[ "${FORMAL_AI_IMAGE_VARIANT:-}" != "dind" ]]; then
  echo "FORMAL_AI_IMAGE_VARIANT must be dind, got '${FORMAL_AI_IMAGE_VARIANT:-}'" >&2
  status=1
fi

if [[ "${FORMAL_AI_START_ISOLATION:-}" != "docker" ]]; then
  echo "FORMAL_AI_START_ISOLATION must be docker, got '${FORMAL_AI_START_ISOLATION:-}'" >&2
  status=1
fi

if [[ "${FORMAL_AI_START_RUNNER:-}" != *"--isolated docker"* ]]; then
  echo "FORMAL_AI_START_RUNNER must use start-command Docker isolation" >&2
  status=1
fi

if [[ "$status" -ne 0 ]]; then
  exit "$status"
fi

formal-ai --version
node --version
npm --version
npx --version
"$" --version
docker --version
dockerd --version

if ! docker info >/tmp/formal-ai-docker-info.txt 2>&1; then
  cat /tmp/formal-ai-docker-info.txt >&2
  echo "inner Docker daemon is not reachable; run this through the DinD entrypoint" >&2
  exit 1
fi

if [[ "${FORMAL_AI_CI_VERBOSE:-false}" == true ]]; then
  docker info --format 'Docker cgroup driver={{.CgroupDriver}} version={{.CgroupVersion}} storage={{.Driver}}'
  for name in cgroup.type cgroup.controllers cgroup.subtree_control; do
    [[ -r "/sys/fs/cgroup/$name" ]] || continue
    printf '%s: ' "$name"
    cat "/sys/fs/cgroup/$name"
  done
fi

scratch=$(mktemp -d)
trap 'rm -rf -- "$scratch"' EXIT
mkdir "$scratch/workspace"
# The marker needs Bash. The language project checks exercise the full Box images.
START_TEMP_ROOT="$scratch/start" START_LOG_DIR="$scratch/start/logs" \
  START_DISABLE_TRACKING=true START_DISABLE_AUTO_ISSUE=true START_DISABLE_LOG_UPLOAD=true \
  "$" --isolated docker --attached --shell bash --auto-remove-docker-container \
  --image bash:5.3.20-alpine3.24@sha256:589adbc588d8ef3c1ec3c68333faf4baf5dccb65d3cb50f6cf3d78cad2d6e1b0 \
  --init --network none --security-opt no-new-privileges --cap-drop ALL \
  --memory 512m --memory-swap 512m --cpus 1 --pids-limit 256 \
  --volume "$scratch/workspace:/workspace" \
  -- bash -l -c 'cd /workspace && printf "%s\n" formal-ai-dind-ok > marker'
[[ $(cat "$scratch/workspace/marker") == formal-ai-dind-ok ]]
cat "$scratch/workspace/marker"
verify-formal-ai-slim
