import { render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { Teaching } from "@/lib/api/types";
import TeachingView from "./TeachingView";

const gd: Teaching = {
  explanation_md: "Gradient descent moves x a small step against the slope.",
  worked_example: {
    c: 3,
    x0: 5,
    lr: 0.1,
    steps_md: "1. Gradient: g = 2 * (5 - 3) = 4\n2. Update: x_new = 5 - 0.1 * 4 = 4.6",
  },
  source_refs: [],
  ai_generated: false,
  assisted: true,
};

describe("TeachingView (beginner Learn step)", () => {
  it("shows a short explanation and the worked example as numbered step cards", () => {
    render(<TeachingView teaching={gd} onContinue={vi.fn()} />);
    expect(screen.getByRole("heading", { name: "Learn the idea" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Short explanation" })).toBeInTheDocument();
    const list = screen.getByRole("list", { name: "Worked example steps" });
    const items = within(list).getAllByRole("listitem");
    expect(items).toHaveLength(2);
    expect(items[1]).toHaveTextContent("Key step");
    expect(within(items[1]!).getByText("x_new = 5 - 0.1 * 4 = 4.6")).toHaveClass("sr-only");
  });

  it("offers the lab before the assessment for gradient descent", () => {
    render(<TeachingView teaching={gd} onContinue={vi.fn()} />);
    const link = screen.getByRole("link", { name: /Try the lab/ });
    expect(link).toHaveAttribute("href", "/lab");
    const cont = screen.getByRole("button", { name: "Continue" });
    expect(link.compareDocumentPosition(cont) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("does not offer the gradient lab for another topic", () => {
    render(<TeachingView teaching={{ ...gd, worked_example: null }} onContinue={vi.fn()} catalogId="conditional_probability" />);
    expect(screen.queryByRole("link", { name: /Try the lab/ })).not.toBeInTheDocument();
  });

  it("uses the session topic over the example shape when it is known", () => {
    render(<TeachingView teaching={gd} onContinue={vi.fn()} catalogId="conditional_probability" />);
    expect(screen.queryByRole("link", { name: /Try the lab/ })).not.toBeInTheDocument();
  });
});
