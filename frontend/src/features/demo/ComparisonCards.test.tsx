import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { DemoComparison, DemoSummary } from "@/lib/api/types";
import ComparisonCards from "./ComparisonCards";

function summary(persona: "A" | "B", over: Partial<DemoSummary> = {}): DemoSummary {
  return {
    persona,
    first_answer: 5.4,
    first_reasoning: persona === "A" ? "The derivative is -4." : "The derivative is 4, so I add.",
    claims: [],
    probes: [{ prompt: `Probe question for ${persona}`, answer: "3", outcome_class: "supports_cause" }],
    posterior_history: [],
    conclusion: {
      status: "most_supported",
      top_code: persona === "A" ? "DERIV_ERROR" : "UPDATE_DIRECTION",
      top_label: persona === "A" ? "Derivative slip" : "Update direction",
      posterior: persona === "A" ? 0.99 : 0.97,
      margin: 0.9,
    },
    remediation: { id: persona, hypothesis_codes: [persona], lesson_title: persona === "A" ? "Differentiating a squared term" : "Move against the gradient" },
    transfer: { subskill_scores: { derivative: 1, update_direction: 0 }, verdict: "shown" },
    mastery_before: 0.35,
    mastery_after: 0.69,
    observations: 2,
    state: "COMPLETE",
    ...over,
  };
}
const data: DemoComparison = { a: summary("A"), b: summary("B") };

describe("comparison cards", () => {
  it("leads with the headline and says the first answer is identical", () => {
    render(<ComparisonCards data={data} labelA="Student A" labelB="Student B" />);
    expect(screen.getByRole("heading", { name: "Same wrong answer. Different learning gaps." })).toBeInTheDocument();
    expect(screen.getByText(/Both students gave the same first answer: 5\.4/)).toBeInTheDocument();
    expect(screen.getByText(/The correct answer is 4\.6/)).toBeInTheDocument();
  });

  it("uses the given correct answer, and makes no correctness claim when it is unknown", () => {
    const { unmount } = render(<ComparisonCards data={data} labelA="Student A" labelB="Student B" correctAnswer="0.25" />);
    expect(screen.getByText(/The correct answer is 0\.25/)).toBeInTheDocument();
    unmount();
    render(<ComparisonCards data={data} labelA="Student A" labelB="Student B" correctAnswer={null} />);
    expect(screen.getByRole("heading", { name: "Same first answer" })).toBeInTheDocument();
    expect(screen.queryByText(/The correct answer is/)).not.toBeInTheDocument();
    expect(screen.queryByText(/not correct/)).not.toBeInTheDocument();
  });
  it("shows one card per student with cause, percentage, lesson, sub-skills and mastery change", () => {
    render(<ComparisonCards data={data} labelA="Student A" labelB="Student B" />);
    const a = screen.getByRole("article", { name: "Student A" });
    expect(within(a).getByText("The derivative is -4.")).toBeInTheDocument();
    expect(within(a).getByText(/Probe question for A/)).toBeInTheDocument();
    expect(within(a).getByText("Derivative slip")).toBeInTheDocument();
    expect(within(a).getByText("99%")).toBeInTheDocument();
    expect(within(a).getByText("Differentiating a squared term")).toBeInTheDocument();
    expect(within(a).getByText(/Derivative: correct/)).toBeInTheDocument();
    expect(within(a).getByText(/Update direction: incorrect/)).toBeInTheDocument();
    expect(within(a).getByText("35% \u2192 69%")).toBeInTheDocument();
    const b = screen.getByRole("article", { name: "Student B" });
    expect(within(b).getByText("Update direction")).toBeInTheDocument();
    expect(within(b).getByText("97%")).toBeInTheDocument();
  });

  it("explains each cause in plain words", () => {
    render(<ComparisonCards data={data} labelA="Student A" labelB="Student B" />);
    expect(screen.getByText(/worked out wrongly/)).toBeInTheDocument();
    expect(screen.getByText(/added instead of subtracted/)).toBeInTheDocument();
    expect(screen.queryByText(/DERIV_ERROR|UPDATE_DIRECTION/)).not.toBeInTheDocument();
  });

  it("tags each card as scripted without repeating the long notices", () => {
    render(<ComparisonCards data={data} labelA="Student A" labelB="Student B" />);
    expect(screen.getAllByText("Scripted demonstration results")).toHaveLength(2);
    expect(screen.queryByText(/author-estimated numbers/)).not.toBeInTheDocument();
  });

  it("shows a check icon for string results from the server", () => {
    render(
      <ComparisonCards
        data={{ a: summary("A", { transfer: { subskill_scores: { derivative: "correct", arithmetic: "incorrect" }, verdict: "shown" } }), b: data.b }}
        labelA="Student A"
        labelB="Student B"
      />,
    );
    const a = screen.getByRole("article", { name: "Student A" });
    expect(within(a).getByText("Derivative: correct").previousElementSibling).toHaveTextContent("\u2713");
    expect(within(a).getByText("Arithmetic: incorrect").previousElementSibling).toHaveTextContent("\u2717");
  });

  it("does not claim the answers are the same when they differ", () => {
    render(<ComparisonCards data={{ a: data.a, b: summary("B", { first_answer: 4.6 }) }} labelA="Student A" labelB="Student B" />);
    expect(screen.queryByText(/same first answer/)).not.toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Same wrong answer. Different learning gaps." })).not.toBeInTheDocument();
  });

  it("shows 'not yet shown' with a text and icon when the misconception is kept", () => {
    render(
      <ComparisonCards
        data={{ a: data.a, b: summary("B", { transfer: { subskill_scores: { derivative: 0 }, verdict: "not_yet_shown" } }) }}
        labelA="Student A"
        labelB="Student B (control: A_retains)"
      />,
    );
    const b = screen.getByRole("article", { name: /control: A_retains/ });
    expect(within(b).getByText(/not yet shown/i)).toBeInTheDocument();
  });

  it("shows a plain placeholder before a conclusion exists", () => {
    render(<ComparisonCards data={{ a: summary("A", { conclusion: null, remediation: null, transfer: null }), b: data.b }} labelA="Student A" labelB="Student B" />);
    const a = screen.getByRole("article", { name: "Student A" });
    expect(within(a).getAllByText("Not available yet").length).toBeGreaterThan(0);
  });
});

