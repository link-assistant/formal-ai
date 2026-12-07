import { readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import workerAssets from "../src/lib/webview-html.cjs";

const {
  WORKER_ENTRY, WORKER_MODULES, WORKER_SOURCE_BUNDLE, WORKER_BOOTSTRAP_ASSETS, workerModulePaths,
} = workerAssets;

const workerOnlyBootstrap = [
  WORKER_MODULES,
  "worker-script-prerequisites.js",
  "worker-bootstrap-responses.js",
  "web-search-component.bundle.js",
];

export async function bundleWorkerSources(webRoot) {
  const inventory = await readFile(path.join(webRoot, WORKER_MODULES), "utf8");
  const modules = workerModulePaths(inventory);
  if (modules.some((asset) => typeof asset !== "string" || !asset.startsWith("worker/"))) {
    throw new Error("Generated worker inventory must identify scripts inside worker/");
  }
  const assets = [...new Set([WORKER_ENTRY, ...WORKER_BOOTSTRAP_ASSETS, ...modules])];
  const sources = {};
  for (const asset of assets) {
    if (!/^(?:worker\/)?[a-z0-9_.-]+\.js$/i.test(asset)) {
      throw new Error(`Invalid Webview worker script path: ${asset}`);
    }
    sources[asset] = await readFile(path.join(webRoot, asset), "utf8");
  }

  // Keep the exact classic-script sources together for one Webview fetch. The
  // worker still evaluates them individually in the shared loader's order.
  await writeFile(path.join(webRoot, WORKER_SOURCE_BUNDLE), JSON.stringify(sources));
  for (const asset of new Set([WORKER_ENTRY, ...modules, ...workerOnlyBootstrap])) {
    await rm(path.join(webRoot, asset));
  }
}
