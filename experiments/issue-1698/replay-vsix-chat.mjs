import { createReadStream } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { extname, relative, resolve } from 'node:path';

const require = createRequire(import.meta.url);
const extensionPath = process.argv[2];
if (!extensionPath) throw new Error('Pass the extracted VSIX extension directory.');

const extension = resolve(extensionPath);
const published = require(resolve(extension, 'src/lib/chat-view.cjs'));
const assets = resolve(extension, 'dist-web');
const types = {
  '.css': 'text/css', '.html': 'text/html', '.js': 'application/javascript',
  '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml',
  '.wasm': 'application/wasm', '.webmanifest': 'application/manifest+json',
};

const uri = (path) => ({ path });
const vscode = {
  Uri: { joinPath: (base, ...parts) => uri(resolve(base.path, ...parts)) },
  workspace: { fs: { stat: ({ path }) => stat(path), readFile: ({ path }) => readFile(path) } },
};
const host = { appVersion: '0.359.5', getStatus: () => ({ shell: 'VS Code', mode: 'in-process' }) };

const server = createServer(async (request, response) => {
  const origin = `http://127.0.0.1:${server.address().port}`;
  const path = new URL(request.url, origin).pathname;
  try {
    if (path === '/before' || path === '/after') {
      const provider = path === '/before' ? published : require('../../vscode/src/lib/chat-view.cjs');
      const webview = {
        cspSource: origin,
        asWebviewUri: ({ path }) => `${origin}/assets/${relative(assets, path)}`.replace(/\/$/u, ''),
      };
      await provider.renderChatWebview({ vscode, context: { extensionUri: uri(extension) }, host, webviewView: { webview } });
      response.writeHead(200, { 'Content-Type': 'text/html' }).end(webview.html);
      return;
    }
    if (path.startsWith('/assets/')) {
      const target = resolve(assets, decodeURIComponent(path.slice('/assets/'.length)));
      if (target.startsWith(`${assets}/`) && (await stat(target)).isFile()) {
        const contentType = types[extname(target)] ?? 'application/octet-stream';
        response.writeHead(200, { 'Content-Type': contentType });
        createReadStream(target).pipe(response);
        return;
      }
    }
    response.writeHead(404).end();
  } catch (error) {
    if (error.code === 'ENOENT') response.writeHead(404).end();
    else {
      console.error(error);
      response.writeHead(500).end();
    }
  }
});

server.listen(Number(process.argv[3] ?? 0), '127.0.0.1', () => {
  console.log(`VSIX Webview replay at http://127.0.0.1:${server.address().port}/before and /after`);
});
