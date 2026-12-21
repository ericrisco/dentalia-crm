/** The mark: an upper dental arch over a single tooth. */
export function Logo({ className = "size-8" }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden>
      <rect width="32" height="32" rx="8" fill="var(--primary)" />
      <path
        d="M8.5 18.5V13a7.5 7.5 0 0 1 15 0v5.5"
        fill="none"
        stroke="#fff"
        strokeWidth="3.2"
        strokeLinecap="round"
      />
      <path
        d="M13.2 24v-8.6a2.8 2.8 0 0 1 5.6 0V24"
        fill="none"
        stroke="#7fc6cf"
        strokeWidth="3.2"
        strokeLinecap="round"
      />
    </svg>
  );
}
