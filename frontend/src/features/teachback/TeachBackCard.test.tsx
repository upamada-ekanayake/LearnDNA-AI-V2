import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as client from "@/lib/api/client";
import { ApiError } from "@/lib/api/client";
import type { TeachBackResult } from "@/lib/api/types";
import TeachBackCard, { TEACHBACK_NOTE } from "./TeachBackCard";

vi.mock("@/lib/api/client", async (orig) => {
  const actual = await orig<typeof import("@/lib/api/client")>();
  return { ...actual, submitTeachBack: vi.fn() };
});

const base: TeachBackResult = {
  correct_claims: [{ id: "c1", label: "You subtract the gradient", evidence_excerpt: "we subtract the slope" }],
  missing_ideas: [{ id: "m1", label: "The learning rate scales the step" }],
  remaining_misconceptions: [
    { code: "UPDATE_DIRECTION", message: "Adding the gradient goes uphill", evidence_excerpt: "then add the slope" },
  ],
  contradictions: [{ id: "x1", message: "You said both add and subtract" }],
  suggested_next_action: "Re-read the worked example, then explain the sign again.",
  coverage: 0.6,
  confidence: "medium",
  uncertain: false,
  counts_as_mastery: false,
  notes: ["Checked with keyword rules."],
  method: "rules",
};
const LONG = "We move x against the slope so the loss goes down each step.";

async function fillAndSubmit(user: ReturnType<typeof userEvent.setup>, text = LONG) {
  await user.type(screen.getByLabelText("Explain it in your own words"), text);
  await user.click(screen.getByRole("button", { name: "Submit explanation" }));
}

describe("TeachBackCard", () => {
  beforeEach(() => {
    vi.mocked(client.submitTeachBack).mockReset();
  });

  it("always states that teach-back does not count toward mastery", () => {
    render(<TeachBackCard sessionId="s" />);
    expect(screen.getByText(TEACHBACK_NOTE)).toHaveTextContent(
      "Teach-back is a practice activity. It does not count toward your mastery score.",
    );
  });

  it("counts characters and blocks a text shorter than 20 characters", async () => {
    const user = userEvent.setup();
    render(<TeachBackCard sessionId="s" />);
    const box = screen.getByLabelText("Explain it in your own words");
    expect(box).toHaveAttribute("maxlength", "2000");
    await fillAndSubmit(user, "too short");
    expect(screen.getByText("9 of 2000 characters (at least 20)")).toBeInTheDocument();
    const msg = screen.getByText(/Write at least 20 characters so there is something to check/);
    expect(box.getAttribute("aria-describedby")).toContain(msg.id);
    expect(client.submitTeachBack).not.toHaveBeenCalled();
  });

  it("shows the rules result in sections with excerpts and the next action", async () => {
    const user = userEvent.setup();
    vi.mocked(client.submitTeachBack).mockResolvedValue(base);
    render(<TeachBackCard sessionId="s" />);
    await fillAndSubmit(user);
    expect(client.submitTeachBack).toHaveBeenCalledWith("s", LONG);
    expect(await screen.findByRole("heading", { name: "What you got right" })).toBeInTheDocument();
    expect(screen.getByText("You subtract the gradient")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Ideas still missing" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Things that may still be mixed up" })).toBeInTheDocument();
    expect(screen.getByText(/then add the slope/)).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Possible contradictions" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "What to do next" })).toBeInTheDocument();
    expect(screen.getByText(/Re-read the worked example/)).toBeInTheDocument();
    expect(screen.queryByText("We are not sure about this result")).not.toBeInTheDocument();
    expect(screen.getByText(TEACHBACK_NOTE)).toBeInTheDocument();
  });

  it("shows a calm not-sure note and no success styling for an uncertain result", async () => {
    const user = userEvent.setup();
    vi.mocked(client.submitTeachBack).mockResolvedValue({ ...base, uncertain: true, confidence: "low" });
    render(<TeachBackCard sessionId="s" />);
    await fillAndSubmit(user);
    expect(await screen.findByText("We are not sure about this result")).toBeInTheDocument();
    expect(screen.getByText(/rewriting it with an example/i)).toBeInTheDocument();
    const results = screen.getByRole("region", { name: "Teach-back feedback" });
    expect(results.innerHTML).not.toMatch(/green|emerald/);
    expect(results).toHaveAttribute("data-uncertain", "true");
  });

  it("treats low confidence as uncertain even when the flag is false", async () => {
    const user = userEvent.setup();
    vi.mocked(client.submitTeachBack).mockResolvedValue({ ...base, uncertain: false, confidence: "low" });
    render(<TeachBackCard sessionId="s" />);
    await fillAndSubmit(user);
    expect(await screen.findByText("We are not sure about this result")).toBeInTheDocument();
  });

  it("shows the API error in an alert and keeps the text", async () => {
    const user = userEvent.setup();
    vi.mocked(client.submitTeachBack).mockRejectedValue(new ApiError("invalid_state", "Finish the lesson first.", false, null, 409));
    render(<TeachBackCard sessionId="s" />);
    await fillAndSubmit(user);
    expect(await screen.findByRole("alert")).toHaveTextContent("Finish the lesson first.");
    expect(screen.getByLabelText("Explain it in your own words")).toHaveValue(LONG);
  });

  it("disables Submit and announces progress while loading", async () => {
    const user = userEvent.setup();
    vi.mocked(client.submitTeachBack).mockReturnValue(new Promise(() => {}));
    render(<TeachBackCard sessionId="s" />);
    await fillAndSubmit(user);
    await waitFor(() => expect(screen.getByRole("button", { name: /Checking/ })).toBeDisabled());
    expect(screen.getByRole("status")).toHaveTextContent("Checking your explanation");
  });

  it("renders markup in the feedback as plain text", async () => {
    const user = userEvent.setup();
    vi.mocked(client.submitTeachBack).mockResolvedValue({
      ...base,
      correct_claims: [{ id: "c", label: "<script>alert(1)</script>", evidence_excerpt: "<b>x</b>" }],
    });
    render(<TeachBackCard sessionId="s" />);
    await fillAndSubmit(user);
    expect(await screen.findByText("<script>alert(1)</script>")).toBeInTheDocument();
    expect(document.querySelector("script")).toBeNull();
  });
});
