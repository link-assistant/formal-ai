"""Move KeySpec descriptions from keys.rs into seed records (issue #1677, R379).

Usage: python3 -I experiments/issue1677_extract_key_descriptions.py <keys.rs> <records-out>
Rewrites keys.rs in place (drops the `description:` lines) and writes the
`response` records to <records-out>.
"""
import re, sys
path, out = sys.argv[1], sys.argv[2]
src = open(path).read()
records = []
def repl(m):
    return ""
pattern = re.compile(r'(        key: "([^"]+)",\n(?:        [^\n]*\n)*?)        description: ((?:"(?:[^"\\]|\\.)*")|\n\s*"(?:[^"\\]|\\.)*"),\n')
def sub(m):
    key = m.group(2)
    lit = m.group(3).strip()
    intent = "telegram_setting_" + key.replace(".", "_")
    records.append(f"  response response_{intent}_en\n    intent {intent}\n    language en\n    text {lit}\n")
    return m.group(1)
new = pattern.sub(sub, src)
open(path, "w").write(new)
open(out, "w").write("".join(records))
print(len(records), "records")
