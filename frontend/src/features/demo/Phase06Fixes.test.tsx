import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import MathText from "@/components/MathText";
import type { DemoComparison, DemoSummary } from "@/lib/api/types";
import ComparisonCards from "./ComparisonCards";
import ComparisonPanel from "./ComparisonPanel";

function summary(persona: "A" | "B", over: Partial<DemoSummary> = {}): DemoSummary {
  return {
    persona,
    first_answer: 5.4,
    first_reasoning: "x_new = 5 - 0.1 * (-4)",
    claims: [],
    probes: [],
    posterior_history: [],
    conclusion: null,
    remediation: null,
    transfer: null,
    mastery_before: null,
    mastery_after: null,
    observations: 0,
    state: "COMPLETE",
    ...over,
  };
}

describe("P6-1 sr-only formula copies stay inside their scroll box", () => {
  it("MathText anchors its hidden copy to a positioned container", () => {
    const { container } = render(<MathText>{"f(x) = (x - 3)^2"}</MathText>);
    const hidden = container.querySelector(".sr-only");
    expect(hidden?.parentElement).toHaveClass("relative");
  });

  it("the comparison table wrapper is a positioned scroll container", () => {
    const data: DemoComparison = { a: summary("A"), b: summary("B") };
    render(<ComparisonPanel data={data} labelA="A" labelB="B" />);
    const wrapper = screen.getByRole("table").parentElement;
    expect(wrapper).toHaveClass("overflow-x-auto");
    expect(wrapper).toHaveClass("relative");
  });
});

describe("P6-7 evidence the system read is shown once", () => {
  it("lists each distinct name and value once, and keeps different values", () => {
    const claims: DemoSummary["claims"] = [
      { name: "derivative", value: -4, consistent: true, source: "field" },
      { name: "derivative", value: -4, consistent: true, source: "reasoning" },
      { name: "operation", value: "subtract", consistent: true, source: "field" },
      { name: "operation", value: "subtract", consistent: true, source: "reasoning" },
      { name: "result", value: 5.4, consistent: true, source: "field" },
      { name: "result", value: 5.4, consistent: true, source: "reasoning" },
      { name: "result", value: 4.6, consistent: false, source: "reasoning" },
    ];
    const data: DemoComparison = { a: summary("A", { claims }), b: summary("B") };
    render(<ComparisonCards data={data} labelA="Student A" labelB="Student B" />);
    expect(screen.getAllByText("derivative = -4")).toHaveLength(1);
    expect(screen.getAllByText("operation = subtract")).toHaveLength(1);
    expect(screen.getAllByText("result = 5.4")).toHaveLength(1);
    expect(screen.getAllByText("result = 4.6")).toHaveLength(1);
  });
});

