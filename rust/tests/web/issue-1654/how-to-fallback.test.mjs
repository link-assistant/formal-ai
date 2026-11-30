// Issue #1654: a how-to question the solver could not verify ("Как какать?")
// ended the turn with "I could not find verified steps" although the client
// advertised its own web tools. The unverified reply now hands the procedure to
// the client's search and fetch (loading Claude Code's deferred WebSearch and
// WebFetch first), reads wikiHow first, and answers with the page's numbered
// steps under a heading in the dialog language, citing only the page it used.
process.env.FORMAL_AI_OFFLINE = '1';
const {default: test} = await import('node:test');
const {default: assert} = await import('node:assert/strict');
const {WorkerHost} = await import('../../../../js/server/worker-host.mjs');
const {ensureNodeHost} = await import('../../../../js/server/node-host-install.mjs');
const {planUnverifiedProcedureResearch, researchingProcedure} = await import('../../../../js/agentic/web_research.mjs');
const {createChatCompletion} = await import('../../../../js/server/openai.mjs');
const {parseChatRequest} = await import('../../../../js/server/chat-request.mjs');

const ctx = {worker: new WorkerHost(), agentMode: true};
await ensureNodeHost(ctx);

const OPENCODE = ['bash', 'read', 'websearch', 'webfetch', 'question'];
const CLAUDE = ['Agent', 'Bash', 'Read', 'ToolSearch', 'AskUserQuestion'];
const unverified = task => ({
  intent: 'procedural_how_to',
  answer: 'unverified',
  evidence_links: ['intent:procedural_how_to', `procedural_how_to:request:${task}`, 'response:procedural_how_to'],
});

const DIALOGS = [
  {language: 'en', prompt: 'How to sleep?', task: 'sleep', host: 'www.wikihow.com', heading: '## How to sleep', sources: '### Sources'},
  {language: 'ru', prompt: 'Как какать?', task: 'какать', host: 'ru.wikihow.com', heading: '## Как какать', sources: '### Источники'},
  {language: 'hi', prompt: 'कैसे सोएं?', task: 'सोएं', host: 'hi.wikihow.com', heading: '## सोएं कैसे करें', sources: '### स्रोत'},
  {language: 'zh', prompt: '怎么睡觉？', task: '睡觉', host: 'zh.wikihow.com', heading: '## 如何睡觉', sources: null},
  {language: 'es', prompt: '¿Cómo dormir?', task: 'dormir', host: 'es.wikihow.com', heading: '## Cómo dormir', sources: null},
];

const call = (id, planned) => ({id, type: 'function', function: {name: planned.tool, arguments: planned.arguments}});
function reply(messages, planned, content, failed = false) {
  const toolCall = call('step-' + messages.length, planned);
  messages.push({role: 'assistant', content: '', tool_calls: [toolCall]},
    {role: 'tool', name: toolCall.function.name, tool_call_id: toolCall.id, content, is_error: failed});
}
const searchResult = host => `https://example.com/guide https://${host}/guide`;
const PAGE = 'Intro text. 1. First, prepare. 2. Then do the step. 3. Finally rest.';

for (const {language, prompt, task, host, heading, sources} of DIALOGS) {
  test(`an unverified ${language} procedure is researched with the client's tools, wikiHow first`, () => {
    const messages = [{role: 'user', content: prompt}];
    const search = planUnverifiedProcedureResearch(messages, OPENCODE, unverified(task));
    assert.equal(search.kind, 'tool_calls');
    assert.equal(search.calls[0].tool, 'websearch');
    reply(messages, search.calls[0], searchResult(host));
    const fetch = planUnverifiedProcedureResearch(messages, OPENCODE, unverified(task));
    assert.equal(fetch.calls[0].tool, 'webfetch');
    assert.equal(JSON.parse(fetch.calls[0].arguments).url, `https://${host}/guide`, 'wikiHow is read before a higher-ranked page');
    reply(messages, fetch.calls[0], PAGE);
    const final = planUnverifiedProcedureResearch(messages, OPENCODE, unverified(task));
    assert.equal(final.kind, 'final');
    assert.ok(final.answer.startsWith(`${heading}\n\n1. First, prepare.\n2. Then do the step.\n3. Finally rest.\n\n`), final.answer);
    if (sources !== null) assert.match(final.answer, new RegExp(`${sources}\\n- https://${host.replaceAll('.', '\\.')}/guide$`, 'u'));
    assert.doesNotMatch(final.answer, /example\.com|Source:/u, 'only the page used is cited, in the dialog language');
  });
}

test('Claude Code loads its deferred WebSearch and WebFetch once before researching', () => {
  const messages = [{role: 'user', content: 'Как какать?'}];
  const loader = planUnverifiedProcedureResearch(messages, CLAUDE, unverified('какать'));
  assert.equal(loader.calls[0].tool, 'ToolSearch');
  assert.deepEqual(JSON.parse(loader.calls[0].arguments), {max_results: 2, query: 'select:WebSearch,WebFetch'});
  reply(messages, loader.calls[0], 'Loaded tools: WebSearch, WebFetch');
  assert.equal(researchingProcedure(messages), true, 'the loader round belongs to the research');
  assert.equal(planUnverifiedProcedureResearch(messages, CLAUDE, unverified('какать')), null, 'the loader is not called twice');
  const search = planUnverifiedProcedureResearch(messages, [...CLAUDE, 'WebSearch', 'WebFetch'], unverified('какать'));
  assert.equal(search.calls[0].tool, 'WebSearch');
});

test('the solver keeps its own reply when it is verified, unsearchable or the search failed', () => {
  const messages = [{role: 'user', content: 'Как какать?'}];
  const verified = {...unverified('какать'), evidence_links: ['response:procedural_how_to_guide']};
  assert.equal(planUnverifiedProcedureResearch(messages, OPENCODE, verified), null);
  assert.equal(planUnverifiedProcedureResearch(messages, ['exec_command', 'request_user_input'], unverified('какать')), null,
    'Codex runs no client-side search: its hosted web_search is excluded by the caller');
  const search = planUnverifiedProcedureResearch(messages, OPENCODE, unverified('какать'));
  reply(messages, search.calls[0], 'search provider unavailable', true);
  assert.equal(planUnverifiedProcedureResearch(messages, OPENCODE, unverified('какать')), null);
});

test('a page without a numbered list still answers with its relevant sentences', () => {
  const messages = [{role: 'user', content: 'How to sleep?'}];
  const search = planUnverifiedProcedureResearch(messages, OPENCODE, unverified('sleep'));
  reply(messages, search.calls[0], 'https://www.wikihow.com/Sleep');
  const fetch = planUnverifiedProcedureResearch(messages, OPENCODE, unverified('sleep'));
  reply(messages, fetch.calls[0], 'To sleep well, keep a regular schedule. Sleep in a dark and quiet room.');
  const final = planUnverifiedProcedureResearch(messages, OPENCODE, unverified('sleep'));
  assert.equal(final.kind, 'final');
  assert.match(final.answer, /^## How to sleep\n\n1\. .*sleep/u);
  assert.match(final.answer, /### Sources\n- https:\/\/www\.wikihow\.com\/Sleep$/u);
});

test('research rounds of other tools are not taken over', () => {
  const messages = [{role: 'user', content: 'How to sleep?'}];
  reply(messages, {tool: 'Bash', arguments: '{"command":"ls"}'}, 'README.md');
  assert.equal(researchingProcedure(messages), false);
  assert.equal(researchingProcedure([{role: 'user', content: 'How to sleep?'}]), false);
});

// End to end through the chat-completions server, as each CLI drives it.
async function rounds(tools) {
  const messages = [{role: 'user', content: 'Как какать?'}];
  const trail = [];
  for (let round = 0; round < 6; round += 1) {
    const completion = await createChatCompletion(ctx, parseChatRequest(JSON.stringify({messages, tools})));
    const message = completion.choices[0].message;
    const calls = message.tool_calls ?? [];
    if (!calls.length) return {trail, answer: message.content};
    trail.push(calls.map(planned => planned.function.name).join(' '));
    messages.push({role: 'assistant', content: '', tool_calls: calls});
    for (const planned of calls) {
      const name = planned.function.name;
      let content = 'ok';
      if (name === 'ToolSearch') {
        content = 'Loaded tools: WebSearch, WebFetch';
        tools = [...tools, fn('WebSearch'), fn('WebFetch')];
      } else if (/search/iu.test(name)) content = 'https://example.com/kak https://ru.wikihow.com/хорошо-покакать';
      else if (/fetch/iu.test(name)) content = 'Как хорошо покакать. 1. Не откладывайте поход в туалет. 2. Расслабьтесь и ровно дышите. 3. Пейте воду и ешьте клетчатку.';
      messages.push({role: 'tool', tool_call_id: planned.id, name, content});
    }
  }
  return {trail, answer: null};
}
const fn = name => ({type: 'function', function: {name, parameters: {type: 'object', properties: {}}}});
const EXPECTED = '## Как какать\n\n1. Не откладывайте поход в туалет.\n2. Расслабьтесь и ровно дышите.\n3. Пейте воду и ешьте клетчатку.\n\n### Источники\n- https://ru.wikihow.com/хорошо-покакать';

test('Claude Code: ToolSearch, WebSearch, WebFetch, then the localized steps', {timeout: 120000}, async () => {
  const {trail, answer} = await rounds(['Agent', 'Bash', 'Read', 'ToolSearch', 'AskUserQuestion'].map(fn));
  assert.deepEqual(trail, ['ToolSearch', 'WebSearch', 'WebFetch']);
  assert.equal(answer, EXPECTED);
});

test('OpenCode: websearch, webfetch, then the localized steps', {timeout: 120000}, async () => {
  const {trail, answer} = await rounds(['bash', 'read', 'websearch', 'webfetch', 'question'].map(fn));
  assert.deepEqual(trail, ['websearch', 'webfetch']);
  assert.equal(answer, EXPECTED);
});

test('Codex: a hosted web_search is never planned as a client call', {timeout: 120000}, async () => {
  const {trail, answer} = await rounds([fn('exec_command'), fn('request_user_input'), {type: 'web_search'}]);
  assert.deepEqual(trail, []);
  assert.match(answer, /какать/u);
});

// The same aggregation answers "what is X?": Wikipedia and Wikidata are read
// before a higher-ranked page, and the citation label follows the dialog.
async function definitionRounds(prompt, searchOutput, page) {
  const messages = [{role: 'user', content: prompt}];
  const tools = OPENCODE.map(fn);
  const fetched = [];
  for (let round = 0; round < 6; round += 1) {
    const completion = await createChatCompletion(ctx, parseChatRequest(JSON.stringify({messages, tools})));
    const message = completion.choices[0].message;
    const calls = message.tool_calls ?? [];
    if (!calls.length) return {fetched, answer: message.content};
    messages.push({role: 'assistant', content: '', tool_calls: calls});
    for (const planned of calls) {
      const name = planned.function.name;
      if (name === 'webfetch') fetched.push(JSON.parse(planned.function.arguments).url);
      messages.push({role: 'tool', tool_call_id: planned.id, name, content: name === 'websearch' ? searchOutput : page});
    }
  }
  return {fetched, answer: null};
}

test('"what is X?" reads Wikipedia first and cites it in the dialog language', {timeout: 120000}, async () => {
  const {fetched, answer} = await definitionRounds('Что такое квокка?',
    'https://example.com/kvokka https://www.wikidata.org/wiki/Q726199 https://ru.wikipedia.org/wiki/Квокка',
    'Квокка — небольшое сумчатое млекопитающее семейства кенгуровых. Квокка ведёт ночной образ жизни.');
  assert.equal(fetched[0], 'https://ru.wikipedia.org/wiki/Квокка');
  assert.match(answer, /сумчатое/u);
  assert.match(answer, /\n\nИсточник: https:\/\/ru\.wikipedia\.org\/wiki\/Квокка/u);
  assert.doesNotMatch(answer, /Source:/u);
});

test('"what is X?" in English keeps the English label and falls back to Wikidata', {timeout: 120000}, async () => {
  const {fetched, answer} = await definitionRounds('What is a quokka?',
    'https://example.com/quokka https://www.wikidata.org/wiki/Q726199',
    'The quokka is a small marsupial of the kangaroo family.');
  assert.equal(fetched[0], 'https://www.wikidata.org/wiki/Q726199');
  assert.match(answer, /\n\nSource: https:\/\/www\.wikidata\.org\/wiki\/Q726199/u);
});
