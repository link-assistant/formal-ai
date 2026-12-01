"""Render the Telegram bot settings table.

Keys, scopes and defaults come from rust/src/telegram_bot/keys.rs; the meaning
of each key comes from data/seed/telegram-bot-messages.lino (R379).
"""
import re

source = open("rust/src/telegram_bot/keys.rs").read()
seed = open("data/seed/telegram-bot-messages.lino").read()
descriptions = {
    key: text.replace('\\"', '"').replace("\\n", "\n")
    for key, text in re.findall(
        r'record_type "telegram_bot_setting_description"\n  id "([^"]+)"\n  en "((?:[^"\\]|\\.)*)"',
        seed,
    )
}
constants = dict(re.findall(r'pub const (\w+): &str = "([^"]*)";', source))
pattern = re.compile(
    r'KeySpec \{\s*key: "([^"]+)",\s*scope: KeyScope::(\w+),\s*'
    r'default: (?:"((?:[^"\\]|\\.)*)"|(\w+)),?\s*\}',
    re.S,
)
print("| Key | Environment variable | Scope | Default | Meaning |")
print("| --- | --- | --- | --- | --- |")
for key, scope, literal, constant in pattern.findall(source):
    default = literal.replace('\\"', '"') if not constant else constants[constant]
    env = "FORMAL_AI_TELEGRAM_" + key.replace(".", "_").upper()
    description = descriptions[key].replace("|", "\\|")
    shown = f"`{default}`" if default else "(empty)"
    print(f"| `{key}` | `{env}` | {scope} | {shown} | {description} |")
