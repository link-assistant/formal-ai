import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';

const port = Number(process.argv[2] ?? 24896);
const before = process.argv.includes('--before');
const endpoint = `http://127.0.0.1:${port}/json/list`;

async function findTarget(predicate) {
  for (let attempt = 0; attempt < 30; attempt += 1) {
    const targets = await (await fetch(endpoint)).json();
    const target = targets.find(predicate);
    if (target) return target;
    await delay(250);
  }
  throw new Error('VS Code did not create the expected debug target');
}

async function connect(target) {
  const socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    socket.addEventListener('open', resolve, { once: true });
    socket.addEventListener('error', reject, { once: true });
  });
  let nextId = 0;
  const requests = new Map();
  socket.addEventListener('message', ({ data }) => {
    const message = JSON.parse(data);
    const request = requests.get(message.id);
    if (request) {
      requests.delete(message.id);
      if (message.error) request.reject(new Error(message.error.message));
      else request.resolve(message.result);
    }
  });
  socket.addEventListener('close', () => {
    for (const { reject } of requests.values()) reject(new Error('VS Code closed the debug connection'));
  });
  return {
    close: () => socket.close(),
    call(method, params = {}) {
      const id = ++nextId;
      return new Promise((resolve, reject) => {
        requests.set(id, { resolve, reject });
        socket.send(JSON.stringify({ id, method, params }));
      });
    },
  };
}

async function key(client, properties) {
  for (const type of ['keyDown', 'keyUp']) {
    await client.call('Input.dispatchKeyEvent', { type, ...properties });
  }
}

async function evaluate(client, expression) {
  const { result, exceptionDetails } = await client.call('Runtime.evaluate', {
    expression, returnByValue: true, awaitPromise: true,
  });
  if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
  return result.value;
}

function readChat() {
  const frame = document.getElementById('active-frame');
  const doc = frame?.contentDocument;
  const view = frame?.contentWindow;
  const input = doc?.querySelector('[data-testid="chat-composer-input"]');
  return {
    app: !!doc?.getElementById('root'),
    landing: !!doc?.querySelector('script[src*="landing.js"]'),
    bridge: !!view?.FormalAiDesktop,
    composerEnabled: !!input && !input.disabled,
    engineUnavailable: !!doc?.body?.innerText.includes('engine unavailable'),
    offlineAnswer: !!doc?.body?.innerText.includes('2 + 2 = 4'),
  };
}

const workbench = await connect(await findTarget(({ type }) => type === 'page'));
let chat;
try {
  if (!await evaluate(workbench, "!!document.querySelector('iframe.webview')")) {
    await key(workbench, { key: 'P', code: 'KeyP', windowsVirtualKeyCode: 80, modifiers: 10 });
    await delay(250);
    await workbench.call('Input.insertText', { text: 'formal-ai: Open Chat' });
    await delay(250);
    await key(workbench, { key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
  }
  chat = await connect(await findTarget(({ type, url }) => type === 'iframe' && url.startsWith('vscode-webview:')));
  const read = () => evaluate(chat, `(${readChat.toString()})()`);
  let state;
  for (let attempt = 0; attempt < 120; attempt += 1) {
    state = await read();
    if (state.landing || state.composerEnabled || state.engineUnavailable) break;
    await evaluate(chat, `document.getElementById('active-frame')?.contentDocument
      ?.querySelector('.mode-toggle[aria-pressed=true]')?.click()`);
    await delay(250);
  }
  console.log(JSON.stringify(state));
  if (before) {
    assert.ok(state.landing && !state.app && !state.bridge);
  } else {
    assert.ok(state.app && state.bridge && state.composerEnabled);
    await evaluate(chat, `document.getElementById('active-frame').contentDocument
      .querySelector('[data-testid=conversation-new]:enabled')?.click()`);
    await delay(250);
    assert.equal((await read()).offlineAnswer, false);
    await evaluate(chat, "document.getElementById('active-frame').contentDocument.querySelector('[data-testid=chat-composer-input]').focus()");
    await workbench.call('Input.insertText', { text: 'What is 2 + 2?' });
    await key(workbench, { key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
    for (let attempt = 0; attempt < 80; attempt += 1) {
      state = await read();
      if (state.offlineAnswer) break;
      await delay(250);
    }
    console.log(JSON.stringify(state));
    assert.equal(state.offlineAnswer, true);
  }
} finally {
  chat?.close();
  workbench.close();
}
