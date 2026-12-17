import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import GradientLab from "./GradientLab";

describe("GradientLab steps table at narrow widths (P6-9)", () => {
  it("fits its four columns without a forced minimum width, using compact padding on small screens", () => {
    render(<GradientLab />);
    const table = screen.getByRole("table", { name: /Every step so far/ });
    expect(table.className).not.toMatch(/min-w-\[/);
    const loss = screen.getByRole("columnheader", { name: "Loss" });
    expect(loss).toHaveClass("px-2");
    expect(loss).toHaveClass("sm:px-3");
  });
});
