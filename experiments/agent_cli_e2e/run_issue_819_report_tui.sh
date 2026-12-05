#!/usr/bin/env bash
# Drive OpenCode's real multi-select question UI for the issue #819 report
# flow, then prove that every selected destination executes.

set -uo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
BIN="${BIN:-$ROOT/rust/target/release/formal-ai}"
OPENCODE="${OPENCODE:-opencode}"
OPENCODE_REPORT_V2="${OPENCODE_REPORT_V2:-}"
PORT="${PORT:-8804}"
ARTIFACT_DIR="${ARTIFACT_DIR:-}"
ISSUE_URL="https://github.com/link-assistant/formal-ai/issues/9999"
WORKDIR="$(mktemp -d)"
FAKE_BIN="$WORKDIR/bin"
DIALOG_DIR="$WORKDIR/dialogs"
ACTIONS_LOG="$WORKDIR/report-actions.log"
COMMAND_EXITS="$WORKDIR/report-command-exits.tsv"
SERVER_LOG="$WORKDIR/formal-ai.log"
ISSUE_BODY="$WORKDIR/issue-body.md"
GIST_DIR="$WORKDIR/gists"
TERMINAL_DIR="$WORKDIR/terminal"
CLIENT_LOG="$WORKDIR/client.log"
SERVER_PID=""
export XDG_CACHE_HOME="$WORKDIR/xdg-cache"
export XDG_CONFIG_HOME="$WORKDIR/xdg-config"
export XDG_DATA_HOME="$WORKDIR/xdg-data"
export XDG_STATE_HOME="$WORKDIR/xdg-state"
export OPENCODE_DISABLE_AUTOUPDATE=true OPENCODE_DISABLE_MODELS_FETCH=true
trace_environment=()
if [ "${FORMAL_AI_CI_VERBOSE:-false}" = true ]; then
  export FORMAL_AI_OPENCODE_TEST_DEBUG="${FORMAL_AI_OPENCODE_TEST_DEBUG:-1}"
  trace_environment=(FORMAL_AI_TRACE_REQUESTS=1 FORMAL_AI_LOG_LEVEL=trace)
fi

cleanup() {
  preserve_artifacts
  if [ -n "$SERVER_PID" ]; then
    kill "$SERVER_PID" 2>/dev/null || true
    wait "$SERVER_PID" 2>/dev/null || true
  fi
  rm -rf -- "$WORKDIR"
}
trap cleanup EXIT
trap 'exit 143' TERM

fail() {
  echo "!! $1" >&2
  head -n 10 "$CLIENT_LOG" 2>/dev/null | cut -c1-300 >&2
  tail -180 "$SERVER_LOG" >&2 2>/dev/null
  exit 1
}

preserve_artifacts() {
  if [ -z "$ARTIFACT_DIR" ]; then
    return
  fi
  mkdir -p "$ARTIFACT_DIR"
  for source in "$CLIENT_LOG" "$SERVER_LOG" "$ACTIONS_LOG" "$COMMAND_EXITS" "$ISSUE_BODY"; do
    if [ -f "$source" ]; then
      cp "$source" "$ARTIFACT_DIR/$(basename "$source")"
    fi
  done
  for source in "$TERMINAL_DIR" "$DIALOG_DIR" "$GIST_DIR"; do
    if [ -d "$source" ]; then
      local destination
      destination="$ARTIFACT_DIR/$(basename "$source")"
      mkdir -p "$destination"
      cp -R "$source/." "$destination/"
    fi
  done
  if [ "${FORMAL_AI_OPENCODE_TEST_DEBUG:-0}" = 1 ] && [ -d "$XDG_DATA_HOME/opencode/log" ]; then
    mkdir -p "$ARTIFACT_DIR/opencode-log"
    cp -R "$XDG_DATA_HOME/opencode/log/." "$ARTIFACT_DIR/opencode-log/"
  fi
}

mkdir -p "$FAKE_BIN" "$DIALOG_DIR" "$GIST_DIR"
model_settings=''
if [ -n "$OPENCODE_REPORT_V2" ]; then
  model_settings='"model": "formal-ai/formal-ai", "enabled_providers": ["formal-ai"],'
fi
cat > "$WORKDIR/opencode.json" <<EOF
{
  "\$schema": "https://opencode.ai/config.json",
  $model_settings
  "provider": {
    "formal-ai": {
      "npm": "@ai-sdk/openai-compatible",
      "name": "Formal AI",
      "options": {
        "baseURL": "http://127.0.0.1:$PORT/v1",
        "apiKey": "local"
      },
      "models": {
        "formal-ai": { "name": "Formal AI Symbolic Production" }
      }
    }
  }
}
EOF

cat > "$FAKE_BIN/formal-ai" <<EOF
#!/usr/bin/env bash
echo "formal-ai \$*" >> "$ACTIONS_LOG"
if [ "\${FORMAL_AI_OPENCODE_TEST_DEBUG:-0}" = 1 ]; then
  "$BIN" "\$@"
  result=\$?
  printf '%s\t%s\t%s\n' "\${1:-}" "\${2:-}" "\$result" >> "$COMMAND_EXITS"
  exit "\$result"
fi
exec "$BIN" "\$@"
EOF
cat > "$FAKE_BIN/gh" <<EOF
#!/usr/bin/env bash
set -eu
echo "gh \$*" >> "$ACTIONS_LOG"
if [ "\${1:-} \${2:-}" = "auth token" ]; then
  printf '%s\n' 'fixture-token'
  exit 0
fi
if [ "\${1:-} \${2:-}" = "gist create" ]; then
  filename=''
  source_file=''
  while [ "\$#" -gt 0 ]; do
    if [ "\$1" = "--filename" ]; then
      filename="\$2"
      shift 2
      continue
    fi
    source_file="\$1"
    shift
  done
  [ -n "\$filename" ] && [ -n "\$source_file" ]
  cp "\$source_file" "$GIST_DIR/\$filename"
  printf 'https://gist.github.com/formal-ai/%s\n' "\$filename"
  exit 0
fi
[ "\${1:-} \${2:-}" = "issue create" ] || exit 2
while [ "\$#" -gt 0 ]; do
  if [ "\$1" = "--body-file" ]; then
    cp "\$2" "$ISSUE_BODY"
    break
  fi
  shift
done
[ -s "$ISSUE_BODY" ]
echo "$ISSUE_URL"
EOF
chmod +x "$FAKE_BIN/formal-ai" "$FAKE_BIN/gh"

env "${trace_environment[@]}" FORMAL_AI_AGENT_MODE=1 \
  FORMAL_AI_DIALOG_LOG_DIR="$DIALOG_DIR" \
  FORMAL_AI_MEMORY_PATH="$WORKDIR/memory.lino" FORMAL_AI_DREAMING=0 \
  "$BIN" serve --host 127.0.0.1 --port "$PORT" > "$SERVER_LOG" 2>&1 &
SERVER_PID=$!
/usr/bin/curl -fsS --max-time 2 --retry 30 --retry-delay 1 --retry-connrefused \
  "http://127.0.0.1:$PORT/health" >/dev/null 2>&1 \
  || fail "server never came up on port $PORT"

capture=issue_819_tui/capture-report.mjs
if [ "${FORMAL_AI_OPENCODE_SESSION_PROBE:-0}" = 1 ]; then
  capture=issue_819_tui/probe-opencode-report-session.mjs
fi

ISSUE819_TUI_EXECUTABLE="$OPENCODE" \
  ISSUE819_TUI_V2_EXECUTABLE="$OPENCODE_REPORT_V2" \
  ISSUE819_TUI_CWD="$WORKDIR" \
  ISSUE819_TUI_PATH="$FAKE_BIN:$PATH" \
  ISSUE819_REPORT_URL="$ISSUE_URL" \
  ISSUE819_TUI_ARTIFACT_DIR="$TERMINAL_DIR" \
  FORMAL_AI_DIALOG_LOG_DIR="$DIALOG_DIR" \
  FORMAL_AI_MEMORY_PATH="$WORKDIR/memory.lino" \
  FORMAL_AI_DREAMING=0 \
  node "$ROOT/experiments/agent_cli_e2e/$capture" \
    > "$CLIENT_LOG" 2>&1 \
  || fail "OpenCode report capture failed ($capture)"

for action in \
  '--source harness' \
  '--source server' \
  '--source both' \
  'formal-ai context learn --session' \
  'gh gist create --filename formal-ai-harness-context-' \
  'gh gist create --filename formal-ai-server-context-' \
  'gh gist create --filename context.lino' \
  'gh issue create'; do
  grep -Fq -- "$action" "$ACTIONS_LOG" \
    || fail "selected report action did not execute: $action"
done
for provenance in '- **Session**:' '- **Context source**: both' '- **Surface**: agentic-cli'; do
  grep -Fq -- "$provenance" "$ISSUE_BODY" \
    || fail "the resulting issue body omitted report provenance: $provenance"
done
session="$(sed -n 's/^- \*\*Session\*\*: //p' "$ISSUE_BODY")"
if [ -z "$session" ] || ! grep -Fq "formal-ai context learn --session $session" "$ACTIONS_LOG"; then
  fail "the learning action did not use the report session"
fi
grep -Fq '## Reproduction of dialog' "$ISSUE_BODY" \
  || fail "the resulting issue body omitted the exported conversation"

shopt -s nullglob
harness_files=("$GIST_DIR"/formal-ai-harness-context-*.lino)
server_files=("$GIST_DIR"/formal-ai-server-context-*.lino)
[ "${#harness_files[@]}" -eq 1 ] \
  || fail "expected one captured harness context"
[ "${#server_files[@]}" -eq 1 ] \
  || fail "expected one captured server context"
[ -s "$GIST_DIR/context.lino" ] \
  || fail "expected one captured merged context"

grep -Fq 'conversation' "${harness_files[0]}" \
  || fail "the harness context did not contain the conversation"
grep -Eq 'harness_message_count: [1-9][0-9]*$' "$ISSUE_BODY" \
  || fail "the report contained no messages from the harness"
grep -Fq 'server_logs' "${server_files[0]}" \
  || fail "the server context did not contain the report conversation"
grep -Eq 'server_message_count: [1-9][0-9]*$' "$ISSUE_BODY" \
  || fail "the report contained no messages from the server"
grep -Fq 'conversation' "$GIST_DIR/context.lino" \
  || fail "the merged context did not contain the conversation"

for heading in '### Harness context' '### Server context' '### Merged context'; do
  grep -Fq "$heading" "$ISSUE_BODY" \
    || fail "the resulting issue body omitted $heading"
done
for context_file in "${harness_files[0]}" "${server_files[0]}" "$GIST_DIR/context.lino"; do
  grep -Fq "https://gist.github.com/formal-ai/${context_file##*/}" "$ISSUE_BODY" \
    || fail "the resulting issue body omitted the ${context_file##*/} link"
done
if grep -Fq '```lino' "$ISSUE_BODY"; then
  fail "the linked context was duplicated inline"
fi

echo "== issue #819 OpenCode report OK: selections, three links, and issue body ($capture) =="
cat "$ACTIONS_LOG"
