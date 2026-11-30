// Issue #1654: what does the solver answer offline for "what is X?" in an agentic dialog?
process.env.FORMAL_AI_OFFLINE = '1';
const {WorkerHost} = await import('../../js/server/worker-host.mjs');
const {ensureNodeHost} = await import('../../js/server/node-host-install.mjs');
const {createChatCompletion} = await import('../../js/server/openai.mjs');
const {parseChatRequest} = await import('../../js/server/chat-request.mjs');
const ctx = {worker: new WorkerHost(), agentMode: true};
await ensureNodeHost(ctx);
const fn = name => ({type: 'function', function: {name, parameters: {type: 'object', properties: {}}}});
for (const prompt of process.argv.slice(2)) {
  const completion = await createChatCompletion(ctx, parseChatRequest(JSON.stringify({messages: [{role: 'user', content: prompt}], tools: ['bash', 'read', 'websearch', 'webfetch'].map(fn)})));
  const m = completion.choices[0].message;
  console.log(JSON.stringify({prompt, content: m.content, calls: (m.tool_calls ?? []).map(c => [c.function.name, c.function.arguments]), meta: completion.formal_ai ?? completion.x_formal_ai ?? null}, null, 1));
}
process.exit(0);
