#!/usr/bin/env bash
# Report the share of sccache cache writes that recorded an error.
#
# Issue #1081 (D9). `sccache --show-stats` prints `Cache write errors` as one
# row among twenty, nothing reads it, and no threshold exists -- so a run in
# which the compiler cache accepted half of what it was offered looks exactly
# like a healthy one. Measured on run 34095902681 (main, 6039c4d9), across the
# eight jobs that compiled anything:
#
#   Summarization quality ratchet      13 writes / 137 errors   91.3%
#   Task Ladder (issue #840 dataset)    3 writes / 126 errors   97.7%
#   Write-Effect Ladder                44 writes / 111 errors   71.6%
#   Question necessity ratchet        176 writes /  89 errors   33.6%
#   Build binaries and tests           62 writes /  30 errors   32.6%
#   Lint and Format Check             377 writes / 374 errors   49.8%
#   macOS Core Tests / test archive    36 writes /   1 error     2.7%
#   Test (macos-15-intel / spec)       66 writes /   0 errors    0.0%
#                                     ---------------------------------
#                                     843 writes / 868 errors   50.7%
#
# A write error may leave an artifact unavailable, but it can also mean another
# writer already stored the same key. These counters alone establish neither
# future cache misses nor how much compilation time was lost.
#
# Two hypotheses fit the shape of that table, and this script does not claim to
# choose between them:
#
#   1. Rate limiting by the GitHub Actions Cache service. Documented upstream in
#      Mozilla-Actions/sccache-action#50, where the backend answers "Request was
#      blocked due to exceeding usage of resource 'Count' in namespace ''" and
#      sccache counts it under exactly this counter.
#   2. Concurrent writers of identical keys. The five ubuntu jobs above overlap
#      between 07:35 and 07:42 and compile the same x86_64-unknown-linux-gnu
#      crates; the two macOS jobs run alone at 07:52 and 08:06, in a key space
#      nobody else is writing, and report ~0%.
#
# Neither the counts nor job finishing order distinguish these hypotheses.
# The backend response and startup cache mode can distinguish these causes.
# The shared setup selects those server messages so large compiler arguments
# cannot displace the backend response. That is wired to `FORMAL_AI_CI_VERBOSE`
# repository variable in `.github/actions/setup-sccache/action.yml` and is off by
# default; set it to `true` and rerun. The EXIT diagnostic below retains a
# bounded, URL-redacted startup and tail messages, including when stats fail.
#
# Until then this script does the one thing that was missing: it makes the
# counter visible, with a threshold, in the run that produced it.
#
# Usage: check-sccache-write-health.sh [<stats-json-file>|-]
#        With no argument it asks the running sccache server itself.
#        --snapshot and --show-stats return the raw JSON and text observations.
#
# Environment:
#   SCCACHE_WRITE_ERROR_WARN_PERCENT  warn at or above this share (25)
#   SCCACHE_WRITE_MIN_ATTEMPTS        stay quiet below this many attempts (20)
#   SCCACHE_HEALTH_LABEL              prefix for the annotation title ("")
#   SCCACHE_HEALTH_BASELINE           optional JSON counters before the step
#   SCCACHE_PATH                      sccache binary to ask (found on PATH)
#   FORMAL_AI_CI_VERBOSE               true retains opt-in backend diagnostics
#   SCCACHE_ERROR_LOG                  server log configured before startup
#
# The audit exits 0: this is a visibility check, and a diagnostic that
# fails a step replaces the finding with a worse one.
set -uo pipefail

warn_percent="${SCCACHE_WRITE_ERROR_WARN_PERCENT:-25}"
min_attempts="${SCCACHE_WRITE_MIN_ATTEMPTS:-20}"
label="${SCCACHE_HEALTH_LABEL:-}"
source="${1:-}"

query_stats() {
  local sccache="${SCCACHE_PATH:-}" stats_timeout
  [ -n "$sccache" ] || sccache="$(command -v sccache 2> /dev/null || true)"
  [ -n "$sccache" ] || return 0
  stats_timeout="$(command -v timeout || command -v gtimeout || true)"
  if [ -n "$stats_timeout" ]; then
    "$stats_timeout" --kill-after=1 5 "$sccache" --show-stats "$@"
  elif command -v perl > /dev/null; then
    # macOS stock runners have Perl even when GNU coreutils is absent.
    perl -e '
      my $child = fork();
      exit 127 unless defined $child;
      if ($child == 0) {
        setpgrp(0, 0);
        exec @ARGV or exit 127;
      }
      $SIG{ALRM} = sub {
        kill "KILL", -$child, $child;
        exit 124;
      };
      alarm 5;
      waitpid($child, 0);
      my $status = $?;
      alarm 0;
      my $signal = $status & 127;
      exit ($signal ? 128 + $signal : $status >> 8);
    ' "$sccache" --show-stats "$@"
  fi
}

case "$source" in
  --snapshot) query_stats --stats-format=json 2> /dev/null; exit $? ;;
  --show-stats) query_stats; exit $? ;;
esac

# The daemon writes this file instead of the job's output. Without retaining it,
# an opt-in rerun loses the response needed to diagnose cache write failures.
# Read at most 64 KiB and print at most 80 lines; URL values can be signed.
# Suspend workflow commands with a fresh 128-bit token while printing backend
# text. A display prefix alone is not an execution boundary.
# shellcheck disable=SC2329  # invoked by the EXIT trap, including early exits
emit_backend_diagnostics() {
  [ "${FORMAL_AI_CI_VERBOSE:-false}" = true ] || return 0
  local backend_log="${SCCACHE_ERROR_LOG:-}" token bytes
  [ -n "$backend_log" ] && [ -f "$backend_log" ] && [ -r "$backend_log" ] || return 0
  bytes="$(wc -c < "$backend_log")" || return 0
  token="$(od -An -N16 -tx1 /dev/urandom 2> /dev/null | tr -d '[:space:]')" || return 0
  [[ "$token" =~ ^[0-9a-f]{32}$ ]] || return 0
  printf '::stop-commands::%s\n' "$token" >&2
  echo '[sccache] opt-in backend startup and recent messages (at most 64 KiB / 80 lines; URLs redacted):' >&2
  {
    head -c 16384 -- "$backend_log" 2> /dev/null |
      sed -nE '/cache storage read check:|storage (init failed for:|write check failed:|check (result:|failed for:))|server has setup with/p' |
      tail -n 16
    if ((bytes > 49152)); then
      # The byte limit can cut through a signed URL. Drop the first record so
      # redaction never sees just the secret part without the URL prefix.
      tail -c 49152 -- "$backend_log" 2> /dev/null | sed '1d'
    else
      head -c 49152 -- "$backend_log" 2> /dev/null
    fi | tail -n 64
  } |
    sed -E 's#https?://[^[:space:]]+#<cache-url-redacted>#g; s/^/[sccache] /' >&2 || true
  printf '::%s::\n' "$token" >&2
  return 0
}
trap emit_backend_diagnostics EXIT

read_stats() {
  if [ -n "$source" ] && [ "$source" != "-" ]; then
    cat -- "$source" 2> /dev/null
    return 0
  fi
  if [ "$source" = "-" ]; then
    cat
    return 0
  fi
  # No `| head` anywhere near sccache: an early-closing reader makes it exit on
  # `Broken pipe (os error 32)`. The same trap is documented in
  # .github/actions/setup-sccache/action.yml.
  query_stats --stats-format=json 2> /dev/null
}

# The counters are integers, so a targeted
# match is enough and does not add a python/jq dependency to every runner that
# compiles Rust. `"cache_writes":` and `"cache_write_errors":` are distinct keys
# and the trailing colon keeps the shorter one from matching the longer.
field() {
  local name="$1" body="$2" value
  value="$(printf '%s' "$body" | grep -o "\"${name}\"[[:space:]]*:[[:space:]]*[0-9]\+" | head -n 1 | cut -d: -f2 | tr -d '[:space:]')"
  printf '%s' "${value:-}"
}

stats="$(read_stats)"
[ -n "$stats" ] || exit 0

writes="$(field cache_writes "$stats")"
errors="$(field cache_write_errors "$stats")"
if [ -z "$writes" ] || [ -z "$errors" ]; then
  exit 0
fi

if [ -n "${SCCACHE_HEALTH_BASELINE:-}" ]; then
  previous_writes="$(field cache_writes "$SCCACHE_HEALTH_BASELINE")"
  previous_errors="$(field cache_write_errors "$SCCACHE_HEALTH_BASELINE")"
  if [ -n "$previous_writes" ] && [ -n "$previous_errors" ] \
    && [ "$writes" -ge "$previous_writes" ] && [ "$errors" -ge "$previous_errors" ]; then
    writes=$((writes - previous_writes))
    errors=$((errors - previous_errors))
  fi
fi

attempts=$((writes + errors))
if [ "$attempts" -lt "$min_attempts" ]; then
  # Below the floor the ratio is noise, not a measurement. Issue #1081 spent a
  # day on a headroom audit that reported percentages computed from two
  # samples; the fix there and here is to say "too few" rather than a number.
  exit 0
fi

share=$((errors * 100 / attempts))
[ "$share" -ge "$warn_percent" ] || exit 0

title="Compiler cache reported errors for ${share}% of its writes"
[ -z "$label" ] || title="${label}: ${title}"
echo "::warning title=${title}::sccache attempted ${attempts} cache writes: ${errors} recorded errors and ${writes} were stored. These counters do not establish future cache misses; another writer may already have stored the same key. Set the FORMAL_AI_CI_VERBOSE repository variable to true and rerun to capture the backend's own response (SCCACHE_LOG=debug), which is what separates rate limiting from concurrent writers of the same key -- see scripts/check-sccache-write-health.sh." >&2

if [ -n "${GITHUB_STEP_SUMMARY:-}" ]; then
  {
    # `printf -- ` because the format string starts with a Markdown bullet, and
    # a bare leading `-` is argument-parsed away before it reaches the output.
    printf -- '- Compiler cache writes'
    [ -z "$label" ] || printf ' (%s)' "$label"
    printf ': %s stored, %s write errors, %s%% errors.\n' "$writes" "$errors" "$share"
  } >> "$GITHUB_STEP_SUMMARY"
fi

exit 0
