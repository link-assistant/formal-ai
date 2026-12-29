#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
BIN="$(realpath "${1:?Pass the selected release binary}")"
test -x "$BIN"
WORKDIR="$(mktemp -d)"
trap 'rm -rf -- "$WORKDIR"' EXIT
ARTIFACT_DIR="${ARTIFACT_DIR:-$WORKDIR/evidence}"
mkdir -p "$ARTIFACT_DIR"
ARTIFACT_DIR="$(realpath "$ARTIFACT_DIR")"

cd "$ROOT"
budget="$ROOT/scripts/run-with-budget-warning.sh"
failure=0
FORMAL_AI_TEST_NATIVE_CLI="$BIN" "$budget" 75 "Released native protocol" node --test --test-concurrency=1 \
  rust/tests/web/issue-1609-client-reports.test.mjs 2>&1 | tee "$ARTIFACT_DIR/protocol.log" || failure=1

# Use the published clients and the normal wrapper invocation. The machine has
# no provider credentials and each client gets its own writable configuration.
unset CODEX_HOME OPENAI_API_KEY ANTHROPIC_API_KEY ANTHROPIC_AUTH_TOKEN FORMAL_AI_API_KEY
unset FORMAL_AI_DIALOG_LOG_DIR FORMAL_AI_LOG_DIR FORMAL_AI_LOG_LEVEL FORMAL_AI_LOG_STDERR FORMAL_AI_SILENT
unset GH_TOKEN GITHUB_TOKEN GH_ENTERPRISE_TOKEN GITHUB_ENTERPRISE_TOKEN
export FORMAL_AI_DREAMING=0 FORMAL_AI_ALLOW_NETWORK=0 OPENCODE_DISABLE_AUTOUPDATE=true
export CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1 DISABLE_AUTOUPDATER=1 LINK_ASSISTANT_AGENT_DISABLE_AUTOUPDATE=1
for client in claude opencode codex agent gemini qwen aider grok; do
  extra_args=()
  greeting_budget=18
  case "$client" in
    aider) extra_args=(--no-git --no-analytics --no-check-update --no-show-release-notes --no-pretty --no-show-model-warnings) ;;
    grok) extra_args=(--no-memory --no-plan --no-subagents --disable-web-search) ;;
    qwen) greeting_budget=25 ;;
  esac
  for language in en ru; do
    home="$WORKDIR/$client-$language"
    mkdir -p "$home"/{data,config,cache,state}
    if [[ "$language" == en ]]; then prompt=Hello; expected='Hi[,!]'; else prompt=Привет; expected=Здравствуйте; fi
    log="$ARTIFACT_DIR/$client-$language.log"
    # The default port is set per client, and the wrapper starts and stops it.
    # Retain its normal background diagnostics under the isolated home.
    (
      set -e
      cd "$home"
      HOME="$home" XDG_DATA_HOME="$home/data" XDG_CONFIG_HOME="$home/config" \
        XDG_CACHE_HOME="$home/cache" XDG_STATE_HOME="$home/state" \
        FORMAL_AI_MEMORY_PATH="$home/memory.lino" \
        TERM=dumb RUST_LOG=warn "$budget" "$greeting_budget" "$client $language greeting" \
        "$BIN" with --port 19409 "$client" "$prompt" "${extra_args[@]}" </dev/null >"$log" 2>&1
      grep -Eq "$expected" "$log"
      if grep -Fq '(formal-ai-log-v1' "$log" || grep -Fq 'Cannot satisfy' "$log"; then
        exit 1
      fi
      grep -rq 'started%20a%20temporary%20server' "$home/.formal-ai/logs"
      find "$home/dialog-logs" -name '*.conversation.lino' -size +0c -print -quit | grep -q .
    ) &
    if ! wait "$!"; then
      printf '%s %s greeting failed\n' "$client" "$language" >&2
      tail -n 50 "$log" >&2
      failure=1
    fi
  done
done

release_ports() {
  local port
  local -a pids
  for port in "$@"; do
    if command -v fuser >/dev/null 2>&1; then
      fuser -k -TERM "$port/tcp" >/dev/null 2>&1 || true
    elif command -v lsof >/dev/null 2>&1; then
      mapfile -t pids < <(lsof -t -iTCP:"$port" -sTCP:LISTEN 2>/dev/null)
      ((${#pids[@]} == 0)) || kill "${pids[@]}" 2>/dev/null || true
    fi
  done
}

for client in claude agent codex gemini qwen aider grok; do
  home="$WORKDIR/$client-report"
  mkdir -p "$home"/{bin,data,config,cache,state}
  ln -s "$BIN" "$home/bin/formal-ai"
  install -m 755 "$ROOT/experiments/issue_1609_client_reports/fake-gh.sh" "$home/bin/gh"
  log="$ARTIFACT_DIR/$client-report.log"
  (
    set -e
    cd "$home"
    export HOME="$home" XDG_DATA_HOME="$home/data" XDG_CONFIG_HOME="$home/config"
    export XDG_CACHE_HOME="$home/cache" XDG_STATE_HOME="$home/state"
    export PATH="$home/bin:$PATH" FORMAL_AI_MEMORY_PATH="$home/memory.lino"
    export FORMAL_AI_TEST_ISSUE_BODY="$ARTIFACT_DIR/$client-issue-body.md"
    case "$client" in
      claude)
        "$budget" 55 "$client issue report" node "$ROOT/experiments/issue_1609_client_reports/stream-report.mjs" \
          claude "$BIN" with --port 19409 claude
        ;;
      agent)
        # Let the client consume the stream from stdin directly.
        "$budget" 55 "$client issue report" node "$ROOT/experiments/issue_1609_client_reports/stream-report.mjs" \
          agent "$BIN" with --interactive --port 19409 agent
        ;;
      codex)
        # The fixture approves one confirmed invocation through Codex's normal
        # app-server protocol. The only publication destination is recording gh.
        BIN="$BIN" CODEX_BIN="$(command -v codex)" CODEX_SANDBOX=read-only \
          CODEX_EXTRA_ARGS='--disable plugins' \
          SCENARIO=report-publication SERVER_PORT=19409 PROXY_PORT=19410 \
          ARTIFACT_DIR="$ARTIFACT_DIR/codex-report" RUST_LOG=warn \
          "$budget" 55 "$client issue report" bash "$ROOT/experiments/issue_859_codex_e2e/run.sh"
        ;;
      gemini)
        "$budget" 55 "$client issue report" bash "$ROOT/experiments/issue_1609_client_reports/gemini-report.sh" \
          "$BIN" "$ARTIFACT_DIR/gemini-report" 19409
        ;;
      qwen)
        # This client starts a separate process for each dialogue turn.
        bash "$ROOT/experiments/issue_1609_client_reports/qwen-report.sh" \
          "$ARTIFACT_DIR/qwen-report" 19409 "$BIN" serve
        ;;
      aider)
        "$budget" 55 "$client issue report" node "$ROOT/experiments/issue_1609_client_reports/aider-report.mjs" \
          "$BIN" with --interactive --port 19409 aider
        grep -Fq '#### Report issue' "$home/.aider.chat.history.md"
        ;;
      grok)
        RUST_LOG=warn "$budget" 55 "$client issue report" bash "$ROOT/experiments/issue_1609_client_reports/grok-report.sh" \
          "$BIN" "$ARTIFACT_DIR/grok-report" 19409
        ;;
    esac
    test -s "$FORMAL_AI_TEST_ISSUE_BODY"
  ) > "$log" 2>&1 &
  # Wait for each isolated check before reusing the port. Its own errexit
  # remains active while the outer runner collects failures from every client.
  if ! wait "$!"; then
    printf '%s issue report failed\n' "$client" >&2
    tail -n 70 "$log" >&2
    failure=1
  fi
  # A failed check kills its client with SIGTERM, which can leave the
  # `formal-ai with` server holding the shared ports; the next client would
  # then reuse a stale server or hit "address in use" (issue #1637).
  release_ports 19409 19410
done

# Existing PTY replay exercises report selection, every export, and the final
# URL with stock OpenCode. Only the GitHub publication boundary is replaced.
BIN="$BIN" PORT=19409 ARTIFACT_DIR="$ARTIFACT_DIR/opencode-report" ISSUE819_OPENCODE_STANDALONE=1 ISSUE819_TUI_TIMEOUT_MILLISECONDS=55000 \
  "$budget" 75 "opencode issue report" bash experiments/agent_cli_e2e/run_issue_819_report_tui.sh || failure=1
exit "$failure"
