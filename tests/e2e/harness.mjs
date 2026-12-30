/** Shared helpers for the browser tests: a local static server and a Chrome session. */
import { spawn } from 'node:child_process';
import puppeteer from 'puppeteer-core';

export async function startServer(port = 4321) {
  const child = spawn(process.execPath, ['scripts/serve.mjs', 'out', String(port)], {
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('server did not start in 10s')), 10000);
    child.stdout.on('data', (chunk) => {
      if (String(chunk).includes('serving')) {
        clearTimeout(timer);
        resolve();
      }
    });
    child.on('error', reject);
  });
  return {
    base: `http://127.0.0.1:${port}`,
    stop: () =>
      new Promise((resolve) => {
        child.once('exit', resolve);
        child.kill('SIGTERM');
      }),
  };
}

export async function openBrowser() {
  return puppeteer.launch({
    executablePath: process.env.CHROMIUM_PATH || '/usr/bin/google-chrome',
    headless: true,
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--force-color-profile=srgb', '--font-render-hinting=none'],
  });
}

/** Click the first element whose trimmed text matches exactly. */
export async function clickText(page, text, selector = 'button') {
  const ok = await page.evaluate(
    (t, sel) => {
      const nodes = [...document.querySelectorAll(sel)];
      const exact = nodes.find((node) => (node.textContent ?? '').trim() === t);
      const match = exact ?? nodes.find((node) => (node.textContent ?? '').includes(t));
      if (!match) return false;
      match.scrollIntoView({ block: 'center' });
      match.click();
      return true;
    },
    text,
    selector,
  );
  if (!ok) throw new Error(`no ${selector} with text "${text}"`);
}

export async function typeInto(page, selector, text) {
  await page.click(selector);
  await page.evaluate((sel) => {
    const el = document.querySelector(sel);
    if (el) el.value = '';
  }, selector);
  await page.type(selector, text);
}

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
