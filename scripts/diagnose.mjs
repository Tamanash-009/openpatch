#!/usr/bin/env node
import { openBrowser, sleep, startServer } from '../tests/e2e/harness.mjs';
const server = await startServer(4322);
const browser = await openBrowser();
const page = await browser.newPage();
await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 1 });
await page.goto(server.base, { waitUntil: 'networkidle0' });
const emptyOverflow = await page.evaluate(() => {
  const docW = document.documentElement.clientWidth;
  return [...document.querySelectorAll('*')]
    .map((el) => ({ tag: el.tagName.toLowerCase(), cls: el.className && String(el.className).slice(0, 40), right: Math.round(el.getBoundingClientRect().right), w: Math.round(el.getBoundingClientRect().width) }))
    .filter((item) => item.right > docW + 1)
    .slice(0, 12);
});
console.log('empty state overflow:', emptyOverflow);
await page.evaluate(() => {
  const b = [...document.querySelectorAll('button')].find((n) => n.textContent.trim() === 'Load synthetic sample');
  b.click();
});
await page.waitForSelector('.diff-row');
await sleep(400);
const loaded = await page.evaluate(() => ({
  docW: document.documentElement.clientWidth,
  scrollW: document.documentElement.scrollWidth,
  overflow: [...document.querySelectorAll('*')]
    .map((el) => ({ tag: el.tagName.toLowerCase(), cls: String(el.className).slice(0, 40), right: Math.round(el.getBoundingClientRect().right) }))
    .filter((item) => item.right > document.documentElement.clientWidth + 1)
    .slice(0, 12),
  marks: [...document.querySelectorAll('.diff-row[data-kind="add"] .mark')].slice(0, 3).map((n) => n.textContent),
}));
console.log('loaded:', JSON.stringify(loaded, null, 1));
await browser.close();
await server.stop();
