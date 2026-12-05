#!/usr/bin/env python3
"""Inventory CI files in the exact template archives retained for issue #1689."""

import argparse
import csv
import hashlib
import json
from pathlib import Path, PurePosixPath
import re
import subprocess
import tarfile

ROOT = Path(__file__).resolve().parents[2]
LANGUAGES = ('cpp', 'csharp', 'go', 'java', 'js', 'kotlin', 'php', 'python', 'rust', 'swift')
SCRIPT = re.compile(r'\.(?:cjs|js|mjs|py|rb|rs|sh|bash|ps1|ts|mts|php|pl|go|swift|kts|groovy|ya?ml)$')
SCRIPT_PATH = re.compile(r'\b(?:[\w.-]+/)*scripts/[\w./-]+\.[a-zA-Z0-9]+\b')
CI_SCRIPT = re.compile(r'(?:^|[-_/])(?:audit|benchmark|build|bundle|cache|check|ci|format|lint|package|publish|release|security|test|verify)(?:[-_./]|$)')
CONFIG = re.compile(r'^(?:\.pre-commit-config\.yaml|\.bun-version|\.nvmrc|\.node-version|\.yamllint(?:\.ya?ml)?|\.changeset/config\.json|data/meta/ci-gates/[^/]+\.lino|(?:.*/)?(?:Dockerfile(?:\.[\w-]+)?|Makefile|compose\.ya?ml|package\.json|Cargo\.toml|pyproject\.toml|composer\.json|go\.mod|pom\.xml|build\.gradle(?:\.kts)?|Package\.swift))$')
DEPENDENCY_LOCKS = frozenset({
    'bun.lock', 'bun.lockb', 'Cargo.lock', 'composer.lock', 'Gemfile.lock',
    'go.sum', 'gradle.lockfile', 'npm-shrinkwrap.json', 'Package.resolved',
    'package-lock.json', 'packages.lock.json', 'Pipfile.lock', 'pnpm-lock.yaml',
    'poetry.lock', 'requirements.lock', 'requirements.txt', 'uv.lock', 'yarn.lock',
})
CONTROLS = {
    'admission': r'pull_request|ready_for_review|paths-ignore|changed.files',
    'artifacts': r'upload-artifact|download-artifact|artifact-transport',
    'budget': r'timeout-minutes|BUDGET_SECONDS|execution budget',
    'cache': r'actions/cache|cache-from|cache-to|sccache',
    'concurrency': r'cancel-in-progress|concurrency:',
    'container': r'buildx|docker (?:build|pull|push|run)|runs-on: .*arm',
    'dependency-audit': r'\bbun audit|\bnpm audit|cargo.audit|pip.audit|dependabot|vulnerabilit',
    'documentation': r'lychee|markdownlint|docs.validation|link.check',
    'format': r'rustfmt|ruff format|prettier|format.check|gofmt|swift-format|dotnet format',
    'permissions': r'permissions:|persist-credentials|secrets\.',
    'release': r'changeset|changelog|gh release|npm publish|cargo publish|publishToMaven|pypi',
    'runner-recovery': r'unacquired|runner.acquisition|rerun-failed-jobs',
    'secrets': r'gitleaks|secret.scan|detect-secrets',
    'static-analysis': r'(?:actionlint|zizmor|codeql|clippy|shellcheck|eslint|ruff check|phpstan|ktlint)',
    'test': r'cargo test|node --test|\bbun test|npm test|pytest|phpunit|ctest|gradlew test|go test|swift test|dotnet test',
}


def ci_files(files):
    automation = {name for name in files if name.startswith(('.github/workflows/', '.github/actions/', '.github/codeql/'))}
    candidates = {name for name in files if name in automation
                  or name in {'.github/dependabot.yml', '.github/zizmor.yml'}
                  or PurePosixPath(name).name in DEPENDENCY_LOCKS
                  or CONFIG.fullmatch(name) or (SCRIPT.search(name) and ('scripts' in PurePosixPath(name).parts or CI_SCRIPT.search(PurePosixPath(name).name))
                  and not name.startswith(('docs/', 'dev/log/', 'third_party/')))}
    pending = list(candidates)
    while pending:
        name = pending.pop()
        for match in SCRIPT_PATH.finditer(files[name].decode('utf-8', 'replace')):
            reference = match.group()
            if reference in files and reference not in candidates:
                candidates.add(reference)
                pending.append(reference)
    return sorted(candidates)


def read_template(directory):
    identity = (directory / 'commit.txt').read_text().strip()
    recorded = json.loads((directory / 'tree.json').read_text())
    if recorded['truncated']:
        raise ValueError(f'The recursive tree is truncated for {directory.name}')
    with tarfile.open(directory / 'source.tar.gz') as archive:
        files = {member.name.split('/', 1)[1]: archive.extractfile(member).read()
                 for member in archive if member.isfile()}
    missing = {item['path'] for item in recorded['tree'] if item['type'] == 'blob' and item['mode'] != '120000'} - files.keys()
    if missing:
        raise ValueError(f'{directory.name} archive omits {len(missing)} tracked files: {sorted(missing)[:8]}')
    return identity, files


def read_formal_ai(commit):
    args = ['git', 'ls-tree', '--full-tree', '-r', '-z', commit]
    entries = subprocess.check_output(args, cwd=ROOT, text=True).split('\0')
    blobs = dict(entry.split('\t', 1)[::-1] for entry in entries if entry and ' blob ' in entry)
    files = dict.fromkeys(blobs, b'')
    read = set()
    with subprocess.Popen(['git', 'cat-file', '--batch'], cwd=ROOT, stdin=subprocess.PIPE, stdout=subprocess.PIPE) as git:
        while pending := [name for name in ci_files(files) if name not in read]:
            for name in pending:
                git.stdin.write(f'{blobs[name].rsplit(" ", 1)[1]}\n'.encode())
                git.stdin.flush()
                _, kind, size = git.stdout.readline().split()
                if kind != b'blob':
                    raise ValueError(f'No blob for {name} at {commit}')
                files[name] = git.stdout.read(int(size))
                if git.stdout.readline() != b'\n':
                    raise ValueError(f'Incomplete blob for {name} at {commit}')
                read.add(name)
        git.stdin.close()
        if git.wait():
            raise ValueError(f'Failed to read the Formal AI inventory at {commit}')
    return files


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('evidence', type=Path, help='Directory containing the templates subdirectory')
    parser.add_argument('--formal-ai-ref', default='origin/main', help='Formal AI baseline ref or commit')
    args = parser.parse_args()
    evidence = args.evidence
    commit = subprocess.check_output(['git', 'rev-parse', args.formal_ai_ref], cwd=ROOT, text=True).strip()
    formal_ai = read_formal_ai(commit)
    local_paths = set(ci_files(formal_ai))
    local_names = {PurePosixPath(name).name for name in local_paths}
    with (evidence / 'ci-tree-comparison.tsv').open('w', newline='') as output:
        report = csv.writer(output, delimiter='\t', lineterminator='\n')
        report.writerow(['repository', 'commit', 'path', 'sha256', 'formal-ai correspondence', 'controls'])
        for language in (*LANGUAGES, 'formal-ai'):
            repo = language if language == 'formal-ai' else f'{language}-ai-driven-development-pipeline-template'
            if language == 'formal-ai':
                identity = commit
                files = formal_ai
            else:
                identity, files = read_template(evidence / 'templates' / repo)
            paths = ci_files(files)
            print(f'{repo}\t{identity}\t{len(files)} tracked files\t{len(paths)} CI candidates')
            for name in paths:
                content = files[name]
                code = content.decode('utf-8', 'replace')
                controls = [rule for rule, pattern in CONTROLS.items() if re.search(pattern, code, re.IGNORECASE)]
                if name in local_paths and formal_ai[name] == content:
                    correspondence = 'same content'
                elif name in formal_ai:
                    correspondence = 'same path, different content'
                elif PurePosixPath(name).name in local_names:
                    correspondence = 'same basename'
                else:
                    correspondence = 'unique path'
                report.writerow([repo, identity, name, hashlib.sha256(content).hexdigest(), correspondence, ','.join(controls) or '-'])


if __name__ == '__main__':
    main()
