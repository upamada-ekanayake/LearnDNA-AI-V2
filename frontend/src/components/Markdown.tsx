import ReactMarkdown from "react-markdown";
import rehypeMath from "./rehypeMath";
import { splitTables, type Segment } from "./tables";

const ALLOWED_PROTOCOLS = new Set(["http:", "https:"]);

/** Only absolute http and https URLs survive. Everything else becomes an empty string. */
export function safeUrl(url: string): string {
  try {
    const parsed = new URL(url.trim());
    return ALLOWED_PROTOCOLS.has(parsed.protocol) ? url.trim() : "";
  } catch {
    return "";
  }
}

/** Turns single newlines into Markdown hard breaks, outside code fences, so problem tables keep their rows. */
export function preserveBreaks(md: string): string {
  let fenced = false;
  const lines = md.split("\n");
  return lines
    .map((line, i) => {
      const isFence = /^\s*(```|~~~)/.test(line);
      if (isFence) fenced = !fenced;
      const next = lines[i + 1];
      if (fenced || isFence || next === undefined || line.trim() === "" || next.trim() === "") return line;
      if (/^\s*(```|~~~)/.test(next)) return line;
      return line.replace(/\s*$/, "  ");
    })
    .join("\n");
}

function DataTable({ header, rows }: Extract<Segment, { kind: "table" }>) {
  const counts = header.join("|").toLowerCase() === "|a|not a|total";
  const caption = counts ? "Table of counts for events A and B" : "Data table";
  return (
    <div className="max-w-full overflow-x-auto">
      <table className="border-collapse text-left text-sm">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr>
            {header.map((h, i) => (
              <th key={i} scope="col" className="border border-slate-500 bg-slate-100 px-3 py-2 font-semibold">
                {h === "" ? <span className="sr-only">Row</span> : h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, r) => (
            <tr key={r}>
              {row.map((cell, i) =>
                i === 0 ? (
                  <th key={i} scope="row" className="border border-slate-500 bg-slate-50 px-3 py-2 font-semibold">
                    {cell}
                  </th>
                ) : (
                  <td key={i} className="border border-slate-500 px-3 py-2">
                    {cell}
                  </td>
                ),
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function Markdown({ children }: { children: string }) {
  const segments = splitTables(children);
  return (
    <div className="space-y-3 break-words">
      {segments.map((seg, k) =>
        seg.kind === "table" ? (
          <DataTable key={k} {...seg} />
        ) : (
          <ReactMarkdown
            key={k}
            skipHtml
            rehypePlugins={[rehypeMath]}
            disallowedElements={["img"]}
            urlTransform={safeUrl}
            components={{
              h1: ({ children: kids }) => <h3 className="text-lg font-semibold">{kids}</h3>,
              h2: ({ children: kids }) => <h3 className="text-lg font-semibold">{kids}</h3>,
              a: ({ href, children: kids }) =>
                href ? (
                  <a href={href} rel="noopener noreferrer" target="_blank" className="text-blue-800 underline">
                    {kids}
                  </a>
                ) : (
                  <span>{kids}</span>
                ),
            }}
          >
            {preserveBreaks(seg.text)}
          </ReactMarkdown>
        ),
      )}
    </div>
  );
}