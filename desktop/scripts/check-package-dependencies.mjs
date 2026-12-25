import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
test("the packaged updater reuses only a matching existing download", async (t) => {
  const helperPath = require.resolve("electron-updater/out/DownloadedUpdateHelper.js");
  const { DownloadedUpdateHelper } = require(helperPath);
  const updaterRequire = createRequire(helperPath);
  assert.equal(updaterRequire("lodash.isequal/package.json").name, "lodash.isequalwith");
  const cache = await mkdtemp(join(tmpdir(), "formal-ai-update-"));
  t.after(() => rm(cache, { force: true, recursive: true }));
  const file = join(cache, "update.zip");
  await writeFile(file, "downloaded bytes");
  const update = { version: "0.213.0", releaseNotes: ["one", "two"] };
  const asset = { info: { sha512: "expected", size: 16 } };
  const helper = new DownloadedUpdateHelper(cache);
  const logger = { info() {}, warn() {} };
  await helper.setDownloadedFile(file, null, update, asset, "update.zip", false);

  assert.equal(await helper.validateDownloadedPath(file, structuredClone(update), structuredClone(asset), logger), file);
  assert.equal(await helper.validateDownloadedPath(file, { ...update, version: "0.214.0" }, asset, logger), null);
  assert.equal(await helper.validateDownloadedPath(file, { ...update, releaseNotes: ["two", "one"] }, asset, logger), null);
  assert.equal(await helper.validateDownloadedPath(file, update, { info: { ...asset.info, sha512: "changed" } }, logger), null);
  await rm(file);
  assert.equal(await helper.validateDownloadedPath(file, update, asset, logger), null);
});

test("the Windows installer removes tracked directories through native Node cleanup", async (t) => {
  const installerPath = require.resolve("electron-winstaller/lib/temp-utils.js");
  const installerRequire = createRequire(installerPath);
  const tempPath = installerRequire.resolve("temp");
  const tempRequire = createRequire(tempPath);
  assert.equal(tempRequire("rimraf/package.json").name, "@formal-ai/temp-rimraf-compat");

  const scratch = await mkdtemp(join(tmpdir(), "formal-ai-installer-"));
  t.after(() => rm(scratch, { force: true, recursive: true }));
  const temp = installerRequire("temp").track();
  const { createTempDir } = require(installerPath);
  const directory = await createTempDir({ dir: scratch, prefix: "async-" });
  const nested = join(directory, "nested");
  await mkdir(nested);
  await writeFile(join(nested, "payload"), "installer bytes");
  assert.deepEqual(await temp.cleanup(), { files: 0, dirs: 1 });
  await assert.rejects(stat(directory), { code: "ENOENT" });

  const output = execFileSync(process.execPath, ["-e", `
    const { mkdirSync, writeFileSync } = require("node:fs");
    const { join } = require("node:path");
    const { createTempDir } = require(process.argv[1]);
    createTempDir({ dir: process.argv[2], prefix: "exit-" }).then(directory => {
      const nested = join(directory, "nested");
      mkdirSync(nested);
      writeFileSync(join(nested, "payload"), "installer bytes");
      console.log(directory);
    }).catch(error => {
      console.error(error);
      process.exitCode = 1;
    });
  `, installerPath, scratch], { encoding: "utf8" }).trim();
  assert.match(output, /exit-[^/\\]+$/);
  await assert.rejects(stat(output), { code: "ENOENT" });
});

test("the packaged HTML parser exposes the complete selector adapter", () => {
  const $ = require("cheerio").load("<main><p>one</p><p>two</p></main>");
  assert.equal($("main > p:first-child").text(), "one");
  assert.equal($("p").last().is("p:last-child"), true);
});
