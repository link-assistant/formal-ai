// Probe: codex requests get bold headings, others keep Markdown headings (issue #1668).
import { composeFinalAnswer } from '../js/server/request-context.mjs';
import { flattenHeadings } from '../js/server/markdown-headings.mjs';
const answer = '## Как какать\n\n1. Шаг\n\n```sh\n# comment\n```\n\n### Источники\n- https://ru.wikihow.com/x\n## C#\n## Done ##\n';
const codex = [{ role: 'user', content: '<environment_context>\n  <cwd>/w</cwd>\n</environment_context>' }, { role: 'user', content: 'как какать' }];
const claude = [{ role: 'user', content: 'как какать' }];
console.log(JSON.stringify(composeFinalAnswer(codex, answer, []).answer));
console.log(JSON.stringify(composeFinalAnswer(claude, answer, []).answer));
console.log(JSON.stringify(flattenHeadings('#hashtag\n    ## code\n####### seven\n## \n', true)));

// Responses surface: codex sends its framing as an `input_text` user item.
import { parseResponsesRequest, toChatCompletionRequest } from '../js/server/responses-input.mjs';
import { responseFromPlan } from '../js/server/agentic.mjs';
const request = parseResponsesRequest(JSON.stringify({ model: 'formal-ai', instructions: 'You are Codex.', input: [
  { type: 'message', role: 'user', content: [{ type: 'input_text', text: '<environment_context>\n  <cwd>/w</cwd>\n</environment_context>' }] },
  { type: 'message', role: 'user', content: [{ type: 'input_text', text: 'как какать' }] },
] }));
const chat = toChatCompletionRequest(request);
const response = responseFromPlan({}, request, chat, 'как какать', { kind: 'final', answer }, 0);
console.log(JSON.stringify(response.output[0].content[0].text));
