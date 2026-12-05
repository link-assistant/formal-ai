// Check OpenCode's tool continuation with an isolated OpenAI-compatible endpoint.
// Run with OPENCODE=/path/to/opencode node probe-opencode-tool-continuation.mjs.
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const directory = await mkdtemp(join(tmpdir(), 'opencode-continuation-'));
const output = 'opencode-tool-output';
const receipt = 'Received the completed shell output.';
const usage = { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 };
let continued = false;
const server = createServer(async (request, response) => {
  try {
    let data = '';
    for await (const chunk of request) data += chunk;
    const body = JSON.parse(data);
    const toolResult = body.messages.some(message =>
      message.role === 'tool' && JSON.stringify(message.content).includes(output),
    );
    const shell = body.tools?.find(tool => tool.function?.name === 'bash');
    process.stderr.write(`OpenAI-compatible request: Bash advertised=${Boolean(shell)} tool output received=${toolResult}\n`);
    const text = toolResult ? receipt : 'OpenCode continuation';
    const envelope = { id: 'tool-continuation-probe', model: 'probe', created: 1 };
    if (toolResult) continued = true;
    if (!body.stream) {
      response.setHeader('content-type', 'application/json');
      response.end(JSON.stringify({
        ...envelope,
        object: 'chat.completion',
        choices: [{ index: 0, message: { role: 'assistant', content: text }, finish_reason: 'stop' }],
        usage,
      }));
      return;
    }
    response.setHeader('content-type', 'text/event-stream');
    const send = (choices, detail = {}) => response.write(`data: ${JSON.stringify({
      ...envelope, object: 'chat.completion.chunk', choices, ...detail,
    })}\n\n`);
    const delta = (message, finishReason = null) => send([{ index: 0, delta: message, finish_reason: finishReason }]);
    delta({ role: 'assistant' });
    if (shell && !toolResult) {
      delta({ tool_calls: [{
        index: 0,
        id: 'call_probe',
        type: 'function',
        function: {
          name: 'bash',
          arguments: JSON.stringify({
            command: "printf '%s%s\\n' open code-tool-output",
            description: 'Print the probe marker',
            timeout: 1_000,
          }),
        },
      }] });
      delta({}, 'tool_calls');
    } else {
      delta({ content: text });
      delta({}, 'stop');
    }
    if (body.stream_options?.include_usage) send([], { usage });
    response.end('data: [DONE]\n\n');
  } catch (error) {
    console.error(error);
    response.writeHead(500).end();
  }
});

try {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  await writeFile(join(directory, 'opencode.json'), JSON.stringify({
    $schema: 'https://opencode.ai/config.json',
    provider: { probe: {
      name: 'Probe provider',
      npm: '@ai-sdk/openai-compatible',
      options: { baseURL: `http://127.0.0.1:${server.address().port}/v1`, apiKey: 'local' },
      models: { probe: { name: 'Probe' } },
    } },
  }));
  const command = [
    '--print-logs', '--log-level', 'DEBUG', 'run', '--auto', '--format', 'json',
    '--model', 'probe/probe', 'Run the local shell tool and report its output.',
  ];
  const child = spawn(process.env.OPENCODE || 'opencode', command, {
    cwd: directory,
    env: {
      ...process.env,
      PWD: directory,
      XDG_CACHE_HOME: join(directory, 'cache'),
      XDG_CONFIG_HOME: join(directory, 'config'),
      XDG_DATA_HOME: join(directory, 'data'),
      XDG_STATE_HOME: join(directory, 'state'),
      OPENCODE_CONFIG: join(directory, 'opencode.json'),
      OPENCODE_DISABLE_AUTOUPDATE: 'true',
      OPENCODE_DISABLE_MODELS_FETCH: 'true',
    },
    stdio: ['ignore', 'pipe', 'inherit'],
    signal: AbortSignal.timeout(45_000),
  });
  let transcript = '';
  child.stdout.on('data', chunk => {
    transcript += chunk;
    process.stdout.write(chunk);
  });
  const [status] = await once(child, 'close');
  if (status !== 0 || !continued || !transcript.includes(receipt)) {
    throw new Error('OpenCode did not return the tool output and complete the assistant reply');
  }
} finally {
  server.closeAllConnections();
  server.close();
  await rm(directory, { recursive: true, force: true });
}
