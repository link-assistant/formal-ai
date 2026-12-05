#!/usr/bin/env bash
set -euo pipefail

# The image-runtime gate uses a private, delegated cgroup v2 namespace.
# Leave the namespace root free of processes before dockerd creates its
# child cgroups so the nested runtime can enforce domain resource limits.
if [[ "${FORMAL_AI_DIND_DELEGATE_CGROUP:-0}" == 1 ]]; then
  cgroup=/sys/fs/cgroup
  if [[ $(cat /proc/self/cgroup) != '0::/' || $(cat "$cgroup/cgroup.type") != domain ]]; then
    echo 'DinD resource limits require a private cgroup v2 namespace delegated as a domain.' >&2
    exit 1
  fi
  mkdir "$cgroup/formal-ai-init"
  mapfile -t processes < "$cgroup/cgroup.procs"
  for process in "${processes[@]}"; do
    printf '%s\n' "$process" > "$cgroup/formal-ai-init/cgroup.procs"
  done
  printf '+cpu +memory +pids\n' > "$cgroup/cgroup.subtree_control"
fi

exec /usr/local/bin/dind-entrypoint.sh "$@"
