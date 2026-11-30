import fs from 'node:fs';
const p = 'data/meta/request-context.json';
let s = fs.readFileSync(p, 'utf8');
const cue = String.raw`(?:^|\s)(?:подробн[\p{L}]*|детальн[\p{L}]*|en\s+detalle|detalladamente|a\s+fondo)(?:\s|[.!?,]|$)|विस्तार\s+से|विस्तृत|详细|詳細|`;
const json = JSON.parse(s);
if (!json.detailRequest.includes('подробн')) {
  s = s.replace('"detailRequest": "', '"detailRequest": "' + JSON.stringify(cue).slice(1, -1));
}
const old = '"briefLimits": {"lines": 4, "words": 64}';
if (!json.detailIntents) s = s.replace(old, old + ',\n  "detailIntents": ["procedural_how_to", "procedural_how_to_followup", "how_it_works", "concept_lookup", "concept_lookup_in_context", "concept_measurement_lookup", "definition", "definition_merge", "search_statement_merge", "multi_source_statement_merge", "web_search", "web_research", "explain_previous_turn", "coding_research"]');
JSON.parse(s);
fs.writeFileSync(p, s);
fs.writeFileSync('rust/embedded/data/meta/request-context.json', s);
