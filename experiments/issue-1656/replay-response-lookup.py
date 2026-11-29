#!/usr/bin/env python3
"""Measure the shipped native response lookup in isolation, without a Cargo build."""

import argparse
import json
from pathlib import Path
import re
import resource
import subprocess
from tempfile import TemporaryDirectory


def compiler_limit():
    capacity = 950_000_000
    resource.setrlimit(resource.RLIMIT_AS, (capacity, capacity))


def process_limit():
    capacity = 512_000_000
    resource.setrlimit(resource.RLIMIT_AS, (capacity, capacity))
    resource.setrlimit(resource.RLIMIT_CPU, (20, 22))


def measure(root, revision):
    source = root / "rust/src"
    registry = (source / "seed/embedded_registry.rs").read_text(encoding="utf-8")
    constants = dict(re.findall(r'pub const (\w+): &str =\s*include_str!\("([^"]+)"\);', registry))
    response_list = re.search(r'pub const RESPONSE_FILES: &\[&str\] = &\[([^]]+)\];', registry)[1]
    files = [(source / "seed" / constants[name]).resolve() for name in re.findall(r'\w+', response_list)]
    embedded = ",\n".join(f"include_str!({json.dumps(str(path))})" for path in files)
    with TemporaryDirectory(prefix="response-lookup-") as directory:
        scratch = Path(directory)
        responses = source / "seed/responses.rs"
        if revision:
            responses = scratch / "baseline.rs"
            with responses.open("wb") as output:
                subprocess.run(["git", "show", f"{revision}:rust/src/seed/responses.rs"],
                               cwd=root, stdout=output, check=True)
        test = scratch / "probe.rs"
        test.write_text(f'''
#![allow(dead_code)]
mod callback_values {{
    // Required by the reference-list reader, which is outside this probe.
    pub fn callback_nonempty(text: &str) -> bool {{ !text.trim().is_empty() }}
}}
mod language {{
    pub fn from_slug(_: &str) -> Option<()> {{ None }}
}}
mod seed {{
    #[path = {json.dumps(str(source / "seed/parser.rs"))}]
    pub mod parser;
    #[path = {json.dumps(str(responses))}]
    pub mod responses;
    use parser::parse_lino;
    const RESPONSE_FILES: &[&str] = &[{embedded}];
}}
fn main() {{
    use seed::responses::{{multilingual_responses, response_for, response_variant_for}};
    let records = multilingual_responses();
    let started = std::time::Instant::now();
    let probes = records.iter().step_by(13).take(12);
    let mut observed_bytes = 0;
    for record in probes {{
        let text = response_for(&record.intent, &record.language).unwrap();
        let variant = response_variant_for(&record.intent, &record.language, "offline replay").unwrap();
        observed_bytes += text.len() + variant.len();
    }}
    println!("{{}} seeded records, {{}} output bytes, {{:?}} for repeated lookups", records.len(),
             observed_bytes, started.elapsed());
}}
''', encoding="utf-8")
        binary = scratch / "probe"
        subprocess.run(["rustc", "--edition=2024", "-C", "opt-level=2", "-C", "debuginfo=0",
                        "-o", binary, test], check=True, preexec_fn=compiler_limit)
        subprocess.run([binary], check=True, preexec_fn=process_limit)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--before", help="revision of the previous response implementation")
    revision = parser.parse_args().before
    root = Path(__file__).resolve().parents[2]
    if revision:
        print(f"Baseline {revision}", flush=True)
        measure(root, revision)
    print("Working tree", flush=True)
    measure(root, None)
