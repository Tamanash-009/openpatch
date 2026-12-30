import type {
  DiffLine,
  FileDiff,
  FileStatus,
  Hunk,
  ParseIssue,
  ParseResult,
  ParseWarning,
} from './types';

/**
 * A tolerant, single-pass parser for unified diffs.
 *
 * Design rules, in order of importance:
 *  1. Never throw. Malformed input produces warnings and a best-effort result.
 *  2. Linear time in the number of lines, with no backtracking regexes.
 *  3. Everything is treated as text. Nothing is evaluated, applied or executed.
 */

export const DEFAULT_MAX_BYTES = 8 * 1024 * 1024;
const MAX_WARNINGS = 80;
const MAX_PREAMBLE_LINES = 60;
const MAX_HUNK_OVERFLOW = 2000;

/** Split into lines, dropping a BOM and normalising CRLF / lone CR. */
export function splitLines(input: string): string[] {
  const text = input.charCodeAt(0) === 0xfeff ? input.slice(1) : input;
  if (text.length === 0) return [];
  const lines = text.split(/\r\n|\n|\r/);
  // A trailing newline is a line terminator, not an empty final line.
  if (lines.length > 0 && lines[lines.length - 1] === '') lines.pop();
  return lines;
}

interface HunkHeader {
  oldStart: number;
  oldCount: number;
  newStart: number;
  newCount: number;
  section: string;
}

const HUNK_RE = /^@@+ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@+ ?(.*)$/;

export function parseHunkHeader(line: string): HunkHeader | null {
  const m = HUNK_RE.exec(line);
  if (!m) return null;
  const oldCount = m[2] === undefined ? 1 : Number(m[2]);
  const newCount = m[4] === undefined ? 1 : Number(m[4]);
  return {
    oldStart: Number(m[1]),
    oldCount,
    newStart: Number(m[3]),
    newCount,
    section: m[5] ?? '',
  };
}

/** Decode a git C-quoted path ("a/foo\tbar.js") without eval-style tricks. */
function unquotePath(raw: string): string {
  if (!raw.startsWith('"') || !raw.endsWith('"') || raw.length < 2) return raw;
  const body = raw.slice(1, -1);
  let out = '';
  for (let i = 0; i < body.length; i++) {
    const ch = body[i] as string;
    if (ch !== '\\') {
      out += ch;
      continue;
    }
    const next = body[i + 1];
    if (next === undefined) break;
    i++;
    if (next === 'n') out += '\n';
    else if (next === 't') out += '\t';
    else if (next === 'r') out += '\r';
    else if (next === '\\' || next === '"') out += next;
    else if (next >= '0' && next <= '7') {
      let oct = next;
      while (oct.length < 3) {
        const d = body[i + 1];
        if (d === undefined || d < '0' || d > '7') break;
        oct += d;
        i++;
      }
      out += String.fromCharCode(parseInt(oct, 8));
    } else out += next;
  }
  return out;
}

function stripPrefix(p: string): string {
  if (p === '/dev/null') return p;
  if (p.startsWith('a/') || p.startsWith('b/') || p.startsWith('i/') || p.startsWith('w/')) {
    return p.slice(2);
  }
  return p;
}

/** Split the two paths out of a "diff --git a/x b/y" header. */
function pathsFromGitHeader(line: string): { oldPath: string; newPath: string } | null {
  const rest = line.replace(/^diff --git /, '').trim();
  if (rest.startsWith('"')) {
    const close = findClosingQuote(rest);
    if (close > 0) {
      const first = unquotePath(rest.slice(0, close + 1));
      const tail = rest.slice(close + 1).trim();
      const second = tail.startsWith('"') ? unquotePath(tail) : tail;
      return { oldPath: first, newPath: second || first };
    }
  }
  // Unquoted: split on the last " b/" that separates the two paths.
  const idx = rest.lastIndexOf(' b/');
  if (idx > 0) return { oldPath: rest.slice(0, idx), newPath: rest.slice(idx + 1) };
  const sp = rest.indexOf(' ');
  if (sp > 0) return { oldPath: rest.slice(0, sp), newPath: rest.slice(sp + 1) };
  return null;
}

function findClosingQuote(s: string): number {
  for (let i = 1; i < s.length; i++) {
    if (s[i] === '\\') {
      i++;
      continue;
    }
    if (s[i] === '"') return i;
  }
  return -1;
}

export interface SectionBounds {
  start: number;
  end: number;
}

export interface ScanResult {
  preambleEnd: number;
  sections: SectionBounds[];
}

/**
 * Find top-level file sections before parsing them.
 *
 * This is a hunk-count-aware scan: a section boundary is a "diff --git" header,
 * or a "--- / +++" pair seen outside a hunk body. That keeps deletion lines that
 * happen to start with "-- " from being mistaken for file headers.
 */
export function scanSections(lines: string[]): ScanResult {
  const starts: number[] = [];
  let inHunk = false;
  let oldLeft = 0;
  let newLeft = 0;
  // True while inside a "diff --git" section that has not consumed its ---/+++ pair yet.
  let pendingGitHeader = false;
  let i = 0;
  while (i < lines.length) {
    const line = lines[i] as string;
    if (inHunk) {
      if (line.startsWith('@@')) {
        inHunk = false;
        continue;
      }
      const head = line.length === 0 ? ' ' : (line[0] as string);
      if (head === '\\') {
        i++;
        continue;
      }
      if (head === '-') oldLeft--;
      else if (head === '+') newLeft--;
      else if (head === ' ') {
        oldLeft--;
        newLeft--;
      } else {
        inHunk = false;
        continue;
      }
      i++;
      if (oldLeft <= 0 && newLeft <= 0) inHunk = false;
      continue;
    }
    if (line.startsWith('diff --git ') || line.startsWith('diff --cc ') || line.startsWith('diff --combined ') || line.startsWith('Index: ')) {
      starts.push(i);
      pendingGitHeader = true;
      i++;
      continue;
    }
    if (pendingGitHeader && line.startsWith('--- ') && i + 1 < lines.length && (lines[i + 1] as string).startsWith('+++ ')) {
      // Part of the git section we already started, not a new section.
      pendingGitHeader = false;
      i += 2;
      continue;
    }
    if (!pendingGitHeader && line.startsWith('--- ') && i + 1 < lines.length && (lines[i + 1] as string).startsWith('+++ ')) {
      starts.push(i);
      i += 2;
      continue;
    }
    const header = line.startsWith('@@') ? parseHunkHeader(line) : null;
    if (line.startsWith('@@')) {
      pendingGitHeader = false;
      inHunk = true;
      oldLeft = header ? header.oldCount : 0;
      newLeft = header ? header.newCount : 0;
      if (oldLeft <= 0 && newLeft <= 0) inHunk = false;
      i++;
      continue;
    }
    i++;
  }

  const sections: SectionBounds[] = [];
  for (let s = 0; s < starts.length; s++) {
    const start = starts[s] as number;
    const end = s + 1 < starts.length ? (starts[s + 1] as number) : lines.length;
    sections.push({ start, end });
  }
  return { preambleEnd: sections.length > 0 ? (sections[0] as SectionBounds).start : lines.length, sections };
}

export function isSectionStart(line: string, lines: string[], i: number): boolean {
  if (
    line.startsWith('diff --git ') ||
    line.startsWith('diff --cc ') ||
    line.startsWith('diff --combined ')
  ) {
    return true;
  }
  // Subversion / quilt style sections are still useful to show.
  if (line.startsWith('Index: ')) return true;
  if (line.startsWith('--- ') && i + 1 < lines.length && (lines[i + 1] as string).startsWith('+++ ')) {
    return true;
  }
  return false;
}

function emptyFile(path: string, startLine: number): FileDiff {
  return {
    path,
    oldPath: null,
    newPath: null,
    status: 'modified',
    isBinary: false,
    isSubmodule: false,
    renamedFrom: null,
    oldMode: null,
    newMode: null,
    additions: 0,
    deletions: 0,
    hunks: [],
    headerLines: [],
    startLine,
  };
}

interface WarningSink {
  push(line: number, code: string, message: string, path?: string): void;
}

function makeSink(): { sink: WarningSink; warnings: ParseWarning[]; count: () => number } {
  const warnings: ParseWarning[] = [];
  let dropped = 0;
  return {
    sink: {
      push(line, code, message, path) {
        if (warnings.length >= MAX_WARNINGS) {
          dropped++;
          return;
        }
        warnings.push(path ? { line, code, message, path } : { line, code, message });
      },
    },
    warnings,
    count: () => dropped,
  };
}

/** Parse one file section (from its first header line to the next section). */
export function parseSection(
  lines: string[],
  bounds: SectionBounds,
  sink: WarningSink,
): FileDiff | null {
  const { start, end } = bounds;
  let i = start;
  const first = lines[i] as string;

  let file: FileDiff | null = null;
  const gitPaths = first.startsWith('diff --git ') ? pathsFromGitHeader(first) : null;
  if (first.startsWith('diff --git ') || first.startsWith('diff --cc ') || first.startsWith('diff --combined ')) {
    const guessed = gitPaths ? stripPrefix(gitPaths.newPath) : '(unknown path)';
    file = emptyFile(guessed, start + 1);
    file.headerLines.push(first);
    if (first.startsWith('diff --cc ') || first.startsWith('diff --combined ')) {
      sink.push(start + 1, 'combined-diff', 'Combined (merge) diffs are shown as raw text only.', guessed);
    }
    i++;
  } else if (first.startsWith('Index: ')) {
    file = emptyFile(first.slice('Index: '.length).trim(), start + 1);
    file.headerLines.push(first);
    i++;
  } else if (first.startsWith('--- ')) {
    file = emptyFile('(unknown path)', start + 1);
  } else {
    return null;
  }

  const f = file;
  let sawHunkHeader = false;

  while (i < end) {
    const line = lines[i] as string;
    const lineNo = i + 1;

    if (line.startsWith('@@')) {
      const header = parseHunkHeader(line);
      if (!header) {
        sink.push(lineNo, 'bad-hunk-header', 'A line starting with @@ could not be read as a hunk header.', f.path);
        i++;
        continue;
      }
      sawHunkHeader = true;
      const hunk: Hunk = {
        header: line,
        section: header.section,
        oldStart: header.oldStart,
        oldCount: header.oldCount,
        newStart: header.newStart,
        newCount: header.newCount,
        lines: [],
        truncated: false,
        countMismatch: false,
      };
      i++;
      let oldLeft = header.oldCount;
      let newLeft = header.newCount;
      let oldNo = header.oldStart;
      let newNo = header.newStart;
      let overflow = 0;

      while (i < end) {
        const body = lines[i] as string;
        const head = body.length === 0 ? ' ' : (body[0] as string);
        if (head === '\\') {
          const prev = hunk.lines[hunk.lines.length - 1];
          if (prev) prev.noNewline = true;
          i++;
          continue;
        }
        if (body.startsWith('@@')) break;
        if (head !== ' ' && head !== '+' && head !== '-') break;
        const done = oldLeft <= 0 && newLeft <= 0;
        if (done) {
          // More body lines than the header promised. Keep them and flag it.
          if (body.startsWith('--- ') && i + 1 < end && (lines[i + 1] as string).startsWith('+++ ')) break;
          if (overflow === 0) {
            sink.push(i + 1, 'hunk-count-mismatch', 'A hunk had more lines than its header declared; kept the extra lines.', f.path);
          }
          overflow++;
          hunk.countMismatch = true;
          if (overflow > MAX_HUNK_OVERFLOW) {
            sink.push(i + 1, 'hunk-overflow', 'Stopped reading a runaway hunk after 2000 extra lines.', f.path);
            break;
          }
        }
        if (head === ' ') {
          hunk.lines.push({ kind: 'context', text: body.slice(1), oldNo, newNo, noNewline: false });
          oldNo++;
          newNo++;
          oldLeft--;
          newLeft--;
        } else if (head === '+') {
          hunk.lines.push({ kind: 'add', text: body.slice(1), oldNo: null, newNo, noNewline: false });
          newNo++;
          newLeft--;
          f.additions++;
        } else {
          hunk.lines.push({ kind: 'del', text: body.slice(1), oldNo, newNo: null, noNewline: false });
          oldNo++;
          oldLeft--;
          f.deletions++;
        }
        i++;
      }
      if (oldLeft > 0 || newLeft > 0) {
        hunk.truncated = true;
        sink.push(lineNo, 'truncated-hunk', 'A hunk ended before its declared line count was reached.', f.path);
      }
      f.hunks.push(hunk);
      continue;
    }

    if (line.startsWith('--- ') && i + 1 < end && (lines[i + 1] as string).startsWith('+++ ')) {
      const oldRaw = (line.slice(4).split('\t')[0] as string).trim();
      const newRaw = ((lines[i + 1] as string).slice(4).split('\t')[0] as string).trim();
      f.oldPath = unquotePath(oldRaw);
      f.newPath = unquotePath(newRaw);
      f.headerLines.push(line, lines[i + 1] as string);
      if (f.path === '(unknown path)' || f.path === '') {
        f.path = stripPrefix(f.newPath === '/dev/null' ? f.oldPath : f.newPath);
      }
      i += 2;
      continue;
    }

    if (line.startsWith('new file mode ')) {
      f.newMode = line.slice('new file mode '.length).trim();
      f.status = 'added';
      f.headerLines.push(line);
      i++;
      continue;
    }
    if (line.startsWith('deleted file mode ')) {
      f.oldMode = line.slice('deleted file mode '.length).trim();
      f.status = 'deleted';
      f.headerLines.push(line);
      i++;
      continue;
    }
    if (line.startsWith('old mode ')) {
      f.oldMode = line.slice('old mode '.length).trim();
      f.headerLines.push(line);
      i++;
      continue;
    }
    if (line.startsWith('new mode ')) {
      f.newMode = line.slice('new mode '.length).trim();
      f.headerLines.push(line);
      i++;
      continue;
    }
    if (line.startsWith('rename from ')) {
      f.renamedFrom = unquotePath(line.slice('rename from '.length).trim());
      f.status = 'renamed';
      f.headerLines.push(line);
      i++;
      continue;
    }
    if (line.startsWith('rename to ')) {
      f.path = unquotePath(line.slice('rename to '.length).trim());
      f.status = 'renamed';
      f.headerLines.push(line);
      i++;
      continue;
    }
    if (line.startsWith('copy from ')) {
      f.renamedFrom = unquotePath(line.slice('copy from '.length).trim());
      f.status = 'copied';
      f.headerLines.push(line);
      i++;
      continue;
    }
    if (line.startsWith('copy to ')) {
      f.path = unquotePath(line.slice('copy to '.length).trim());
      f.status = 'copied';
      f.headerLines.push(line);
      i++;
      continue;
    }
    if (line.startsWith('Binary files ') || line.startsWith('Files ') && line.endsWith(' differ')) {
      f.isBinary = true;
      f.headerLines.push(line);
      i++;
      continue;
    }
    if (line.startsWith('GIT binary patch') || line.startsWith('literal ') || line.startsWith('delta ')) {
      f.isBinary = true;
      f.headerLines.push(line);
      // The encoded payload is not decoded and not shown. Skip to the section end.
      break;
    }
    if (line.startsWith('Subproject commit ')) {
      f.isSubmodule = true;
      f.headerLines.push(line);
      i++;
      continue;
    }
    if (line.startsWith('index ') || line.startsWith('similarity index ') || line.startsWith('dissimilarity index ')) {
      f.headerLines.push(line);
      i++;
      continue;
    }
    if (line.startsWith('\\ ')) {
      i++;
      continue;
    }
    if (line.trim() === '') {
      i++;
      continue;
    }

    // Anything else inside a file section is unexpected but not fatal.
    sink.push(
      lineNo,
      'unexpected-line',
      sawHunkHeader
        ? 'A line outside any hunk was skipped.'
        : 'A header line was not recognised and was skipped.',
      f.path,
    );
    i++;
  }

  // Status corrections that need the whole section.
  if (f.status === 'modified') {
    if (f.oldPath === '/dev/null') f.status = 'added';
    else if (f.newPath === '/dev/null') f.status = 'deleted';
    else if (f.newMode && !f.oldMode) f.status = 'added';
    else if (f.oldMode && !f.newMode) f.status = 'deleted';
    else if (f.oldMode && f.newMode && f.oldMode !== f.newMode) f.status = 'mode-change';
  }
  if (f.status === 'added' && f.newPath && f.newPath !== '/dev/null') f.path = stripPrefix(f.newPath);
  if (f.status === 'deleted' && f.oldPath && f.oldPath !== '/dev/null') f.path = stripPrefix(f.oldPath);

  if (f.hunks.length === 0 && !f.isBinary && f.headerLines.length <= 1) return null;
  return f;
}

export interface ParseOptions {
  maxBytes?: number;
}

/** Synchronous parse. Used by tests and by the fast path for small input. */
export function parseDiff(input: string, options: ParseOptions = {}): ParseResult {
  const started = now();
  const maxBytes = options.maxBytes ?? DEFAULT_MAX_BYTES;
  const inputBytes = input.length;
  const issues: ParseIssue[] = [];
  let text = input;

  let inputTruncated = false;
  if (inputBytes > maxBytes) {
    text = input.slice(0, maxBytes);
    inputTruncated = true;
  }

  const lines = splitLines(text);
  const result = parseLines(lines);
  result.inputTruncated = inputTruncated;
  result.inputBytes = inputBytes;

  if (issues.length > 0) result.issues.push(...issues);
  if (inputTruncated) {
    result.issues.push({
      code: 'too-large',
      message:
        'The pasted text was larger than the 8 MB local limit. Only the first 8 MB were parsed. Nothing was sent anywhere: the limit protects this browser tab.',
    });
  }
  if (text.trim().length === 0) {
    result.issues.push({ code: 'empty', message: 'Nothing was pasted yet.' });
  } else if (result.files.length === 0) {
    result.issues.push({
      code: 'not-a-diff',
      message:
        'No unified diff was found. OpenPatch expects lines like "diff --git a/file b/file", "--- a/file" followed by "+++ b/file", or "@@ -1,4 +1,5 @@" hunk headers.',
    });
  }
  result.parseMs = Math.round(now() - started);
  return result;
}

function now(): number {
  if (typeof performance !== 'undefined' && typeof performance.now === 'function') return performance.now();
  return Date.now();
}

/** Parse already-split lines. Shared by the sync and the chunked async path. */
export function parseLines(lines: string[]): ParseResult {
  const { sink, warnings, count } = makeSink();
  const scan = scanSections(lines);
  const files: FileDiff[] = [];
  for (const bounds of scan.sections) {
    const file = parseSection(lines, bounds, sink);
    if (file) files.push(file);
  }
  const preamble = lines.slice(0, scan.preambleEnd).slice(0, MAX_PREAMBLE_LINES);
  let additions = 0;
  let deletions = 0;
  let hunks = 0;
  for (const f of files) {
    additions += f.additions;
    deletions += f.deletions;
    hunks += f.hunks.length;
  }
  return {
    files,
    preamble,
    warnings,
    warningsOmitted: count(),
    issues: [],
    stats: {
      files: files.length,
      additions,
      deletions,
      hunks,
      lines: lines.length,
    },
    totalLines: lines.length,
    inputTruncated: false,
    inputBytes: 0,
    parseMs: 0,
  };
}

/**
 * Chunked parse used by the UI so a very large diff can show real progress
 * instead of freezing the tab. Produces exactly the same result as parseDiff.
 */
export async function parseDiffAsync(
  input: string,
  onProgress?: (fraction: number, detail: string) => void,
  options: ParseOptions = {},
): Promise<ParseResult> {
  const started = now();
  const maxBytes = options.maxBytes ?? DEFAULT_MAX_BYTES;
  const inputBytes = input.length;
  let text = input;
  let inputTruncated = false;
  if (inputBytes > maxBytes) {
    text = input.slice(0, maxBytes);
    inputTruncated = true;
  }

  const lines = splitLines(text);
  const total = lines.length;
  const scan = scanSections(lines);
  const { sink, warnings, count } = makeSink();
  const files: FileDiff[] = [];
  const sections = scan.sections;
  const CHUNK = 40;
  for (let s = 0; s < sections.length; s++) {
    const file = parseSection(lines, sections[s] as SectionBounds, sink);
    if (file) files.push(file);
    if (s % CHUNK === 0 || s === sections.length - 1) {
      const fraction = sections.length === 0 ? 1 : (s + 1) / sections.length;
      onProgress?.(fraction, `${files.length} file${files.length === 1 ? '' : 's'} parsed`);
      await yieldToBrowser();
    }
  }

  let additions = 0;
  let deletions = 0;
  let hunks = 0;
  for (const f of files) {
    additions += f.additions;
    deletions += f.deletions;
    hunks += f.hunks.length;
  }
  const preamble = lines.slice(0, scan.preambleEnd).slice(0, MAX_PREAMBLE_LINES);
  const result: ParseResult = {
    files,
    preamble,
    warnings,
    warningsOmitted: count(),
    issues: [],
    stats: { files: files.length, additions, deletions, hunks, lines: total },
    totalLines: total,
    inputTruncated,
    inputBytes,
    parseMs: Math.round(now() - started),
  };
  if (inputTruncated) {
    result.issues.push({
      code: 'too-large',
      message:
        'The pasted text was larger than the 8 MB local limit. Only the first 8 MB were parsed. Nothing was sent anywhere: the limit protects this browser tab.',
    });
  }
  if (text.trim().length === 0) {
    result.issues.push({ code: 'empty', message: 'Nothing was pasted yet.' });
  } else if (files.length === 0) {
    result.issues.push({
      code: 'not-a-diff',
      message:
        'No unified diff was found. OpenPatch expects lines like "diff --git a/file b/file", "--- a/file" followed by "+++ b/file", or "@@ -1,4 +1,5 @@" hunk headers.',
    });
  }
  return result;
}

function yieldToBrowser(): Promise<void> {
  return new Promise((resolve) => {
    if (typeof setTimeout === 'function') setTimeout(resolve, 0);
    else resolve();
  });
}
