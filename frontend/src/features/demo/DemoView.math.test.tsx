import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import DemoView from "./DemoView";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

describe("P6-6 demo problem text", () => {
  it("renders the squared term as a superscript and keeps a readable text copy", () => {
    render(<DemoView />);
    const section = screen.getByRole("heading", { name: "The problem" }).closest("section");
    expect(section).not.toBeNull();
    const sup = section?.querySelector("sup");
    expect(sup).toHaveTextContent("2");
    expect(section?.querySelector(".sr-only")).toHaveTextContent("f(x) = (x - 3)^2");
  });
});
