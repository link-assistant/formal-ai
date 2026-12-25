"""Summarize every compared CI file and the example app dependency contracts.

Run after experiments/issue-1656/compare_ci.py with the same evidence directory.
The per-path table includes historical snapshots. Counts are text observations,
not a claim that a given workflow runs or enforces the named policy.
"""
import csv
import json
from pathlib import Path
import re
import sys

ROOT = Path(sys.argv[1]) / "templates"
PATTERNS = {
    "workflow lint": r"actionlint|zizmor",
    "dependency check": r"npm audit|bun audit|cargo audit|dependency-audit|pip-audit|govulncheck|osv-scanner",
    "deadlines": r"timeout-minutes:|run-with-(budget|deadline)",
    "retry": r"retr(y|ies)|rerun-unacquired",
    "concurrency": r"concurrency:|cancel-in-progress:",
    "yanked pin": r'=1\.0\.229\b',
    "old Hive import": r"scripts/(?:formal-ai-draft(?:-image)?|e2e-hello-world)\.lib\.mjs",
    "console upload": r"packaging-console-",
    "dispatch": r"dispatch-published-source-checks:",
}


def inventory(table, field):
    with table.open() as handle:
        return [r["path"] for r in csv.DictReader(handle, delimiter="\t") if r[field]]


def survey(label, tree, paths):
    counts = dict.fromkeys(PATTERNS, 0)
    with (ROOT / label / "observations.tsv").open("w") as handle:
        for name in paths:
            source = (tree / name).read_bytes().decode("utf8", errors="replace")
            found = [key for key, pattern in PATTERNS.items() if re.search(pattern, source, re.I)]
            print(name, *found, sep="\t", file=handle)
            for key in found:
                counts[key] += 1
    pairs = []
    for lock in tree.rglob("package-lock.json") if label != "formal-ai" else []:
        if set(lock.parts) & {"dev", "docs", "fixtures", "node_modules"}:
            continue
        packages = json.loads(lock.read_bytes()).get("packages", {})
        installer = packages.get("node_modules/node-gyp", {})
        archive = packages.get("node_modules/node-gyp/node_modules/tar", packages.get("node_modules/tar", {}))
        if installer and archive:
            pairs.append([str(lock.relative_to(tree)), installer["version"], archive["version"]])
    return {"paths": len(paths), "matches": counts, "installer_and_tar": pairs}


def main():
    csv.field_size_limit(16 * 1024 * 1024)
    (ROOT / "formal-ai").mkdir(exist_ok=True)
    results = {"formal-ai": survey("formal-ai", Path("."), inventory(ROOT / "js/comparison.tsv", "formal-ai blob"))}
    for template in json.loads((ROOT / "comparison-summary.json").read_text())["templates"]:
        name = template["repository"].split("/")[1].split("-")[0]
        directory = ROOT / name
        results[name] = survey(name, (directory / "source").resolve(), inventory(directory / "comparison.tsv", "template blob"))
        assert results[name]["paths"] == template["ci_tree"]
    print(json.dumps(results, indent=2))


if __name__ == "__main__":
    main()
