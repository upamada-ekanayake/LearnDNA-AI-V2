import type { ReactNode } from "react";

export type BadgeTone = "neutral" | "brand" | "success" | "uncertain" | "gap";

const TONE: Record<BadgeTone, string> = {
  neutral: "border-slate-300 bg-slate-100 text-slate-800",
  brand: "border-brand-200 bg-brand-50 text-brand-800",
  success: "border-success-300 bg-success-50 text-success-800",
  uncertain: "border-uncertain-300 bg-uncertain-50 text-uncertain-800",
  gap: "border-gap-300 bg-gap-50 text-gap-800",
};

/** A short status label. The meaning is always in the text; colour only reinforces it. */
export default function Badge({
  tone = "neutral",
  icon,
  className = "",
  children,
}: {
  tone?: BadgeTone;
  icon?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-semibold leading-5 sm:text-sm ${TONE[tone]} ${className}`.trim()}
    >
      {icon ? <span aria-hidden="true">{icon}</span> : null}
      {children}
    </span>
  );
}
