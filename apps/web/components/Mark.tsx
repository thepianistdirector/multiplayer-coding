export function Mark({ className = 'mark' }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" aria-hidden="true">
      <path
        d="M4 18V7.2L9.2 12 4 16.8M12 4.5v15M20 6.2v11.6L14.6 12 20 6.2Z"
        fill="none"
        stroke="#7b6df6"
        strokeWidth="1.8"
        strokeLinejoin="round"
      />
      <circle cx="4" cy="7.2" r="1.3" fill="#38bdf8" />
      <circle cx="12" cy="12" r="1.4" fill="#7b6df6" />
      <circle cx="20" cy="6.2" r="1.3" fill="#38bdf8" />
    </svg>
  );
}
