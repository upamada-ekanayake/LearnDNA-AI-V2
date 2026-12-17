import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import Markdown from "@/components/Markdown";
import ComparisonCards from "@/features/demo/ComparisonCards";
import ComparisonPanel from "@/features/demo/ComparisonPanel";
import ConclusionView from "@/features/diagnosis/ConclusionView";
import ConceptPanel from "@/features/graph/ConceptPanel";
import TeachingView from "@/features/teach/TeachingView";
import { causeInfo } from "@/lib/labels";
import { applyConfirmedMapping, mappingStatus } from "@/lib/mapping";
import type { DemoComparison, Diagnosis, Graph, GraphNode } from "@/lib/api/types";
import { vi } from "vitest";

vi.mock("@/lib/api/client", async (orig) => ({
  ...(await orig<typeof import("@/lib/api/client")>()),
  getConcept: vi.fn(() => new Promise(() => {})),
}));

const gnode = (over: Partial<GraphNode> = {}): GraphNode => ({
  id: "q", name: "Query", definition: "", sourced: true, layer: 0, x: 0, y: 0,
  mastery_state: "not_assessed", mastery: null, observations: 0, confidence_mean: null,
  self_rating: null, supported: false, ...over,
});

describe("P5-3 line breaks in problem text", () => {
  it("keeps single newlines as line breaks", () => {
    const { container } = render(<Markdown>{"Counts:\nA and B: 10\nB only: 5"}</Markdown>);
    expect(container.querySelectorAll("br")).toHaveLength(2);
  });
  it("does not add breaks inside code fences", () => {
    const { container } = render(<Markdown>{"```\na\nb\n```"}</Markdown>);
    expect(container.querySelectorAll("br")).toHaveLength(0);
  });
});

describe("P5-4 comparison first column", () => {
  it("does not let the Measure header shrink or break per letter", () => {
    const s = { persona: "A", first_answer: 1, first_reasoning: "", claims: [], probes: [], posterior_history: [], conclusion: null, remediation: null, transfer: null, mastery_before: null, mastery_after: null, observations: 0, state: "X" } as unknown as DemoComparison["a"];
    render(<ComparisonPanel data={{ a: s, b: s }} labelA="A" labelB="B" />);
    const th = screen.getByRole("columnheader", { name: "Measure" });
    expect(th.className).toMatch(/min-w-/);
    expect(th.className).not.toMatch(/break-all/);
  });
});

describe("P5-5 one cause label source", () => {
  const diagnosis = {
    status: "most_supported", top_code: "CONDITIONAL_REVERSED", probes_asked: 2, disputed: false,
    hypotheses: [{ code: "CONDITIONAL_REVERSED", label: "Swapping which event is given", posterior: 0.9, evidence: [] }],
  } as unknown as Diagnosis;
  it("conclusion uses the shared label", () => {
    render(<ConclusionView sessionId="s" diagnosis={diagnosis} onChanged={() => {}} />);
    expect(screen.getByText(new RegExp(causeInfo("CONDITIONAL_REVERSED").label))).toBeInTheDocument();
    expect(screen.queryByText(/Swapping which event/)).not.toBeInTheDocument();
  });
});

describe("P5-6 close button", () => {
  it("never wraps or shrinks", () => {
    render(<ConceptPanel sessionId="s" node={gnode({ name: "A very long concept name ".repeat(5) })} onClose={() => {}} returnFocusTo={null} />);
    const b = screen.getByRole("button", { name: "Close" });
    expect(b.className).toMatch(/shrink-0/);
    expect(b.className).toMatch(/whitespace-nowrap/);
  });
});

describe("P5-7 confirmed mapping everywhere", () => {
  const amb = { status: "ambiguous" as const, catalog_id: null, confidence: 0.5 };
  it("a confirmed ambiguous node counts as supported", () => {
    expect(mappingStatus(gnode({ mapping: { ...amb, confirmed: true, catalog_id: "gradient_descent" } }))).toBe("supported");
    expect(mappingStatus(gnode({ mapping: amb }))).toBe("ambiguous");
  });
  it("applyConfirmedMapping patches only the confirmed node", () => {
    const g: Graph = { nodes: [gnode({ mapping: amb }), gnode({ id: "z", mapping: amb })], edges: [] };
    const out = applyConfirmedMapping(g, { q: { ...amb, confirmed: true, catalog_id: "gradient_descent" } });
    expect(mappingStatus(out.nodes[0]!)).toBe("supported");
    expect(mappingStatus(out.nodes[1]!)).toBe("ambiguous");
  });
});

describe("P5-8 worked example formatting", () => {
  it("formats formulas inside step explanations", () => {
    const { container } = render(
      <TeachingView
        teaching={{ explanation_md: "x", worked_example: { c: 1, x0: 3, lr: 0.1, steps_md: "1. Gradient: g = 2 * (3 - 1) = 4, because f(x) = (x - 1)^2" }, source_refs: [], ai_generated: false, assisted: true }}
        onContinue={() => {}}
      />,
    );
    expect(container.querySelector("li sup")).toHaveTextContent("2");
  });
});

describe("probe log tables", () => {
  const flat = "Out of 60 learners: | A | not A | Total B | 15 | 15 | 30 not B | 10 | 20 | 30 Total | 25 | 35 | 60 A: passed. B: studied. Compute P(B | A).";
  const probe = { prompt: flat, answer: "0.6", outcome_class: "wrong" };
  const s = { persona: "A", first_answer: 1, first_reasoning: "", claims: [], probes: [probe], posterior_history: [], conclusion: null, remediation: null, transfer: null, mastery_before: null, mastery_after: null, observations: 0, state: "X" } as unknown as DemoComparison["a"];
  it("shows the probe table in the comparison panel", () => {
    render(<ComparisonPanel data={{ a: s, b: s }} labelA="A" labelB="B" />);
    expect(screen.getAllByRole("table", { name: /counts for events A and B/ }).length).toBeGreaterThan(0);
  });
  it("shows the probe table in the comparison cards", () => {
    render(<ComparisonCards data={{ a: s, b: s } as unknown as DemoComparison} labelA="A" labelB="B" />);
    expect(screen.getAllByRole("table", { name: /counts for events A and B/ }).length).toBeGreaterThan(0);
  });
});
