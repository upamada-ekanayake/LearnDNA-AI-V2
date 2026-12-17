import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import Markdown from "./Markdown";
import { splitTables } from "./tables";

// Exact output of backend/app/domain/probability.py _table_text for ab=15, na_b=15, a_nb=10, na_nb=20:
// rows are right-justified, there is no separator row and no outer pipes, and the header starts with spaces.
const TABLE = [
  "      |  A | not A | Total",
  "B     | 15 |    15 |    30",
  "not B | 10 |    20 |    30",
  "Total | 25 |    35 |    60",
].join("\n");
const LEGEND = "A: the learner passed. B: the learner studied.";
const RAW = `Out of 60 learners:\n\n${TABLE}\n${LEGEND}\n\nCompute P(B | A) as a decimal.`;
const FLAT_SPACES = RAW.replace(/\n+/g, " ");
const FLAT_COLLAPSED = FLAT_SPACES.replace(/\s+/g, " ");

function expectCountTable() {
  const table = screen.getByRole("table");
  expect(table).toHaveAccessibleName(/table/i);
  const cols = within(table).getAllByRole("columnheader");
  expect(cols.map((c) => c.textContent?.trim())).toEqual(["Row", "A", "not A", "Total"]);
  cols.forEach((c) => expect(c).toHaveAttribute("scope", "col"));
  const rows = within(table).getAllByRole("rowheader");
  expect(rows.map((r) => r.textContent)).toEqual(["B", "not B", "Total"]);
  rows.forEach((r) => expect(r).toHaveAttribute("scope", "row"));
  expect(within(table).getAllByRole("cell").map((c) => c.textContent)).toEqual(
    ["15", "15", "30", "10", "20", "30", "25", "35", "60"],
  );
}

describe("problem tables", () => {
  it("renders the backend's multi-line stem as a real table", () => {
    const { container } = render(<Markdown>{RAW}</Markdown>);
    expectCountTable();
    expect(container.querySelector("pre, code")).toBeNull();
    expect(screen.getByText(LEGEND)).toBeInTheDocument();
    expect(screen.getByText(/Compute P\(B \| A\)/)).toBeInTheDocument();
  });

  it.each([
    ["newlines turned into spaces", FLAT_SPACES],
    ["whitespace fully collapsed", FLAT_COLLAPSED],
  ])("renders the flattened stem (%s) as a table plus trailing sentences", (_n, text) => {
    render(<Markdown>{text}</Markdown>);
    expectCountTable();
    expect(screen.getByText(/Out of 60 learners/)).toBeInTheDocument();
    expect(screen.getByText(/A: the learner passed\. B: the learner studied\./)).toBeInTheDocument();
    expect(screen.getByText(/Compute P\(B \| A\)/)).toBeInTheDocument();
  });

  it("accepts a Markdown table with outer pipes and a separator row", () => {
    const md = "| | A | not A | Total |\n|---|---|---|---|\n| B | 15 | 15 | 30 |\n| Total | 25 | 35 | 60 |";
    render(<Markdown>{md}</Markdown>);
    expect(within(screen.getByRole("table")).getAllByRole("rowheader")).toHaveLength(2);
  });

  it("leaves prose and code fences containing pipes alone", () => {
    const fence = "```\na | b\nc | d\n```";
    expect(splitTables(fence)).toEqual([{ kind: "text", text: fence }]);
    expect(splitTables("Use P(A | B) here.")).toEqual([{ kind: "text", text: "Use P(A | B) here." }]);
  });

  it("never renders cell content as HTML", () => {
    const { container } = render(<Markdown>{"x | y\n<img src=x onerror=alert(1)> | <b>z</b>"}</Markdown>);
    expect(container.querySelector("img, b")).toBeNull();
    expect(screen.getByRole("table")).toBeInTheDocument();
  });
});
