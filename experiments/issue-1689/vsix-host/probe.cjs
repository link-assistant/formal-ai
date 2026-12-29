"use strict";

const assert = require("node:assert/strict");
const vscode = require("vscode");

exports.run = async function run() {
  const expectedVersion = process.env.FORMAL_AI_VSIX_EXPECTED_VERSION;
  assert.ok(expectedVersion, "Set FORMAL_AI_VSIX_EXPECTED_VERSION to the installed package version");
  const extension = vscode.extensions.getExtension("link-assistant.formal-ai-vscode");
  assert.ok(extension, "Install the Formal AI VSIX before running this probe");
  assert.equal(extension.packageJSON.version, expectedVersion);
  assert.equal(extension.packageJSON.main, "./src/extension.node.cjs");

  const api = await extension.activate();
  assert.equal(extension.isActive, true);
  assert.equal(api.getStatus().mode, "in-process");
  assert.equal(api.getStatus().toolCallPolicy, "explicit-permission");
  assert.equal(api.isServerRunning(), false);

  const commands = await vscode.commands.getCommands();
  assert.ok(commands.includes("formal-ai.chatView.focus"));
  await vscode.commands.executeCommand("formal-ai.openChat");
  console.log(`VSCODE_VSIX_HOST_OK ${vscode.version} ${extension.id} ${expectedVersion}`);
};
