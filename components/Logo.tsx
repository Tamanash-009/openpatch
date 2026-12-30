export default function Logo({ size = 28 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      aria-hidden="true"
      focusable="false"
      role="img"
    >
      <rect x="0.75" y="0.75" width="30.5" height="30.5" rx="7" fill="var(--accent-dim)" stroke="var(--accent)" strokeOpacity="0.7" strokeWidth="1.5" />
      <path d="M9 12.25h8" stroke="var(--accent)" strokeWidth="2.4" strokeLinecap="round" />
      <path d="M15 20.5h8" stroke="var(--accent)" strokeWidth="2.4" strokeLinecap="round" />
      <path d="M19 16.5v8" stroke="var(--accent)" strokeWidth="2.4" strokeLinecap="round" />
    </svg>
  );
}
