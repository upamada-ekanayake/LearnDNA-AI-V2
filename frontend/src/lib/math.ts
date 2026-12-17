/**
 * Pure plain-text formula formatter. It returns tokens, never HTML, so callers render
 * them as React text and elements. Only well-defined patterns are changed; nothing is guessed.
 */
export type MathToken = { kind: "text" | "sup" | "sub"; text: string };

const THIN = "\u2009";

// Order matters: the probability fraction is matched first so its slash is not touched by other rules.
const PATTERN = new RegExp(
  [
    "(P\\([^()]*\\))\\s*=\\s*(P\\([^()]*\\))\\s*\\/\\s*(P\\([^()]*\\))", // 1,2,3 P(..) = P(..) / P(..)
    "\\^(-?[A-Za-z0-9]+(?:\\.\\d+)?|\\([^()]*\\))", // 4 exponent
    "(?<![A-Za-z0-9_])([A-Za-z])_(\\d+|new|old|[a-z])(?![A-Za-z0-9_])", // 5,6 base and subscript
    "(?<=[A-Za-z])'(?=\\()", // prime
    "(?<=\\s)\\*(?=\\s)|(?<=[A-Za-z0-9)])\\*(?=[A-Za-z0-9(])", // multiplication
    "(?<=\\s)-(?=\\s)", // minus between spaces
    "\\bsqrt(?=\\()", // square root
  ].join("|"),
  "g",
);

function push(tokens: MathToken[], kind: MathToken["kind"], text: string) {
  if (text === "") return;
  const last = tokens[tokens.length - 1];
  if (last && last.kind === "text" && kind === "text") last.text += text;
  else tokens.push({ kind, text });
}

export function formatMath(input: string): MathToken[] {
  const tokens: MathToken[] = [];
  let pos = 0;
  PATTERN.lastIndex = 0;
  for (const m of input.matchAll(PATTERN)) {
    const at = m.index ?? 0;
    push(tokens, "text", input.slice(pos, at));
    pos = at + m[0].length;
    if (m[1] !== undefined) {
      push(tokens, "text", `${m[1]} = ${m[2]}${THIN}/${THIN}${m[3]}`);
    } else if (m[4] !== undefined) {
      push(tokens, "sup", m[4].startsWith("(") ? m[4].slice(1, -1) : m[4]);
    } else if (m[5] !== undefined) {
      push(tokens, "text", m[5]);
      push(tokens, "sub", m[6] ?? "");
    } else if (m[0] === "'") {
      push(tokens, "text", "\u2032");
    } else if (m[0] === "*") {
      push(tokens, "text", "\u00b7");
    } else if (m[0] === "-") {
      push(tokens, "text", "\u2212");
    } else if (m[0] === "sqrt") {
      push(tokens, "text", "\u221a");
    } else {
      push(tokens, "text", m[0]);
    }
  }
  push(tokens, "text", input.slice(pos));
  return tokens;
}

/** The visible characters of the formatted text, with sub and superscripts inline. */
export function displayText(tokens: MathToken[]): string {
  return tokens.map((t) => t.text).join("");
}

/** True when formatting changed anything, so callers can skip wrapping plain text. */
export function isFormatted(input: string, tokens: MathToken[]): boolean {
  return tokens.some((t) => t.kind !== "text") || displayText(tokens) !== input;
}
