import { formatMath, isFormatted } from "@/lib/math";

interface HastNode {
  type: string;
  value?: string;
  tagName?: string;
  properties?: Record<string, unknown>;
  children?: HastNode[];
}

const SKIP = new Set(["code", "pre", "a"]);

const text = (value: string): HastNode => ({ type: "text", value });
const el = (tagName: string, children: HastNode[], properties: Record<string, unknown> = {}): HastNode => ({
  type: "element",
  tagName,
  properties,
  children,
});

function convert(value: string): HastNode[] {
  const tokens = formatMath(value);
  if (!isFormatted(value, tokens)) return [text(value)];
  const visible = tokens.map((t) => (t.kind === "text" ? text(t.text) : el(t.kind, [text(t.text)])));
  return [
    el("span", visible, { ariaHidden: "true" }),
    el("span", [text(value)], { className: ["sr-only"] }),
  ];
}

function walk(node: HastNode): void {
  if (!node.children) return;
  if (node.type === "element" && node.tagName && SKIP.has(node.tagName)) return;
  const next: HastNode[] = [];
  for (const child of node.children) {
    if (child.type === "text" && typeof child.value === "string") next.push(...convert(child.value));
    else {
      walk(child);
      next.push(child);
    }
  }
  node.children = next;
}

/** Rehype plugin: rewrites text nodes into readable notation without producing any raw HTML. */
export default function rehypeMath() {
  return (tree: HastNode) => walk(tree);
}
