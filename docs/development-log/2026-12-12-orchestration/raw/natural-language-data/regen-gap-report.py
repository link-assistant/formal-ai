#!/usr/bin/env python3
"""Consistency check for gap-report.jsonl against the capture directories.

gap-report.jsonl holds one row per task capture directory. Verdicts recorded
when a capture was synced are the source of truth and are never reclassified
from raw logs here; this script instead verifies the report stays consistent:

- every capture directory has exactly one row;
- no row is left with a pending verdict;
- the failure classes recorded in session-failures-2026-12-13.md are reflected
  in the verdicts of the sessions that exhibited them:

  fabricated-verdict       formal-ai returned a success over fabricated
                           commands (searching for a file named "2.6", running
                           `git log` outside any git repository);
  unparseable-verdict      formal-ai could not parse the task text, answered
                           "I could not evaluate `...`: unparseable." with zero
                           tool calls, and the session still recorded a
                           succeeded verdict (see
                           session-failures-2026-12-13-unparseable-task.md);
  background-violation     the corrector backgrounded work with nohup, output
                           redirection to a file and `sleep` polling after a
                           tool timeout, violating the foreground-only rule
                           (`nohup dss clean ... &` and pid polling).

Exit status is non-zero with a message when any check fails.
"""
import json
import os
import re
import sys

BASE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(BASE, 'gap-report.jsonl')

# The 2026-12-13 urgent disk-cleaning session (see session-failures-2026-12-13.md).
FABRICATED_VERDICT_DIRS = {
    'urgent-emergency-disk-cleaning-disk-has-only-about-2-6-gb-free-and-the-'
    'machine-is-at-risk-step-1-find-the-disk-space-_-df-h-again-and-report-'
    'exactly-how-much-space-was-reclaimed-and-what-was-cleaned-do-not-push-'
    'anything-do-not-restart-any-server',
}

UNPARSEABLE_RE = re.compile(r'I could not evaluate `.+?`: unparseable', re.S)

BACKGROUND_CALL_RE = re.compile(r'nohup .*> */\S+ 2>&1 &')
SLEEP_POLL_RE = re.compile(r'sleep \d+; ps -p ')


def has_unparseable_answer(task_dir):
    fdir = os.path.join(BASE, task_dir, 'formal-ai')
    if not os.path.isdir(fdir):
        return False
    logs = sorted(f for f in os.listdir(fdir) if f.endswith('.log'))
    if not logs:
        return False
    raw = open(os.path.join(fdir, logs[-1]), encoding='utf-8').read()
    return bool(UNPARSEABLE_RE.search(raw))


def has_background_violation(task_dir):
    qdir = os.path.join(BASE, task_dir, 'qwen')
    if not os.path.isdir(qdir):
        return False
    logs = sorted(f for f in os.listdir(qdir) if f.endswith('.log'))
    if not logs:
        return False
    raw = open(os.path.join(qdir, logs[-1]), encoding='utf-8').read()
    return bool(BACKGROUND_CALL_RE.search(raw) and SLEEP_POLL_RE.search(raw))


def main():
    rows = [json.loads(l) for l in open(OUT, encoding='utf-8') if l.strip()]
    dirs = {r['dir'] for r in rows}
    for task_dir in sorted(d for d in os.listdir(BASE)
                           if os.path.isdir(os.path.join(BASE, d))):
        if task_dir not in dirs:
            sys.exit(f'capture directory missing from gap report: {task_dir}')
    for row in rows:
        if row['verdict'] in ('pending', None):
            sys.exit(f'row has no verdict: {row["dir"]}')
    for d in FABRICATED_VERDICT_DIRS:
        row = next((r for r in rows if r['dir'] == d), None)
        if row is None or row['verdict'] != 'fabricated-verdict':
            sys.exit(f'expected fabricated-verdict for {d[:60]}')
        if not has_background_violation(d):
            sys.exit(f'expected a background violation in {d[:60]}/qwen')
    for row in rows:
        if row['verdict'] != 'unparseable-verdict':
            continue
        if not has_unparseable_answer(row['dir']):
            sys.exit(f'expected an unparseable answer in {row["dir"][:60]}/formal-ai')
    unparseable = [r for r in rows if r['verdict'] == 'unparseable-verdict']
    if len(unparseable) != 2:
        sys.exit(f'expected exactly 2 unparseable-verdict rows, found {len(unparseable)}')
    tally = {}
    for row in rows:
        tally[row['verdict']] = tally.get(row['verdict'], 0) + 1
    sys.stdout.write(f'{len(rows)} rows consistent\n')
    for k, n in sorted(tally.items()):
        sys.stdout.write(f'  {k}: {n}\n')


if __name__ == '__main__':
    main()