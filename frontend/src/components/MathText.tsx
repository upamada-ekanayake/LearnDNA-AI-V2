import { Fragment } from "react";
import { formatMath, isFormatted } from "@/lib/math";

/**
 * Renders plain-text formulas as readable notation. The original text stays in a visually hidden
 * span so screen readers read the formula naturally; the formatted copy is hidden from them.
 */
export default function MathText({ children }: { children: string }) {
  const tokens = formatMath(children);
  if (!isFormatted(children, tokens)) return <>{children}</>;
  return (
    <span className="relative">
      <span aria-hidden="true">
        {tokens.map((t, i) =>
          t.kind === "sup" ? (
            <sup key={i}>{t.text}</sup>
          ) : t.kind === "sub" ? (
            <sub key={i}>{t.text}</sub>
          ) : (
            <Fragment key={i}>{t.text}</Fragment>
          ),
        )}
      </span>
      <span className="sr-only">{children}</span>
    </span>
  );
}
