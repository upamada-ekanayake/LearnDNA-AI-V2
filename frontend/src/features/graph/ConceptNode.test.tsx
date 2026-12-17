import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { GraphNode } from "@/lib/api/types";
import { ConceptCard } from "./ConceptNode";

vi.mock("@xyflow/react", () => ({
  Handle: () => null,
  Position: { Top: "top", Bottom: "bottom" },
}));

const base: GraphNode = {
  id: "a",
  name: "Derivative of the loss with respect to every parameter",
  definition: "d",
  sourced: true,
  layer: 0,
  x: 0,
  y: 0,
  mastery_state: "struggling",
  mastery: null,
  observations: 3,
  confidence_mean: null,
  self_rating: null,
  supported: true,
};

describe("ConceptCard", () => {
  it("shows the whole concept name, wrapped instead of truncated", () => {
    render(<ConceptCard node={base} selected={false} />);
    const name = screen.getByText(base.name);
    expect(name.className).not.toMatch(/truncate|line-clamp|text-ellipsis/);
    expect(name.className).toMatch(/break-words/);
  });
  it("shows mastery state, evidence count and the diagnosis status as text", () => {
    render(<ConceptCard node={base} selected={false} />);
    expect(screen.getByText(/Struggling/)).toBeInTheDocument();
    expect(screen.getByText("3 observations")).toBeInTheDocument();
    expect(screen.getByText("Diagnosis available")).toBeInTheDocument();
  });
  it("says low evidence for fewer than two observations and does not invent a count", () => {
    render(<ConceptCard node={{ ...base, observations: 0, mastery_state: "not_assessed" }} selected={false} />);
    expect(screen.getByText("No observations yet")).toBeInTheDocument();
  });
  it("marks unsourced concepts and distinguishes the three diagnosis states", () => {
    const { rerender } = render(<ConceptCard node={{ ...base, sourced: false }} selected={false} />);
    expect(screen.getByText("Unsourced")).toBeInTheDocument();
    rerender(<ConceptCard node={{ ...base, supported: false, mapping: { status: "ambiguous", catalog_id: null, confidence: 0.5 } }} selected={false} />);
    expect(screen.getByText("Needs your confirmation")).toBeInTheDocument();
    rerender(<ConceptCard node={{ ...base, supported: false, mapping: { status: "unsupported", catalog_id: null, confidence: 0.1 } }} selected={false} />);
    expect(screen.getByText("Source-based learning only")).toBeInTheDocument();
  });
  it("a selected node is distinguishable by text, not only by colour", () => {
    const { rerender } = render(<ConceptCard node={base} selected={false} />);
    expect(screen.queryByText("Selected")).not.toBeInTheDocument();
    rerender(<ConceptCard node={base} selected />);
    expect(screen.getByText("Selected")).toBeInTheDocument();
  });
});
