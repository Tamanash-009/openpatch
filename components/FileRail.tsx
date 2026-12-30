'use client';

import { useMemo } from 'react';
import type { FileDiff } from '@/lib/types';

const STATUS_LETTER: Record<string, string> = {
  added: 'A',
  deleted: 'D',
  modified: 'M',
  renamed: 'R',
  copied: 'C',
  'mode-change': 'T',
};

interface Props {
  files: FileDiff[];
  selected: number;
  onSelect: (index: number) => void;
  promptCounts: Map<number, number>;
  query: string;
  onQuery: (value: string) => void;
  onlyPrompts: boolean;
  onOnlyPrompts: (value: boolean) => void;
  onlyBinary: boolean;
  onOnlyBinary: (value: boolean) => void;
}

export default function FileRail({
  files,
  selected,
  onSelect,
  promptCounts,
  query,
  onQuery,
  onlyPrompts,
  onOnlyPrompts,
  onlyBinary,
  onOnlyBinary,
}: Props) {
  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return files
      .map((file, index) => ({ file, index }))
      .filter(({ file, index }) => {
        if (needle && !file.path.toLowerCase().includes(needle)) return false;
        if (onlyPrompts && (promptCounts.get(index) ?? 0) === 0) return false;
        if (onlyBinary && !file.isBinary) return false;
        return true;
      });
  }, [files, query, onlyPrompts, onlyBinary, promptCounts]);

  return (
    <div className="pane" data-pane="files">
      <div className="pane-head">
        <h2 className="pane-title">Changed files</h2>
        <span className="pane-count">{visible.length === files.length ? files.length : `${visible.length}/${files.length}`}</span>
      </div>
      <div className="rail-search">
        <label className="visually-hidden" htmlFor="file-filter">
          Filter files by path
        </label>
        <input
          id="file-filter"
          className="input input-mono"
          type="search"
          placeholder="filter by path"
          value={query}
          onChange={(event) => onQuery(event.target.value)}
        />
      </div>
      <div className="rail-filters">
        <button
          type="button"
          className="filter"
          aria-pressed={onlyPrompts}
          onClick={() => onOnlyPrompts(!onlyPrompts)}
        >
          has prompts
        </button>
        <button
          type="button"
          className="filter"
          aria-pressed={onlyBinary}
          onClick={() => onOnlyBinary(!onlyBinary)}
        >
          binary
        </button>
      </div>
      <div className="pane-body">
        <ul className="file-list">
          {visible.map(({ file, index }) => {
            const prompts = promptCounts.get(index) ?? 0;
            const letter = file.isBinary ? 'B' : (STATUS_LETTER[file.status] ?? 'M');
            return (
              <li key={`${file.path}-${index}`}>
                <button
                  type="button"
                  className="file-item"
                  aria-current={index === selected ? 'true' : 'false'}
                  onClick={() => onSelect(index)}
                >
                  <span className="file-status" data-status={file.isBinary ? 'binary' : file.status} aria-hidden="true">
                    {letter}
                  </span>
                  <span className="file-main">
                    <span className="file-path" title={file.path}>
                      {file.path.includes('/') ? (
                        <>
                          <span className="fp-dir">{file.path.slice(0, file.path.lastIndexOf('/') + 1)}</span>
                          <span className="fp-name">{file.path.slice(file.path.lastIndexOf('/') + 1)}</span>
                        </>
                      ) : (
                        <span className="fp-name">{file.path}</span>
                      )}
                    </span>
                    <span className="file-meta">
                      {file.hunks.length > 0 ? `${file.hunks.length} hunk${file.hunks.length === 1 ? '' : 's'}` : 'no line changes'}
                      {prompts > 0 ? (
                        <span className="prompt-pip">
                          <span aria-hidden="true">▲</span>
                          {prompts}
                        </span>
                      ) : null}
                    </span>
                  </span>
                  <span className="file-counts mono">
                    <span className="num-add">+{file.additions}</span>
                    <span className="num-del">−{file.deletions}</span>
                  </span>
                </button>
              </li>
            );
          })}
          {visible.length === 0 ? (
            <li>
              <p className="empty-hint">No file matches that filter.</p>
            </li>
          ) : null}
        </ul>
      </div>
    </div>
  );
}
