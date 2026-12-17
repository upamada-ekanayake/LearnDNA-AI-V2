import type { HTMLAttributes, ReactNode } from "react";

type Tone = "plain" | "brand" | "muted";
const TONE: Record<Tone, string> = {
  plain: "border-slate-300 bg-white",
  brand: "border-brand-200 bg-brand-50",
  muted: "border-slate-200 bg-slate-50",
};

interface CardProps extends HTMLAttributes<HTMLElement> {
  as?: "div" | "section" | "article" | "aside";
  tone?: Tone;
  children?: ReactNode;
}

export default function Card({ as: Tag = "div", tone = "plain", className = "", children, ...rest }: CardProps) {
  return (
    <Tag className={`rounded-2xl border p-4 shadow-card sm:p-6 ${TONE[tone]} ${className}`.trim()} {...rest}>
      {children}
    </Tag>
  );
}
