import { describe, expect, it } from 'vitest';
import { parseDiff, parseDiffAsync, splitLines, parseHunkHeader } from '../../lib/parse';
import { SAMPLE_DIFF } from '../../lib/sample';

function makeLargeDiff(files: number, linesPerHunk: number): string {
  let out = '';
  for (let f = 0; f < files; f++) {
    const path = `src/module-${String(f).padStart(4, '0')}.ts`;
    out += `diff --git a/${path} b/${path}\nindex 1..2 100644\n--- a/${path}\n+++ b/${path}\n`;
    out += `@@ -1,5 +1,${4 + linesPerHunk} @@ export function handler${f}()\n`;
    out += ' const a = compute();\n const b = compute();\n const c = compute();\n';
    out += `-const value = oldImpl(${f});\n`;
    for (let i = 0; i < linesPerHunk; i++) out += `+const value${i} = newImpl(${f}, ${i});\n`;
    out += ' return value;\n';
  }
  return out;
}

describe('parseDiff on the sample', () => {
  const result = parseDiff(SAMPLE_DIFF);

  it('finds every changed file exactly once', () => {
    expect(result.stats.files).toBe(9);
    const paths = result.files.map((f) => f.path);
    expect(new Set(paths).size).toBe(paths.length);
    expect(paths).toContain('src/auth/session.ts');
    expect(paths).toContain('src/lib/format.ts');
  });

  it('counts lines and hunks', () => {
    expect(result.stats.additions).toBe(45);
    expect(result.stats.deletions).toBe(12);
    expect(result.stats.hunks).toBe(7);
  });

  it('produces no warnings on well-formed git output', () => {
    expect(result.warnings).toEqual([]);
    expect(result.issues).toEqual([]);
  });

  it('classifies added, deleted, renamed, binary and mode-only files', () => {
    const byPath = new Map(result.files.map((f) => [f.path, f]));
    expect(byPath.get('.github/workflows/deploy.yml')?.status).toBe('added');
    expect(byPath.get('assets/ledger-screenshot.png')?.isBinary).toBe(true);
    expect(byPath.get('src/lib/format.ts')?.status).toBe('renamed');
    expect(byPath.get('src/lib/format.ts')?.renamedFrom).toBe('src/utils/format.ts');
    expect(byPath.get('scripts/deploy.sh')?.status).toBe('mode-change');
    expect(byPath.get('scripts/deploy.sh')?.oldMode).toBe('100644');
    expect(byPath.get('scripts/deploy.sh')?.newMode).toBe('100755');
  });

  it('numbers both sides of every hunk', () => {
    const file = result.files.find((f) => f.path === 'src/auth/session.ts');
    const hunk = file?.hunks[0];
    expect(hunk?.oldStart).toBe(1);
    expect(hunk?.lines[0]?.oldNo).toBe(1);
    expect(hunk?.lines[0]?.newNo).toBe(1);
    const added = hunk?.lines.find((l) => l.kind === 'add');
    expect(added?.oldNo).toBeNull();
    expect(typeof added?.newNo).toBe('number');
  });
});

describe('input shapes', () => {
  it('parses CRLF input identically to LF input', () => {
    const crlf = SAMPLE_DIFF.replace(/\n/g, '\r\n');
    const a = parseDiff(SAMPLE_DIFF);
    const b = parseDiff(crlf);
    expect(b.stats).toEqual(a.stats);
    expect(b.warnings).toEqual([]);
  });

  it('handles input with no trailing newline', () => {
    const trimmed = SAMPLE_DIFF.replace(/\n+$/, '');
    const result = parseDiff(trimmed);
    expect(result.stats.files).toBe(9);
    expect(result.warnings).toEqual([]);
  });

  it('strips a UTF-8 BOM', () => {
    const result = parseDiff(`\uFEFF${SAMPLE_DIFF}`);
    expect(result.stats.files).toBe(9);
  });

  it('reads git format-patch preamble without treating it as a file', () => {
    const patch = `From 1a2b3c Mon Sep 17 00:00:00 2001\nFrom: Demo <demo@example.org>\nSubject: [PATCH] add totals\n\n---\n src/a.ts | 2 +-\n 1 file changed\n\n${SAMPLE_DIFF}`;
    const result = parseDiff(patch);
    expect(result.preamble.some((line) => line.startsWith('Subject:'))).toBe(true);
    expect(result.stats.files).toBe(9);
  });

  it('decodes quoted paths with escapes', () => {
    const diff = [
      'diff --git "a/dir/with space/caf\\303\\251.ts" "b/dir/with space/caf\\303\\251.ts"',
      '--- "a/dir/with space/caf\\303\\251.ts"',
      '+++ "b/dir/with space/caf\\303\\251.ts"',
      '@@ -1 +1 @@',
      '-old',
      '+new',
    ].join('\n');
    const result = parseDiff(diff);
    expect(result.files).toHaveLength(1);
    expect(result.files[0]?.path).toContain('with space');
  });

  it('recognises plain diff -u output with no git headers', () => {
    const diff = '--- a/notes.txt\t2026-01-01 00:00:00\n+++ b/notes.txt\t2026-01-02 00:00:00\n@@ -1,2 +1,2 @@\n one\n-two\n+three\n';
    const result = parseDiff(diff);
    expect(result.files).toHaveLength(1);
    expect(result.files[0]?.path).toBe('notes.txt');
    expect(result.files[0]?.additions).toBe(1);
    expect(result.files[0]?.deletions).toBe(1);
  });
});

describe('malformed input', () => {
  it('returns an issue instead of throwing on plain prose', () => {
    const result = parseDiff('This is not a diff at all.\nJust some sentences.\n');
    expect(result.files).toEqual([]);
    expect(result.issues.map((i) => i.code)).toContain('not-a-diff');
  });

  it('returns an issue on empty input', () => {
    const result = parseDiff('   \n\n');
    expect(result.issues.map((i) => i.code)).toContain('empty');
  });

  it('flags a truncated hunk and keeps what it read', () => {
    const diff = '--- a/x.ts\n+++ b/x.ts\n@@ -1,10 +1,10 @@\n context\n-removed\n+added\n';
    const result = parseDiff(diff);
    const hunk = result.files[0]?.hunks[0];
    expect(hunk?.truncated).toBe(true);
    expect(hunk?.lines).toHaveLength(3);
    expect(result.warnings.some((w) => w.code === 'truncated-hunk')).toBe(true);
  });

  it('keeps extra hunk lines when the header undercounts', () => {
    const diff = '--- a/x.ts\n+++ b/x.ts\n@@ -1,1 +1,1 @@\n context\n+extra one\n+extra two\n';
    const result = parseDiff(diff);
    const hunk = result.files[0]?.hunks[0];
    expect(hunk?.countMismatch).toBe(true);
    expect(hunk?.lines.length).toBe(3);
    expect(result.warnings.some((w) => w.code === 'hunk-count-mismatch')).toBe(true);
  });

  it('skips an unreadable hunk header without losing the rest of the file', () => {
    const diff = '--- a/x.ts\n+++ b/x.ts\n@@ nonsense @@\n context\n@@ -2,1 +2,1 @@\n-old\n+new\n';
    const result = parseDiff(diff);
    expect(result.files[0]?.hunks.length).toBe(1);
    expect(result.warnings.some((w) => w.code === 'bad-hunk-header')).toBe(true);
  });

  it('survives a git binary patch payload it cannot read', () => {
    const diff = 'diff --git a/logo.png b/logo.png\nindex 1..2 100644\nGIT binary patch\nliteral 123\nzcmZ?wbhEHb\n\nliteral 0\nHcmV?d00001\n';
    const result = parseDiff(diff);
    expect(result.files[0]?.isBinary).toBe(true);
  });

  it('caps input at the byte limit and says so', () => {
    const result = parseDiff(SAMPLE_DIFF, { maxBytes: 400 });
    expect(result.inputTruncated).toBe(true);
    expect(result.issues.map((i) => i.code)).toContain('too-large');
  });

  it('never throws on 300 mutated inputs', () => {
    let seed = 42;
    const random = () => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed / 2147483648;
    };
    for (let i = 0; i < 300; i++) {
      const start = Math.floor(random() * SAMPLE_DIFF.length);
      const end = start + Math.floor(random() * 400);
      const slice = SAMPLE_DIFF.slice(0, start) + SAMPLE_DIFF.slice(end);
      const mutated = slice
        .split('\n')
        .map((line) => (random() > 0.94 ? line.replace(/^[-+@ ]/, '') : line))
        .join('\n');
      expect(() => parseDiff(mutated)).not.toThrow();
      const result = parseDiff(mutated);
      expect(Array.isArray(result.files)).toBe(true);
    }
  });

  it('ignores a stray @@ in a commit message before the first file', () => {
    const diff = `Subject: fix @@ -1,2 +1,2 @@ in docs\n\n${SAMPLE_DIFF}`;
    const result = parseDiff(diff);
    expect(result.stats.files).toBe(9);
  });
});

describe('large input', () => {
  it('parses 2,000 files and about 120,000 lines inside the budget', () => {
    const big = makeLargeDiff(2000, 50);
    const lineCount = splitLines(big).length;
    expect(lineCount).toBeGreaterThan(100000);
    const started = Date.now();
    const result = parseDiff(big);
    const elapsed = Date.now() - started;
    expect(result.stats.files).toBe(2000);
    expect(result.warnings).toEqual([]);
    expect(elapsed).toBeLessThan(4000);
  });

  it('parses a single 60,000-line hunk without blowing up', () => {
    const body = Array.from({ length: 60000 }, (_, i) => `+line ${i} of a very long generated file`).join('\n');
    const diff = `--- a/huge.txt\n+++ b/huge.txt\n@@ -0,0 +1,60000 @@\n${body}\n`;
    const result = parseDiff(diff);
    expect(result.files[0]?.hunks[0]?.lines.length).toBe(60000);
    expect(result.files[0]?.additions).toBe(60000);
  });
});

describe('async parse', () => {
  it('matches the synchronous result exactly', async () => {
    const progress: number[] = [];
    const asyncResult = await parseDiffAsync(SAMPLE_DIFF, (fraction) => progress.push(fraction));
    const syncResult = parseDiff(SAMPLE_DIFF);
    expect(progress.length).toBeGreaterThan(0);
    expect(asyncResult.stats).toEqual(syncResult.stats);
    expect(asyncResult.warnings).toEqual(syncResult.warnings);
    expect(asyncResult.files.map((f) => f.path)).toEqual(syncResult.files.map((f) => f.path));
  });

  it('reports progress that only moves forward', async () => {
    const big = makeLargeDiff(200, 20);
    const fractions: number[] = [];
    await parseDiffAsync(big, (fraction) => fractions.push(fraction));
    expect(fractions.length).toBeGreaterThan(1);
    for (let i = 1; i < fractions.length; i++) {
      expect(fractions[i]).toBeGreaterThanOrEqual(fractions[i - 1] as number);
    }
  });
});

describe('helpers', () => {
  it('reads hunk headers with and without counts', () => {
    expect(parseHunkHeader('@@ -12,7 +12,8 @@ fn name')).toMatchObject({ oldStart: 12, oldCount: 7, newStart: 12, newCount: 8, section: 'fn name' });
    expect(parseHunkHeader('@@ -1 +1 @@')).toMatchObject({ oldCount: 1, newCount: 1 });
  });

  it('splits lines without inventing a trailing empty line', () => {
    expect(splitLines('a\nb\n')).toEqual(['a', 'b']);
    expect(splitLines('a\r\nb')).toEqual(['a', 'b']);
  });
});
