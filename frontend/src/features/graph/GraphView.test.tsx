import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as client from "@/lib/api/client";
import type { ConceptDetail, Graph, GraphNode } from "@/lib/api/types";
import GraphView from "./GraphView";

const zoomIn = vi.fn();
const zoomOut = vi.fn();
const fitView = vi.fn();
vi.mock("@xyflow/react", () => ({
  ReactFlow: ({ children }: { children?: ReactNode }) => <div data-testid="flow">{children}</div>,
  ReactFlowProvider: ({ children }: { children?: ReactNode }) => <>{children}</>,
  Controls: () => <div data-testid="rf-controls" />,
  Handle: () => null,
  MarkerType: { ArrowClosed: "arrowclosed" },
  Position: { Top: "top", Bottom: "bottom" },
  useReactFlow: () => ({ zoomIn, zoomOut, fitView }),
}));
vi.mock("@/lib/api/client", async (orig) => {
  const actual = await orig<typeof import("@/lib/api/client")>();
  return { ...actual, getConcept: vi.fn(), confirmMapping: vi.fn() };
});

function node(over: Partial<GraphNode>): GraphNode {
  return {
    id: "a",
    name: "Alpha",
    definition: "Def A.",
    sourced: true,
    layer: 0,
    x: 0,
    y: 0,
    mastery_state: "not_assessed",
    mastery: null,
    observations: 0,
    confidence_mean: null,
    self_rating: null,
    supported: false,
    ...over,
  };
}

const graph: Graph = {
  nodes: [
    node({ id: "b", name: "Beta", layer: 1, sourced: false, mastery_state: "struggling", observations: 3 }),
    node({ id: "a", name: "Alpha", layer: 0, supported: true }),
  ],
  edges: [{ id: "e1", source: "a", target: "b" }],
};

const detail: ConceptDetail = {
  id: "b",
  name: "Beta",
  definition: "Def B.",
  sourced: false,
  source_refs: [{ page: 4, quote: "Beta is the second letter." }],
  prerequisites: [{ id: "a", name: "Alpha" }],
  dependents: [{ id: "c", name: "Gamma" }],
  removed_edges: [],
  learner_state: {},
};

describe("graph view", () => {
  beforeEach(() => {
    vi.mocked(client.getConcept).mockReset();
    vi.mocked(client.getConcept).mockResolvedValue(detail);
    zoomIn.mockReset();
    zoomOut.mockReset();
    fitView.mockReset();
  });

  it("defaults to the list, ordered by layer, with state text and badges", () => {
    render(<GraphView graph={graph} sessionId="s1" />);
    expect(screen.getByRole("tab", { name: "List" })).toHaveAttribute("aria-selected", "true");
    const items = screen.getAllByRole("listitem");
    expect(items[0]).toHaveTextContent("Alpha");
    expect(items[0]).toHaveTextContent("Diagnosis available");
    expect(items[1]).toHaveTextContent("Struggling");
    expect(items[1]).toHaveTextContent("Unsourced");
  });

  it("switches tabs with arrow keys", async () => {
    const user = userEvent.setup();
    render(<GraphView graph={graph} sessionId="s1" />);
    screen.getByRole("tab", { name: "List" }).focus();
    await user.keyboard("{ArrowLeft}");
    expect(screen.getByRole("tab", { name: "Map" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByTestId("flow")).toBeInTheDocument();
  });

  it("map view has labelled zoom buttons that call the flow", async () => {
    const user = userEvent.setup();
    render(<GraphView graph={graph} sessionId="s1" />);
    await user.click(screen.getByRole("tab", { name: "Map" }));
    await user.click(screen.getByRole("button", { name: "Zoom in" }));
    await user.click(screen.getByRole("button", { name: "Zoom out" }));
    await user.click(screen.getByRole("button", { name: "Fit" }));
    expect(zoomIn).toHaveBeenCalledTimes(1);
    expect(zoomOut).toHaveBeenCalledTimes(1);
    expect(fitView).toHaveBeenCalledTimes(1);
  });

  it("has one set of zoom controls: the labelled buttons, not the built-in React Flow controls", async () => {
    const user = userEvent.setup();
    render(<GraphView graph={graph} sessionId="s1" />);
    await user.click(screen.getByRole("tab", { name: "Map" }));
    expect(screen.queryByTestId("rf-controls")).not.toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: "Zoom in" })).toHaveLength(1);
  });

  it("explains what the arrows mean, using the real prerequisite direction", async () => {
    const user = userEvent.setup();
    render(<GraphView graph={graph} sessionId="s1" />);
    await user.click(screen.getByRole("tab", { name: "Map" }));
    expect(screen.getByText(/Arrows point from a prerequisite to the concept that builds on it/)).toBeInTheDocument();
  });

  it("summarises how many concepts fall in each diagnosis state", () => {
    const g: Graph = {
      nodes: [
        node({ id: "s", name: "Steps", supported: true, mapping: { status: "supported", catalog_id: "gradient_descent", confidence: 0.9 } }),
        node({ id: "q", name: "Query", layer: 1, mapping: { status: "ambiguous", catalog_id: null, confidence: 0.5 } }),
        node({ id: "z", name: "Zeta", layer: 2, mapping: { status: "unsupported", catalog_id: null, confidence: 0.1 } }),
        node({ id: "y", name: "Yota", layer: 2, mapping: { status: "unsupported", catalog_id: null, confidence: 0.1 } }),
      ],
      edges: [],
    };
    render(<GraphView graph={g} sessionId="s1" />);
    const summary = screen.getByRole("group", { name: "Concepts by diagnosis support" });
    expect(summary).toHaveTextContent("1 Diagnosis available");
    expect(summary).toHaveTextContent("1 Needs your confirmation");
    expect(summary).toHaveTextContent("2 Source-based learning only");
  });

  it("lists, from the real edges, which concepts each one builds on", () => {
    render(<GraphView graph={graph} sessionId="s1" />);
    const items = screen.getAllByRole("listitem");
    expect(items[1]).toHaveTextContent("Builds on: Alpha");
    expect(items[0]).not.toHaveTextContent("Builds on");
  });

  it("shows the evidence count in the list and keeps the opened concept marked as selected", async () => {
    const user = userEvent.setup();
    render(<GraphView graph={graph} sessionId="s1" />);
    expect(screen.getAllByRole("listitem")[1]).toHaveTextContent("3 observations");
    expect(screen.queryByText("Selected")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /Beta/ }));
    await screen.findByRole("dialog");
    await user.keyboard("{Escape}");
    const beta = screen.getByRole("button", { name: /Beta/ });
    expect(beta).toHaveAttribute("aria-current", "true");
    expect(beta).toHaveTextContent("Selected");
    expect(screen.getByRole("button", { name: /Alpha/ })).not.toHaveAttribute("aria-current");
  });

  it("opens a panel with quotes, page label, unsourced mark, links and low evidence", async () => {
    const user = userEvent.setup();
    render(<GraphView graph={graph} sessionId="s1" />);
    await user.click(screen.getByRole("button", { name: /Beta/ }));
    const dialog = await screen.findByRole("dialog");
    expect(await screen.findByText("Beta is the second letter.")).toBeInTheDocument();
    expect(dialog).toHaveTextContent("Page 4");
    expect(dialog).toHaveTextContent("Unsourced (added by the app)");
    expect(dialog).toHaveTextContent("Gamma");
    expect(dialog).toHaveTextContent("3 observations");
    expect(dialog).not.toHaveTextContent("low evidence");
  });

  it("shows low evidence when observations are under 2", async () => {
    const user = userEvent.setup();
    render(<GraphView graph={graph} sessionId="s1" />);
    await user.click(screen.getByRole("button", { name: /Alpha/ }));
    expect(await screen.findByRole("dialog")).toHaveTextContent("low evidence");
  });

  it("traps focus, closes on Escape and returns focus to the opener", async () => {
    const user = userEvent.setup();
    render(<GraphView graph={graph} sessionId="s1" />);
    const opener = screen.getByRole("button", { name: /Beta/ });
    await user.click(opener);
    const dialog = await screen.findByRole("dialog");
    await screen.findByText("Beta is the second letter.");
    const close = screen.getByRole("button", { name: "Close" });
    expect(close).toHaveFocus();
    await user.tab();
    expect(dialog).toContainElement(document.activeElement as HTMLElement);
    await user.tab({ shift: true });
    expect(dialog).toContainElement(document.activeElement as HTMLElement);
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(opener).toHaveFocus();
  });
  it("shows a mapping badge with a one-line reason for each concept in the list", () => {
    const g: Graph = {
      nodes: [
        node({ id: "s", name: "Steps", supported: true, mapping: { status: "supported", catalog_id: "gradient_descent", confidence: 0.9 } }),
        node({ id: "q", name: "Query", layer: 1, mapping: { status: "ambiguous", catalog_id: null, confidence: 0.5 } }),
        node({ id: "z", name: "Zeta", layer: 2, mapping: { status: "unsupported", catalog_id: null, confidence: 0.1 } }),
      ],
      edges: [],
    };
    render(<GraphView graph={g} sessionId="s1" />);
    const items = screen.getAllByRole("listitem");
    expect(items[0]).toHaveTextContent("Diagnosis available");
    expect(items[0]).toHaveTextContent("Matches a built-in topic");
    expect(items[1]).toHaveTextContent("Needs your confirmation");
    expect(items[2]).toHaveTextContent("Source-based learning only");
  });
  it("panel shows mapping reasons, verified excerpts with pages, and confirms a candidate", async () => {
    const user = userEvent.setup();
    const onChanged = vi.fn();
    const amb: ConceptDetail = {
      ...detail,
      id: "q",
      name: "Query",
      sourced: true,
      mapping: {
        status: "ambiguous",
        catalog_id: null,
        canonical_concept_id: null,
        confidence: 0.5,
        candidates: [
          { catalog_id: "gradient_descent", confidence: 0.5 },
          { catalog_id: "conditional_probability", confidence: 0.3 },
        ],
        evidence: [{ page: 3, quote: "we step against the slope" }],
        reasons: ["The text mentions a slope but no update rule."],
      },
    };
    vi.mocked(client.getConcept).mockResolvedValue(amb);
    vi.mocked(client.confirmMapping).mockResolvedValue({
      ...amb.mapping!,
      status: "ambiguous",
      confirmed: true,
      catalog_id: "gradient_descent",
      candidates: [],
      reasons: ["Confirmed by you."],
    });
    const g: Graph = { nodes: [node({ id: "q", name: "Query", mapping: { status: "ambiguous", catalog_id: null, confidence: 0.5 } })], edges: [] };
    render(<GraphView graph={g} sessionId="s1" onMappingChanged={onChanged} />);
    await user.click(screen.getByRole("button", { name: /Query/ }));
    const dialog = await screen.findByRole("dialog");
    expect(await screen.findByText("The text mentions a slope but no update rule.")).toBeInTheDocument();
    expect(dialog).toHaveTextContent("we step against the slope");
    expect(dialog).toHaveTextContent("Page 3");
    expect(screen.getByRole("button", { name: "Confirm this is conditional probability" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Confirm this is gradient descent" }));
    expect(client.confirmMapping).toHaveBeenCalledWith("s1", "q", "gradient_descent");
    expect(await screen.findByText("Confirmed by you.")).toBeInTheDocument();
    expect(dialog).toHaveTextContent("Diagnosis available");
    expect(screen.queryByRole("button", { name: /Confirm this is/ })).not.toBeInTheDocument();
    expect(onChanged).toHaveBeenCalledTimes(1);
  });
  it("shows a confirm error in an alert", async () => {
    const user = userEvent.setup();
    vi.mocked(client.getConcept).mockResolvedValue({
      ...detail,
      mapping: {
        status: "ambiguous",
        catalog_id: null,
        confidence: 0.5,
        candidates: [{ catalog_id: "gradient_descent", confidence: 0.5 }],
        evidence: [],
        reasons: [],
      },
    });
    vi.mocked(client.confirmMapping).mockRejectedValue(new client.ApiError("conflict", "This concept cannot be confirmed now.", false, null, 409));
    render(<GraphView graph={graph} sessionId="s1" />);
    await user.click(screen.getByRole("button", { name: /Beta/ }));
    await user.click(await screen.findByRole("button", { name: "Confirm this is gradient descent" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("This concept cannot be confirmed now.");
  });
});
