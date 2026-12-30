'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import DiffView from './DiffView';
import EmptyState from './EmptyState';
import ErrorPanel from './ErrorPanel';
import ExportPane from './ExportPane';
import FileRail from './FileRail';
import LoadingOverlay from './LoadingOverlay';
import ReviewPane, { type PromptGroup } from './ReviewPane';
import TopBar, { type Theme } from './TopBar';
import { buildChecklist } from '@/lib/checklist';
import { DEFAULT_MAX_BYTES, parseDiffAsync } from '@/lib/parse';
import { SAMPLE_DIFF, SAMPLE_DIFF_TITLE } from '@/lib/sample';
import { scanPrompts } from '@/lib/sensitivity';
import type { ChecklistItem, ParseResult, ReviewPrompt } from '@/lib/types';

type Status = 'empty' | 'parsing' | 'ready' | 'error';
type MobileTab = 'files' | 'diff' | 'review';
type ReviewTab = 'prompts' | 'checklist' | 'export';

interface Review {
  result: ParseResult;
  prompts: ReviewPrompt[];
  omitted: number;
  checklist: ChecklistItem[];
}

interface Failure {
  title: string;
  message: string;
  quote: string | null;
}

export default function Workbench() {
  const [status, setStatus] = useState<Status>('empty');
  const [input, setInput] = useState('');
  const [review, setReview] = useState<Review | null>(null);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [progress, setProgress] = useState({ fraction: 0, stage: '', detail: '' });
  const [theme, setTheme] = useState<Theme>('graphite');
  const [mobileTab, setMobileTab] = useState<MobileTab>('diff');
  const [reviewTab, setReviewTab] = useState<ReviewTab>('prompts');
  const [selectedFile, setSelectedFile] = useState(0);
  const [focus, setFocus] = useState<{ file: number; line: number | null; nonce: number } | null>(null);
  const [query, setQuery] = useState('');
  const [onlyPrompts, setOnlyPrompts] = useState(false);
  const [onlyBinary, setOnlyBinary] = useState(false);
  const [wrap, setWrap] = useState(false);
  const [checked, setChecked] = useState<Record<string, boolean>>({});
  const [title, setTitle] = useState('Review note');
  const [reviewer, setReviewer] = useState('');
  const [includeSnippets, setIncludeSnippets] = useState(false);
  const [announce, setAnnounce] = useState('');
  const [installEvent, setInstallEvent] = useState<{ prompt: () => Promise<void> } | null>(null);
  const [inputError, setInputError] = useState<string | null>(null);
  const runToken = useRef(0);

  useEffect(() => {
    const current = document.documentElement.dataset.theme;
    if (current === 'paper' || current === 'graphite') setTheme(current);
  }, []);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try {
      localStorage.setItem('openpatch.theme', theme);
    } catch {
      /* storage can be blocked; the theme still applies for this session */
    }
  }, [theme]);

  useEffect(() => {
    if (!('serviceWorker' in navigator)) return;
    const register = () => {
      navigator.serviceWorker.register('/sw.js').catch(() => {
        /* offline support is a bonus; the app works without it */
      });
    };
    if (document.readyState === 'complete') register();
    else window.addEventListener('load', register, { once: true });
    return () => window.removeEventListener('load', register);
  }, []);

  useEffect(() => {
    const handler = (event: Event) => {
      event.preventDefault();
      setInstallEvent(event as unknown as { prompt: () => Promise<void> });
    };
    window.addEventListener('beforeinstallprompt', handler);
    return () => window.removeEventListener('beforeinstallprompt', handler);
  }, []);

  const run = useCallback(async (text: string, suggestedTitle?: string) => {
    if (text.trim().length === 0) {
      setInputError('Paste a diff first.');
      return;
    }
    const token = ++runToken.current;
    setStatus('parsing');
    setProgress({ fraction: 0.02, stage: 'Reading the pasted text', detail: `${text.split('\n').length.toLocaleString()} lines` });

    try {
      const result = await parseDiffAsync(
        text,
        (fraction, detail) => {
          if (runToken.current !== token) return;
          setProgress({ fraction: 0.1 + fraction * 0.85, stage: 'Parsing files and hunks', detail });
        },
        { maxBytes: DEFAULT_MAX_BYTES },
      );
      if (runToken.current !== token) return;

      const blocking = result.issues.find((issue) => issue.code === 'empty' || issue.code === 'not-a-diff');
      if (blocking) {
        setFailure({
          title: 'That text is not a unified diff',
          message: blocking.message,
          quote: text.split('\n').slice(0, 6).join('\n').slice(0, 400),
        });
        setStatus('error');
        return;
      }

      setProgress({ fraction: 0.97, stage: 'Collecting review prompts', detail: `${result.files.length} files` });
      const scan = scanPrompts(result);
      const checklist = buildChecklist(result, scan.prompts);
      setReview({ result, prompts: scan.prompts, omitted: scan.omitted, checklist });
      setChecked({});
      setReviewer('');
      setIncludeSnippets(false);
      setSelectedFile(0);
      setFocus({ file: 0, line: null, nonce: Date.now() });
      setQuery('');
      setOnlyPrompts(false);
      setOnlyBinary(false);
      const subject = result.preamble.find((line) => /^Subject:/i.test(line));
      setTitle(suggestedTitle ?? (subject ? subject.replace(/^Subject:\s*/i, '').trim() : 'Review note'));
      setReviewTab(scan.prompts.length > 0 ? 'prompts' : 'checklist');
      setMobileTab('diff');
      setStatus('ready');
      setAnnounce(
        `Parsed ${result.stats.files} files, ${result.stats.additions} added lines, ${result.stats.deletions} deleted lines, ${scan.prompts.length} review prompts.`,
      );
    } catch (error) {
      if (runToken.current !== token) return;
      setFailure({
        title: 'The diff could not be read',
        message:
          error instanceof Error
            ? `The parser stopped with: ${error.message}. Nothing was uploaded and nothing was applied.`
            : 'The parser stopped unexpectedly. Nothing was uploaded and nothing was applied.',
        quote: null,
      });
      setStatus('error');
    }
  }, []);

  const onFile = useCallback(
    (file: File) => {
      setInputError(null);
      if (file.size > DEFAULT_MAX_BYTES) {
        setInputError(`${file.name} is ${(file.size / 1024 / 1024).toFixed(1)} MB. The local limit is 8 MB.`);
        return;
      }
      const reader = new FileReader();
      setStatus('parsing');
      setProgress({ fraction: 0, stage: `Reading ${file.name}`, detail: '0%' });
      reader.onprogress = (event) => {
        if (!event.lengthComputable) return;
        setProgress({
          fraction: (event.loaded / event.total) * 0.9,
          stage: `Reading ${file.name}`,
          detail: `${Math.round((event.loaded / event.total) * 100)}%`,
        });
      };
      reader.onload = () => {
        const text = typeof reader.result === 'string' ? reader.result : '';
        setInput(text);
        void run(text);
      };
      reader.onerror = () => {
        setStatus('empty');
        setInputError(`That file could not be read: ${reader.error?.message ?? 'unknown error'}.`);
      };
      reader.readAsText(file);
    },
    [run],
  );

  const loadSample = useCallback(() => {
    setInput(SAMPLE_DIFF);
    setInputError(null);
    void run(SAMPLE_DIFF, SAMPLE_DIFF_TITLE);
  }, [run]);

  const backToInput = useCallback(() => {
    setStatus('empty');
    setFailure(null);
    setReview(null);
  }, []);

  const promptsByLine = useMemo(() => {
    const map = new Map<string, ReviewPrompt[]>();
    if (!review) return map;
    const index = new Map<string, number>();
    review.result.files.forEach((file, i) => {
      if (!index.has(file.path)) index.set(file.path, i);
    });
    for (const prompt of review.prompts) {
      if (prompt.line === null) continue;
      const fi = index.get(prompt.file);
      if (fi === undefined) continue;
      const key = `${fi}:${prompt.line}`;
      const list = map.get(key);
      if (list) list.push(prompt);
      else map.set(key, [prompt]);
    }
    return map;
  }, [review]);

  const promptCounts = useMemo(() => {
    const counts = new Map<number, number>();
    if (!review) return counts;
    const index = new Map<string, number>();
    review.result.files.forEach((file, i) => {
      if (!index.has(file.path)) index.set(file.path, i);
    });
    for (const prompt of review.prompts) {
      const fi = index.get(prompt.file);
      if (fi === undefined) continue;
      counts.set(fi, (counts.get(fi) ?? 0) + 1);
    }
    return counts;
  }, [review]);

  const groups = useMemo<PromptGroup[]>(() => {
    if (!review) return [];
    const byFile = new Map<number, PromptGroup>();
    for (const prompt of review.prompts) {
      const fi = review.result.files.findIndex((file) => file.path === prompt.file);
      if (fi < 0) continue;
      const existing = byFile.get(fi);
      if (existing) existing.prompts.push(prompt);
      else byFile.set(fi, { fileIndex: fi, path: prompt.file, prompts: [prompt] });
    }
    return [...byFile.values()].sort((a, b) => a.fileIndex - b.fileIndex);
  }, [review]);

  const openPrompt = useCallback(
    (prompt: ReviewPrompt) => {
      if (!review) return;
      const fi = review.result.files.findIndex((file) => file.path === prompt.file);
      if (fi < 0) return;
      setSelectedFile(fi);
      setFocus({ file: fi, line: prompt.line, nonce: Date.now() });
      setMobileTab('diff');
    },
    [review],
  );

  const selectFile = useCallback((index: number) => {
    setSelectedFile(index);
    setFocus({ file: index, line: null, nonce: Date.now() });
    setMobileTab('diff');
  }, []);

  const toggleCheck = useCallback((id: string) => {
    setChecked((current) => ({ ...current, [id]: !current[id] }));
  }, []);

  const install = useCallback(() => {
    if (!installEvent) return;
    void installEvent.prompt();
    setInstallEvent(null);
  }, [installEvent]);

  const stats = review?.result.stats;

  return (
    <div className="shell">
      <a className="skip-link" href="#diff-region">
        Skip to the diff
      </a>
      <TopBar
        theme={theme}
        onToggleTheme={() => setTheme(theme === 'graphite' ? 'paper' : 'graphite')}
        onNewDiff={backToInput}
        onInstall={install}
        canInstall={installEvent !== null}
        hasReview={status === 'ready' || status === 'error'}
      />

      {status === 'ready' && review && stats ? (
        <div className="statusbar">
          <span>
            <strong>{stats.files}</strong> files
          </span>
          <span className="status-sep" aria-hidden="true" />
          <span>
            <span className="num-add">+{stats.additions}</span> <span className="num-del">−{stats.deletions}</span>
          </span>
          <span className="status-sep" aria-hidden="true" />
          <span>
            <strong>{stats.hunks}</strong> hunks
          </span>
          <span className="status-sep" aria-hidden="true" />
          <span>
            <strong>{review.prompts.length}</strong> prompts
          </span>
          <span className="status-sep" aria-hidden="true" />
          <span className="hide-sm">parsed in {review.result.parseMs} ms</span>
          {review.result.warnings.length > 0 ? (
            <>
              <span className="status-sep" aria-hidden="true" />
              <span style={{ color: 'var(--warn)' }}>
                {review.result.warnings.length} parse warning{review.result.warnings.length === 1 ? '' : 's'}
              </span>
            </>
          ) : null}
          <span className="topbar-spacer" />
          <span className="status-honest">
            <span aria-hidden="true">!</span> Prompts are not secret detection
          </span>
        </div>
      ) : null}

      {status === 'empty' ? (
        <EmptyState
          value={input}
          onChange={(value) => {
            setInput(value);
            setInputError(null);
          }}
          onReview={() => void run(input)}
          onLoadSample={loadSample}
          onFile={onFile}
          busy={false}
          error={inputError}
        />
      ) : null}

      {status === 'error' && failure ? (
        <ErrorPanel
          title={failure.title}
          message={failure.message}
          quote={failure.quote}
          onBack={backToInput}
          onSample={loadSample}
        />
      ) : null}

      {status === 'ready' && review ? (
        <div className="workbench" data-tab={mobileTab} id="diff-region">
          <FileRail
            files={review.result.files}
            selected={selectedFile}
            onSelect={selectFile}
            promptCounts={promptCounts}
            query={query}
            onQuery={setQuery}
            onlyPrompts={onlyPrompts}
            onOnlyPrompts={setOnlyPrompts}
            onlyBinary={onlyBinary}
            onOnlyBinary={setOnlyBinary}
          />
          <DiffView
            files={review.result.files}
            promptsByLine={promptsByLine}
            focus={focus}
            wrap={wrap}
            onWrapChange={setWrap}
            onOpenPrompt={openPrompt}
          />
          <ReviewPane
            groups={groups}
            prompts={review.prompts}
            omitted={review.omitted}
            checklist={review.checklist}
            checked={checked}
            onToggleCheck={toggleCheck}
            onOpenPrompt={openPrompt}
            tab={reviewTab}
            onTab={setReviewTab}
            exportPane={
              <ExportPane
                result={review.result}
                prompts={review.prompts}
                checklist={review.checklist}
                checked={checked}
                title={title}
                onTitle={setTitle}
                reviewer={reviewer}
                onReviewer={setReviewer}
                includeSnippets={includeSnippets}
                onIncludeSnippets={setIncludeSnippets}
              />
            }
          />
          <nav className="mobile-tabs" aria-label="Workbench sections">
            <button
              type="button"
              className="mobile-tab"
              aria-current={mobileTab === 'files' ? 'true' : undefined}
              onClick={() => setMobileTab('files')}
            >
              <span>Files</span>
              <span className="count">{review.result.files.length}</span>
            </button>
            <button
              type="button"
              className="mobile-tab"
              aria-current={mobileTab === 'diff' ? 'true' : undefined}
              onClick={() => setMobileTab('diff')}
            >
              <span>Diff</span>
              <span className="count">
                +{review.result.stats.additions}/−{review.result.stats.deletions}
              </span>
            </button>
            <button
              type="button"
              className="mobile-tab"
              aria-current={mobileTab === 'review' ? 'true' : undefined}
              onClick={() => setMobileTab('review')}
            >
              <span>Review</span>
              <span className="count">{review.prompts.length} prompts</span>
            </button>
          </nav>
        </div>
      ) : null}

      {status === 'parsing' ? (
        <LoadingOverlay
          fraction={progress.fraction}
          stage={progress.stage}
          detail={progress.detail}
          onCancel={() => {
            runToken.current++;
            setStatus(review ? 'ready' : 'empty');
          }}
        />
      ) : null}

      <p className="visually-hidden" role="status" aria-live="polite">
        {announce}
      </p>
    </div>
  );
}
