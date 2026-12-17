/** A determinate progress bar with a text alternative. */
export default function Progress({
  value,
  max,
  label,
  className = "",
}: {
  value: number;
  max: number;
  label: string;
  className?: string;
}) {
  const pct = max > 0 ? Math.min(100, Math.max(0, (value / max) * 100)) : 0;
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={max}
      aria-valuenow={value}
      className={`h-2 w-full overflow-hidden rounded-full bg-slate-200 ${className}`.trim()}
    >
      <div className="h-full rounded-full bg-gradient-to-r from-brand-700 to-violet-600 transition-[width] duration-300" style={{ width: `${pct}%` }} />
    </div>
  );
}
