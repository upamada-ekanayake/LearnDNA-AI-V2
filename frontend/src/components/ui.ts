/** Shared class names so every screen uses the same cards and buttons. New code should prefer the components in `kit/`. */
export const CARD = "rounded-2xl border border-slate-300 bg-white p-4 shadow-card sm:p-6";
export const FOCUS =
  "focus-visible:outline focus-visible:outline-[3px] focus-visible:outline-offset-2 focus-visible:outline-blue-700";
const BTN = `inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg px-4 py-2 font-semibold transition-colors ${FOCUS} disabled:opacity-60`;
export const BTN_PRIMARY = `${BTN} bg-blue-700 text-white shadow-sm hover:bg-blue-800`;
export const BTN_OUTLINE = `${BTN} border-2 border-blue-700 text-blue-800 hover:bg-blue-50`;
/** Small round number badge used for numbered steps. */
export const BADGE =
  "inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-blue-700 text-sm font-bold text-white";
