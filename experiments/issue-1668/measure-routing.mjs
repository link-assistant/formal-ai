// Issue #1668 P7: JS twin of rust/examples/measure_capability_routing.rs.
// Counts data/benchmarks/capability-routing/ cases whose expected capability
// is the one the JS capability router resolves, so a routing change can be
// measured before/after without compiling the Rust crate.
// Usage: node experiments/issue-1668/measure-routing.mjs [--verbose]
import { readFileSync } from 'node:fs';
import { installNodeHost } from '../../js/agentic/node-host.mjs';
import { WorkerHost } from '../../js/server/worker-host.mjs';

await installNodeHost(new WorkerHost());
const routing = await import('../../js/agentic/crate/capability_routing.mjs');
const ADVERTISED = [
  'web_fetch', 'web_search', 'read_file', 'write_file', 'list_dir', 'grep', 'shell',
  'calendar_create_event', 'response_language_demonstration', 'concept_measurement_lookup',
  'compose_from_sources', 'explain_previous_turn', 'report_issue', 'ask_user',
];
const verbose = process.argv.includes('--verbose');
const field = (record, name) => {
  const line = record.find((entry) => entry.trim().startsWith(`${name} `));
  return line ? line.trim().slice(name.length + 1).trim().replace(/^"|"$/g, '').replaceAll('""', '"') : '';
};
let passing = 0;
let total = 0;
for (const language of ['en', 'ru', 'hi', 'zh', 'es']) {
  const text = readFileSync(new URL(`../../data/benchmarks/capability-routing/${language}.lino`, import.meta.url), 'utf8');
  const records = [];
  for (const line of text.split('\n').filter((entry) => entry.trim())) {
    if (!line.startsWith(' ')) records.push([]);
    records.at(-1).push(line);
  }
  for (const record of records) {
    total += 1;
    const prompt = field(record, 'prompt');
    const expected = field(record, 'expected_capability');
    const outcome = routing.route(prompt, ADVERTISED);
    const capability = outcome.capability ?? null;
    if (capability === expected) passing += 1;
    else if (verbose) console.log(`${field(record, 'id')}: expected ${expected}, got ${JSON.stringify(outcome)} :: ${prompt}`);
  }
}
console.log(`passing ${passing}/${total}`);
process.exit(0);
