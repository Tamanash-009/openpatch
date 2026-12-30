import { describe, expect, it } from 'vitest';
import { buildChecklist } from '../../lib/checklist';
import { buildPrNote, noteFileName } from '../../lib/exportNote';
import { parseDiff } from '../../lib/parse';
import { scanPrompts } from '../../lib/sensitivity';
import { SAMPLE_DIFF } from '../../lib/sample';

const result = parseDiff(SAMPLE_DIFF);
const { prompts } = scanPrompts(result);
const checklist = buildChecklist(result, prompts);
const options = {
  title: 'Invoice totals',
  includeSnippets: true,
  checked: {},
  reviewer: 'A reviewer',
  generatedAt: new Date('2026-12-29T00:00:00Z'),
};
const note = buildPrNote(result, prompts, checklist, options);

describe('exported PR note', () => {
  it('summarises every file with counts', () => {
    const rendered = note.replace(/\\([\\`*_{}\[\]()!#|~])/g, '$1');
    for (const file of result.files) {
      expect(rendered).toContain(file.path); // source Markdown safely escapes punctuation
    }
    expect(note).toContain('| File | Change | + | − | Hunks |');
    expect(note).toContain('+45');
  });

  it('contains no raw secret value', () => {
    expect(note).not.toContain('AKIAIOSFODNN7EXAMPLE');
    expect(note).not.toContain('wJalrXUtnFEMI');
    expect(note).not.toContain('whsec_8f3a1c9d2b7e4f60a1b2c3d4e5f60718');
    expect(note).not.toContain('eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJzdGFnaW5n');
  });

  it('always carries the honest caveat, even with no prompts', () => {
    const tiny = parseDiff('diff --git a/a.txt b/a.txt\n--- a/a.txt\n+++ b/a.txt\n@@ -1,1 +1,1 @@\n-old\n+new\n');
    const clean = buildPrNote(tiny, [], buildChecklist(tiny, []), options);
    expect(clean).toContain('## What this note is not');
    expect(clean).toContain('It is not a secret scan');
    expect(clean).toContain('It is not a review');
    expect(clean).toContain('No prompts were raised');
  });

  it('says it was never uploaded or applied', () => {
    expect(note).toContain('No patch content was uploaded, stored or applied');
    expect(note).toContain('no patch was applied');
  });

  it('reflects ticked checklist items', () => {
    const checked = { 'standing-read-prompts': true, 'derived-env-file': true };
    const withTicks = buildPrNote(result, prompts, checklist, { ...options, checked });
    expect(withTicks).toContain('- [x] Read every review prompt and decide it yourself');
    expect(withTicks).toContain('Checklist: 2 of');
  });

  it('omits snippets when asked, and masks them when not', () => {
    const without = buildPrNote(result, prompts, checklist, { ...options, includeSnippets: false });
    expect(without).not.toContain('AKIA••••');
    expect(note).toContain('••••');
  });

  it('names the file predictably', () => {
    expect(noteFileName('Invoice totals: Q4!')).toBe('invoice-totals-q4.md');
    expect(noteFileName('')).toBe('review-note.md');
  });

  it('is valid markdown with balanced fences and no stray HTML', () => {
    expect(note.startsWith('# Invoice totals')).toBe(true);
    expect(note.split('```').length % 2).toBe(1);
    expect(note).toContain('<!-- Generated locally by OpenPatch. No diff content was transmitted. -->');
  });
});

describe('external-rendering safety', () => {
  it('masks recognized values in title, reviewer, subject and file metadata', () => {
    const key='AKIAIOSFODNN7EXAMPLE';
    const p=parseDiff(`Subject: ${key}\ndiff --git a/${key}.txt b/${key}.txt\n--- a/${key}.txt\n+++ b/${key}.txt\n@@ -0,0 +1,1 @@\n+${key}\n`);
    const {prompts}=scanPrompts(p);
    const out=buildPrNote(p,prompts,buildChecklist(p,prompts),{...options,title:key,reviewer:key});
    expect(out).not.toContain(key);
    expect(noteFileName(key)).not.toContain(key.toLowerCase());
  });

  it('neutralizes Markdown images, HTML, backticks, newline and table delimiters', () => {
    const unsafe='## attack\n![track](https://example.invalid/x)<img src=x>` |';
    const out=buildPrNote(result,prompts,checklist,{...options,title:unsafe,reviewer:unsafe});
    expect(out).not.toContain('![track](');
    expect(out).not.toContain('<img');
    expect(out).not.toContain('\n## attack');
    expect(out).toContain('&lt;img');
  });

  it('escapes hostile file paths and snippets in rendered notes', () => {
    const name='evil<svg>.txt';
    const p=parseDiff(`diff --git a/${name} b/${name}\n--- a/${name}\n+++ b/${name}\n@@ -0,0 +1,1 @@\n+AKIAIOSFODNN7EXAMPLE <img src=x>\n`);
    const {prompts}=scanPrompts(p);
    const out=buildPrNote(p,prompts,buildChecklist(p,prompts),options);
    expect(out).not.toContain('<svg>');
    expect(out).not.toContain('<img');
    expect(out).not.toContain('AKIAIOSFODNN7EXAMPLE');
  });
});

it('reports repeated matches as occurrences rather than falsely counting several lines', () => {
  const key='AKIAIOSFODNN7EXAMPLE';
  const p=parseDiff(`diff --git a/x.txt b/x.txt\n--- a/x.txt\n+++ b/x.txt\n@@ -0,0 +1,1 @@\n+${key} ${key} ${key}\n`);
  const {prompts}=scanPrompts(p);
  const out=buildPrNote(p,prompts,buildChecklist(p,prompts),options);
  expect(out).toContain('3 credential-pattern matches were found');
  expect(out).toContain('Check 3 credential-pattern matches');
  expect(out).not.toContain(key);
});
