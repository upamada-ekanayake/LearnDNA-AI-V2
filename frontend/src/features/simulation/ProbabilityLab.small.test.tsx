import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import ProbabilityLab from "./ProbabilityLab";

describe("ProbabilityLab small screens", () => {
  it("keeps the 'Not A' row header on one line (P6-4)", () => {
    render(<ProbabilityLab />);
    expect(screen.getByRole("rowheader", { name: "Not A" })).toHaveClass("whitespace-nowrap");
  });

  it("hides the tiny in-picture labels below the sm breakpoint but keeps the text alternative (P6-5)", () => {
    render(<ProbabilityLab />);
    const svg = screen.getByRole("img", { name: /Sample space/ });
    const labels = svg.querySelectorAll("text");
    expect(labels.length).toBeGreaterThan(0);
    for (const t of Array.from(labels)) {
      expect(t.getAttribute("class")).toContain("hidden");
      expect(t.getAttribute("class")).toContain("sm:inline");
    }
    expect(svg).toHaveAccessibleName(/The table below gives every count/);
    expect(screen.getByRole("table", { name: "Counts of outcomes" })).toBeInTheDocument();
  });
});
