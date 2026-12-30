'use client';

import Logo from './Logo';

export type Theme = 'graphite' | 'paper';

interface Props {
  theme: Theme;
  onToggleTheme: () => void;
  onNewDiff: () => void;
  onInstall: () => void;
  canInstall: boolean;
  hasReview: boolean;
}

export default function TopBar({ theme, onToggleTheme, onNewDiff, onInstall, canInstall, hasReview }: Props) {
  return (
    <header className="topbar">
      <div className="brand">
        <Logo size={30} />
        <div className="brand-text">
          <h1 className="brand-name">OpenPatch</h1>
          <p className="brand-sub">local diff review workbench</p>
        </div>
      </div>

      <span className="chip hide-sm" title="The app has no network code and the page policy blocks outbound requests.">
        <span className="chip-dot" aria-hidden="true" />
        No upload · runs in this tab
      </span>

      <div className="topbar-spacer" />

      <div className="topbar-actions">
        {canInstall ? (
          <button type="button" className="btn btn-sm hide-sm" onClick={onInstall}>
            Install
          </button>
        ) : null}
        <button
          type="button"
          className="btn btn-sm btn-ghost"
          onClick={onToggleTheme}
          aria-label={`Switch to the ${theme === 'graphite' ? 'paper' : 'graphite'} theme`}
        >
          {theme === 'graphite' ? 'Paper theme' : 'Graphite theme'}
        </button>
        {hasReview ? (
          <button type="button" className="btn btn-sm" onClick={onNewDiff}>
            New diff
          </button>
        ) : null}
      </div>
    </header>
  );
}
