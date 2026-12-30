'use client';

interface Props {
  title: string;
  message: string;
  quote: string | null;
  onBack: () => void;
  onSample: () => void;
}

export default function ErrorPanel({ title, message, quote, onBack, onSample }: Props) {
  return (
    <div className="error-wrap">
      <div className="error-card" role="alert">
        <span className="error-eyebrow">
          <span aria-hidden="true">■</span> Could not review this input
        </span>
        <h2 className="error-title">{title}</h2>
        <p className="error-body">{message}</p>
        {quote ? <pre className="error-quote">{quote}</pre> : null}
        <div className="error-actions">
          <button type="button" className="btn btn-primary" onClick={onBack}>
            Back to the input
          </button>
          <button type="button" className="btn" onClick={onSample}>
            Load the synthetic sample
          </button>
        </div>
      </div>
    </div>
  );
}
