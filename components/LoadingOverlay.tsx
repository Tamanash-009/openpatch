'use client';

interface Props {
  fraction: number;
  stage: string;
  detail: string;
  onCancel: () => void;
}

export default function LoadingOverlay({ fraction, stage, detail, onCancel }: Props) {
  const percent = Math.round(Math.min(1, Math.max(0, fraction)) * 100);
  return (
    <div className="overlay" role="status" aria-live="polite">
      <div className="loader-card">
        <div className="loader-head">
          <span className="spinner" aria-hidden="true" />
          <span>Reading the diff locally</span>
        </div>
        <p className="loader-stage">{stage}</p>
        <div className="loader-bar" role="progressbar" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100}>
          <div className="loader-fill" style={{ width: `${percent}%` }} />
        </div>
        <div className="loader-meta">
          <span>{detail}</span>
          <span>{percent}%</span>
        </div>
        <div style={{ marginTop: 14, display: 'flex', justifyContent: 'flex-end' }}>
          <button type="button" className="btn btn-sm btn-ghost" onClick={onCancel}>
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
}
