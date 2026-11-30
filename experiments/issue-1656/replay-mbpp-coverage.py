"""Probe how coverage ranking treats two already implemented operations."""

import argparse
import os
from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("binary", type=Path, help="receipt-bound native executable")
    parser.add_argument("source", type=Path, help="matching repository source tree")
    parser.add_argument("logs", type=Path, help="directory for both benchmark logs")
    args = parser.parse_args()
    source = args.source.resolve()
    args.logs.mkdir(parents=True, exist_ok=True)
    seed = source / "data/seed"
    catalog = "meanings-coding-structure-2.lino"
    grants = {
        "frequency_rank": ["reduce_count", "sort_ascending", "set_intersection"],
        "regex_minimum_word_length": ["filter_only", "quantifier_all"],
    }
    content = (seed / catalog).read_text(encoding="utf-8")
    for fragment, supports in grants.items():
        marker = f"  {fragment}\n"
        if content.count(marker) != 1:
            raise ValueError(f"expected one definition for {fragment}")
        lines = "".join(f"    supports {meaning}\n" for meaning in supports)
        content = content.replace(marker, marker + lines)

    with TemporaryDirectory(prefix="formal-ai-mbpp-coverage-") as scratch:
        overlay = Path(scratch)
        overlay_seed = overlay / "data/seed"
        overlay_seed.mkdir(parents=True)
        for entry in seed.iterdir():
            if entry.name != catalog:
                (overlay_seed / entry.name).symlink_to(entry)
        (overlay_seed / catalog).write_text(content, encoding="utf-8")
        env = {**os.environ, "FORMAL_AI_OFFLINE": "1", "FORMAL_AI_LOG_LEVEL": "trace"}
        env["FORMAL_AI_DATA_DIR"] = str(overlay)

        for offset in (6, 12):
            with (args.logs / f"mbpp-{offset}-coverage-probe.log").open("wb") as log:
                subprocess.run(
                    [
                        str(args.binary.resolve()), "benchmark", "run",
                        "--repository-root", str(source), "--suite", "mbpp",
                        "--offset", str(offset), "--slice", "1",
                    ],
                    env=env,
                    stdout=log,
                    stderr=subprocess.STDOUT,
                    check=True,
                )


if __name__ == "__main__":
    main()
