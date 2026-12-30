'use client';

import { useState } from 'react';
import type { ChecklistItem, ReviewPrompt } from '@/lib/types';

export interface PromptGroup {
  fileIndex: number;
  path: string;
  prompts: ReviewPrompt[];
}

interface Props {
  groups: PromptGroup[];
  prompts: ReviewPrompt[];
  omitted: number;
  checklist: ChecklistItem[];
  checked: Record<string, boolean>;
  onToggleCheck: (id: string) => void;
  onOpenPrompt: (prompt: ReviewPrompt) => void;
  tab: 'prompts' | 'checklist' | 'export';
  onTab: (tab: 'prompts' | 'checklist' | 'export') => void;
  exportPane: React.ReactNode;
}

export function HonestBanner() {
  const [open, setOpen] = useState(false);
  return (
    <div className="honest-banner" role="note">
      <strong>Review prompts, not secret detection.</strong>
      <p>
        These are pattern matches over the added lines. The list is incomplete and it will flag harmless strings.
        Nothing here is a verdict: read the line yourself.
      </p>
      <button type="button" className="honest-more" onClick={() => setOpen(!open)} aria-expanded={open}>
        {open ? 'Hide what this does not cover' : 'What this does not cover'}
      </button>
      {open ? (
        <div className="honest-detail">
          <ul>
            <li>The diff pane shows your text exactly as you pasted it, unmasked. Only the prompts and the exported note mask anything.</li>
            <li>Only added lines are scanned. Deleted lines, context lines and binary files are not.</li>
            <li>No entropy threshold, pattern list or regex can find a secret it has never seen the shape of.</li>
            <li>Test fixtures, documentation and example keys match the same rules as live ones.</li>
            <li>Nothing was executed, built or tested, and the patch was never applied.</li>
            <li>This is not a replacement for a secret scanner in CI, and it is not a security review.</li>
          </ul>
        </div>
      ) : null}
    </div>
  );
}

export default function ReviewPane({
  groups,
  prompts,
  omitted,
  checklist,
  checked,
  onToggleCheck,
  onOpenPrompt,
  tab,
  onTab,
  exportPane,
}: Props) {
  const done = checklist.filter((item) => checked[item.id]).length;
  const percent = checklist.length === 0 ? 0 : Math.round((done / checklist.length) * 100);

  return (
    <div className="pane" data-pane="review">
      <div className="tabs" role="tablist" aria-label="Review tools">
        <button
          type="button"
          className="tab"
          role="tab"
          aria-selected={tab === 'prompts'}
          onClick={() => onTab('prompts')}
        >
          Prompts
          {prompts.length > 0 ? <span className="tab-badge">{prompts.length}</span> : null}
        </button>
        <button
          type="button"
          className="tab"
          role="tab"
          aria-selected={tab === 'checklist'}
          onClick={() => onTab('checklist')}
        >
          Checklist
          <span className="tab-badge" style={{ background: 'transparent', color: 'var(--muted)', borderColor: 'var(--line)' }}>
            {done}/{checklist.length}
          </span>
        </button>
        <button
          type="button"
          className="tab"
          role="tab"
          aria-selected={tab === 'export'}
          onClick={() => onTab('export')}
        >
          Export
        </button>
      </div>

      {tab === 'prompts' ? (
        <div className="pane-body">
          <HonestBanner />
          {groups.length === 0 ? (
            <p className="empty-hint">
              No prompts were raised. That is not a clean bill of health: the rules cover a short list of shapes, so read
              the diff yourself.
            </p>
          ) : (
            groups.map((group) => (
              <section className="prompt-group" key={group.fileIndex}>
                <h3 className="prompt-file-head">
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{group.path}</span>
                  <span style={{ marginLeft: 'auto', color: 'var(--muted)' }}>{group.prompts.length}</span>
                </h3>
                {group.prompts.map((prompt) => (
                  <button
                    type="button"
                    className="prompt-card"
                    key={prompt.id}
                    data-kind={prompt.kind}
                    onClick={() => onOpenPrompt(prompt)}
                  >
                    <span className="prompt-top">
                      <span className="prompt-label">{prompt.label}</span>
                      <span className="prompt-line">{prompt.line === null ? 'file' : `line ${prompt.line}`}</span>
                    </span>
                    <span className="prompt-top">
                      <span className={`tag ${prompt.confidence === 'pattern' ? 'tag-pattern' : 'tag-heuristic'}`}>
                        {prompt.confidence}
                      </span>
                    </span>
                    {prompt.maskedSnippet ? <span className="prompt-snippet">{prompt.maskedSnippet}</span> : null}
                    <span className="prompt-detail">{prompt.detail}</span>
                  </button>
                ))}
              </section>
            ))
          )}
          {omitted > 0 ? (
            <p className="empty-hint">
              {omitted} more prompts were found and not shown. The diff is large enough that the list would stop being
              readable; review it file by file.
            </p>
          ) : null}
        </div>
      ) : null}

      {tab === 'checklist' ? (
        <div className="pane-body">
          <div className="progress-line">
            <span>
              {done}/{checklist.length}
            </span>
            <span className="progress-track" aria-hidden="true">
              <span className="progress-fill" style={{ width: `${percent}%`, display: 'block' }} />
            </span>
            <span>{percent}%</span>
          </div>
          <ul className="checklist">
            {checklist.map((item) => (
              <li key={item.id}>
                <label className="check-item" data-checked={checked[item.id] ? 'true' : 'false'}>
                  <input
                    type="checkbox"
                    className="visually-hidden"
                    checked={Boolean(checked[item.id])}
                    onChange={() => onToggleCheck(item.id)}
                  />
                  <span className="check-box" data-checked={checked[item.id] ? 'true' : 'false'} aria-hidden="true">
                    ✓
                  </span>
                  <span>
                    <span className="check-label">{item.label}</span>
                    <p className="check-why">{item.rationale}</p>
                    <span className="check-meta">
                      <span className="tag">{item.category}</span>
                      {item.derived ? <span className="tag tag-pattern">from this diff</span> : <span className="tag">always</span>}
                    </span>
                  </span>
                </label>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {tab === 'export' ? <div className="pane-body">{exportPane}</div> : null}
    </div>
  );
}
