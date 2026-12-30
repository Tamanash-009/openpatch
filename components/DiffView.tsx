'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import type { FileDiff, ReviewPrompt } from '@/lib/types';

const ROW_H = 24;
const OVERSCAN = 14;
const WRAP_LIMIT = 4000;

type Row =
  | { k: 'file'; f: number }
  | { k: 'hunk'; f: number; h: number }
  | { k: 'line'; f: number; h: number; l: number }
  | { k: 'note'; f: number; text: string };

interface Props {
  files: FileDiff[];
  promptsByLine: Map<string, ReviewPrompt[]>;
  focus: { file: number; line: number | null; nonce: number } | null;
  wrap: boolean;
  onWrapChange: (value: boolean) => void;
  onOpenPrompt: (prompt: ReviewPrompt) => void;
}

export default function DiffView({ files, promptsByLine, focus, wrap, onWrapChange, onOpenPrompt }: Props) {
  const scroller = useRef<HTMLDivElement | null>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [viewportHeight, setViewportHeight] = useState(640);

  const { rows, lineIndex, fileIndex } = useMemo(() => {
    const rows: Row[] = [];
    const lineIndex = new Map<string, number>();
    const fileIndex = new Map<number, number>();
    files.forEach((file, f) => {
      fileIndex.set(f, rows.length);
      rows.push({ k: 'file', f });
      if (file.hunks.length === 0) {
        rows.push({
          k: 'note',
          f,
          text: file.isBinary
            ? 'Binary file. Git records that it changed, not what changed inside it.'
            : 'No line changes in this file: mode, rename or metadata only.',
        });
      }
      file.hunks.forEach((hunk, h) => {
        rows.push({ k: 'hunk', f, h });
        hunk.lines.forEach((line, l) => {
          rows.push({ k: 'line', f, h, l });
          if (line.newNo !== null) lineIndex.set(`${f}:${line.newNo}`, rows.length - 1);
          if (line.noNewline) rows.push({ k: 'note', f, text: '\\ No newline at end of file' });
        });
      });
    });
    return { rows, lineIndex, fileIndex };
  }, [files]);

  const effectiveWrap = wrap && rows.length <= WRAP_LIMIT;

  useEffect(() => {
    const node = scroller.current;
    if (!node) return;
    const measure = () => setViewportHeight(node.clientHeight);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!focus) return;
    const node = scroller.current;
    if (!node) return;
    const target =
      focus.line === null ? (fileIndex.get(focus.file) ?? 0) : (lineIndex.get(`${focus.file}:${focus.line}`) ?? fileIndex.get(focus.file) ?? 0);
    const top = Math.max(0, target * ROW_H - node.clientHeight / 3);
    node.scrollTo({ top, behavior: 'auto' });
    setScrollTop(top);
  }, [focus, fileIndex, lineIndex]);

  const start = effectiveWrap ? 0 : Math.max(0, Math.floor(scrollTop / ROW_H) - OVERSCAN);
  const end = effectiveWrap ? rows.length : Math.min(rows.length, Math.ceil((scrollTop + viewportHeight) / ROW_H) + OVERSCAN);
  const visible = rows.slice(start, end);

  return (
    <div className="pane" data-pane="diff">
      <div className="diff-toolbar">
        <span className="diff-file-label" title={files[0]?.path}>
          {files.length} file{files.length === 1 ? '' : 's'} · {rows.length.toLocaleString()} rows
        </span>
        <div className="topbar-spacer" />
        <button
          type="button"
          className="btn btn-sm btn-ghost"
          onClick={() => onWrapChange(!wrap)}
          aria-pressed={wrap}
          title={wrap && rows.length > WRAP_LIMIT ? 'Line wrapping is turned off automatically above 4,000 rows.' : 'Toggle line wrapping'}
        >
          {wrap ? 'Wrap on' : 'Wrap off'}
        </button>
      </div>
      <div
        className="diff-scroll"
        ref={scroller}
        onScroll={(event) => setScrollTop(event.currentTarget.scrollTop)}
        tabIndex={0}
        aria-label="Diff content"
      >
        <div
          className="diff-rows"
          data-wrap={effectiveWrap ? 'true' : 'false'}
          style={effectiveWrap ? undefined : { height: rows.length * ROW_H }}
        >
          {visible.map((row, i) => {
            const offset = effectiveWrap ? undefined : { transform: `translateY(${(start + i) * ROW_H}px)` };
            if (row.k === 'file') {
              const file = files[row.f] as FileDiff;
              return (
                <div key={`f-${row.f}`} className="diff-file-header" style={offset}>
                  <span style={{ color: 'var(--text)', fontWeight: 600 }}>{file.path}</span>
                  <span className="num-add">+{file.additions}</span>
                  <span className="num-del">−{file.deletions}</span>
                  {file.status !== 'modified' ? <span style={{ color: 'var(--muted)' }}>{file.status}</span> : null}
                  {file.isBinary ? <span style={{ color: 'var(--warn)' }}>binary</span> : null}
                </div>
              );
            }
            if (row.k === 'hunk') {
              const hunk = files[row.f]?.hunks[row.h];
              if (!hunk) return null;
              return (
                <div key={`h-${row.f}-${row.h}`} className="diff-hunk-header" style={offset}>
                  <span>{hunk.header}</span>
                  {hunk.countMismatch ? <span style={{ color: 'var(--warn)' }}>counts did not match</span> : null}
                  {hunk.truncated ? <span style={{ color: 'var(--warn)' }}>truncated</span> : null}
                </div>
              );
            }
            if (row.k === 'note') {
              return (
                <div key={`n-${row.f}-${start + i}`} className="diff-note" style={offset}>
                  {row.text}
                </div>
              );
            }
            const line = files[row.f]?.hunks[row.h]?.lines[row.l];
            if (!line) return null;
            const flagged = line.newNo !== null ? promptsByLine.get(`${row.f}:${line.newNo}`) : undefined;
            const key = `l-${row.f}-${row.h}-${row.l}`;
            return (
              <div
                key={key}
                className="diff-row"
                data-kind={line.kind}
                data-flagged={flagged && flagged.length > 0 ? 'true' : 'false'}
                style={offset}
                title={flagged && flagged.length > 0 ? flagged.map((p) => p.label).join(' · ') : undefined}
                onClick={() => {
                  if (flagged && flagged.length > 0) onOpenPrompt(flagged[0] as ReviewPrompt);
                }}
              >
                <span className="ln">{line.oldNo ?? ''}</span>
                <span className="ln">{line.newNo ?? ''}</span>
                <span className="mark" aria-hidden="true">
                  {line.kind === 'add' ? '+' : line.kind === 'del' ? '−' : ' '}
                </span>
                <span className="code">{line.text.length === 0 ? ' ' : line.text}</span>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
