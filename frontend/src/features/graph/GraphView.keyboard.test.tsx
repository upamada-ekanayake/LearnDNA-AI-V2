import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as client from "@/lib/api/client";
import type { Graph, GraphNode } from "@/lib/api/types";
import GraphView from "./GraphView";

const flowProps: { current: Record<string, unknown> } = { current: {} };

vi.mock("@xyflow/react", () => ({
  ReactFlow: (props: Record<string, unknown> & { children?: ReactNode }) => {
    flowProps.current = props;
    return (
      <div data-testid="flow">
        <div className="react-flow__node" data-id="a" tabIndex={0} data-testid="node-a">
          Alpha node
        </div>
      </div>
    );
  },
  ReactFlowProvider: ({ children }: { children?: ReactNode }) => <>{children}</>,
  Handle: () => null,
  MarkerType: { ArrowClosed: "arrowclosed" },
  Position: { Top: "top", Bottom: "bottom" },
  useReactFlow: () => ({ zoomIn: vi.fn(), zoomOut: vi.fn(), fitView: vi.fn() }),
}));
vi.mock("@/lib/api/client", async (orig) => {
  const actual = await orig<typeof import("@/lib/api/client")>();
  return { ...actual, getConcept: vi.fn(), confirmMapping: vi.fn() };
});

const alpha: GraphNode = {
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
  supported: true,
};
const graph: Graph = { nodes: [alpha], edges: [] };

describe("map keyboard access", () => {
  beforeEach(() => {
    vi.mocked(client.getConcept).mockReset();
    vi.mocked(client.getConcept).mockResolvedValue({
      id: "a",
      name: "Alpha",
      definition: "Def A.",
      sourced: true,
      source_refs: [],
      prerequisites: [],
      dependents: [],
      removed_edges: [],
      learner_state: {},
    });
  });

  it("does not make the unnamed edges focusable", () => {
    render(<GraphView graph={graph} sessionId="s1" />);
    fireEvent.click(screen.getByRole("tab", { name: "Map" }));
    expect(flowProps.current.edgesFocusable).toBe(false);
  });

  it.each(["Enter", " "])("opens the details panel when %j is pressed on a focused node", async (key) => {
    render(<GraphView graph={graph} sessionId="s1" />);
    fireEvent.click(screen.getByRole("tab", { name: "Map" }));
    const node = screen.getByTestId("node-a");
    node.focus();
    fireEvent.keyDown(node, { key });
    await waitFor(() => expect(client.getConcept).toHaveBeenCalledWith("s1", "a", expect.anything()));
  });

  it("ignores other keys", () => {
    render(<GraphView graph={graph} sessionId="s1" />);
    fireEvent.click(screen.getByRole("tab", { name: "Map" }));
    fireEvent.keyDown(screen.getByTestId("node-a"), { key: "a" });
    expect(client.getConcept).not.toHaveBeenCalled();
  });
});
