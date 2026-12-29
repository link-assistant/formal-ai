// Issue #1668 P7: list test/benchmark prompt literals whose container reading
// the how-to guard drops (container noun + procedural lead, no locative scope),
// so each behaviour change can be reviewed.
import { readFileSync } from 'node:fs';
import { execSync } from 'node:child_process';
import { installNodeHost } from '../../js/agentic/node-host.mjs';
import { WorkerHost } from '../../js/server/worker-host.mjs';
await installNodeHost(new WorkerHost());
const routing = await import('../../js/agentic/crate/capability_routing.mjs');
const { mentionsRole, mentionsRoleRaw } = await import('../../js/agentic/crate/seed_meanings.mjs');
const { normalizePrompt } = await import('../../js/agentic/crate/web_engine_core.mjs');
const ev = (role, n) => mentionsRole(role, n) || mentionsRoleRaw(role, n);
const files = execSync("git ls-files 'rust/tests/*' 'rust/src/*.rs' 'data/benchmarks/*' 'js/**/*.test.mjs' 'tests/*'", { encoding: 'utf8' }).split('\n').filter(Boolean);
const seen = new Set();
for (const file of files) {
  let text; try { text = readFileSync(file, 'utf8'); } catch { continue; }
  for (const match of text.matchAll(/"((?:[^"\\\n]|\\.){6,200})"/gu)) {
    const prompt = match[1];
    if (seen.has(prompt)) continue; seen.add(prompt);
    const n = normalizePrompt(prompt);
    if (!ev('capability_container_scope', n) || !routing.asksForAProcedure(n)) continue;
    if (['local_path_scope_desktop', 'local_path_scope_home', 'local_path_scope_current'].some((r) => ev(r, n))) continue;
    console.log(`${file}: ${prompt}`);
  }
}
process.exit(0);
