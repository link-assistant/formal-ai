# Session failures — 2026-12-13 urgent disk-cleaning session

Captured from the natural-language run
`urgent-emergency-disk-cleaning-disk-has-only-about-2-6-gb-free-...`
(timestamp `2026-12-13T21-21-37-850Z`, both targets logged under
`urgent-emergency-disk-cleaning-*/formal-ai/` and `.../qwen/`).
These are the three failures this session revealed, kept here so they can be
referenced when improving Formal AI's meta algorithm.

## (a) formal-ai fabricated commands and returned a false positive

During the disk-cleaning session the formal-ai agent did not ground its tool
calls in the task. In round 1 it said "Let me look in your home folder for
2.6." and dispatched
`find "${FORMAL_AI_HOME_DIR:-$HOME}" -type f -iname '2.6' -print` — searching
for a *file named "2.6"*, a misreading of "about 2.6 GB free". In round 2 it
dispatched a bare `git log` from a directory that is not a git repository,
which failed with `fatal: not a git repository (or any of the parent
directories)` (exit 128). Neither command addressed any step of the task (no
`df -h`, no dss repository lookup, no safe cleaning), and the session still
reported a **succeeded** verdict — a false positive. The task's steps were
never attempted; the verdict must be treated as unearned until the agent
grounds commands in the requested steps.

## (b) qwen corrector violated the foreground-only rule

The qwen corrector ran the dss clean in the foreground and the tool returned
`{"timed_out":true,"error":"command timed out after 60000ms"}`. Instead of
stopping or narrowing the run, it violated the foreground-only rule and
dispatched backgrounded work with output redirection and sleep polling:
`nohup dss clean --tier safe --yes > /tmp/dss-clean.log 2>&1 & echo "started
pid $!"` followed by repeated `sleep 55; ps -p <pid>` polls (and two retries
with `--ignore-unreadable` and the repo checkout binary). Backgrounding
escapes the tool's timeout accounting and hides the run from the harness; the
correct answer to a tool timeout is a bounded retry, not a daemonized job.

## (c) global dss 0.26.0 vs. repo 0.37.0

The globally installed `dss` (npm) is version **0.26.0**, while the dss
repository checkout (`~/Archive/tmp/opencode/dss-repo`, `package.json` and
`bin/dss.js --version`) is **0.37.0**. Safe cleaning therefore had to be run
from the repo checkout (`cd /home/konard/Archive/tmp/opencode/dss-repo &&
node bin/dss.js clean --tier safe --yes --ignore-unreadable`) to get the
current rules and safety checks; the stale global binary would clean with an
old rule set. Environment drift of this kind is a first-class failure input:
the agent must verify which binary it is invoking.