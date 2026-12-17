import { ESTIMATE_WORDING } from "@/lib/copy";

/** One quiet line that sits next to any diagnosis percentage. The wording lives in `lib/copy.ts`. */
export default function EstimateNote({ className = "" }: { className?: string }) {
  return <p className={`m-0 text-xs text-slate-700 ${className}`.trim()}>{ESTIMATE_WORDING}</p>;
}
