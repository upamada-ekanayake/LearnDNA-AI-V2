import type { ReactNode } from "react";

export type BannerVariant = "error" | "fallback" | "mode" | "info";

export const FALLBACK_TEXT = "AI unavailable, using built-in content.";

const STYLES: Record<BannerVariant, string> = {
  error: "border-red-800 bg-red-50 text-red-900",
  fallback: "border-amber-800 bg-amber-50 text-amber-950",
  mode: "border-blue-800 bg-blue-50 text-blue-950",
  info: "border-slate-600 bg-slate-50 text-slate-900",
};

const PREFIX: Record<BannerVariant, string> = {
  error: "Error:",
  fallback: "Notice:",
  mode: "Mode:",
  info: "Note:",
};

interface BannerProps {
  variant: BannerVariant;
  children?: ReactNode;
}

export default function Banner({ variant, children }: BannerProps) {
  const role = variant === "error" ? "alert" : "status";
  const content = children ?? (variant === "fallback" ? FALLBACK_TEXT : null);
  return (
    <div role={role} className={`rounded-md border-2 p-3 text-sm sm:text-base ${STYLES[variant]}`}>
      <span className="font-semibold">{PREFIX[variant]}</span> {content}
    </div>
  );
}
