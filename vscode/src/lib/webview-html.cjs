"use strict";

// Build the HTML document served into the VS Code Webview that hosts the
// formal-ai web chat UI.
//
// Issue #353 (ROADMAP D2): rather than fork the UI, the extension loads the
// committed `js/` app inside a Webview. Three things have to be reconciled
// with the Webview sandbox, and this module does all three on a *copy* of the
// shipped `app/index.html`:
//
//   1. Asset origin. A Webview document and its `asWebviewUri` resources live on
//      different origins. We inject `<base href="${webRootUri}/">` so every
//      relative asset ref (`app.js`, `vendor.bundle.js`, the WASM worker, the
//      seed files) resolves onto the resource origin.
//
//   2. Content Security Policy. Webviews require a strict CSP. We inject a
//      per-load nonce, allow only the resource origin (`cspSource`) plus the
//      narrow extras the app needs (`'wasm-unsafe-eval'` for the WASM engine,
//      `blob:` for the worker shim, the local `apiBase` for server mode), and
//      stamp that nonce on every `<script>` tag.
//
//   3. VS Code's resource proxy serves extension files to the Webview page.
//      The page loads the worker's classic scripts and starts a same-origin
//      blob worker. A private port lets the worker fetch extension assets
//      through the page, while its ordinary network requests stay in the worker.
//
// The shim also defines `window.FormalAiDesktop` over a `postMessage` channel,
// implementing the exact bridge contract the desktop preload exposes, so the
// host (`extension.node.cjs` / `extension.web.cjs`) can answer `getStatus`,
// `setToolGrants`, `invokeTool`, `syncMemory` and `openExternal` via
// `webview.onDidReceiveMessage`.

const REQUEST_TYPE = "formalAiDesktop:request";
const RESPONSE_TYPE = "formalAiDesktop:response";
const WORKER_ENTRY = "worker/formal_ai_worker.js";
const WORKER_MODULES = "worker-modules.js";
const WORKER_SOURCE_BUNDLE = "worker-sources.json";
const WORKER_BOOTSTRAP_ASSETS = [
  "worker-script-prerequisites.js",
  "worker-bootstrap-responses.js",
  "seed-files.js",
  "parser-cache-primordials.js",
  "seed-record-readers.js",
  "seed_loader.js",
  "web-search-component.bundle.js",
  WORKER_MODULES,
];

function workerModulePaths(inventory) {
  // The generated browser worker inventory is a JSON array inside
  // Object.freeze. Reuse its exact script paths without executing it here.
  const list = /Object\.freeze\((\[[\s\S]*\])\);/.exec(inventory);
  if (!list) throw new Error("Could not read the generated worker script inventory");
  return JSON.parse(list[1].replace(/,\s*\]$/, "]"));
}

// Build the CSP string. Keep `default-src 'none'` and open exactly what the app
// needs. `connect-src` gains the local `apiBase` in server mode (Node host).
function buildContentSecurityPolicy(cspSource, nonce, apiBase) {
  const connectExtra = apiBase ? ` ${apiBase}` : "";
  return [
    "default-src 'none'",
    `img-src ${cspSource} data: blob: https:`,
    `font-src ${cspSource} data:`,
    `style-src ${cspSource} 'unsafe-inline'`,
    `script-src 'nonce-${nonce}' 'wasm-unsafe-eval' ${cspSource} blob:`,
    `worker-src ${cspSource} blob:`,
    `child-src ${cspSource} blob:`,
    `frame-src ${cspSource}`,
    `connect-src ${cspSource} https: data: blob:${connectExtra}`,
  ].join("; ");
}

// JSON for embedding inside a `<script>`; escape `<` so a value can never close
// the tag early.
function safeJson(value) {
  return JSON.stringify(value === undefined ? null : value).replace(/</g, "\\u003C");
}

// Used in both the Webview and its blob worker. The seed URI already points
// to the seed directory, which lives outside the web root in a dev checkout.
function rebaseUrl(value, assetBase, seedBase) {
  try {
    const url = String(value);
    if (/^[a-z][a-z0-9+.-]*:/i.test(url) || url.startsWith("//")) return url;
    return url.startsWith("seed/")
      ? new URL(url.slice("seed/".length), seedBase).href
      : new URL(url, assetBase).href;
  } catch (_error) {
    return value;
  }
}

// The URL prefixes end in a slash and were resolved by VS Code. Only requests
// for these read-only extension trees go back through the Webview page.
function isWorkerResource(url, assetBase, seedBase) {
  return url.startsWith(assetBase) || url.startsWith(seedBase);
}

function startWorker() {
  const earlyMessages = [];
  function initialize(event) {
    const port = event.ports[0];
    if (event.data?.kind !== "vscode-worker-initialize" || !port) {
      earlyMessages.push(event);
      return;
    }
    self.removeEventListener("message", initialize);
    const { entry, assetBase, seedBase, sources } = event.data;
    const nativeImport = self.importScripts.bind(self);
    const nativeFetch = self.fetch.bind(self);
    const pending = new Map();
    let nextRequest = 0;
    port.onmessage = ({ data }) => {
      const { id, error, body, status, statusText, headers } = data;
      const request = pending.get(id);
      if (!request) return;
      pending.delete(id);
      if (error) request.reject(new TypeError(error));
      else request.resolve(new Response(body, { status, statusText, headers }));
    };

    self.importScripts = (...paths) => {
      for (const path of paths) {
        const resource = new URL(rebaseUrl(path, assetBase, seedBase));
        resource.search = "";
        resource.hash = "";
        const source = sources[resource.href];
        if (typeof source !== "string") {
          nativeImport(rebaseUrl(path, assetBase, seedBase));
          continue;
        }
        // Keep each classic script in its own evaluation. Later scripts see
        // its globals just as they do with ordinary importScripts on the web.
        const objectUrl = URL.createObjectURL(new Blob([source], { type: "text/javascript" }));
        try {
          nativeImport(objectUrl);
        } finally {
          URL.revokeObjectURL(objectUrl);
        }
      }
    };

    self.fetch = (input, options) => {
      const url = rebaseUrl(typeof input === "string" || input instanceof URL ? input : input.url, assetBase, seedBase);
      if (!isWorkerResource(url, assetBase, seedBase)) return nativeFetch(input, options);
      return new Promise((resolve, reject) => {
        const id = ++nextRequest;
        pending.set(id, { resolve, reject });
        port.postMessage({ id, url });
      });
    };
    self.importScripts(entry);
    for (const { data, ports } of earlyMessages) {
      self.dispatchEvent(new MessageEvent("message", { data, ports }));
    }
  }
  self.addEventListener("message", initialize);
}

function createWorkerShim(win, nativeFetch, assetBase, seedBase) {
  const NativeWorker = win.Worker;
  // VS Code can serialize its resource authority with an encoded plus sign.
  // Use the browser's canonical form for both the URL and the prefix check.
  assetBase = new URL(assetBase).href;
  seedBase = new URL(seedBase).href;
  const entryUrl = new URL(WORKER_ENTRY, assetBase);
  let sourceInventory;

  function loadSources() {
    sourceInventory ??= (async () => {
      const bundle = await nativeFetch(new URL(WORKER_SOURCE_BUNDLE, assetBase).href);
      if (bundle.ok) {
        const entries = Object.entries(await bundle.json());
        return Object.fromEntries(entries.map(([path, source]) => [new URL(path, assetBase).href, source]));
      }
      if (bundle.status !== 404) throw new Error(`Could not load worker source bundle (${bundle.status})`);

      // An unpackaged checkout serves the original files individually.
      const load = async (path) => {
        const url = new URL(path, assetBase).href;
        const response = await nativeFetch(url);
        if (!response.ok) throw new Error(`Could not load worker script ${path} (${response.status})`);
        return [url, await response.text()];
      };
      const inventory = await load(WORKER_MODULES);
      const modules = workerModulePaths(inventory[1]);
      const entries = await Promise.all([
        WORKER_ENTRY, ...WORKER_BOOTSTRAP_ASSETS, ...modules,
      ].filter((path) => path !== WORKER_MODULES).map(load));
      return Object.fromEntries([inventory, ...entries]);
    })().catch((error) => {
      sourceInventory = undefined;
      throw error;
    });
    return sourceInventory;
  }

  return function Worker(script, options) {
    const url = new URL(script, assetBase);
    if (url.origin !== entryUrl.origin || url.pathname !== entryUrl.pathname) {
      return new NativeWorker(url, options);
    }

    const startup = new Blob([
      rebaseUrl.toString(), "\n", isWorkerResource.toString(), "\n(", startWorker.toString(), ")();",
    ], { type: "text/javascript" });
    const objectUrl = URL.createObjectURL(startup);
    const worker = new NativeWorker(objectUrl, options);
    const releaseStartup = () => URL.revokeObjectURL(objectUrl);
    worker.addEventListener("message", releaseStartup, { once: true });
    worker.addEventListener("error", releaseStartup, { once: true });
    const { port1, port2 } = new MessageChannel();
    const terminate = worker.terminate.bind(worker);
    let terminated = false;
    worker.terminate = () => {
      terminated = true;
      releaseStartup();
      port1.close();
      port2.close();
      terminate();
    };
    loadSources().then((sources) => {
      if (terminated) return;
      port1.onmessage = async ({ data: { id, url: resourceUrl } }) => {
        try {
          if (!isWorkerResource(resourceUrl, assetBase, seedBase)) throw new Error("Invalid extension resource URL");
          const response = await nativeFetch(resourceUrl);
          const body = [204, 205, 304].includes(response.status) ? null : await response.arrayBuffer();
          const headers = [...response.headers];
          const result = { id, status: response.status, statusText: response.statusText, headers, body };
          port1.postMessage(result, body ? [body] : []);
        } catch (error) {
          port1.postMessage({ id, error: String(error.message) });
        }
      };
      worker.postMessage({ kind: "vscode-worker-initialize", entry: url.href, assetBase, seedBase, sources }, [port2]);
    }).catch((error) => {
      if (!terminated) worker.dispatchEvent(new ErrorEvent("error", { message: error.message }));
    });
    return worker;
  };
}

// The injected inline script: Worker same-origin shim + `FormalAiDesktop`
// postMessage bridge. Returned without its surrounding `<script>` tag.
function bridgeShimSource(webRootUri, seedRootUri, status) {
  const assetBase = safeJson(`${webRootUri}/`);
  const seedBase = safeJson(`${seedRootUri}/`);
  const initialStatus = safeJson(status || {});
  return `(function () {
  "use strict";
  var ASSET_BASE = ${assetBase};
  var SEED_BASE = ${seedBase};
  var INITIAL_STATUS = ${initialStatus};
  var WORKER_ENTRY = ${safeJson(WORKER_ENTRY)};
  var WORKER_MODULES = ${safeJson(WORKER_MODULES)};
  var WORKER_SOURCE_BUNDLE = ${safeJson(WORKER_SOURCE_BUNDLE)};
  var WORKER_BOOTSTRAP_ASSETS = ${safeJson(WORKER_BOOTSTRAP_ASSETS)};

  ${workerModulePaths.toString()}
  ${rebaseUrl.toString()}
  ${isWorkerResource.toString()}
  ${startWorker.toString()}
  ${createWorkerShim.toString()}

  // --- Main-thread fetch rebasing ----------------------------------------
  // \`seed_loader.js\` runs on the main thread too (the chat UI hydrates the
  // concept / environment surfaces via \`FormalAiSeed.loadAll()\`), fetching
  // relative \`seed/*.lino\` paths. \`<base>\` alone would resolve those under the
  // web root; in a dev checkout the seeds live in data/seed instead, so we
  // rebase here.
  if (typeof window.fetch === "function") {
    var _nativeFetch = window.fetch.bind(window);
    window.fetch = function (input, init) {
      if (typeof input === "string") {
        return _nativeFetch(rebaseUrl(input, ASSET_BASE, SEED_BASE), init);
      }
      return _nativeFetch(input, init);
    };
  }

  if (typeof window.Worker === "function" && _nativeFetch) {
    window.Worker = createWorkerShim(window, _nativeFetch, ASSET_BASE, SEED_BASE);
  }

  // --- FormalAiDesktop postMessage bridge --------------------------------
  var vscode = typeof acquireVsCodeApi === "function" ? acquireVsCodeApi() : null;
  var pending = Object.create(null);
  var seq = 0;
  function call(method, payload) {
    if (!vscode) return Promise.reject(new Error("VS Code API unavailable"));
    var id = "rpc-" + (++seq);
    return new Promise(function (resolve, reject) {
      pending[id] = { resolve: resolve, reject: reject };
      vscode.postMessage({ type: ${safeJson(REQUEST_TYPE)}, id: id, method: method, payload: payload });
    });
  }
  window.addEventListener("message", function (event) {
    var data = event && event.data;
    if (!data || data.type !== ${safeJson(RESPONSE_TYPE)}) return;
    var entry = pending[data.id];
    if (!entry) return;
    delete pending[data.id];
    if (data.error) entry.reject(new Error(String(data.error)));
    else entry.resolve(data.result);
  });

  window.FormalAiDesktop = {
    getStatus: function () {
      return call("getStatus").catch(function () { return INITIAL_STATUS; });
    },
    openExternal: function (url) { return call("openExternal", url); },
    setToolGrants: function (grants) { return call("setToolGrants", grants); },
    invokeTool: function (request) { return call("invokeTool", request); },
    syncMemory: function (payload) { return call("syncMemory", payload); }
  };
})();`;
}

function buildWebviewHtml(options = {}) {
  const indexHtml = String(options.indexHtml || "");
  const webRootUri = String(options.webRootUri || "").replace(/\/+$/, "");
  const seedRootUri = String(options.seedRootUri || webRootUri).replace(/\/+$/, "");
  const cspSource = String(options.cspSource || "");
  const nonce = String(options.nonce || "");
  const status = options.status || {};
  const assetVersion = String(options.assetVersion || "");
  const appVersion = String(options.appVersion || "");
  const apiBase = String((status && status.apiBase) || "");

  let html = indexHtml;

  // 1. Substitute the build placeholders the deploy step normally fills in.
  html = html.split("__FORMAL_AI_ASSET_VERSION__").join(assetVersion);
  html = html.split("__FORMAL_AI_VERSION__").join(appVersion);

  // 2. Replace the app's relative base with the absolute resource base and CSP.
  html = html.replace(/<base\s+href=(?:"[^"]*"|'[^']*')\s*\/?>/gi, "");
  const csp = buildContentSecurityPolicy(cspSource, nonce, apiBase);
  const headInjection =
    `<base href="${webRootUri}/" />\n` +
    `    <meta http-equiv="Content-Security-Policy" content="${csp}" />`;
  html = html.replace(/<head(\s[^>]*)?>/i, (match) => `${match}\n    ${headInjection}`);

  // 3. Stamp the nonce on every existing <script> tag.
  html = html.replace(/<script\b/gi, `<script nonce="${nonce}"`);

  // 4. Inject the bridge + worker shim at the very top of <body>, so it runs
  //    before the app scripts at the bottom of the document.
  const shim = `<script nonce="${nonce}">\n${bridgeShimSource(webRootUri, seedRootUri, status)}\nwindow.FORMAL_AI_DEBUG_VIEW = ${Boolean(options.debuggerView)};\n</script>`;
  html = html.replace(/<body(\s[^>]*)?>/i, (match) => `${match}\n    ${shim}`);

  return html;
}

module.exports = {
  REQUEST_TYPE,
  RESPONSE_TYPE,
  WORKER_ENTRY,
  WORKER_MODULES,
  WORKER_SOURCE_BUNDLE,
  WORKER_BOOTSTRAP_ASSETS,
  workerModulePaths,
  buildContentSecurityPolicy,
  bridgeShimSource,
  buildWebviewHtml,
};
