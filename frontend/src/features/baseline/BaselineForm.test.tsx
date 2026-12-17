import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as client from "@/lib/api/client";
import { ApiError } from "@/lib/api/client";
import type { Graph } from "@/lib/api/types";
import BaselineForm from "./BaselineForm";

vi.mock("@/lib/api/client", async (orig) => {
  const actual = await orig<typeof import("@/lib/api/client")>();
  return { ...actual, putBaseline: vi.fn(), getTeaching: vi.fn(), advance: vi.fn() };
});

const graph: Graph = {
  nodes: [
    {
      id: "gd",
      name: "Gradient descent",
      definition: "d",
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
    },
  ],
  edges: [],
};

const teaching = {
  explanation_md: "Step downhill.",
  worked_example: { c: 3, x0: 1, lr: 0.1, steps_md: "x1 = 0.4" },
  source_refs: [{ concept_id: "gd", page: 2, quote: "Move against the gradient." }],
  ai_generated: false,
  assisted: true,
};

describe("baseline form and teaching", () => {
  beforeEach(() => {
    vi.mocked(client.putBaseline).mockReset();
    vi.mocked(client.getTeaching).mockReset();
    vi.mocked(client.advance).mockReset();
    vi.mocked(client.advance).mockResolvedValue({ state: "ASSESSING", next_action: "solve", already_applied: false });
  });

  it("requires a rating and links the error with aria-describedby", async () => {
    const user = userEvent.setup();
    render(<BaselineForm sessionId="s1" graph={graph} onAdvanced={vi.fn()} />);
    expect(screen.getByRole("group", { name: "How familiar are you with Gradient descent?" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Continue" }));
    const group = screen.getByRole("group", { name: /How familiar/ });
    const err = screen.getByText(/Choose how familiar/);
    expect(group.getAttribute("aria-describedby")).toBe(err.id);
    expect(client.putBaseline).not.toHaveBeenCalled();
  });

  it("sends the rating and target, then shows teaching with the assisted label for a beginner", async () => {
    const user = userEvent.setup();
    vi.mocked(client.putBaseline).mockResolvedValue({
      beginner: true,
      supported: true,
      state: "PROFILED",
      next_action: "view_teaching",
    });
    vi.mocked(client.getTeaching).mockResolvedValue(teaching);
    render(<BaselineForm sessionId="s1" graph={graph} onAdvanced={vi.fn()} />);
    await user.click(screen.getByLabelText("1 – Never seen it"));
    await user.click(screen.getByRole("button", { name: "Continue" }));
    expect(client.putBaseline).toHaveBeenCalledWith("s1", {
      ratings: [{ concept_id: "gd", rating: 1 }],
      target_concept_id: "gd",
    });
    expect(await screen.findByText("Assisted learning — does not count toward mastery")).toBeInTheDocument();
    expect(screen.getByText("Step downhill.")).toBeInTheDocument();
    expect(screen.getByText("Move against the gradient.")).toBeInTheDocument();
    expect(screen.getByText("Page 2")).toBeInTheDocument();
  });

  it("Continue on teaching sends teaching_done and notifies the parent", async () => {
    const user = userEvent.setup();
    const onAdvanced = vi.fn();
    vi.mocked(client.putBaseline).mockResolvedValue({
      beginner: true,
      supported: true,
      state: "PROFILED",
      next_action: "view_teaching",
    });
    vi.mocked(client.getTeaching).mockResolvedValue(teaching);
    render(<BaselineForm sessionId="s1" graph={graph} onAdvanced={onAdvanced} />);
    await user.click(screen.getByLabelText("2 – Heard of it"));
    await user.click(screen.getByRole("button", { name: "Continue" }));
    await user.click(await screen.findByRole("button", { name: "Continue" }));
    expect(client.advance).toHaveBeenCalledWith("s1", "teaching_done");
    await waitFor(() => expect(onAdvanced).toHaveBeenCalled());
  });

  it("non-beginner skips teaching and sees Start assessment", async () => {
    const user = userEvent.setup();
    const onAdvanced = vi.fn();
    vi.mocked(client.putBaseline).mockResolvedValue({
      beginner: false,
      supported: true,
      state: "ASSESSING",
      next_action: "solve",
    });
    render(<BaselineForm sessionId="s1" graph={graph} onAdvanced={onAdvanced} />);
    await user.click(screen.getByLabelText("5 – Could teach it"));
    await user.click(screen.getByRole("button", { name: "Continue" }));
    await user.click(await screen.findByRole("button", { name: "Start assessment" }));
    expect(client.getTeaching).not.toHaveBeenCalled();
    expect(client.advance).toHaveBeenCalledWith("s1", "start_assessing");
    await waitFor(() => expect(onAdvanced).toHaveBeenCalled());
  });

  it("unsupported concept shows the message and a Finish button", async () => {
    const user = userEvent.setup();
    vi.mocked(client.putBaseline).mockResolvedValue({
      beginner: false,
      supported: false,
      state: "GRAPH_READY",
      next_action: "none",
      message: "Diagnosis is not available for this concept.",
    });
    render(<BaselineForm sessionId="s1" graph={graph} onAdvanced={vi.fn()} />);
    await user.click(screen.getByLabelText("3 – Know the basics"));
    await user.click(screen.getByRole("button", { name: "Continue" }));
    expect(await screen.findByText("Diagnosis is not available for this concept.")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Finish" }));
    expect(client.advance).toHaveBeenCalledWith("s1", "finish");
  });

  it("shows an error when saving fails", async () => {
    const user = userEvent.setup();
    vi.mocked(client.putBaseline).mockRejectedValue(new ApiError("invalid_state", "Not allowed now.", false, null, 409));
    render(<BaselineForm sessionId="s1" graph={graph} onAdvanced={vi.fn()} />);
    await user.click(screen.getByLabelText("3 – Know the basics"));
    await user.click(screen.getByRole("button", { name: "Continue" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Not allowed now.");
  });
});

describe("baseline concept select with mapping groups", () => {
  const base = graph.nodes[0]!;
  const mixed: Graph = {
    nodes: [
      { ...base, id: "u", name: "History notes", supported: false, mapping: { status: "unsupported", catalog_id: null, confidence: 0 } },
      { ...base, id: "a", name: "Slopes", supported: false, mapping: { status: "ambiguous", catalog_id: null, confidence: 0.5 } },
      { ...base, id: "gd", name: "Gradient descent", supported: true, mapping: { status: "supported", catalog_id: "gradient_descent", confidence: 0.9 } },
    ],
    edges: [],
  };
  it("lists supported concepts first and groups the rest", () => {
    render(<BaselineForm sessionId="s1" graph={mixed} onAdvanced={vi.fn()} />);
    const select = screen.getByLabelText("Concept to work on") as HTMLSelectElement;
    expect(select.value).toBe("gd");
    const groups = Array.from(select.querySelectorAll("optgroup")).map((g) => g.label);
    expect(groups).toEqual(["Diagnosis available", "Needs your confirmation", "Source-based learning only"]);
    expect(select.options[0]!.value).toBe("gd");
  });
  it("explains the limit when an unsupported concept is chosen", async () => {
    const user = userEvent.setup();
    render(<BaselineForm sessionId="s1" graph={mixed} onAdvanced={vi.fn()} />);
    await user.selectOptions(screen.getByLabelText("Concept to work on"), "u");
    expect(
      screen.getByText("We can show you what your material says about this concept, but we cannot check your understanding of it yet."),
    ).toBeInTheDocument();
  });
  it("asks for confirmation when an ambiguous concept is chosen", async () => {
    const user = userEvent.setup();
    render(<BaselineForm sessionId="s1" graph={mixed} onAdvanced={vi.fn()} />);
    await user.selectOptions(screen.getByLabelText("Concept to work on"), "a");
    expect(screen.getByText(/confirm which topic it is/)).toBeInTheDocument();
  });
});
