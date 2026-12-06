#!/usr/bin/env node

import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { chromium } from 'playwright-core';
import { build, preview } from 'vite';

const VIEWPORT = { width: 1600, height: 900 };
const ROOT_DIR = path.resolve(import.meta.dirname, '..');
const OUTPUT_PATH = path.join(ROOT_DIR, 'docs', 'ui.png');

/** @type {readonly import('playwright-core').LaunchOptions[]} */
const DEFAULT_LAUNCH_ATTEMPTS = [{ channel: 'chrome' }, { channel: 'msedge' }, {}];

/** Try launch option sets in order until one succeeds. */
async function launchFirst(index = 0) {
  const options = DEFAULT_LAUNCH_ATTEMPTS[index];
  try {
    return await chromium.launch(options);
  } catch (err) {
    if (index + 1 < DEFAULT_LAUNCH_ATTEMPTS.length) {
      return launchFirst(index + 1);
    }
    const detail = err instanceof Error ? err.message : String(err);
    throw new Error(
      `Could not launch Chrome/Chromium (install Chrome, set BROWSER_PATH, or run \`yarn playwright-core install chromium\`): ${detail}`,
      { cause: err },
    );
  }
}

/** Launch a local Chromium-based browser, preferring system Chrome before bundled Playwright Chromium. */
function launchBrowser() {
  const explicitPath = process.env['BROWSER_PATH'];
  if (explicitPath !== undefined && explicitPath !== '') {
    return chromium.launch({ executablePath: explicitPath });
  }
  return launchFirst();
}

/** Build the production bundle, serve it locally, and capture `docs/ui.png` at 1600x900 light theme. */
async function updateScreenshot() {
  await mkdir(path.dirname(OUTPUT_PATH), { recursive: true });
  await build({ root: ROOT_DIR, logLevel: 'warn' });

  const server = await preview({
    root: ROOT_DIR,
    preview: { host: '127.0.0.1', port: 0, strictPort: false },
  });

  const url = server.resolvedUrls?.local[0];
  if (url === undefined) {
    server.httpServer.close();
    throw new Error('Vite preview did not report a local URL');
  }

  const browser = await launchBrowser();
  try {
    const context = await browser.newContext({
      viewport: VIEWPORT,
      colorScheme: 'light',
      deviceScaleFactor: 2,
    });
    const page = await context.newPage();
    await page.addInitScript(() => {
      window.localStorage.setItem('php-type-checker-theme', 'light');
    });
    await page.goto(url, { waitUntil: 'load' });
    await page.waitForSelector('#php-output code:not(.output-empty)');
    await page.evaluate(() => {
      document.querySelector('#site-footer-meta')?.remove();
      return document.fonts.ready;
    });
    await page.screenshot({ path: OUTPUT_PATH, fullPage: false });
    console.log(`Updated ${path.relative(ROOT_DIR, OUTPUT_PATH)}`);
  } finally {
    await browser.close();
    server.httpServer.close();
  }
}

await updateScreenshot();
