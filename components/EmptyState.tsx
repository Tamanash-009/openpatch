'use client';

import { useRef, useState } from 'react';

interface Props {
  value: string;
  onChange: (value: string) => void;
  onReview: () => void;
  onLoadSample: () => void;
  onFile: (file: File) => void;
  busy: boolean;
  error: string | null;
}

const PLACEHOLDER = `diff --git a/src/app.ts b/src/app.ts
index 1a2b3c4..5d6e7f8 100644
--- a/src/app.ts
+++ b/src/app.ts
@@ -1,4 +1,5 @@
 export function start() {
-  return boot();
+  log('starting');
+  return boot();
 }`;

export default function EmptyState({ value, onChange, onReview, onLoadSample, onFile, busy, error }: Props) {
  const [dragging, setDragging] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const areaRef = useRef<HTMLTextAreaElement | null>(null);

  const canReview = value.trim().length > 0 && !busy;

  return (
    <div className="empty">
      <div>
        <span className="empty-eyebrow">
          <span className="chip-dot" aria-hidden="true" />
          Paste · read · review
        </span>
        <h2 className="empty-title">
          Read a patch the way a reviewer <em>actually</em> reads it.
        </h2>
        <p className="empty-lede">
          Drop in the output of <span className="mono">git diff</span>, a <span className="mono">.patch</span> file or a
          pull request download. OpenPatch groups the files and hunks, counts the lines, points at lines worth a second
          look and writes the review note. The patch never leaves this tab, and it is never applied.
        </p>

        <div
          className="drop"
          data-dragging={dragging}
          onDragOver={(event) => {
            event.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(event) => {
            event.preventDefault();
            setDragging(false);
            const file = event.dataTransfer.files?.[0];
            if (file) onFile(file);
          }}
        >
          <div className="drop-head">
            <span>Unified diff</span>
            <span className="mono" style={{ marginLeft: 'auto' }}>
              {value.length > 0 ? `${value.split('\n').length.toLocaleString()} lines pasted` : 'paste, drop or load the sample'}
            </span>
          </div>
          <label className="visually-hidden" htmlFor="diff-input">
            Paste a unified diff
          </label>
          <textarea
            id="diff-input"
            ref={areaRef}
            className="drop-area"
            spellCheck={false}
            autoComplete="off"
            autoCapitalize="off"
            placeholder={PLACEHOLDER}
            value={value}
            onChange={(event) => onChange(event.target.value)}
            onKeyDown={(event) => {
              if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
                event.preventDefault();
                if (canReview) onReview();
              }
            }}
          />
          <div className="drop-actions">
            <button type="button" className="btn btn-primary" onClick={onReview} disabled={!canReview}>
              Review diff
            </button>
            <button type="button" className="btn" onClick={() => inputRef.current?.click()}>
              Open a file
            </button>
            <button type="button" className="btn btn-ghost" onClick={onLoadSample}>
              Load synthetic sample
            </button>
            <input
              ref={inputRef}
              type="file"
              accept=".diff,.patch,text/plain"
              aria-label="Open a diff file"
              className="visually-hidden"
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (file) onFile(file);
                event.target.value = '';
              }}
            />
            <span className="drop-hint">⌘/Ctrl + Enter</span>
          </div>
        </div>
        {error ? (
          <p className="mono" style={{ color: 'var(--danger)', fontSize: 11.5, marginTop: 10 }}>
            {error}
          </p>
        ) : null}
      </div>

      <aside>
        <div className="side-card">
          <h3>What it does</h3>
          <ul>
            <li>Parses the diff into files, hunks and numbered lines.</li>
            <li>Prompts you at lines that look like credentials, and at files that usually deserve a slow read.</li>
            <li>Gives you a checklist, and exports a PR note with matched values masked.</li>
          </ul>
        </div>
        <div className="side-card">
          <h3>What it does not do</h3>
          <ul>
            <li>
              It does not detect secrets. The prompts are patterns over text: they miss things and they flag harmless
              strings.
            </li>
            <li>It never runs, applies, builds or tests the patch.</li>
            <li>It does not upload anything, and it has no account, server or database.</li>
          </ul>
        </div>
        <div className="side-card">
          <h3>Privacy</h3>
          <p>
            Everything happens in this browser tab. There is no network code in the app and the page policy blocks
            outbound requests. Close the tab and the diff is gone.
          </p>
        </div>
      </aside>
    </div>
  );
}
