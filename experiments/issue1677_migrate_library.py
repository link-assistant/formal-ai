"""Helpers for the issue #1677 R379 migration: apply exact replacements to a
Rust file and append English `response` records to a records file."""
import sys

def lino_quote(text):
    return '"' + text.replace('\\', '\\\\').replace('"', '\\"').replace('\n', '\\n') + '"'

def record(intent, text):
    full = "telegram_bot_" + intent
    return f"  response response_{full}_en\n    intent {full}\n    language en\n    text {lino_quote(text)}\n"

def apply(path, pairs, records, out):
    src = open(path).read()
    for old, new in pairs:
        count = src.count(old)
        if count != 1:
            sys.exit(f"{path}: expected one match, found {count}: {old[:80]!r}")
        src = src.replace(old, new)
    open(path, 'w').write(src)
    with open(out, 'a') as handle:
        for intent, text in records:
            handle.write(record(intent, text))
    print(path, len(pairs), "replacements", len(records), "records")
