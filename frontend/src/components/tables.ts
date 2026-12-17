/** Finds pipe tables in problem text and splits the text into plain-text and table segments.
 *  Handles three shapes: Markdown tables with a separator row, the backend's bare rows without a
 *  separator or outer pipes, and the same table flattened onto one line. Output is data only, never HTML. */
export type Segment =
  | { kind: "text"; text: string }
  | { kind: "table"; header: string[]; rows: string[][] };

const FENCE = /^\s*(```|~~~)/;
const SEPARATOR = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/;
const N = String.raw`(-?\d+(?:\.\d+)?)`;
const SEP = String.raw`\s*\|\s*`;
/** The backend's 2x2 count table (header, B, not B, Total) with all line breaks collapsed. */
const FLAT = new RegExp(
  String.raw`\|?\s*A${SEP}not A${SEP}Total\s+B${SEP}${N}${SEP}${N}${SEP}${N}\s+not B${SEP}${N}${SEP}${N}${SEP}${N}\s+Total${SEP}${N}${SEP}${N}${SEP}${N}`,
  "i",
);

function parseRun(lines: string[]): { header: string[]; rows: string[][] } | null {
  const body = lines.filter((l) => !SEPARATOR.test(l) || !l.includes("-"));
  const real = body.filter((l) => l.trim() !== "");
  if (real.length < 2) return null;
  const trimmed = real.map((l) => l.trim());
  const lead = trimmed.every((l) => l.startsWith("|"));
  const trail = trimmed.every((l) => l.endsWith("|"));
  const table = trimmed.map((l) => {
    let s = l;
    if (lead) s = s.slice(1);
    if (trail) s = s.slice(0, -1);
    return s.split("|").map((c) => c.trim());
  });
  const header = table[0];
  if (!header) return null;
  const width = header.length;
  if (width < 2 || table.some((r) => r.length !== width)) return null;
  return { header, rows: table.slice(1) };
}

export function splitTables(md: string): Segment[] {
  const out: Segment[] = [];
  let text: string[] = [];
  let run: string[] = [];
  let fenced = false;
  const flushText = () => {
    if (text.length > 0) out.push({ kind: "text", text: text.join("\n") });
    text = [];
  };
  const flushRun = () => {
    const parsed = run.length >= 2 ? parseRun(run) : null;
    if (parsed) {
      flushText();
      out.push({ kind: "table", ...parsed });
    } else {
      text.push(...run);
    }
    run = [];
  };
  for (const line of md.split("\n")) {
    if (FENCE.test(line)) {
      flushRun();
      fenced = !fenced;
      text.push(line);
      continue;
    }
    if (fenced) {
      text.push(line);
      continue;
    }
    const flat = FLAT.exec(line);
    if (flat) {
      flushRun();
      const before = line.slice(0, flat.index).trim();
      const after = line.slice(flat.index + flat[0].length).trim();
      if (before) text.push(before);
      flushText();
      const g = flat.slice(1).map((v) => v ?? "");
      out.push({
        kind: "table",
        header: ["", "A", "not A", "Total"],
        rows: [
          ["B", g[0] ?? "", g[1] ?? "", g[2] ?? ""],
          ["not B", g[3] ?? "", g[4] ?? "", g[5] ?? ""],
          ["Total", g[6] ?? "", g[7] ?? "", g[8] ?? ""],
        ],
      });
      if (after) text.push(after);
    } else if (line.includes("|")) {
      run.push(line);
    } else {
      flushRun();
      text.push(line);
    }
  }
  flushRun();
  flushText();
  return out;
}
