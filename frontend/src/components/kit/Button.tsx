import Link from "next/link";
import type { ButtonHTMLAttributes, ReactNode, Ref } from "react";

export type ButtonVariant = "primary" | "secondary" | "ghost" | "danger" | "danger-outline";

const BASE =
  "inline-flex min-h-11 min-w-11 items-center justify-center gap-2 rounded-lg px-4 py-2 text-center font-semibold transition-colors focus-visible:outline focus-visible:outline-[3px] focus-visible:outline-offset-2 focus-visible:outline-brand-700 disabled:cursor-not-allowed disabled:opacity-60";

const VARIANT: Record<ButtonVariant, string> = {
  primary: "bg-brand-700 text-white shadow-sm hover:bg-brand-800",
  secondary: "border-2 border-brand-700 bg-white text-brand-800 hover:bg-brand-50",
  ghost: "text-brand-800 hover:bg-brand-50",
  danger: "bg-gap-700 text-white shadow-sm hover:bg-gap-800",
  "danger-outline": "border-2 border-gap-700 bg-white text-gap-800 hover:bg-gap-50",
};

export function buttonClass(variant: ButtonVariant = "primary", extra = ""): string {
  return `${BASE} ${VARIANT[variant]} ${extra}`.trim();
}

type Common = { variant?: ButtonVariant; className?: string; children?: ReactNode };
type AsButton = Common & Omit<ButtonHTMLAttributes<HTMLButtonElement>, "className" | "children"> & {
    href?: undefined;
    ref?: Ref<HTMLButtonElement>;
  };
type AsLink = Common & { href: string; "aria-label"?: string };

/** One button for every action: a real <button>, or a Next link when `href` is given. */
export default function Button(props: AsButton | AsLink) {
  if (props.href !== undefined) {
    const { href, variant = "primary", className = "", children, ...rest } = props;
    return (
      <Link href={href} className={buttonClass(variant, className)} {...rest}>
        {children}
      </Link>
    );
  }
  const { variant = "primary", className = "", children, type = "button", ...rest } = props;
  return (
    <button type={type} className={buttonClass(variant, className)} {...rest}>
      {children}
    </button>
  );
}
