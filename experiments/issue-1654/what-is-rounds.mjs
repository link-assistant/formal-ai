// Issue #1654: drive a "what is X?" dialog through client web tools and show the fetch choice and final answer.
process.env.FORMAL_AI_OFFLINE = '1';
const {WorkerHost} = await import('../../js/server/worker-host.mjs');
const {ensureNodeHost} = await import('../../js/server/node-host-install.mjs');
const {createChatCompletion} = await import('../../js/server/openai.mjs');
const {parseChatRequest} = await import('../../js/server/chat-request.mjs');
const ctx = {worker: new WorkerHost(), agentMode: true};
await ensureNodeHost(ctx);
const fn = name => ({type: 'function', function: {name, parameters: {type: 'object', properties: {}}}});
const [prompt, searchResult, page] = process.argv.slice(2);
const messages = [{role: 'user', content: prompt}];
const tools = ['bash', 'read', 'websearch', 'webfetch'].map(fn);
for (let round = 0; round < 6; round += 1) {
  const completion = await createChatCompletion(ctx, parseChatRequest(JSON.stringify({messages, tools})));
  const m = completion.choices[0].message;
  const calls = m.tool_calls ?? [];
  console.log('ROUND', round, JSON.stringify(m.content), calls.map(c => c.function.name + ' ' + c.function.arguments).join(' | '));
  if (!calls.length) break;
  messages.push({role: 'assistant', content: m.content ?? '', tool_calls: calls});
  for (const c of calls) messages.push({role: 'tool', tool_call_id: c.id, name: c.function.name, content: /search/.test(c.function.name) ? searchResult : page});
}
process.exit(0);
