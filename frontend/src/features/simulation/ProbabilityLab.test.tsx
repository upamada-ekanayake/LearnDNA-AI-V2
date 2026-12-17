import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import ProbabilityLab from "./ProbabilityLab";

describe("ProbabilityLab", () => {
  it("shows the table, the assisted label and P(A | B) from the B column", () => {
    render(<ProbabilityLab />);
    expect(screen.getByText(/Assisted learning: this does not count toward mastery/)).toBeInTheDocument();
    const table = screen.getByRole("table", { name: /Counts of outcomes/ });
    expect(within(table).getAllByRole("columnheader").map((h) => h.textContent)).toContain("B happens (reduced sample space)");
    expect(screen.getByTestId("p-a-given-b")).toHaveTextContent("2 / 8 = 0.25");
    expect(screen.getByTestId("p-b-given-a")).toHaveTextContent("2 / 5 = 0.4");
    expect(screen.getByTestId("p-a-and-b")).toHaveTextContent("2 / 20 = 0.1");
  });

  it("updates the results and announces them when a count changes", async () => {
    const user = userEvent.setup();
    render(<ProbabilityLab />);
    const box = screen.getByLabelText("Count: A and B");
    await user.clear(box);
    await user.type(box, "4");
    expect(screen.getByTestId("p-a-given-b")).toHaveTextContent("4 / 10 = 0.4");
    expect(screen.getByRole("status")).toHaveTextContent("P(A | B) is now 4 / 10 = 0.4");
  });

  it("marks the reduced sample space in text, not only by colour", () => {
    render(<ProbabilityLab />);
    const cells = screen.getAllByText("(in B)");
    expect(cells).toHaveLength(2);
  });

  it("explains an empty B column instead of dividing by zero", async () => {
    const user = userEvent.setup();
    render(<ProbabilityLab />);
    for (const name of ["Count: A and B", "Count: not A and B"]) {
      const box = screen.getByLabelText(name);
      await user.clear(box);
      await user.type(box, "0");
    }
    expect(screen.getByTestId("p-a-given-b")).toHaveTextContent("undefined");
  });

  it("Reset restores the starting counts", async () => {
    const user = userEvent.setup();
    render(<ProbabilityLab />);
    const box = screen.getByLabelText("Count: A and B");
    await user.clear(box);
    await user.type(box, "9");
    await user.click(screen.getByRole("button", { name: "Reset" }));
    expect(screen.getByLabelText("Count: A and B")).toHaveValue(2);
  });
});
