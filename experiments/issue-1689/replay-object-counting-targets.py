#!/usr/bin/env python3
"""Replay the archived first-20 BIG-bench answers against the pinned targets."""

import argparse
import json
from pathlib import Path
import re


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("task", type=Path, help="pinned BIG-bench object_counting task.json")
    parser.add_argument("report", type=Path, help="object_counting.lino from the failed run")
    arguments = parser.parse_args()
    task = json.loads(arguments.task.read_text(encoding="utf-8"))
    if task["name"] != "object_counting" or task["metrics"] != ["exact_str_match"]:
        raise ValueError("expected the official object-counting exact-match task")

    report = arguments.report.read_text(encoding="utf-8")
    detail = re.compile(
        r"^suite=object_counting case=object_counting/(\d+) "
        r"evaluator_detail=expected `([^`]+)`, answer `([^\n]*)$",
        re.MULTILINE,
    )
    results = {}
    for case, legacy_gold, response in detail.findall(report):
        case = int(case)
        targets = task["examples"][case]["target"]
        if case in results or targets[0] != legacy_gold or not legacy_gold.isascii() or not legacy_gold.isalpha():
            raise ValueError(f"case {case}: could not establish the legacy grader failure")
        if response.endswith('`"'):
            matched = response[:-2] in targets
        elif len(response) > max(map(len, targets)):
            # A truncated prefix longer than every target cannot match exactly.
            matched = False
        else:
            raise ValueError(f"case {case}: reply is missing or incomplete")
        results[case] = matched

    if set(results) != set(range(20)) or '  expression_count "20"\n' not in report:
        raise ValueError("expected exactly 20 distinct failures from the hosted first-20 slice")
    print("case\tlegacy_numeric\tupstream_exact_str_match")
    for case, matched in sorted(results.items()):
        print(case, "fail", "pass" if matched else "fail", sep="\t")
    print("total", "0/20", f"{sum(results.values())}/20", sep="\t")


if __name__ == "__main__":
    main()
