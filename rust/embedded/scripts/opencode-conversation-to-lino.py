#!/usr/bin/env python3
"""Extract one complete OpenCode SQLite session as structured JSON.

The database is opened read-only and uses only Python's standard library.
OpenCode 1 orders rows by time and ID. OpenCode 2 stores message sequence and
part ordinal explicitly. Formal AI owns the JSON-to-Links-Notation conversion.
"""

from __future__ import annotations

import argparse
import json
import os
import sqlite3
import sys
from typing import Any

def default_db_path() -> str:
    data_home = os.environ.get("XDG_DATA_HOME")
    base = data_home if data_home else os.path.expanduser("~/.local/share")
    return os.path.join(base, "opencode", "opencode.db")


def open_ro(db_path: str) -> sqlite3.Connection:
    if not os.path.exists(db_path):
        raise FileNotFoundError(f"opencode database not found: {db_path}")
    connection = sqlite3.connect(f"file:{db_path}?mode=ro", uri=True)
    connection.row_factory = sqlite3.Row
    return connection


def decode_json(blob: Any) -> Any:
    if blob is None:
        return None
    try:
        return json.loads(blob)
    except (TypeError, ValueError):
        return {"_raw": str(blob)}


def resolve_session(
    connection: sqlite3.Connection, session_id: str
) -> tuple[str, str]:
    """Find the session and its schema, including rows not yet migrated."""
    tables = {
        row["name"] for row in connection.execute(
            "SELECT name FROM sqlite_master WHERE type = 'table' "
            "AND name IN ('session', 'session_v2')"
        )
    }
    latest = []
    for table in ("session_v2", "session"):
        if table not in tables:
            continue
        if session_id != "latest":
            if connection.execute(
                f"SELECT 1 FROM {table} WHERE id = ?", (session_id,)
            ).fetchone():
                return table, session_id
            continue
        row = connection.execute(
            f"SELECT id, time_created FROM {table} "
            "ORDER BY time_created DESC, id DESC LIMIT 1"
        ).fetchone()
        if row is not None:
            latest.append((row["time_created"], row["id"], table))

    if latest:
        # A migrated copy retains the original ID and timestamp. Use its v2 rows.
        _, session_id, table = max(latest)
        return table, session_id
    if session_id == "latest":
        raise LookupError("no opencode session exists yet")
    raise LookupError(f"session not found: {session_id}")


def fetch_session(
    connection: sqlite3.Connection, table: str, session_id: str
) -> dict[str, Any]:
    row = connection.execute(
        f"SELECT * FROM {table} WHERE id = ?", (session_id,)
    ).fetchone()
    if row is None:
        raise LookupError(f"session not found: {session_id}")
    session = dict(row)
    for name in ("model", "metadata"):
        value = session.get(name)
        if isinstance(value, str) and value.strip().startswith(("{", "[")):
            session[name] = decode_json(value)
    return session


def fetch_messages(
    connection: sqlite3.Connection, session_id: str, v2: bool
) -> sqlite3.Cursor:
    if v2:
        return connection.execute(
            "SELECT id, time_created, time_updated, data, type AS role FROM session_message "
            "WHERE session_id = ? ORDER BY seq",
            (session_id,),
        )
    return connection.execute(
        "SELECT id, time_created, time_updated, data, NULL AS role FROM message "
        "WHERE session_id = ? ORDER BY time_created, id",
        (session_id,),
    )


def fetch_parts(
    connection: sqlite3.Connection, message_id: str, v2: bool
) -> list[dict[str, Any]]:
    if v2:
        rows = connection.execute(
            "SELECT message_id || ':' || ordinal AS id, ordinal, call_id, type, "
            "time_created, time_updated, data FROM session_part "
            "WHERE message_id = ? ORDER BY ordinal",
            (message_id,),
        )
    else:
        rows = connection.execute(
            "SELECT id, time_created, data FROM part "
            "WHERE message_id = ? ORDER BY time_created, id",
            (message_id,),
        )
    return [dict(row, data=decode_json(row["data"])) for row in rows]


def build_tree(
    connection: sqlite3.Connection, table: str, session_id: str
) -> dict[str, Any]:
    session = fetch_session(connection, table, session_id)
    v2 = table == "session_v2"
    message_nodes: list[dict[str, Any]] = []
    for message in fetch_messages(connection, session_id, v2):
        data = decode_json(message["data"]) or {}
        role = message["role"] or data.get("role")
        parts = fetch_parts(connection, message["id"], v2)
        node = {
            "id": message["id"],
            "role": role,
            "time_created": message["time_created"],
            "time_updated": message["time_updated"],
            "data": data,
            "parts": parts,
            "part_count": len(parts),
        }
        if v2 and role == "user" and isinstance(data.get("text"), str):
            node["content"] = data["text"]
        message_nodes.append(node)
    return {
        "source": {
            "tool": "opencode",
            "storage": "sqlite",
            "notation": "json",
            "extractor": "opencode-conversation-to-lino.py",
        },
        "session": session,
        "message_count": len(message_nodes),
        "messages": message_nodes,
    }


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("session_id", help="OpenCode session id, e.g. ses_XXXX")
    parser.add_argument("--db", default=default_db_path(), help="path to opencode.db")
    parser.add_argument(
        "--format", choices=("json",), default="json", help="output format"
    )
    parser.add_argument(
        "-o", "--output", default="-", help="output path (default: stdout)"
    )
    parser.add_argument(
        "--resolve-only",
        action="store_true",
        help="print the resolved session id and exit",
    )
    return parser.parse_args()


def main() -> int:
    args = parse_args()
    try:
        connection = open_ro(os.path.expanduser(args.db))
        try:
            if args.resolve_only and args.session_id != "latest":
                print(args.session_id)
                return 0
            connection.execute("BEGIN")
            table, session_id = resolve_session(connection, args.session_id)
            if args.resolve_only:
                print(session_id)
                return 0
            tree = build_tree(connection, table, session_id)
        finally:
            connection.close()
    except (FileNotFoundError, LookupError, sqlite3.Error) as error:
        print(f"error: {error}", file=sys.stderr)
        return 1

    text = json.dumps(tree, indent=2, sort_keys=True, ensure_ascii=False) + "\n"
    if args.output == "-":
        sys.stdout.write(text)
    else:
        with open(os.path.expanduser(args.output), "w", encoding="utf-8") as output:
            output.write(text)
        print(f"wrote {args.output}", file=sys.stderr)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
