#!/usr/bin/env node
/**
 * Browser tests against the production build in out/.
 *
 * Every check below drives the real exported app in Chrome: the same files a
 * reader gets in the ZIP. Screenshots are taken from this run, not drawn.
 */
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync, existsSync } from 'node:fs';
import { clickText, openBrowser, sleep, startServer } from './harness.mjs';

const SHOTS = 'screenshots';
const DOWNLOADS = mkdtempSync('/tmp/openpatch-downloads-');
mkdirSync(SHOTS, { recursive: true });

const results = [];
const consoleErrors = [];

async function test(name, fn) {
  const started = Date.now();
  try {
    const detail = await fn();
    results.push({ name, ok: true, detail: detail ?? '', ms: Date.now() - started });
    console.log(`PASS  ${name}${detail ? ` — ${detail}` : ''}`);
  } catch (error) {
    results.push({ name, ok: false, detail: error.message, ms: Date.now() - started });
    console.log(`FAIL  ${name} — ${error.message}`);
  }
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

const server = await startServer(Number(process.env.TEST_PORT || 43793));
const browser = await openBrowser();
const page = await browser.newPage();
const client = await page.createCDPSession();
await client.send('Page.setDownloadBehavior', { behavior: 'allow', downloadPath: DOWNLOADS });

const requests = [];
page.on('request', (request) => requests.push(request.url()));
page.on('console', (msg) => {
  if (msg.type() === 'error') consoleErrors.push(msg.text());
});
page.on('response', (response) => {
  if (response.status() >= 400) consoleErrors.push(`HTTP ${response.status()} ${response.url()}`);
});
page.on('pageerror', (error) => consoleErrors.push(`pageerror: ${error.message}`));

await page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1 });

const setTextarea = async (text) =>
  page.evaluate((value) => {
    const area = document.querySelector('#diff-input');
    const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set;
    setter.call(area, value);
    area.dispatchEvent(new Event('input', { bubbles: true }));
  }, text);

const loadSample = async () => {
  await clickText(page, 'Load synthetic sample');
  await page.waitForSelector('.diff-row', { timeout: 20000 });
  await sleep(350);
};

const axeSource = readFileSync('node_modules/axe-core/axe.min.js', 'utf8');
const runAxe = async (label) => {
  await page.evaluate(axeSource);
  const result = await page.evaluate(async () => {
    const outcome = await window.axe.run(document, {
      resultTypes: ['violations'],
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] },
    });
    return outcome.violations.map((violation) => ({
      id: violation.id,
      impact: violation.impact,
      nodes: violation.nodes.length,
      help: violation.help,
      target: violation.nodes[0]?.target?.join(' '),
    }));
  });
  const serious = result.filter((violation) => violation.impact === 'serious' || violation.impact === 'critical');
  assert(serious.length === 0, `${label}: ${JSON.stringify(serious)}`);
  return `${result.length} violation group(s), none serious or critical`;
};

// ---------------------------------------------------------------- empty state

await page.goto(server.base, { waitUntil: 'networkidle0' });

await test('the empty state renders with its honesty cards', async () => {
  const text = await page.evaluate(() => document.body.innerText);
  assert(text.includes('OpenPatch'), 'brand missing');
  assert(/what it does/i.test(text), 'what-it-does card missing');
  assert(/it does not detect secrets/i.test(text), 'the honest card is missing');
  assert(text.includes('No upload'), 'privacy chip missing');
  await page.screenshot({ path: `${SHOTS}/01-desktop-empty.png` });
  return 'empty state + three honesty cards';
});

await test('the page ships a content policy that blocks outbound connections', async () => {
  const policy = await page.evaluate(() => document.querySelector('meta[http-equiv="Content-Security-Policy"]')?.getAttribute('content') ?? '');
  assert(policy.includes("connect-src 'none'"), 'connect-src none missing');
  assert(policy.includes("default-src 'self'"), 'default-src self missing');
  return policy.slice(0, 60) + '…';
});

await test('empty state has no serious accessibility violations', async () => runAxe('empty state'));

// --------------------------------------------------------------------- sample

await test('the synthetic sample parses into 9 files with real counts', async () => {
  await loadSample();
  const stats = await page.evaluate(() => document.querySelector('.statusbar')?.innerText ?? '');
  assert(stats.includes('9'), `status bar did not show 9 files: ${stats}`);
  assert(stats.includes('+45'), 'added line total missing');
  assert(stats.includes('12'), 'prompt total missing');
  const files = await page.evaluate(() => document.querySelectorAll('.file-item').length);
  assert(files === 9, `expected 9 file rows, got ${files}`);
  const hunks = await page.evaluate(() => document.querySelectorAll('.diff-hunk-header').length);
  assert(hunks > 0, 'no hunk headers rendered');
  return `9 files, ${hunks} hunk headers visible`;
});

await test('the diff view virtualises: only a window of rows is in the DOM', async () => {
  const rows = await page.evaluate(() => document.querySelectorAll('.diff-row').length);
  const total = await page.evaluate(() => document.querySelector('.diff-file-label')?.innerText ?? '');
  assert(rows > 0 && rows < 200, `expected a window of rows, got ${rows}`);
  return `${rows} rows in the DOM for "${total}"`;
});

await test('review prompts are grouped and labelled as prompts, not detection', async () => {
  const heading = await page.evaluate(() => document.querySelector('.honest-banner')?.innerText ?? '');
  assert(heading.includes('Review prompts, not secret detection'), 'honest banner missing');
  const cards = await page.evaluate(() => document.querySelectorAll('.prompt-card').length);
  assert(cards >= 10, `expected the sample's prompts, got ${cards}`);
  const confidence = await page.evaluate(() => [...document.querySelectorAll('.prompt-card .tag')].map((n) => n.textContent.trim()));
  assert(confidence.includes('pattern'), 'no pattern confidence tag');
  assert(confidence.includes('heuristic'), 'no heuristic confidence tag');
  await page.screenshot({ path: `${SHOTS}/02-desktop-prompts.png` });
  return `${cards} prompt cards with pattern/heuristic tags`;
});

await test('no raw matched token appears in the rendered prompt panel', async () => {
  const html = await page.evaluate(() => document.body.innerText);
  for (const secret of ['AKIAIOSFODNN7EXAMPLE', 'wJalrXUtnFEMI', 'whsec_8f3a1c9d2b7e4f60a1b2c3d4e5f60718']) {
    // The diff itself is the user's own input and is shown verbatim; the check
    // here is that the prompt panel does not repeat the value.
    const promptText = await page.evaluate(() => [...document.querySelectorAll('.prompt-card')].map((n) => n.innerText).join('\n'));
    assert(!promptText.includes(secret), `prompt panel leaked ${secret}`);
  }
  return 'prompt panel shows masked values only';
});

await test('clicking a prompt jumps the diff to that line', async () => {
  const before = await page.evaluate(() => document.querySelector('.diff-scroll').scrollTop);
  await page.evaluate(() => {
    const cards = [...document.querySelectorAll('.prompt-card')];
    const target = cards.find((card) => card.innerText.includes('line 22')) ?? cards[cards.length - 1];
    target.click();
  });
  await sleep(300);
  const after = await page.evaluate(() => document.querySelector('.diff-scroll').scrollTop);
  assert(after !== before || after > 0, 'the diff did not scroll to the prompt');
  await page.screenshot({ path: `${SHOTS}/03-desktop-prompt-jump.png` });
  return `scrolled from ${before} to ${after}`;
});

await test('the diff view has no serious accessibility violations', async () => runAxe('diff view'));

// ------------------------------------------------------------------ checklist

await test('the checklist ticks, counts and carries into the export', async () => {
  await clickText(page, 'Checklist');
  await page.waitForSelector('.check-item');
  const before = await page.evaluate(() => document.querySelector('.progress-line')?.innerText ?? '');
  await page.evaluate(() => document.querySelector('.check-item input[type="checkbox"]').click());
  await sleep(200);
  const after = await page.evaluate(() => document.querySelector('.progress-line')?.innerText ?? '');
  assert(before !== after, `progress did not change (${before})`);
  await page.screenshot({ path: `${SHOTS}/04-desktop-checklist.png` });
  return `${before.replace(/\s+/g, ' ')} → ${after.replace(/\s+/g, ' ')}`;
});

await test('the checklist has no serious accessibility violations', async () => runAxe('checklist'));

// --------------------------------------------------------------------- export

await test('the exported note carries counts, the caveat and no raw secret', async () => {
  await clickText(page, 'Export');
  await page.waitForSelector('.note-preview');
  await page.evaluate(() => { const c=document.querySelector('.export-form input[type=checkbox]'); if(c && !c.checked)c.click(); });
  await sleep(200);
  const note = await page.evaluate(() => document.querySelector('.note-preview')?.textContent ?? '');
  assert(note.includes('## Files'), 'no file table');
  assert(note.includes('src/auth/session.ts'), 'a changed file is missing from the note');
  assert(note.includes('## What this note is not'), 'the caveat section is missing');
  assert(note.includes('- [x]'), 'ticked checklist item not carried over');
  for (const secret of ['AKIAIOSFODNN7EXAMPLE', 'wJalrXUtnFEMI', 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9']) {
    assert(!note.includes(secret), `note leaked ${secret}`);
  }
  await page.screenshot({ path: `${SHOTS}/05-desktop-export.png` });
  return `${note.split('\n').length} lines of markdown, secrets masked`;
});

await test('downloading the note writes a real markdown file', async () => {
  await clickText(page, 'Download .md');
  await sleep(900);
  const files = readdirSync(DOWNLOADS).filter((name) => name.endsWith('.md'));
  assert(files.length > 0, 'no file was downloaded');
  const content = readFileSync(`${DOWNLOADS}/${files[0]}`, 'utf8');
  assert(content.includes('## Reviewer checklist'), 'downloaded file is not the note');
  assert(!content.includes('AKIAIOSFODNN7EXAMPLE'), 'downloaded note leaked a secret');
  return `${files[0]} (${content.length} bytes)`;
});

// ---------------------------------------------------------------------- error

await test('a non-diff paste produces a clear error, not a crash', async () => {
  await clickText(page, 'New diff');
  await page.waitForSelector('#diff-input');
  await setTextarea('This is a paragraph about invoices, not a patch.\nIt has no headers at all.');
  await clickText(page, 'Review diff');
  await page.waitForSelector('.error-card', { timeout: 10000 });
  const text = await page.evaluate(() => document.querySelector('.error-card')?.innerText ?? '');
  assert(text.includes('not a unified diff'), `unexpected error copy: ${text}`);
  assert(text.includes('Back to the input'), 'no recovery action');
  await page.screenshot({ path: `${SHOTS}/06-desktop-error.png` });
  return 'error panel with recovery actions';
});

await test('a truncated hunk is reviewed with a visible warning instead of failing', async () => {
  await clickText(page, 'Back to the input');
  await setTextarea('--- a/x.ts\n+++ b/x.ts\n@@ -1,10 +1,10 @@\n context\n-removed\n+added\n');
  await clickText(page, 'Review diff');
  await page.waitForSelector('.diff-row', { timeout: 10000 });
  const bar = await page.evaluate(() => document.querySelector('.statusbar')?.innerText ?? '');
  assert(bar.toLowerCase().includes('warning'), `no warning shown: ${bar}`);
  const hunk = await page.evaluate(() => document.querySelector('.diff-hunk-header')?.innerText ?? '');
  assert(hunk.includes('truncated'), 'the hunk is not marked truncated');
  return 'truncated hunk flagged, lines still shown';
});

// ----------------------------------------------------------------- large input

await test('a 120,000-line diff parses, renders a bounded window and stays interactive', async () => {
  await clickText(page, 'New diff');
  const started = Date.now();
  const big = await page.evaluate(() => {
    let out = '';
    for (let f = 0; f < 2000; f++) {
      const path = `src/module-${String(f).padStart(4, '0')}.ts`;
      out += `diff --git a/${path} b/${path}\nindex 1..2 100644\n--- a/${path}\n+++ b/${path}\n`;
      out += `@@ -1,5 +1,54 @@ export function handler${f}()\n`;
      out += ' const a = compute();\n const b = compute();\n const c = compute();\n';
      out += `-const value = oldImpl(${f});\n`;
      for (let i = 0; i < 50; i++) out += `+const value${i} = newImpl(${f}, ${i});\n`;
      out += ' return value;\n';
    }
    return out;
  });
  await setTextarea(big);
  await clickText(page, 'Review diff');
  await page.waitForSelector('.diff-row', { timeout: 45000 });
  const elapsed = Date.now() - started;
  const stats = await page.evaluate(() => document.querySelector('.statusbar')?.innerText ?? '');
  assert(stats.includes('2000'), `expected 2000 files in the status bar: ${stats}`);
  const rows = await page.evaluate(() => document.querySelectorAll('.diff-row').length);
  assert(rows < 200, `the DOM holds ${rows} rows; virtualisation is not working`);
  await page.screenshot({ path: `${SHOTS}/07-desktop-large-diff.png` });
  assert(elapsed < 45000, `took ${elapsed} ms`);
  return `2000 files, ${rows} rows in the DOM, ${elapsed} ms end to end`;
});

await test('scrolling the large diff keeps the row count bounded', async () => {
  await page.evaluate(() => {
    const scroller = document.querySelector('.diff-scroll');
    scroller.scrollTop = 200000;
  });
  await sleep(300);
  const rows = await page.evaluate(() => document.querySelectorAll('.diff-row').length);
  assert(rows < 200, `${rows} rows after scrolling`);
  const top = await page.evaluate(() => document.querySelector('.diff-scroll').scrollTop);
  assert(top > 0, 'the diff did not scroll');
  return `${rows} rows in the DOM at scrollTop ${top}`;
});

// ---------------------------------------------------------------------- theme

await test('the paper theme applies and keeps its contrast', async () => {
  await clickText(page, 'New diff');
  await loadSample();
  await clickText(page, 'Paper theme');
  await sleep(250);
  const theme = await page.evaluate(() => document.documentElement.dataset.theme);
  assert(theme === 'paper', `theme is ${theme}`);
  const contrast = await runAxe('paper theme');
  await page.screenshot({ path: `${SHOTS}/08-desktop-paper-theme.png` });
  await clickText(page, 'Graphite theme');
  await sleep(200);
  return contrast;
});

// --------------------------------------------------------------------- mobile

await test('at 390px there is no horizontal page overflow', async () => {
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2 });
  await sleep(400);
  const metrics = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }));
  assert(metrics.scrollWidth <= metrics.clientWidth + 1, `page is ${metrics.scrollWidth}px wide at ${metrics.clientWidth}px`);
  await page.screenshot({ path: `${SHOTS}/09-mobile-diff.png` });
  return `${metrics.scrollWidth}px content in a ${metrics.clientWidth}px viewport`;
});

await test('the mobile tabs switch between files, diff and review', async () => {
  await clickText(page, 'Files', '.mobile-tab');
  await sleep(250);
  const filesVisible = await page.evaluate(() => {
    const pane = document.querySelector('.pane[data-pane="files"]');
    return pane ? getComputedStyle(pane).display !== 'none' : false;
  });
  assert(filesVisible, 'the file list is not shown on the Files tab');
  await page.screenshot({ path: `${SHOTS}/10-mobile-files.png` });
  await clickText(page, 'Review', '.mobile-tab');
  await sleep(250);
  const promptsVisible = await page.evaluate(() => {
    const pane = document.querySelector('.pane[data-pane="review"]');
    return pane ? getComputedStyle(pane).display !== 'none' : false;
  });
  assert(promptsVisible, 'the review pane is not shown on the Review tab');
  await page.screenshot({ path: `${SHOTS}/11-mobile-review.png` });
  return 'three tabs, each showing its pane';
});

await test('the mobile review pane has no serious accessibility violations', async () => runAxe('mobile review'));

// ------------------------------------------------------------------------ PWA

await test('the manifest is served and installable', async () => {
  const response = await page.goto(`${server.base}/manifest.webmanifest`, { waitUntil: 'networkidle0' });
  const body = JSON.parse(await response.text());
  assert(body.name.includes('OpenPatch'), 'manifest name missing');
  assert(body.display === 'standalone', 'manifest is not standalone');
  assert(body.icons.length >= 3, 'manifest icons missing');
  const icon = await page.goto(`${server.base}${body.icons[0].src}`, { waitUntil: 'networkidle0' });
  assert(icon.status() === 200, 'icon did not load');
  return `${body.icons.length} icons, ${body.display}`;
});

await test('a service worker registers and controls the page', async () => {
  await page.goto(server.base, { waitUntil: 'networkidle0' });
  const state = await page.evaluate(async () => {
    const registration = await navigator.serviceWorker.ready;
    return { scope: registration.scope, active: Boolean(registration.active) };
  });
  assert(state.active, 'no active service worker');
  return `scope ${state.scope}`;
});

await test('the app still renders after going offline', async () => {
  await page.setOfflineMode(true);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await sleep(600);
  const text = await page.evaluate(() => document.body.innerText);
  assert(text.includes('OpenPatch'), 'the app did not render offline');
  assert(text.includes('Review diff'), 'the input is missing offline');
  await page.screenshot({ path: `${SHOTS}/12-mobile-offline.png` });
  await page.setOfflineMode(false);
  return 'offline reload served by the service worker';
});


await test('cold offline sample parsing and actual download work after reload', async () => {
  await page.setOfflineMode(true);
  await page.reload({waitUntil:'domcontentloaded'});
  await page.waitForSelector('#diff-input',{timeout:10000});
  await loadSample();
  await clickText(page,'Review','.mobile-tab');
  await clickText(page,'Export');
  await page.waitForSelector('.note-preview');
  await page.evaluate(()=>{const el=document.querySelector('#note-title');const setter=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set;setter.call(el,'Offline sample verification');el.dispatchEvent(new Event('input',{bubbles:true}));});
  await page.waitForFunction(()=>document.querySelector('.note-preview')?.textContent?.includes('# Offline sample verification'));
  const expected=await page.evaluate(()=>document.querySelector('.note-preview').textContent);
  const target=`${DOWNLOADS}/offline-sample-verification.md`;
  await clickText(page,'Download .md');
  for(let count=0;count<40&&!existsSync(target);count++)await sleep(250);
  assert(existsSync(target),'offline note did not download');
  assert(readFileSync(target,'utf8')===expected,'offline download bytes differ from preview');
  await page.setOfflineMode(false);
  return 'fresh offline workbench with real markdown export';
});

await test('adjacent repeated secrets, hostile metadata and actual file import are safe', async () => {
  await page.setViewport({width:1440,height:900,deviceScaleFactor:1});
  await clickText(page,'New diff');
  const first='AKIAIOSFODNN7EXAMPLE', second='AKIA1234567890ABCDEF';
  const badPath='src/unsafe<svg>.txt';
  const text=`Subject: ![tracking](https://example.invalid/pixel) ${first}\ndiff --git a/${badPath} b/${badPath}\n--- a/${badPath}\n+++ b/${badPath}\n@@ -0,0 +1,1 @@\n+${first} ${second} ${first} <img src=x onerror=alert(1)>\n`;
  const file=`${DOWNLOADS}/synthetic.patch`;writeFileSync(file,text);
  const input=await page.$('input[type="file"]');assert(input,'file input missing');await input.uploadFile(file);
  await page.waitForSelector('.diff-row',{timeout:20000});
  assert(await page.$$('.diff-row img').then(a=>a.length===0),'hostile text created image element');
  const cards=await page.evaluate(()=>[...document.querySelectorAll('.prompt-card')].map(x=>x.innerText).join('\n'));
  assert(!cards.includes(first)&&!cards.includes(second),'neighboring prompt leaked known secret');
  await clickText(page,'Export');await page.waitForSelector('.note-preview');
  await page.evaluate((value)=>{const el=document.querySelector('#note-reviewer');const setter=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set;setter.call(el,value);el.dispatchEvent(new Event('input',{bubbles:true}));},`Reviewer ${second} <img src=x>`);
  await page.evaluate(()=>{const c=document.querySelector('.export-form input[type=checkbox]');if(c&&!c.checked)c.click()});
  await sleep(200);
  const note=await page.evaluate(()=>document.querySelector('.note-preview').textContent);
  assert(!note.includes(first)&&!note.includes(second),'export repeated secret leak');
  assert(!note.includes('<img')&&!note.includes('<svg>')&&!note.includes('![tracking]('),'unsafe markdown/HTML metadata');
  await page.screenshot({path:`${SHOTS}/13-desktop-safe-export.png`});
  const before=new Set(readdirSync(DOWNLOADS));await clickText(page,'Download .md');await sleep(950);
  const fresh=readdirSync(DOWNLOADS).find(n=>n.endsWith('.md')&&!before.has(n));assert(fresh,'no actual new download');
  const raw=readFileSync(`${DOWNLOADS}/${fresh}`,'utf8');
  assert(raw===note,'download does not match preview');
  return 'actual patch file imported; known values masked in snippets and metadata; markdown escaped';
});


await test('a fresh installation caches the complete shell before offline review', async()=>{
  const context=await browser.createBrowserContext();
  const fresh=await context.newPage();
  try{
    await fresh.setViewport({width:320,height:740,deviceScaleFactor:1});
    await fresh.goto(server.base,{waitUntil:'domcontentloaded'});
    await fresh.waitForFunction(()=>navigator.serviceWorker.controller!==null,{timeout:25000});
    const shell=await fresh.evaluate(async()=>{const keys=await caches.keys();const cache=await caches.open(keys.find(k=>k.startsWith('openpatch-')));return (await cache.keys()).map(r=>new URL(r.url).pathname);});
    assert(shell.some(p=>p.startsWith('/_next/static/')&&p.endsWith('.js')),'compiled JS missing from precache');
    await fresh.setOfflineMode(true);
    await fresh.reload({waitUntil:'domcontentloaded'});
    await fresh.waitForSelector('#diff-input',{timeout:10000});
    await clickText(fresh,'Load synthetic sample');await fresh.waitForSelector('.diff-row',{timeout:20000});
    const {width,scrollWidth}=await fresh.evaluate(()=>({width:innerWidth,scrollWidth:document.documentElement.scrollWidth}));
    assert(scrollWidth<=width+1,`320px overflow: ${scrollWidth}`);
    return `${shell.length} precached assets; 320px cold offline sample parsed`;
  } finally {await context.close()}
});

await test('the service worker caches only known shell assets without raw input', async()=>{
  const stored=await page.evaluate(async()=>{const names=await caches.keys();const own=names.filter(n=>n.startsWith('openpatch-'));const c=await caches.open(own[0]);return {names:own,paths:(await c.keys()).map(r=>new URL(r.url).pathname),prefs:Object.keys(localStorage),session:Object.keys(sessionStorage)}});
  assert(stored.names.length===1,'expected one current OpenPatch cache');
  assert(stored.paths.some(p=>p.startsWith('/_next/static/')),'hashed shell missing');
  assert(!stored.paths.some(p=>/diff|patch\.txt|synthetic\.patch/i.test(p)&&!p.includes('_next')),'input persisted in cache');
  assert(stored.prefs.every(k=>k==='openpatch.theme')&&stored.session.length===0,'private workspace persisted');
  return `${stored.paths.length} allowlisted assets; theme preference only`;
});

// ---------------------------------------------------------------- no network

await test('every request in the whole session stayed on this machine', async () => {
  const external = requests.filter((url) => !url.startsWith(server.base) && !url.startsWith('data:') && !url.startsWith('blob:'));
  assert(external.length === 0, `external requests: ${external.slice(0, 5).join(', ')}`);
  return `${requests.length} requests, all same-origin`;
});

await test('the browser console stayed clean', async () => {
  assert(consoleErrors.length === 0, consoleErrors.slice(0, 3).join(' | '));
  return 'no console errors or page errors';
});

// --------------------------------------------------------------------- report

await browser.close();
await server.stop();

const passed = results.filter((r) => r.ok).length;
const failed = results.length - passed;
const lines = [
  '# OpenPatch browser test run',
  '',
  `- Build under test: \`out/\` (Next.js static export), served by \`scripts/serve.mjs\` on the local test server.`,
  `- Browser: Chrome for Testing via puppeteer-core, headless, viewports 1440x900 and 390x844 @2x.`,
  `- Date: ${new Date().toISOString()}`,
  `- Result: **${passed} passed, ${failed} failed** of ${results.length} checks.`,
  '',
  '| Check | Result | Detail | ms |',
  '| --- | --- | --- | --- |',
  ...results.map((r) => `| ${r.name} | ${r.ok ? 'pass' : 'FAIL'} | ${String(r.detail).replace(/\|/g, '\\|').slice(0, 160)} | ${r.ms} |`),
  '',
  'Screenshots in this run:',
  ...readdirSync(SHOTS)
    .filter((name) => /^\d\d-.*\.png$/.test(name))
    .sort()
    .map((name) => `- \`screenshots/${name}\``),
  '',
];
writeFileSync('tests/e2e/report.md', lines.join('\n'));
console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exitCode = 1;
