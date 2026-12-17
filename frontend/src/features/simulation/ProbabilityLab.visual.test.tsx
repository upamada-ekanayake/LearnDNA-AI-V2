import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import ProbabilityLab from "./ProbabilityLab";

const modes = () => screen.getByRole("radiogroup", { name: "Highlight on the sample space" });

describe("ProbabilityLab sample-space view", () => {
  it("draws the whole sample space with area labels and offers five highlight modes", () => {
    render(<ProbabilityLab />);
    const svg = screen.getByRole("img", { name: /Sample space/ });
    expect(svg).toHaveTextContent("A and B: 2");
    expect(svg).toHaveTextContent("not A and B: 6");
    expect(within(modes()).getAllByRole("radio")).toHaveLength(5);
    expect(within(modes()).getByRole("radio", { name: "All outcomes" })).toBeChecked();
  });

  it("A given B shows the reduced sample space as the denominator", async () => {
    const user = userEvent.setup();
    render(<ProbabilityLab />);
    await user.click(within(modes()).getByRole("radio", { name: "A given B" }));
    const note = screen.getByTestId("mode-explainer");
    expect(note).toHaveTextContent("P(A | B) = 2 / 8 = 0.25");
    expect(note).toHaveTextContent(/only the 8 outcomes where B happens/);
    expect(note).toHaveTextContent(/reduced sample space/);
    expect(note).toHaveTextContent(/12 outcomes are left out/);
    expect(screen.getByRole("img", { name: /Sample space/ })).toHaveTextContent("denominator: 8");
  });

  it("A and B uses every outcome as the denominator and is not called reduced", async () => {
    const user = userEvent.setup();
    render(<ProbabilityLab />);
    await user.click(within(modes()).getByRole("radio", { name: "A and B" }));
    const note = screen.getByTestId("mode-explainer");
    expect(note).toHaveTextContent("P(A and B) = 2 / 20 = 0.1");
    expect(note).toHaveTextContent(/all 20 outcomes/);
    expect(note).not.toHaveTextContent(/reduced sample space/);
    expect(screen.getByRole("img", { name: /Sample space/ })).toHaveTextContent("denominator: all 20");
  });

  it("always contrasts the joint and the conditional side by side", () => {
    render(<ProbabilityLab />);
    const cmp = screen.getByRole("group", { name: "Joint versus conditional" });
    expect(cmp).toHaveTextContent("P(A and B)");
    expect(cmp).toHaveTextContent("2 / 20 = 0.1");
    expect(cmp).toHaveTextContent("P(A | B)");
    expect(cmp).toHaveTextContent("2 / 8 = 0.25");
  });

  it("updates the picture when a count changes", async () => {
    const user = userEvent.setup();
    render(<ProbabilityLab />);
    const box = screen.getByLabelText("Count: A and B");
    await user.clear(box);
    await user.type(box, "4");
    expect(screen.getByRole("img", { name: /Sample space/ })).toHaveTextContent("A and B: 4");
  });

  it("says P(A | B) is undefined instead of drawing a division when B is empty", async () => {
    const user = userEvent.setup();
    render(<ProbabilityLab />);
    for (const name of ["Count: A and B", "Count: not A and B"]) {
      const box = screen.getByLabelText(name);
      await user.clear(box);
      await user.type(box, "0");
    }
    await user.click(within(modes()).getByRole("radio", { name: "A given B" }));
    expect(screen.getByTestId("mode-explainer")).toHaveTextContent(/B has no outcomes, so P\(A \| B\) is undefined/);
  });

  it("keeps the count table as a text alternative", () => {
    render(<ProbabilityLab />);
    expect(screen.getByRole("table", { name: /Counts of outcomes/ })).toBeInTheDocument();
    expect(screen.getByText(/Assisted learning: this does not count toward mastery/)).toBeInTheDocument();
  });
});
