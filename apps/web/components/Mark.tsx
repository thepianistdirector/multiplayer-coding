/**
 * Tanduna mark: a rounded tile carrying the "T". The accent tone is the brand
 * form used in navigation; the mono tone inherits the surrounding text color for
 * footers and muted contexts. Original asset for this product; no third-party art.
 */
export function Mark({
  className = 'td-mark',
  size,
  tone = 'accent',
}: {
  className?: string;
  size?: number;
  tone?: 'accent' | 'mono';
}) {
  const tile = tone === 'accent' ? 'var(--accent-primary)' : 'currentColor';
  const glyph = tone === 'accent' ? 'var(--accent-ink)' : 'var(--bg-canvas)';
  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      aria-hidden="true"
      focusable="false"
      style={size ? { width: size, height: size } : undefined}
    >
      <rect x="1" y="1" width="22" height="22" rx="6" fill={tile} />
      <path d="M7 8.25h10M12 8.25V17" fill="none" stroke={glyph} strokeWidth="2.4" strokeLinecap="round" />
    </svg>
  );
}
