#!/usr/bin/env python3
"""Inventory full CI/CD paths and compare matching Git blobs in template trees."""

import csv
import json
from pathlib import Path, PurePosixPath
import re
import subprocess
import sys


def ci_path(name):
    path = PurePosixPath(name)
    if any(part in {".github", ".changeset", "changelog.d", "scripts", "ci"} for part in path.parts[:-1]):
        return True
    return path.name in {
        ".pre-commit-config.yaml", ".gitlab-ci.yml", ".travis.yml", ".lycheeignore",
        "Makefile", "Taskfile.yml", "Justfile", "compose.yaml", "compose.yml",
    } or path.name.startswith(("Dockerfile", "docker-compose.", "Jenkinsfile"))


def checkout_tree():
    result = subprocess.check_output(["git", "ls-tree", "-rz", "HEAD"]).decode()
    return {
        name: sha
        for item in result.split("\0") if item
        for entry, name in [item.split("\t", 1)]
        for mode, kind, sha in [entry.split()]
        if kind == "blob"
    }


def inventory(root, files):
    return {
        name: sha for name, sha in files.items()
        if ci_path(name)
    } | workflow_dependencies(root, files)


def workflow_dependencies(root, files):
    # Also retain checked-in experiment helpers called from workflow or action YAML.
    referenced = set()
    for name in files:
        if ".github/" not in name or not name.endswith((".yml", ".yaml")):
            continue
        path = root / name
        if path.is_symlink() or not path.is_file():
            continue
        for match in re.findall(r"(?<![\w./])(?:[\w.-]+/)+[\w.-]+", path.read_text()):
            if match in files:
                referenced.add(match)
    return {name: files[name] for name in referenced}


def category(name):
    if "/.github/workflows/" in "/" + name:
        return "workflow"
    if "/.github/actions/" in "/" + name:
        return "action"
    return "script or configuration"


def main(destination):
    evidence = Path(destination)
    templates = evidence / "templates"
    all_local = checkout_tree()
    local = inventory(Path("."), all_local)
    results = []
    if not (templates / "current-refs.tsv").is_file():
        raise ValueError("the pinned template tree inventory is required")
    for repository, branch, commit in csv.reader((templates / "current-refs.tsv").open(), delimiter="\t"):
        language = repository.split("/")[-1].split("-")[0]
        template = templates / language
        data = json.loads((template / "tree.json").read_text())
        if data.get("truncated"):
            raise ValueError(f"{repository} tree is incomplete")
        all_other = {entry["path"]: entry["sha"] for entry in data["tree"] if entry["type"] == "blob"}
        source = template / "source"
        if not source.is_dir():
            raise ValueError(f"{repository} source archive is missing")
        other = inventory(source, all_other)
        duplicate_names = {}
        for name in local:
            duplicate_names.setdefault(PurePosixPath(name).name, []).append(name)
        counts = {"identical": 0, "different": 0, "template-only": 0, "formal-ai-only": 0}
        with (template / "comparison.tsv").open("w") as output:
            rows = csv.writer(output, delimiter="\t", lineterminator="\n")
            rows.writerow(["kind", "path", "classification", "formal-ai blob", "template blob", "same-name formal-ai files"])
            for name in sorted(local.keys() | other.keys()):
                previous, candidate = local.get(name), other.get(name)
                if previous is None:
                    verdict = "template-only"
                elif candidate is None:
                    verdict = "formal-ai-only"
                elif previous == candidate:
                    verdict = "identical"
                else:
                    verdict = "different"
                counts[verdict] += 1
                matches = duplicate_names.get(PurePosixPath(name).name, []) if previous is None else []
                rows.writerow([category(name), name, verdict, previous, candidate, "; ".join(sorted(matches))])
        results.append({
            "repository": repository, "branch": branch, "commit": commit,
            "whole_tree": len(all_other), "ci_tree": len(other), "comparison": counts,
        })
    output = {"formal_ai": {"whole_tree": len(all_local), "ci_tree": len(local)}, "templates": results}
    (templates / "comparison-summary.json").write_text(json.dumps(output, indent=2) + "\n")


if __name__ == "__main__":
    main(sys.argv[1])
