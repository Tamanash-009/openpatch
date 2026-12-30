import { describe, expect, it } from 'vitest';
import { parseDiff } from '../../lib/parse';
import { maskValue, scanPrompts, SECRET_RULES, shannonEntropy, looksHighEntropy } from '../../lib/sensitivity';
import { SAMPLE_DIFF } from '../../lib/sample';

function scan(text: string) {
  return scanPrompts(parseDiff(text));
}

function singleLineDiff(line: string, path = 'src/config.ts') {
  return `diff --git a/${path} b/${path}\n--- a/${path}\n+++ b/${path}\n@@ -0,0 +1,1 @@\n+${line}\n`;
}

describe('secret-shape prompts', () => {
  it('flags and masks an AWS access key id', () => {
    const { prompts } = scan(singleLineDiff('const key = "AKIAIOSFODNN7EXAMPLE";'));
    const prompt = prompts.find((p) => p.ruleId === 'aws-access-key-id');
    expect(prompt).toBeDefined();
    expect(prompt?.confidence).toBe('pattern');
    expect(prompt?.maskedSnippet).not.toContain('AKIAIOSFODNN7EXAMPLE');
    expect(prompt?.maskedSnippet).toContain('AKIA');
  });

  it('flags a private key header', () => {
    const { prompts } = scan(singleLineDiff('-----BEGIN RSA PRIVATE KEY-----'));
    expect(prompts.some((p) => p.ruleId === 'private-key-block')).toBe(true);
  });

  it('flags a JWT and a credential URL', () => {
    const jwt = scan(singleLineDiff('const t = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U";'));
    expect(jwt.prompts.some((p) => p.ruleId === 'jwt')).toBe(true);
    const url = scan(singleLineDiff('DATABASE_URL = "postgres://admin:s3cretpw@db.internal:5432/app"'));
    expect(url.prompts.some((p) => p.ruleId === 'connection-string' || p.ruleId === 'credential-url')).toBe(true);
  });

  it('never returns a raw secret in any field', () => {
    const secret = 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY';
    const { prompts } = scan(singleLineDiff(`AWS_SECRET_ACCESS_KEY=${secret}`));
    const serialised = JSON.stringify(prompts);
    expect(serialised).not.toContain(secret);
    expect(prompts.length).toBeGreaterThan(0);
  });

  it('does not flag a placeholder or an interpolated value', () => {
    const { prompts } = scan(singleLineDiff('API_KEY=${process.env.API_KEY}'));
    expect(prompts.some((p) => p.ruleId === 'secret-assignment-unquoted')).toBe(false);
  });

  it('ignores an ordinary code assignment', () => {
    const { prompts } = scan(singleLineDiff('  const token = cookies.get(SESSION_COOKIE) ?? null;'));
    expect(prompts.filter((p) => p.kind === 'secret')).toEqual([]);
  });

  it('does not treat a git hash as high entropy', () => {
    const { prompts } = scan(singleLineDiff('const sha = "d1e8f0a2b3c4d5e6f708192a3b4c5d6e7f80912a";'));
    expect(prompts.some((p) => p.ruleId === 'entropy-token')).toBe(false);
  });

  it('does flag a long random base64-ish string, and says it is a heuristic', () => {
    const { prompts } = scan(singleLineDiff('const blob = "aGVsbG8gd29ybGQxMjM0NTY3ODkwQUJDREVGR0hJSktMTU5PUA";'));
    const prompt = prompts.find((p) => p.ruleId === 'entropy-token');
    expect(prompt).toBeDefined();
    expect(prompt?.confidence).toBe('heuristic');
  });

  it('computes entropy in a way that separates text from noise', () => {
    expect(shannonEntropy('aaaaaaaa')).toBe(0);
    expect(shannonEntropy('abcd')).toBe(2);
    expect(looksHighEntropy('aaaaaaaaaaaaaaaaaaaaaaaaaaaa')).toBe(false);
    expect(looksHighEntropy('d1e8f0a2b3c4d5e6f708192a3b4c5d6e7f80912a')).toBe(false);
  });

  it('masks short values without leaking them', () => {
    expect(maskValue('abc')).not.toContain('abc');
    expect(maskValue('abcdefghijkl')).toContain('abcd');
  });

  it('has a rule for every prompt id it emits', () => {
    const { prompts } = scan(SAMPLE_DIFF);
    const ids = new Set(SECRET_RULES.map((rule) => rule.id));
    for (const prompt of prompts.filter((p) => p.kind === 'secret')) {
      expect(ids.has(prompt.ruleId)).toBe(true);
    }
  });
});

describe('file-level prompts', () => {
  const { prompts } = scan(SAMPLE_DIFF);
  const ruleIds = new Set(prompts.map((p) => p.ruleId));

  it('prompts on an environment file', () => expect(ruleIds.has('env-file')).toBe(true));
  it('prompts on a dependency manifest', () => expect(ruleIds.has('dependency-manifest')).toBe(true));
  it('prompts on a CI workflow', () => expect(ruleIds.has('ci-config')).toBe(true));
  it('prompts on a migration', () => expect(ruleIds.has('migration')).toBe(true));
  it('prompts on authentication code', () => expect(ruleIds.has('auth-code')).toBe(true));
  it('prompts when tests are removed', () => expect(ruleIds.has('tests-reduced')).toBe(true));
  it('prompts on a binary file', () => expect(ruleIds.has('binary-file')).toBe(true));
  it('prompts on a mode change', () => expect(ruleIds.has('mode-change')).toBe(true));
  it('does not prompt about tests as authentication code', () => {
    const authOnTests = prompts.filter((p) => p.ruleId === 'auth-code' && p.file.includes('test'));
    expect(authOnTests).toEqual([]);
  });
});

describe('scan behaviour', () => {
  it('gives the same ids on a repeat scan, so checklist state survives', () => {
    const a = scan(SAMPLE_DIFF).prompts.map((p) => p.id);
    const b = scan(SAMPLE_DIFF).prompts.map((p) => p.id);
    expect(a).toEqual(b);
  });

  it('counts prompts it does not return instead of dropping them silently', () => {
    const result = scanPrompts(parseDiff(SAMPLE_DIFF), { maxPrompts: 3 });
    expect(result.prompts).toHaveLength(3);
    expect(result.omitted).toBeGreaterThan(0);
  });

  it('does not scan deleted lines', () => {
    const diff = 'diff --git a/x.ts b/x.ts\n--- a/x.ts\n+++ b/x.ts\n@@ -1,1 +1,1 @@\n-AKIAIOSFODNN7EXAMPLE\n+safe value\n';
    const { prompts } = scanPrompts(parseDiff(diff));
    expect(prompts.filter((p) => p.kind === 'secret')).toEqual([]);
  });
});

describe('neighboring and overlapping masks', () => {
  it('masks every nearby distinct recognized value in each snippet', () => {
    const a='AKIAIOSFODNN7EXAMPLE', b='AKIA1234567890ABCDEF';
    const result=scan(singleLineDiff(`key="${a} ${b}"`));
    expect(result.prompts.filter(p=>p.kind==='secret').length).toBe(2);
    expect(JSON.stringify(result.prompts)).not.toContain(a);
    expect(JSON.stringify(result.prompts)).not.toContain(b);
  });

  it('does not deduplicate repeated occurrences into a raw neighboring value', () => {
    const token='AKIAIOSFODNN7EXAMPLE';
    const {prompts}=scan(singleLineDiff(`${token} ${token} ${token}`));
    expect(prompts.filter(p=>p.ruleId==='aws-access-key-id')).toHaveLength(3);
    expect(new Set(prompts.map(p=>p.id)).size).toBe(prompts.length);
    expect(JSON.stringify(prompts)).not.toContain(token);
  });

  it('masks an overlapping credential inside a URL without leaking its surroundings', () => {
    const token='AKIAIOSFODNN7EXAMPLE';
    const {prompts}=scan(singleLineDiff(`const uri="postgres://account:${token}@db.invalid/test";`));
    expect(JSON.stringify(prompts)).not.toContain(token);
    expect(JSON.stringify(prompts)).not.toContain('account:'+token);
  });

  it('does not leak a match clipped across snippet window edge', () => {
    const left='AKIAIOSFODNN7EXAMPLE', right='AKIA1234567890ABCDEF';
    const {prompts}=scan(singleLineDiff(`${left} ${'x'.repeat(29)} ${right}`));
    expect(JSON.stringify(prompts)).not.toContain(left);
    expect(JSON.stringify(prompts)).not.toContain(right);
  });
});
