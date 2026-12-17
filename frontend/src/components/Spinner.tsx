/** Decorative spinner. The text next to it carries the meaning. */
export default function Spinner() {
  return (
    <span
      data-testid="spinner"
      aria-hidden="true"
      className="inline-block h-5 w-5 shrink-0 animate-spin rounded-full border-4 border-slate-300 border-t-blue-800"
    />
  );
}
