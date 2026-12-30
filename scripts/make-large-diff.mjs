#!/usr/bin/env node
/**
 * Generate a synthetic unified diff for load testing.
 *
 * Usage: node scripts/make-large-diff.mjs --files 400 --lines 40 > big.diff
 * Deterministic: the same arguments always produce the same bytes.
 */
const args = process.argv.slice(2);
function num(flag, fallback) {
  const i = args.indexOf(flag);
  return i >= 0 && args[i + 1] ? Number(args[i + 1]) : fallback;
}
const files = num('--files', 400);
const linesPerHunk = num('--lines', 40);
const hunksPerFile = num('--hunks', 1);

let out = '';
for (let f = 0; f < files; f++) {
  const dir = ['src', 'lib', 'services', 'jobs', 'ui'][f % 5];
  const path = dir + '/module-' + String(f).padStart(4, '0') + '.ts';
  out += 'diff --git a/' + path + ' b/' + path + '\n';
  out += 'index ' + (1000000 + f).toString(16) + '..' + (2000000 + f).toString(16) + ' 100644\n';
  out += '--- a/' + path + '\n';
  out += '+++ b/' + path + '\n';
  let oldLine = 1;
  for (let h = 0; h < hunksPerFile; h++) {
    const ctx = 3;
    out += '@@ -' + oldLine + ',' + (ctx + 2) + ' +' + oldLine + ',' + (ctx + 2 + linesPerHunk) + ' @@ export function handler' + f + '()\n';
    for (let c = 0; c < ctx; c++) out += ' const before' + c + ' = compute(' + (f * 100 + c) + ');\n';
    out += '-const value = oldImpl(' + f + ');\n';
    for (let a = 0; a < linesPerHunk; a++) out += '+const value' + a + ' = newImpl(' + (f * 100 + a) + ');\n';
    out += ' return value;\n';
    oldLine += ctx + 2 + linesPerHunk;
  }
}
process.stdout.write(out);
