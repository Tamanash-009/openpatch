#!/usr/bin/env node
/** Quick visual check: load the build, load the sample, screenshot desktop and mobile. */
import { mkdirSync } from 'node:fs';
import { clickText, openBrowser, sleep, startServer } from '../tests/e2e/harness.mjs';

const out = 'screenshots';
mkdirSync(out, { recursive: true });

const server = await startServer(4321);
const browser = await openBrowser();
const page = await browser.newPage();
const errors = [];
page.on('console', (msg) => {
  if (msg.type() === 'error') errors.push(msg.text());
});
page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));

await page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1 });
await page.goto(server.base, { waitUntil: 'networkidle0' });
await page.screenshot({ path: `${out}/check-empty.png` });

await clickText(page, 'Load synthetic sample');
await page.waitForSelector('.diff-row', { timeout: 20000 });
await sleep(500);
await page.screenshot({ path: `${out}/check-loaded.png` });

await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2 });
await sleep(400);
await page.screenshot({ path: `${out}/check-mobile.png` });

const metrics = await page.evaluate(() => ({
  scrollWidth: document.documentElement.scrollWidth,
  clientWidth: document.documentElement.clientWidth,
  rows: document.querySelectorAll('.diff-row').length,
  prompts: document.querySelectorAll('.prompt-card').length,
  files: document.querySelectorAll('.file-item').length,
}));
console.log('console errors:', errors.length ? errors : 'none');
console.log(metrics);
await browser.close();
await server.stop();
