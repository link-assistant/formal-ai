#!/usr/bin/env bash
# Drive the real Agent CLI through Formal AI and prove that Report executes `gh`.

set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
source "$ROOT/experiments/agent_cli_e2e/server-log-evidence.sh"
BIN="${BIN:-$ROOT/rust/target/release/formal-ai}"
BIN_DIR="$(cd "$(dirname "$BIN")" && pwd)"
AGENT="${AGENT:-agent}"
PORT="${PORT:-8780}"
REPORT_PROMPT="${REPORT_PROMPT:-Report issue}"
ARTIFACT_DIR="${ARTIFACT_DIR:-}"
WORKDIR="$(mktemp -d)"
SEMANTIC_LOG="$WORKDIR/formal-ai.semantic.log"
LOG="$WORKDIR/formal-ai.log"
AGENT_LOG="$WORKDIR/agent-cli.log"
CAPTURE="$WORKDIR/gh-invocation.txt"
MEMORY="$WORKDIR/memory.lino"
export XDG_DATA_HOME="$WORKDIR/data"
export FORMAL_AI_DIALOG_LOG_DIR="$WORKDIR/dialog-logs"

cleanup() {
  local status=$?
  if [[ -n "${SERVER_PID:-}" ]]; then
    kill "$SERVER_PID" 2>/dev/null || true
    wait "$SERVER_PID" 2>/dev/null || true
  fi
  if [[ -n "$ARTIFACT_DIR" ]]; then
    mkdir -p "$ARTIFACT_DIR"
    local file
    for file in "$AGENT_LOG" "$LOG" "$CAPTURE" "$MEMORY"; do
      if [[ -f "$file" ]]; then cp "$file" "$ARTIFACT_DIR/"; fi
    done
    if [[ -d "$FORMAL_AI_DIALOG_LOG_DIR" ]]; then
      mkdir -p "$ARTIFACT_DIR/dialogs"
      cp -R "$FORMAL_AI_DIALOG_LOG_DIR/." "$ARTIFACT_DIR/dialogs/"
    fi
  fi
  rm -rf "$WORKDIR"
  return "$status"
}
trap cleanup EXIT

if [[ -n "$ARTIFACT_DIR" ]]; then
  mkdir -p "$ARTIFACT_DIR"
  ARTIFACT_DIR="$(realpath "$ARTIFACT_DIR")"
fi

FAKE_BIN="$ROOT/experiments/issue_714_agentic_mode/fixtures"

FORMAL_AI_AGENT_MODE=1 FORMAL_AI_TRACE_REQUESTS=1 FORMAL_AI_LOG_LEVEL=trace FORMAL_AI_MEMORY_PATH="$MEMORY" \
  "$BIN" serve --host 127.0.0.1 --port "$PORT" > "$LOG" 2>&1 &
SERVER_PID=$!
curl -sS --retry 30 --retry-delay 1 --retry-connrefused --max-time 40 \
  "http://127.0.0.1:$PORT/health" >/dev/null

cd "$WORKDIR"
cat > opencode.json <<EOF
{
  "provider": {
    "formal-ai": {
      "npm": "@ai-sdk/openai-compatible",
      "name": "Formal AI",
      "options": {
        "baseURL": "http://127.0.0.1:$PORT/v1",
        "apiKey": "local",
        "sendSessionId": true
      },
      "models": {
        "formal-ai": { "name": "Formal AI" }
      }
    }
  },
  "model": "formal-ai/formal-ai"
}
EOF

run_turn() {
  local prompt="$1"
  shift
  FORMAL_AI_BASE_URL="http://127.0.0.1:$PORT/v1" \
    FORMAL_AI_REPORT_CLIENT=agent \
    FORMAL_AI_GH_CAPTURE="$CAPTURE" PATH="$FAKE_BIN:$BIN_DIR:$PATH" \
    LINK_ASSISTANT_AGENT_DISABLE_AUTOUPDATE=1 \
    timeout 60 "$AGENT" run \
      --prompt "$prompt" \
      --disable-stdin \
      --model "formal-ai/formal-ai" \
      --no-summarize-session \
      --compaction-models "(same)" \
      "$@" >> "$AGENT_LOG" 2>&1
}

run_turn "$REPORT_PROMPT"
test ! -f "$CAPTURE"
run_turn "GitHub issue" --continue --no-fork
test ! -f "$CAPTURE"
run_turn "Both logs" --continue --no-fork

echo "== agent stderr/out tail =="
tail -40 "$AGENT_LOG"
echo "== relevant server trace =="
posts="$(project_server_log_file "$LOG" "$SEMANTIC_LOG" /v1/chat/completions)"
awk '/formal-ai server listening|\[trace\] (GET|POST)|agentic_outcome/' "$SEMANTIC_LOG" | tail -40

test -f "$CAPTURE"
grep -Fxq issue "$CAPTURE"
grep -Fxq create "$CAPTURE"
grep -Fxq link-assistant/formal-ai "$CAPTURE"
grep -q 'issues/999' "$AGENT_LOG"
test "$posts" -ge 3
test -f "$MEMORY"
grep -Fq 'kind "tool_call"' "$MEMORY"
grep -Fq 'tool "bash"' "$MEMORY"
grep -Fq 'formal-ai report create-issue' "$MEMORY"
grep -Fq 'issues/999' "$MEMORY"
agent_report_session "$FORMAL_AI_DIALOG_LOG_DIR"

echo "Agent CLI invoked gh and retained its result as learning evidence in $posts chat rounds."
