#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
ARTIFACTS="${1:?Pass the destination for the stream logs}"
PORT="${2:?Pass the local server port}"
shift 2
mkdir -p "$ARTIFACTS" "$HOME/.qwen"
cat > "$HOME/.qwen/settings.json" <<EOF
{
  "general": { "enableAutoUpdate": false },
  "memory": { "enableManagedAutoMemory": false, "enableManagedAutoDream": false },
  "outboundCorrelation": { "allowDynamicHeaderValues": true },
  "modelProviders": { "openai": [{
    "id": "formal-ai", "baseUrl": "http://127.0.0.1:$PORT/api/openai/v1", "envKey": "OPENAI_API_KEY",
    "generationConfig": { "customHeaders": { "x-formal-ai-dialog-id": "\${session_id}" } }
  }] },
  "tools": { "approvalMode": "auto-edit" },
  "telemetry": { "enabled": false }
}
EOF
export OPENAI_API_KEY=formal-ai OPENAI_BASE_URL="http://127.0.0.1:$PORT/api/openai/v1" OPENAI_MODEL=formal-ai
export FORMAL_AI_REPORT_CLIENT=qwen FORMAL_AI_DIALOG_LOG_DIR="$HOME/dialog-logs"
export FORMAL_AI_OFFLINE=1
export QWEN_CODE_DISABLE_PRECONNECT=1
"$@" --agent-mode --host 127.0.0.1 --port "$PORT" > "$ARTIFACTS/server.log" 2>&1 < /dev/null &
server=$!
trap 'kill "$server" 2>/dev/null || true; wait "$server" 2>/dev/null || true' EXIT
curl -fs --retry 10 --retry-delay 1 --retry-connrefused "http://127.0.0.1:$PORT/health" >/dev/null

SESSION=100a1cc7-2483-46c2-803c-2ee707ab6c17
trace=()
if [[ "${CAPTURE_QWEN_REQUESTS:-0}" == 1 || "${FORMAL_AI_CI_VERBOSE:-false}" == true ]]; then
  trace=(--openai-logging --openai-logging-dir "$ARTIFACTS/requests")
fi
# Only the known report command may bypass an interactive approval in this
# fixture, which uses loopback and the recording GitHub executable.
qwen_turn() {
  local turn="$1"
  shift
  # Redirect the child only so harness timings stay outside the JSONL stream.
  # shellcheck disable=SC2016
  "$ROOT/scripts/run-with-budget-warning.sh" 25 "Qwen report $turn" \
    bash -c 'output="$1"; shift; exec qwen "$@" > "$output"' qwen "$ARTIFACTS/$turn.jsonl" \
    "$@" --output-format stream-json "${trace[@]}"
}
qwen_turn greeting --session-id "$SESSION" -p 'Hello'
qwen_turn report --resume "$SESSION" -p 'Report issue'
qwen_turn scope --resume "$SESSION" -p 'GitHub issue'
qwen_turn receipt --resume "$SESSION" -p 'Both logs' --allowed-tools 'run_shell_command(formal-ai report create-issue:*)'
grep -Fq 'GitHub issue' "$ARTIFACTS/report.jsonl"
grep -Fq 'Both logs' "$ARTIFACTS/scope.jsonl"
grep -Fq 'Filed the issue on GitHub: https://github.com/link-assistant/formal-ai/issues/9999' "$ARTIFACTS/receipt.jsonl"
test -s "$FORMAL_AI_DIALOG_LOG_DIR/$SESSION.conversation.lino"
