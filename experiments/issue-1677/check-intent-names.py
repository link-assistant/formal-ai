"""Check that every Telegram bot `say("name")` call and every documented
settings key resolves to an intent of the response shards (issue #1677).

Usage: python3 -I experiments/issue-1677/check-intent-names.py [repo_root]
"""
import re
import sys
from pathlib import Path

root = Path(sys.argv[1] if len(sys.argv) > 1 else ".")
intents = set()
for shard in sorted((root / "data/seed").glob("multilingual-responses-telegram-bot*.lino")):
    intents |= set(re.findall(r"(?m)^    intent (\S+)$", shard.read_text(encoding="utf-8")))
full = {"id": "identifier", "ids": "identifiers", "dir": "directory", "max": "maximum"}
missing = []
for path in sorted((root / "rust/src/telegram_bot").glob("*.rs")):
    text = path.read_text(encoding="utf-8")
    for name in re.findall(r'\bsay\(\s*"([a-z0-9_]+)"', text):
        if "telegram-bot-" + name.replace("_", "-") not in intents:
            missing.append(f"{path.name}: say({name})")
keys = re.findall(r'key:\s*"([a-z0-9_.]+)"', (root / "rust/src/telegram_bot/keys.rs").read_text(encoding="utf-8"))
for key in keys:
    words = [full.get(word, word) for word in re.split(r"[._]", key)]
    if "telegram-setting-" + "-".join(words) not in intents:
        missing.append(f"key {key}")
print(f"{len(intents)} intents, {len(keys)} keys checked")
if missing:
    sys.exit("missing intents:\n" + "\n".join(missing))
print("every say() name and settings key resolves")
