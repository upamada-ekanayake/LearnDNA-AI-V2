import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { DemoComparison, DemoSummary } from "@/lib/api/types";
import ComparisonCards from "./ComparisonCards";

function summary(persona: "A" | "B", over: Partial<DemoSummary> = {}): DemoSummary {
  return {
    persona,
    first_answer: 5.4,
    first_reasoning: persona === "A" ? "The derivative is -4." : "The derivative is 4, so I add.",
    claims: [
      persona === "A"
        ? { name: "derivative", value: -4, consistent: true, source: "reasoning" }
        : { name: "operation", value: "add", consistent: true, source: "reasoning" },
    ],
    probes: [],
    posterior_history: [],
    conclusion: {
      status: "most_supported",
      top_code: persona === "A" ? "DERIV_ERROR" : "UPDATE_DIRECTION",
      top_label: persona === "A" ? "Derivative slip" : "Update direction",
      posterior: 0.9,
      margin: 0.8,
    },
    remediation: { id: persona, hypothesis_codes: [persona], lesson_title: persona === "A" ? "Lesson A" : "Lesson B" },
    transfer: { subskill_scores: { derivative: "correct" }, verdict: "shown" },
    mastery_before: 0.3,
    mastery_after: 0.6,
    observations: 2,
    state: "COMPLETE",
    ...over,
  };
}
const data: DemoComparison = { a: summary("A"), b: summary("B") };

describe("comparison story", () => {
  it("states in one place how the two students differ, from the real conclusions", () => {
    render(<ComparisonCards data={data} labelA="Student A" labelB="Student B" />);
    const why = screen.getByRole("region", { name: "Why the gaps differ" });
    expect(why).toHaveTextContent("Student A: Derivative slip, lesson: Lesson A");
    expect(why).toHaveTextContent("Student B: Update direction, lesson: Lesson B");
    expect(why).toHaveTextContent(/different most supported causes/);
  });

  it("does not claim a difference when both ended with the same cause", () => {
    const same = { a: data.a, b: summary("B", { conclusion: data.a.conclusion }) };
    render(<ComparisonCards data={same} labelA="Student A" labelB="Student B" />);
    expect(screen.getByRole("region", { name: "Why the gaps differ" })).toHaveTextContent(
      /same most supported cause/,
    );
    expect(screen.queryByText(/different most supported causes/)).not.toBeInTheDocument();
  });

  it("does not claim a difference while a conclusion is missing or inconclusive", () => {
    const open = { a: data.a, b: summary("B", { conclusion: { status: "inconclusive", top_code: null, top_label: null, posterior: 0.4, margin: 0.05 } }) };
    render(<ComparisonCards data={open} labelA="Student A" labelB="Student B" />);
    expect(screen.getByRole("region", { name: "Why the gaps differ" })).toHaveTextContent(
      /No clear difference can be shown yet/,
    );
  });

  it("shows the evidence the system read from each student's own answer", () => {
    render(<ComparisonCards data={data} labelA="Student A" labelB="Student B" />);
    const a = screen.getByRole("article", { name: "Student A" });
    const b = screen.getByRole("article", { name: "Student B" });
    expect(within(a).getByText("derivative = -4")).toBeInTheDocument();
    expect(within(b).getByText("operation = add")).toBeInTheDocument();
  });

  it("labels each card as a scripted persona", () => {
    render(<ComparisonCards data={data} labelA="Student A" labelB="Student B" />);
    expect(screen.getByText("Scripted persona A")).toBeInTheDocument();
    expect(screen.getByText("Scripted persona B")).toBeInTheDocument();
  });
});
