#!/usr/bin/env python3
"""Extract one complete OpenCode SQLite session as structured JSON.

The database is opened read-only and uses only Python's standard library.
OpenCode 1 orders records by ``(time_created, id)``. OpenCode 2 stores
message sequence numbers and part ordinals explicitly.
Formal AI's context CLI owns the shared JSON-to-Links-Notation conversion.
"""

from __future__ import annotations

import argparse
import json
import os
import sqlite3
import sys
from typing import Any

SCHEMAS = {
    "session_v2": {"session_v2", "session_message", "session_part"},
    "session": {"session", "message", "part"},
}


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


def fetch_session(
    connection: sqlite3.Connection, session_table: str, session_id: str
) -> dict[str, Any]:
    row = connection.execute(
        f"SELECT * FROM {session_table} WHERE id = ?", (session_id,)
    ).fetchone()
    if row is None:
        raise LookupError(f"session not found: {session_id}")
    session = dict(row)
    for name in ("model", "metadata"):
        value = session.get(name)
        if isinstance(value, str) and value.strip().startswith(("{", "[")):
            session[name] = decode_json(value)
    return session


def resolve_session(
    connection: sqlite3.Connection, session_id: str
) -> tuple[str, str]:
    """Resolve a session and its storage table, preferring v2 for migrated IDs."""
    tables = {
        row["name"]
        for row in connection.execute("SELECT name FROM sqlite_master WHERE type = 'table'")
    }
    available = [table for table, required in SCHEMAS.items() if required <= tables]
    if not available:
        raise LookupError("unrecognized OpenCode SQLite schema")

    if session_id != "latest":
        for table in available:
            if connection.execute(f"SELECT 1 FROM {table} WHERE id = ?", (session_id,)).fetchone():
                return table, session_id
        raise LookupError(f"session not found: {session_id}")

    candidates = [
        (table, connection.execute(
            f"SELECT id, time_created FROM {table} ORDER BY time_created DESC, id DESC LIMIT 1"
        ).fetchone())
        for table in available
    ]
    newest = max(
        ((table, row) for table, row in candidates if row is not None),
        key=lambda candidate: (candidate[1]["time_created"], candidate[1]["id"]),
        default=None,
    )
    if newest is None:
        raise LookupError("no opencode session exists yet")
    return newest[0], newest[1]["id"]


def fetch_messages(
    connection: sqlite3.Connection, session_id: str
) -> list[dict[str, Any]]:
    rows = connection.execute(
        "SELECT id, time_created, time_updated, data FROM message "
        "WHERE session_id = ? ORDER BY time_created, id",
        (session_id,),
    ).fetchall()
    return [
        {
            "id": row["id"],
            "time_created": row["time_created"],
            "time_updated": row["time_updated"],
            "data": decode_json(row["data"]),
        }
        for row in rows
    ]


def fetch_parts(
    connection: sqlite3.Connection, message_id: str
) -> list[dict[str, Any]]:
    rows = connection.execute(
        "SELECT id, time_created, data FROM part "
        "WHERE message_id = ? ORDER BY time_created, id",
        (message_id,),
    ).fetchall()
    return [
        {
            "id": row["id"],
            "time_created": row["time_created"],
            "data": decode_json(row["data"]),
        }
        for row in rows
    ]


def fetch_v1_nodes(connection: sqlite3.Connection, session_id: str) -> list[dict[str, Any]]:
    message_nodes: list[dict[str, Any]] = []
    for message in fetch_messages(connection, session_id):
        data = message["data"] or {}
        parts = fetch_parts(connection, message["id"])
        message_nodes.append(
            {
                "id": message["id"],
                "role": data.get("role"),
                "time_created": message["time_created"],
                "time_updated": message["time_updated"],
                "data": data,
                "parts": parts,
                "part_count": len(parts),
            }
        )
    return message_nodes


def fetch_v2_nodes(connection: sqlite3.Connection, session_id: str) -> list[dict[str, Any]]:
    parts_by_message: dict[str, list[dict[str, Any]]] = {}
    for row in connection.execute(
        "SELECT message_id, ordinal, type, call_id, time_created, time_updated, data "
        "FROM session_part WHERE session_id = ? ORDER BY message_id, ordinal",
        (session_id,),
    ):
        part = dict(row)
        message_id = part.pop("message_id")
        part["data"] = decode_json(part["data"])
        parts_by_message.setdefault(message_id, []).append(part)

    nodes: list[dict[str, Any]] = []
    for row in connection.execute(
        "SELECT id, type, time_created, time_updated, data FROM session_message "
        "WHERE session_id = ? ORDER BY seq, id",
        (session_id,),
    ):
        node = dict(row)
        node["role"] = node.pop("type")
        data = decode_json(node["data"])
        node["data"] = data
        if node["role"] == "user" and isinstance(data, dict):
            node["content"] = data.get("text")
        node["parts"] = parts_by_message.get(node["id"], [])
        node["part_count"] = len(node["parts"])
        nodes.append(node)
    return nodes


def build_tree(
    connection: sqlite3.Connection, session_table: str, session_id: str
) -> dict[str, Any]:
    session = fetch_session(connection, session_table, session_id)
    fetch_nodes = fetch_v2_nodes if session_table == "session_v2" else fetch_v1_nodes
    message_nodes = fetch_nodes(connection, session_id)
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
            connection.execute("BEGIN")
            session_table, session_id = resolve_session(connection, args.session_id)
            if args.resolve_only:
                print(session_id)
                return 0
            tree = build_tree(connection, session_table, session_id)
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
