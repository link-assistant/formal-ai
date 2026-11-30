#!/usr/bin/env bash
# Reproduce the release preflight syntax check through the real Agent CLI.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
PORT="${PORT:-18746}"
AGENT="${AGENT:-agent}"
STATE="$(mktemp -d)"
WORK="$STATE/work"
SERVER_PID=
cleanup() {
  if [[ -n "$SERVER_PID" ]]; then
    kill "$SERVER_PID" 2>/dev/null || true
    wait "$SERVER_PID" 2>/dev/null || true
  fi
  rm -rf "$STATE"
}
trap cleanup EXIT

mkdir "$WORK"
cp "$ROOT/scripts/preflight-credentials.sh" "$WORK/"
git -C "$WORK" init -q
FORMAL_AI_API_KEY=local FORMAL_AI_NETWORK=denied FORMAL_AI_DREAMING=0 \
  FORMAL_AI_MEMORY_PATH="$STATE/memory.lino" FORMAL_AI_SOURCE_USAGE_RUST_GRAMMAR=false \
  node "$ROOT/js/server/main.mjs" --agent-mode --host 127.0.0.1 --port "$PORT" \
  > "$STATE/server.log" 2>&1 &
SERVER_PID=$!
if ! curl -fsS --retry 20 --retry-delay 1 --retry-connrefused \
  "http://127.0.0.1:$PORT/health" > "$STATE/health.log" 2>&1; then
  cat "$STATE/health.log" "$STATE/server.log" >&2
  exit 1
fi

config="$(printf '%s' \
  '{"provider":{"formalai":{"name":"Formal AI","npm":"@ai-sdk/openai-compatible","options":{"baseURL":"http://127.0.0.1:' \
  "$PORT" \
  '/api/openai/v1","apiKey":"local"},"models":{"formal-ai":{"name":"Formal AI"}}}},"model":"formalai/formal-ai"}')"
cd "$WORK"
run_check() {
  local prompt="$1" command="$2"
  if ! LINK_ASSISTANT_AGENT_CONFIG_CONTENT="$config" "$AGENT" --model formalai/formal-ai \
    --permission-mode auto --output-format stream-json --compact-json --disable-stdin \
    --no-summarize-session --compaction-models "(same)" --prompt "$prompt" > "$STATE/agent.log" 2>&1; then
    cat "$STATE/agent.log" >&2
    exit 1
  fi
  if ! jq -eRn --arg command "$command" '
    [inputs | fromjson?] as $events |
    any($events[]; .type == "tool_use" and .name == "bash" and .input.command == $command
      and (.tool_use_id as $id | any($events[]; .type == "tool_result" and .tool_use_id == $id and .status == "success")))
  ' "$STATE/agent.log" > /dev/null; then
    cat "$STATE/agent.log" >&2
    exit 1
  fi
  printf 'Agent executed %s successfully\n' "$command"
}
run_check 'Run bash -n preflight-credentials.sh.' 'bash -n preflight-credentials.sh'
run_check 'Запусти bash --version.' 'bash --version'
cmp "$ROOT/scripts/preflight-credentials.sh" preflight-credentials.sh
