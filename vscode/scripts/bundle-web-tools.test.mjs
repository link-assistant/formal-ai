import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

import { bundleWebTools } from "./bundle-web-tools.mjs";

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const vscodeDir = path.resolve(scriptDir, "..");
const repoRoot = path.resolve(vscodeDir, "..");
const require = createRequire(import.meta.url);

// Issue #1014: exercise the package's real dependency graph. Source-only smoke
// checks missed Playwright's optional chromium-bidi imports and let VSIX
// packaging fail only after the dependency update reached CI.
test("desktop web tools can be bundled for the VSIX", async () => {
  const outputDir = fs.mkdtempSync(path.join(os.tmpdir(), "formal-ai-vsix-bundle-"));
  const outfile = path.join(outputDir, "web-tools.cjs");
  try {
    await assert.doesNotReject(() =>
      bundleWebTools({
        entryPoint: path.join(repoRoot, "desktop", "lib", "web-tools.cjs"),
        outfile,
        nodeModulesDir: path.join(vscodeDir, "node_modules"),
      }),
    );
    assert.ok(fs.statSync(outfile).size > 0, "bundle must not be empty");
    assert.doesNotThrow(() => require(outfile), "bundle must load in Node");
    const bundle = fs.readFileSync(outfile, "utf8");
    assert.match(bundle, /import\("playwright"\)/);
    assert.doesNotMatch(bundle, /chromium-bidi\/lib\/cjs/);
  } finally {
    fs.rmSync(outputDir, { recursive: true, force: true });
  }
});

test("the locked Cheerio decoder accepts a non-UTF-8 buffer and stream", async () => {
  const { decodeStream, loadBuffer } = require("cheerio");
  const html = Buffer.from("<main>caf\xe9</main>", "latin1");
  assert.equal(loadBuffer(html)("main").text(), "café");

  const decoded = await new Promise((resolve, reject) => {
    const stream = decodeStream({}, (error, $) => {
      if (error) reject(error);
      else resolve($);
    });
    stream.on("error", reject);
    stream.write(html.subarray(0, 9));
    stream.end(html.subarray(9));
  });
  assert.equal(decoded("main").text(), "café");
});

test("fetch-blob rejects changed files with the native DOMException", async () => {
  const { blobFrom } = await import("fetch-blob/from.js");
  assert.equal(require("node-domexception/package.json").name, "@formal-ai/node-domexception-compat");
  assert.equal(require("node-domexception"), globalThis.DOMException);
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "formal-ai-blob-"));
  const file = path.join(tempDir, "data.txt");
  try {
    fs.writeFileSync(file, "content");
    const blob = await blobFrom(file);
    assert.equal(await blob.text(), "content");
    const later = new Date(Date.now() + 10_000);
    fs.utimesSync(file, later, later);
    await assert.rejects(() => blob.text(), (error) =>
      error instanceof DOMException && error.name === "NotReadableError",
    );
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});
