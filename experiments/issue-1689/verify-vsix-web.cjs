#!/usr/bin/env node
// Serve the extracted extension/dist-web directory on loopback before running.
// The browser and its Playwright driver are both loaded from the archived VSIX.
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { createRequire } = require('node:module');
const { join, resolve } = require('node:path');

async function main() {
  const [unpackedExtension, url] = process.argv.slice(2);
  assert.ok(unpackedExtension && url, 'Pass the extracted extension directory and its loopback URL');
  const extension = resolve(unpackedExtension);
  const origin = new URL(url).origin;
  assert.equal(new URL(origin).hostname, '127.0.0.1');
  const { chromium } = createRequire(join(extension, 'package.json'))('playwright');
  const runtime = join(extension, 'browser-runtime');
  const executablePath = join(runtime, readFileSync(join(runtime, 'executable-path.txt'), 'utf8').trim());
  const browser = await chromium.launch({ executablePath, timeout: 15_000, args: ['--disable-background-networking'] });
  try {
    console.log('Packaged Chromium', browser.version());
    const context = await browser.newContext({ serviceWorkers: 'block' });
    await context.route('**/*', route =>
      route.request().url().startsWith(`${origin}/`) ? route.continue() : route.abort());
    const page = await context.newPage();
    page.on('pageerror', error => console.error(error.message));
    await page.addInitScript(() => window.localStorage.setItem(
      'formal-ai.preferences.v1',
      'demo_preferences\n  demoMode "off"\n  diagnosticsMode "on"\n  uiLanguage "en"\n  greetingVariations "off"',
    ));
    assert.equal((await page.goto(`${origin}/app/`, { timeout: 15_000 })).status(), 200);
    await page.waitForFunction(
      () => document.querySelector('.status')?.textContent.includes('wasm worker'),
      null, { timeout: 30_000 },
    );
    const input = page.getByTestId('chat-composer-input');
    const messages = page.getByTestId('chat-message');
    for (const [greeting, reply] of [['Hello', 'Hi, how may I help you?'], ['Привет', 'Здравствуйте! Чем могу помочь?']]) {
      await input.fill(greeting, { timeout: 10_000 });
      await page.getByTestId('chat-composer-submit').click({ timeout: 10_000 });
      await messages.last().getByText(reply, { exact: true }).waitFor({ timeout: 15_000 });
      console.log(greeting, '→', reply);
    }
    assert.match(await page.locator('.status').textContent(), /wasm worker/u);
    console.log('Packaged worker answered via WASM with only loopback requests allowed');
  } finally {
    await browser.close();
  }
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
