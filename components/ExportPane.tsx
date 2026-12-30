'use client';

import { useEffect, useMemo, useState } from 'react';
import { buildPrNote, noteFileName } from '@/lib/exportNote';
import type { ChecklistItem, ParseResult, ReviewPrompt } from '@/lib/types';

interface Props {
  result: ParseResult;
  prompts: ReviewPrompt[];
  checklist: ChecklistItem[];
  checked: Record<string, boolean>;
  title: string;
  onTitle: (value: string) => void;
  reviewer: string;
  onReviewer: (value: string) => void;
  includeSnippets: boolean;
  onIncludeSnippets: (value: boolean) => void;
}

export default function ExportPane({
  result,
  prompts,
  checklist,
  checked,
  title,
  onTitle,
  reviewer,
  onReviewer,
  includeSnippets,
  onIncludeSnippets,
}: Props) {
  const [copied, setCopied] = useState<'idle' | 'done' | 'failed'>('idle');
  const [generatedAt, setGeneratedAt] = useState<Date | null>(null);

  useEffect(() => {
    setGeneratedAt(new Date());
  }, [result]);

  const note = useMemo(() => {
    if (!generatedAt) return '';
    return buildPrNote(result, prompts, checklist, {
      title,
      includeSnippets,
      checked,
      reviewer,
      generatedAt,
    });
  }, [result, prompts, checklist, title, includeSnippets, checked, reviewer, generatedAt]);

  const done = checklist.filter((item) => checked[item.id]).length;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(note);
      setCopied('done');
      setTimeout(() => setCopied('idle'), 2400);
    } catch {
      setCopied('failed');
      setTimeout(() => setCopied('idle'), 3600);
    }
  };

  const download = () => {
    const blob = new Blob([note], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = noteFileName(title);
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <div>
      <div className="export-form">
        <div className="field">
          <label htmlFor="note-title">Note title</label>
          <input
            id="note-title"
            className="input"
            value={title}
            onChange={(event) => onTitle(event.target.value)}
            placeholder="Review note"
            maxLength={120}
          />
        </div>
        <div className="field">
          <label htmlFor="note-reviewer">Reviewer</label>
          <input
            id="note-reviewer"
            className="input"
            value={reviewer}
            onChange={(event) => onReviewer(event.target.value)}
            placeholder="optional"
            maxLength={80}
          />
        </div>
        <label className="switch">
          <input
            type="checkbox"
            checked={includeSnippets}
            onChange={(event) => onIncludeSnippets(event.target.checked)}
            style={{ marginTop: 3 }}
          />
          <span>
            Include masked snippets for matched lines. Recognized values, including neighboring matches, are masked. Other private context may remain; review the note before sharing.
          </span>
        </label>
        <div className="export-actions">
          <button type="button" className="btn btn-primary" onClick={download}>
            Download .md
          </button>
          <button type="button" className="btn" onClick={copy}>
            {copied === 'done' ? 'Copied' : copied === 'failed' ? 'Copy failed' : 'Copy markdown'}
          </button>
        </div>
        <p className="mono" style={{ fontSize: 10.5, color: 'var(--muted)', margin: 0 }}>
          The file is built in this tab. Nothing is uploaded, and the download never leaves your machine.
        </p>
      </div>
      <div className="export-meta">
        <span>{result.stats.files} files</span>
        <span className="num-add">+{result.stats.additions}</span>
        <span className="num-del">−{result.stats.deletions}</span>
        <span>{prompts.length} prompts</span>
        <span>
          {done}/{checklist.length} ticked
        </span>
        <span>{note.split('\n').length} lines of markdown</span>
      </div>
      <pre className="note-preview" aria-label="Preview of the exported note">
        {note}
      </pre>
    </div>
  );
}
