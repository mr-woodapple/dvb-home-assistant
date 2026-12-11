#!/usr/bin/env node
/**
 * Runs the browser-based tests in `tests/*.html` headlessly with Playwright.
 *
 * Usage: npm run test
 *
 * Prerequisites:
 *   npm install
 *   npx playwright install --only-shell chromium   (downloads the headless shell)
 */
import http from 'node:http';
import { promises as fs } from 'node:fs';
import { extname, join, normalize, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));

const contentTypes = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.map': 'application/json',
  '.json': 'application/json',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
};

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    const filePath = normalize(join(root, decodeURIComponent(url.pathname)));
    if (!filePath.startsWith(root)) {
      res.writeHead(403);
      return res.end('Forbidden');
    }
    const data = await fs.readFile(filePath);
    res.writeHead(200, { 'Content-Type': contentTypes[extname(filePath)] ?? 'application/octet-stream' });
    res.end(data);
  } catch {
    res.writeHead(404);
    res.end('Not found');
  }
});

async function runTest(browser, file, port) {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(`console: ${msg.text()}`);
  });
  try {
    await page.goto(`http://127.0.0.1:${port}/${file}`);
    let text = '';
    let done = false;
    for (let i = 0; i < 120; i++) {
      await page.waitForTimeout(250);
      text = await page.evaluate(() => document.querySelector('#results')?.textContent ?? '');
      if (text && text !== 'Running…') { done = true; break; }
    }
    if (!done) return { file, ok: false, summary: 'TIMEOUT: test did not finish within 30s', errors };
    const ok = text === 'PASS';
    return { file, ok, summary: text, errors };
  } catch (e) {
    return { file, ok: false, summary: `ERROR: ${e.message ?? e}`, errors };
  } finally {
    await page.close();
  }
}

const port = await new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server.address().port)));
console.log(`Serving ${root} on http://127.0.0.1:${port}`);

let exitCode = 0;
let browser;
try {
  browser = await chromium.launch();
  const testFiles = (await fs.readdir(join(root, 'tests')))
    .filter((name) => name.endsWith('.html'))
    .sort()
    .map((name) => `tests/${name}`);

  if (testFiles.length === 0) {
    console.error('No tests/*.html files found.');
    exitCode = 1;
  }

  for (const file of testFiles) {
    const result = await runTest(browser, file, port);
    if (result.ok) {
      console.log(`✔ ${file}: PASS`);
    } else {
      exitCode = 1;
      console.log(`✘ ${file}: ${result.summary}`);
      for (const e of result.errors) console.log(`    ${e}`);
    }
  }
} finally {
  if (browser) await browser.close();
  server.close();
}

process.exit(exitCode);
