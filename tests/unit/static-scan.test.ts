import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

/** These tests read the source tree: they guard the "no upload, no execution" promise. */

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) walk(full, out);
    else out.push(full);
  }
  return out;
}

const sourceFiles = [...walk('app'), ...walk('components'), ...walk('lib')].filter((file) => /\.(ts|tsx)$/.test(file));
const sources = sourceFiles.map((file) => ({ file, text: readFileSync(file, 'utf8') }));

describe('the app has no way to send anything anywhere', () => {
  it('contains no fetch, XHR, beacon, websocket or event source', () => {
    const banned = [/\bfetch\s*\(/, /XMLHttpRequest/, /sendBeacon/, /new WebSocket/, /EventSource/, /navigator\.connection/];
    for (const { file, text } of sources) {
      for (const pattern of banned) {
        expect({ file, hit: pattern.source, match: pattern.test(text) }).toEqual({ file, hit: pattern.source, match: false });
      }
    }
  });

  it('contains no absolute http(s) URL anywhere in app code', () => {
    for (const { file, text } of sources) {
      const match = text.match(/https?:\/\/[^\s'"`)]+/g);
      expect({ file, urls: match }).toEqual({ file, urls: null });
    }
  });

  it('never evaluates input or injects HTML from data', () => {
    for (const { file, text } of sources) {
      expect({ file, eval: /\beval\s*\(/.test(text) }).toEqual({ file, eval: false });
      expect({ file, fn: /new Function\s*\(/.test(text) }).toEqual({ file, fn: false });
      if (text.includes('dangerouslySetInnerHTML')) {
        // The one allowed use is the constant theme bootstrap in the layout.
        expect(file.endsWith('app/layout.tsx')).toBe(true);
        expect(text).toContain('themeBootstrap');
      }
    }
  });

  it('sets a policy that blocks outbound connections', () => {
    const layout = readFileSync('app/layout.tsx', 'utf8');
    expect(layout).toContain("connect-src 'none'");
    expect(layout).toContain("default-src 'self'");
  });

  it('has no third-party script or font tags in the app shell', () => {
    const layout = readFileSync('app/layout.tsx', 'utf8');
    expect(layout).not.toMatch(/<script[^>]+src=/);
    expect(layout).not.toMatch(/<link[^>]+href="http/);
    const css = readFileSync('app/globals.css', 'utf8');
    expect(css).not.toMatch(/@import\s+url\(/);
    expect(css).not.toMatch(/url\(['"]?http/);
  });

  it('keeps the sample diff synthetic: example.org and the documented AWS example key', () => {
    const sample = readFileSync('lib/sample.ts', 'utf8');
    expect(sample).toContain('example.org');
    expect(sample).toContain('AKIAIOSFODNN7EXAMPLE');
    expect(sample).not.toMatch(/@gmail\.com|@outlook\.com/);
  });

  it('has no server routes, middleware or API handlers', () => {
    const routes = walk('app').filter((file) => /route\.(ts|tsx|js)$|middleware\.ts$/.test(file));
    expect(routes).toEqual([]);
  });

  it('keeps package.json free of runtime dependencies beyond next and react', () => {
    const pkg = JSON.parse(readFileSync('package.json', 'utf8')) as { dependencies: Record<string, string> };
    expect(Object.keys(pkg.dependencies).sort()).toEqual(['next', 'react', 'react-dom']);
  });
});
