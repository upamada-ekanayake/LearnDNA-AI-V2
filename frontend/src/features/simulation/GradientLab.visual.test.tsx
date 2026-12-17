import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import GradientLab from "./GradientLab";

const readout = (name: string) => {
  const dt = screen.getAllByText((_, el) => el?.tagName === "DT" && (el.textContent ?? "").startsWith(name))[0]!;
  return dt.nextElementSibling?.textContent;
};

describe("GradientLab step explanation", () => {
  it("shows the update with the real numbers for the current step", () => {
    render(<GradientLab />);
    const calc = screen.getByRole("region", { name: "How the next position is computed" });
    expect(calc).toHaveTextContent("x_new = x - lr × g");
    expect(calc).toHaveTextContent("x_new = 5.00 - 0.1 × 4.00 = 4.60");
  });

  it("explains the direction from the sign of the gradient", () => {
    render(<GradientLab />);
    const calc = screen.getByRole("region", { name: "How the next position is computed" });
    expect(calc).toHaveTextContent(/gradient is positive/i);
    expect(calc).toHaveTextContent(/moves x left/i);
    expect(readout("Direction")).toBe("Left, x gets smaller");
  });

  it("shows the wrong direction as moving right and updates the sum with a plus", async () => {
    const user = userEvent.setup();
    render(<GradientLab />);
    await user.click(screen.getByRole("radio", { name: "Add the gradient (wrong)" }));
    expect(screen.getByRole("region", { name: "How the next position is computed" })).toHaveTextContent(
      "x_new = 5.00 + 0.1 × 4.00 = 5.40",
    );
    expect(readout("Direction")).toBe("Right, x gets larger");
  });

  it("says the point is at the minimum when the gradient is zero", async () => {
    const user = userEvent.setup();
    render(<GradientLab />);
    const x0 = screen.getByLabelText("Starting x");
    await user.clear(x0);
    await user.type(x0, "3");
    expect(screen.getByRole("region", { name: "How the next position is computed" })).toHaveTextContent(
      /gradient is zero/i,
    );
    expect(readout("Direction")).toBe("None, x stays");
  });
});

describe("GradientLab learning-rate presets and plot labels", () => {
  it("sets the learning rate from a preset and restarts the steps", async () => {
    const user = userEvent.setup();
    render(<GradientLab />);
    await user.click(screen.getByRole("button", { name: "Step" }));
    const group = screen.getByRole("group", { name: "Learning rate presets" });
    await user.click(within(group).getByRole("button", { name: "Set learning rate to 0.5" }));
    expect(screen.getByLabelText("Learning rate")).toHaveValue(0.5);
    expect(readout("Current x")).toBe("5.00");
    expect(within(screen.getByRole("table")).getAllByRole("row")).toHaveLength(2);
  });

  it("marks the current and next positions on the curve in text", () => {
    render(<GradientLab />);
    const svg = screen.getByRole("img", { name: /Graph of f\(x\)/ });
    expect(svg).toHaveTextContent("now");
    expect(svg).toHaveTextContent("next");
  });

  it("keeps the assisted-learning label and does not mention mastery gains", () => {
    const { container } = render(<GradientLab />);
    expect(screen.getByText(/Assisted learning: this does not count toward mastery/)).toBeInTheDocument();
    expect(container.textContent).not.toMatch(/mastery (increased|gained|improved)/i);
  });
});
