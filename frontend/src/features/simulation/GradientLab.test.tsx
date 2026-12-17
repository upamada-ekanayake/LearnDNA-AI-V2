import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import GradientLab from "./GradientLab";

const readout = (name: string) => {
  const dt = screen.getAllByText((_, el) => el?.tagName === "DT" && (el.textContent ?? "").startsWith(name))[0]!;
  return dt.nextElementSibling?.textContent;
};

describe("GradientLab", () => {
  it("shows the demo numbers at the start and the assisted-learning label", () => {
    render(<GradientLab />);
    expect(screen.getByText(/Assisted learning: this does not count toward mastery/)).toBeInTheDocument();
    expect(readout("Current x")).toBe("5.00");
    expect(readout("Gradient")).toBe("4.00");
    expect(readout("Loss f(x)")).toBe("4.00");
    expect(readout("Next x")).toBe("4.60");
    expect(readout("Loss after step")).toBe("2.56");
    expect(screen.getByRole("img", { name: /Graph of f\(x\)/ })).toBeInTheDocument();
  });

  it("Step moves to 4.6, announces it politely and adds a table row", async () => {
    const user = userEvent.setup();
    render(<GradientLab />);
    await user.click(screen.getByRole("button", { name: "Step" }));
    expect(readout("Current x")).toBe("4.60");
    const live = screen.getByRole("status");
    expect(live).toHaveAttribute("aria-live", "polite");
    expect(live).toHaveTextContent("Step 1. x moved from 5.00 to 4.60");
    expect(screen.getByText("Moving downhill, toward the minimum")).toBeInTheDocument();
    const table = screen.getByRole("table");
    expect(within(table).getAllByRole("row")).toHaveLength(3);
  });

  it("the wrong direction goes to 5.4 and says it moved uphill", async () => {
    const user = userEvent.setup();
    render(<GradientLab />);
    await user.click(screen.getByRole("radio", { name: "Add the gradient (wrong)" }));
    await user.click(screen.getByRole("button", { name: "Step" }));
    expect(readout("Current x")).toBe("5.40");
    expect(screen.getByText("Moving uphill: the update added the gradient")).toBeInTheDocument();
  });

  it("warns about overshooting when the learning rate is above 1", async () => {
    const user = userEvent.setup();
    render(<GradientLab />);
    const lr = screen.getByLabelText("Learning rate");
    await user.clear(lr);
    await user.type(lr, "1.1");
    await user.click(screen.getByRole("button", { name: "Step" }));
    expect(screen.getByText("Overshooting: learning rate too large")).toBeInTheDocument();
  });

  it("Run 10 steps converges and Reset returns to the start", async () => {
    const user = userEvent.setup();
    render(<GradientLab />);
    const lr = screen.getByLabelText("Learning rate");
    await user.clear(lr);
    await user.type(lr, "0.5");
    await user.click(screen.getByRole("button", { name: "Run 10 steps" }));
    expect(screen.getByText("Converged")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Reset" }));
    expect(readout("Current x")).toBe("5.00");
    expect(screen.getByLabelText("Learning rate")).toHaveValue(0.1);
    expect(within(screen.getByRole("table")).getAllByRole("row")).toHaveLength(2);
  });

  it("clamps the starting x to its range and resets the steps when a setting changes", async () => {
    const user = userEvent.setup();
    render(<GradientLab />);
    await user.click(screen.getByRole("button", { name: "Step" }));
    const x0 = screen.getByLabelText("Starting x");
    await user.clear(x0);
    await user.type(x0, "50");
    expect(readout("Current x")).toBe("10.00");
    expect(readout("Next x")).toBe(String((10 - 0.1 * 14).toFixed(2)));
    expect(within(screen.getByRole("table")).getAllByRole("row")).toHaveLength(2);
  });

  it("has sliders for the starting x and learning rate, all keyboard reachable", () => {
    render(<GradientLab />);
    expect(screen.getByRole("slider", { name: "Starting x slider" })).toHaveAttribute("min", "-2");
    expect(screen.getByRole("slider", { name: "Learning rate slider" })).toHaveAttribute("max", "1.2");
    for (const b of screen.getAllByRole("button")) expect(b).not.toHaveAttribute("tabindex", "-1");
  });
});
