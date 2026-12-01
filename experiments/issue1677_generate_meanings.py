"""Generate data/seed/meanings-telegram-bot-intents.lino from the Telegram bot
response shard (issue #1677), so every new intent token is a defined meaning
and the closure audit does not grow.

Usage: python3 -I experiments/issue1677_generate_meanings.py [repo_root]
"""

import re
import sys
from pathlib import Path

ROOT = Path(sys.argv[1] if len(sys.argv) > 1 else ".")
SHARD = "data/seed/multilingual-responses-telegram-bot.lino"
OUT = ROOT / "data/seed/meanings-telegram-bot-intents.lino"

text = (ROOT / SHARD).read_text(encoding="utf-8")
records = re.findall(r'^    intent (\S+)\n    language en\n    text "((?:[^"\\]|\\.)*)"', text, re.M)
if not records:
    sys.exit("no records found")


def example(raw: str) -> str:
    # Keep the first line of the template as the worked example.
    first = raw.split("\\n")[0].strip() or raw
    return first[:160]


lines = [
    "# Meanings of the Telegram bot reply templates added for issue 1677.",
    "# Each intent below names one localized reply of the Docker-first Telegram",
    "# coding assistant, rendered from multilingual-responses-telegram-bot.",
    "meanings",
]
for intent, raw in records:
    if intent.startswith("telegram-setting-"):
        key = intent[len("telegram-setting-"):]
        pre = f"the Telegram bot documents or lists its setting {key}"
        eff = "the setting description is shown in the reply or the settings table"
    else:
        name = intent[len("telegram-bot-"):].replace("-", " ")
        pre = f"the Telegram bot reaches the {name} reply of a command, refusal or attachment event"
        eff = "the reply states the outcome in the template wording with its slots filled"
    lines += [
        f"  {intent}",
        "    defined-by answer",
        "    role localized_response_template",
        f'    precondition "{pre}"',
        f'    effect "{eff}"',
        '    unit "not applicable"',
        f'    example "{example(raw)}"',
        f'    grounding "{SHARD}"',
    ]
OUT.write_text("\n".join(lines) + "\n", encoding="utf-8")
print(f"wrote {len(records)} meanings to {OUT}")
