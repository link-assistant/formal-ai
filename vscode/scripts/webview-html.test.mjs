import assert from "node:assert/strict";
import { test } from "node:test";
import { createRequire } from "node:module";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { runInNewContext } from "node:vm";
import { MessageChannel } from "node:worker_threads";
import { bundleWorkerSources } from "./bundle-worker-sources.mjs";

const require = createRequire(import.meta.url);
const {
  buildWebviewHtml,
  buildContentSecurityPolicy,
  bridgeShimSource,
  REQUEST_TYPE,
  RESPONSE_TYPE,
  WORKER_BOOTSTRAP_ASSETS,
  WORKER_ENTRY,
  WORKER_MODULES,
  WORKER_SOURCE_BUNDLE,
} = require("../src/lib/webview-html.cjs");

// A miniature stand-in for js/app/index.html with the same placeholders and
// script shape, so the builder can be tested without reading the real file.
const SAMPLE_INDEX = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="formal-ai-version" content="__FORMAL_AI_VERSION__" />
    <link rel="stylesheet" href="styles.css?v=__FORMAL_AI_ASSET_VERSION__" />
  </head>
  <body>
    <div id="root"></div>
    <script src="vendor.bundle.js?v=__FORMAL_AI_ASSET_VERSION__"></script>
    <script>
      window.FORMAL_AI_ASSET_VERSION = "__FORMAL_AI_ASSET_VERSION__";
    </script>
    <script src="app.js?v=__FORMAL_AI_ASSET_VERSION__"></script>
  </body>
</html>`;

function build(overrides = {}) {
  return buildWebviewHtml({
    indexHtml: SAMPLE_INDEX,
    webRootUri: "https://res.example/web",
    seedRootUri: "https://res.example/data/seed",
    cspSource: "https://res.example",
    nonce: "NONCE123",
    assetVersion: "0.154.0",
    appVersion: "0.154.0",
    status: { shell: "VS Code", mode: "in-process" },
    ...overrides,
  });
}

test("buildWebviewHtml substitutes both version placeholders", () => {
  const html = build();
  assert.ok(!html.includes("__FORMAL_AI_ASSET_VERSION__"), "asset version placeholder remains");
  assert.ok(!html.includes("__FORMAL_AI_VERSION__"), "app version placeholder remains");
  assert.ok(html.includes("styles.css?v=0.154.0"));
});

test("buildWebviewHtml injects a <base> pointing at the resource root", () => {
  const html = build();
  assert.match(html, /<base href="https:\/\/res\.example\/web\/" \/>/);
});

test("buildWebviewHtml injects a strict CSP carrying the nonce and resource origin", () => {
  const html = build();
  assert.match(html, /Content-Security-Policy/);
  assert.match(html, /default-src 'none'/);
  assert.match(html, /script-src 'nonce-NONCE123' 'wasm-unsafe-eval' https:\/\/res\.example blob:/);
  assert.match(html, /worker-src https:\/\/res\.example blob:/);
});

test("buildWebviewHtml stamps the nonce on every script tag", () => {
  const html = build();
  const scripts = html.match(/<script\b/g) || [];
  const nonced = html.match(/<script nonce="NONCE123"/g) || [];
  // 3 app scripts (vendor, inline, app) + 1 injected shim = 4, all nonced.
  assert.equal(scripts.length, nonced.length);
  assert.equal(scripts.length, 4);
});

test("buildWebviewHtml injects the FormalAiDesktop bridge shim at the top of body", () => {
  const html = build();
  assert.ok(html.includes("window.FormalAiDesktop"));
  assert.ok(html.includes("acquireVsCodeApi"));
  const bodyIndex = html.indexOf("<body>");
  const shimIndex = html.indexOf("window.FormalAiDesktop");
  const appIndex = html.indexOf("app.js");
  assert.ok(bodyIndex < shimIndex && shimIndex < appIndex, "shim must run before app.js");
});

test("the shim overrides Worker to bridge the same-origin constraint", () => {
  const html = build();
  assert.ok(html.includes("window.Worker = createWorkerShim("));
  assert.ok(html.includes("importScripts"));
  assert.ok(html.includes("URL.createObjectURL"));
});

test("the shim carries the asset and seed bases plus the initial status", () => {
  const shim = bridgeShimSource(
    "https://res.example/web",
    "https://res.example/data/seed",
    { shell: "VS Code", mode: "server" },
  );
  assert.ok(shim.includes("https://res.example/web/"));
  assert.ok(shim.includes("https://res.example/data/seed/"));
  assert.ok(shim.includes('"shell":"VS Code"'));
  assert.ok(shim.includes(REQUEST_TYPE));
  assert.ok(shim.includes(RESPONSE_TYPE));
});

test("the VSIX worker bundle preserves exact sources and keeps shared and binary assets", async (t) => {
  const root = await mkdtemp(path.join(tmpdir(), "vscode-worker-"));
  t.after(() => rm(root, { force: true, recursive: true }));
  await mkdir(path.join(root, "worker"));
  const sources = Object.fromEntries([...WORKER_BOOTSTRAP_ASSETS, WORKER_ENTRY, "worker/extra.js"].map((name) => [name, `// ${name}\n// café\n`]));
  sources[WORKER_MODULES] = 'self.FORMAL_AI_WORKER_MODULES = Object.freeze(["worker/extra.js",\n]);';
  for (const [name, source] of Object.entries(sources)) {
    await writeFile(path.join(root, name), source);
  }
  const wasm = Buffer.from([0, 97, 115, 109]);
  await writeFile(path.join(root, "formal_ai_worker.wasm"), wasm);
  await bundleWorkerSources(root);
  assert.deepEqual(JSON.parse(await readFile(path.join(root, WORKER_SOURCE_BUNDLE), "utf8")), sources);
  for (const name of [WORKER_ENTRY, WORKER_MODULES, "worker/extra.js", "web-search-component.bundle.js"]) {
    await assert.rejects(readFile(path.join(root, name)), { code: "ENOENT" });
  }
  assert.equal(await readFile(path.join(root, "seed_loader.js"), "utf8"), sources["seed_loader.js"]);
  assert.deepEqual(await readFile(path.join(root, "formal_ai_worker.wasm")), wasm);
});

async function checkWorkerTransport(bundled) {
  const assetBase = "https://file%2B.vscode-resource.example/web";
  const seedBase = "https://file%2B.vscode-resource.example/data/seed";
  const asset = new URL(assetBase).href;
  const seed = new URL(seedBase).href;
  const pageFetches = [];
  const imports = [];
  const externalFetches = [];
  const replayed = [];
  const blobs = new Map();
  let nextBlob = 0;
  let startup;
  let workerMessage;
  let resolveStartup;
  const initialized = new Promise((resolve) => { resolveStartup = resolve; });
  class BrowserURL extends URL {
    static createObjectURL(blob) {
      const url = `blob:worker-${++nextBlob}`;
      blobs.set(url, blob);
      return url;
    }
    static revokeObjectURL() {}
  }
  const window = {
    Worker: class {
      constructor(url) { startup = blobs.get(url); }
      postMessage(data, ports) { resolveStartup({ data, ports }); }
      addEventListener() {}
      terminate() {}
    },
    fetch: async (url) => {
      pageFetches.push(url);
      if (url.endsWith("/worker-sources.json")) {
        return bundled ? Response.json({
          "worker/formal_ai_worker.js": `${asset}/worker/formal_ai_worker.js`,
          "worker/extra.js": `${asset}/worker/extra.js`,
        }) : new Response(null, { status: 404 });
      }
      if (url.endsWith("/worker-modules.js")) {
        return new Response('self.FORMAL_AI_WORKER_MODULES = Object.freeze(["worker/extra.js",\n]);');
      }
      if (url.endsWith("/absent.lino")) return new Response("not found", { status: 404 });
      return new Response(url);
    },
    addEventListener() {},
  };
  runInNewContext(bridgeShimSource(assetBase, seedBase, {}), { window, URL: BrowserURL, Blob, MessageChannel });
  await window.fetch("seed/cnl-output.lino?v=1");
  await window.fetch("styles/chat.css");
  await window.fetch("https://other.example/resource");
  const pageWorker = new window.Worker("worker/formal_ai_worker.js?v=1");
  const worker = {
    URL: BrowserURL, Blob, Response, MessageEvent,
    addEventListener: (_type, callback) => { workerMessage = callback; },
    removeEventListener() {},
    dispatchEvent: (event) => replayed.push(event.data),
    importScripts: (url) => imports.push(blobs.get(url)),
    fetch: (url) => externalFetches.push(url),
  };
  worker.self = worker;
  const control = await initialized;
  try {
    runInNewContext(await startup.text(), worker);
    const queued = { kind: "context" };
    workerMessage({ data: queued, ports: [] });
    workerMessage(control);
    worker.importScripts("worker/extra.js?v=1");
    assert.deepEqual(await Promise.all(imports.map((blob) => blob.text())), [
      `${asset}/worker/formal_ai_worker.js`, `${asset}/worker/extra.js`,
    ]);
    assert.deepEqual(replayed, [queued]);
    const seedsAndWasm = await Promise.all([
      worker.fetch("seed/cnl-output.lino?v=1"),
      worker.fetch("seed/lexicon/words.lino"),
      worker.fetch("formal_ai_worker.wasm"),
    ]);
    assert.deepEqual(await Promise.all(seedsAndWasm.map((response) => response.text())), [
      `${seed}/cnl-output.lino?v=1`, `${seed}/lexicon/words.lino`, `${asset}/formal_ai_worker.wasm`,
    ]);
    assert.equal((await worker.fetch("seed/absent.lino")).status, 404);
    worker.fetch("https://other.example/resource");
    assert.deepEqual(externalFetches, ["https://other.example/resource"]);
    assert.deepEqual(pageFetches.slice(0, 3), [
      `${seed}/cnl-output.lino?v=1`, `${asset}/styles/chat.css`, "https://other.example/resource",
    ]);
    assert.equal(pageFetches.includes(`${asset}/worker-modules.js`), !bundled);
  } finally {
    control.ports[0].close();
    pageWorker.terminate();
  }
}

test("the Webview loads development worker scripts and proxies local seed and WASM fetches", () => checkWorkerTransport(false));
test("the Webview loads bundled worker scripts and proxies local seed and WASM fetches", () => checkWorkerTransport(true));

test("buildContentSecurityPolicy adds the local apiBase to connect-src in server mode", () => {
  const csp = buildContentSecurityPolicy("https://res.example", "N", "http://127.0.0.1:18080");
  assert.match(csp, /connect-src [^;]*http:\/\/127\.0\.0\.1:18080/);
});

test("buildWebviewHtml threads apiBase from status into the CSP", () => {
  const html = build({ status: { shell: "VS Code", apiBase: "http://127.0.0.1:18080" } });
  assert.match(html, /connect-src [^"]*http:\/\/127\.0\.0\.1:18080/);
});

test("safeJson cannot break out of the script tag", () => {
  // A status field containing </script> must be escaped so it cannot close the
  // injected inline script early.
  const shim = bridgeShimSource("https://res.example/web", "https://res.example/web", {
    note: "</script><img src=x onerror=alert(1)>",
  });
  assert.ok(!shim.includes("</script>"), "raw </script> must be escaped inside the shim");
});
