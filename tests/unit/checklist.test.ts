import { describe, expect, it } from 'vitest';
import { buildChecklist } from '../../lib/checklist';
import { parseDiff } from '../../lib/parse';
import { scanPrompts } from '../../lib/sensitivity';
import { SAMPLE_DIFF } from '../../lib/sample';

describe('reviewer checklist', () => {
  const result = parseDiff(SAMPLE_DIFF);
  const { prompts } = scanPrompts(result);
  const items = buildChecklist(result, prompts);
  const ids = items.map((item) => item.id);

  it('always includes the standing items', () => {
    expect(ids).toContain('standing-read-prompts');
    expect(ids).toContain('standing-intent');
    expect(ids).toContain('standing-reproduce');
  });

  it('derives items from what the diff actually contains', () => {
    expect(ids).toContain('derived-secret-shapes');
    expect(ids).toContain('derived-env-file');
    expect(ids).toContain('derived-dependencies');
    expect(ids).toContain('derived-ci');
    expect(ids).toContain('derived-migration');
    expect(ids).toContain('derived-tests');
    expect(ids).toContain('derived-binary');
    expect(ids).toContain('derived-renamed');
  });

  it('quotes real numbers and paths in the rationale', () => {
    const secrets = items.find((item) => item.id === 'derived-secret-shapes');
    const patternCount = prompts.filter((p) => p.kind === 'secret' && p.confidence === 'pattern').length;
    expect(secrets?.label).toContain(String(patternCount));
    const deleted = items.find((item) => item.id === 'derived-deleted-files');
    expect(deleted).toBeUndefined();
  });

  it('links each derived item to the prompts behind it', () => {
    const envItem = items.find((item) => item.id === 'derived-env-file');
    expect(envItem?.promptIds.length).toBeGreaterThan(0);
    expect(envItem?.derived).toBe(true);
  });

  it('keeps ids stable for the same diff', () => {
    const again = buildChecklist(result, scanPrompts(result).prompts).map((item) => item.id);
    expect(again).toEqual(ids);
  });

  it('does not invent derived items for a clean one-line diff', () => {
    const tiny = parseDiff('diff --git a/a.txt b/a.txt\n--- a/a.txt\n+++ b/a.txt\n@@ -1,1 +1,1 @@\n-old\n+new\n');
    const items2 = buildChecklist(tiny, scanPrompts(tiny).prompts);
    expect(items2.map((item) => item.id)).toEqual(['standing-read-prompts', 'standing-intent', 'standing-reproduce']);
  });

  it('asks for chunked review only when the change is large', () => {
    const body = Array.from({ length: 500 }, (_, i) => `+line ${i}`).join('\n');
    const big = parseDiff(`--- a/x.txt\n+++ b/x.txt\n@@ -0,0 +1,500 @@\n${body}\n`);
    expect(buildChecklist(big, []).map((item) => item.id)).toContain('derived-large-change');
  });
});
