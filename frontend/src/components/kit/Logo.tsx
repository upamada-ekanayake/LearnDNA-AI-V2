/**
 * LearnDNA AI brand mark: two strands that cross like a double helix, joined by rungs that end in knowledge
 * nodes. It reads as a learning pathway (the strands) connecting concepts (the nodes).
 */
export function BrandMark({ size = 32 }: { size?: number }) {
  return (
    <svg aria-hidden="true" focusable="false" viewBox="0 0 32 32" width={size} height={size}>
      <rect width="32" height="32" rx="9" fill="#4f46e5" />
      <path d="M11 6c0 7 10 7 10 10s-10 3-10 10" fill="none" stroke="#fff" strokeWidth="2.4" strokeLinecap="round" />
      <path d="M21 6c0 7-10 7-10 10s10 3 10 10" fill="none" stroke="#e0e7ff" strokeWidth="2.4" strokeLinecap="round" opacity="0.85" />
      <circle cx="16" cy="11" r="2.2" fill="#fff" />
      <circle cx="16" cy="21" r="2.2" fill="#fff" />
    </svg>
  );
}

export function Wordmark({ className = "" }: { className?: string }) {
  return (
    <span className={`inline-flex items-baseline gap-1 text-lg font-extrabold tracking-tight text-slate-900 ${className}`.trim()}>
      <span>LearnDNA</span>
      <span className="text-brand-700">AI</span>
    </span>
  );
}
