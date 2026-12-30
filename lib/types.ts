/** Core data model for a parsed unified diff. Everything here is plain data. */

export type LineKind = 'context' | 'add' | 'del';

export type FileStatus =
  | 'added'
  | 'deleted'
  | 'modified'
  | 'renamed'
  | 'copied'
  | 'mode-change';

export interface DiffLine {
  kind: LineKind;
  /** Line text without the leading diff marker. */
  text: string;
  /** 1-based line number in the old file, or null when the line is added. */
  oldNo: number | null;
  /** 1-based line number in the new file, or null when the line is deleted. */
  newNo: number | null;
  /** True when a "\ No newline at end of file" marker followed this line. */
  noNewline: boolean;
}

export interface Hunk {
  /** Raw header line, e.g. "@@ -12,7 +12,8 @@ function name". */
  header: string;
  /** Text after the closing @@, usually the enclosing function. */
  section: string;
  oldStart: number;
  oldCount: number;
  newStart: number;
  newCount: number;
  lines: DiffLine[];
  /** Input ended before the header's declared line counts were reached. */
  truncated: boolean;
  /** More body lines followed than the header declared. */
  countMismatch: boolean;
}

export interface FileDiff {
  /** New path where there is one, otherwise the old path. */
  path: string;
  oldPath: string | null;
  newPath: string | null;
  status: FileStatus;
  isBinary: boolean;
  isSubmodule: boolean;
  renamedFrom: string | null;
  oldMode: string | null;
  newMode: string | null;
  additions: number;
  deletions: number;
  hunks: Hunk[];
  /** Extended header lines (index, mode, rename, similarity ...) kept verbatim. */
  headerLines: string[];
  /** 1-based line number in the pasted text where this file section starts. */
  startLine: number;
}

export interface ParseWarning {
  /** 1-based line number in the pasted text. */
  line: number;
  code: string;
  message: string;
  /** File path this warning belongs to, when known. */
  path?: string;
}

export interface ParseIssue {
  code: 'empty' | 'not-a-diff' | 'too-large' | 'no-files';
  message: string;
  line?: number;
}

export interface DiffStats {
  files: number;
  additions: number;
  deletions: number;
  hunks: number;
  lines: number;
}

export interface ParseResult {
  files: FileDiff[];
  /** Lines before the first file section (git format-patch mail headers, commit message). */
  preamble: string[];
  warnings: ParseWarning[];
  /** Warnings that were counted but not stored because the cap was reached. */
  warningsOmitted: number;
  issues: ParseIssue[];
  stats: DiffStats;
  /** Total lines in the pasted text. */
  totalLines: number;
  /** Input was cut at the size cap; parsing covers the prefix only. */
  inputTruncated: boolean;
  /** Bytes of pasted text (UTF-8 length estimate). */
  inputBytes: number;
  parseMs: number;
}

export type PromptKind = 'secret' | 'risk';
export type PromptConfidence = 'pattern' | 'heuristic';

export interface ReviewPrompt {
  /** Stable id: rule + file + line, so checklist state survives re-parsing. */
  id: string;
  ruleId: string;
  kind: PromptKind;
  confidence: PromptConfidence;
  label: string;
  detail: string;
  file: string;
  /** 1-based line number in the new file, when the prompt is tied to a line. */
  line: number | null;
  /** Diff line number in the new file (for jumping), null for file-level prompts. */
  newLine: number | null;
  /** The offending text with the matched span masked. Never the raw secret. */
  maskedSnippet: string;
  /** How much of the snippet was masked, for the honest "this is a guess" note. */
  maskedChars: number;
}

export interface ChecklistItem {
  id: string;
  label: string;
  rationale: string;
  /** True when the item came from something OpenPatch noticed in the diff. */
  derived: boolean;
  promptIds: string[];
  category: 'secrets' | 'behaviour' | 'dependencies' | 'data' | 'process';
}
