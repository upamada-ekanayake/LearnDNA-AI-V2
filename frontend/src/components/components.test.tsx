import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import Banner from "./Banner";
import Markdown from "./Markdown";
import MathText from "./MathText";
import StepHeader from "./StepHeader";

describe("Markdown", () => {
  it("formats formulas in text nodes and keeps the plain text for screen readers", () => {
    const { container } = render(<Markdown>{"Let **f(x) = (x - 3)^2** and x_0 = 5."}</Markdown>);
    expect(container.querySelector("strong sup")).toHaveTextContent("2");
    expect(container.querySelector("sub")).toHaveTextContent("0");
    expect(screen.getByText("f(x) = (x - 3)^2")).toHaveClass("sr-only");
  });
  it("does not format inside code", () => {
    const { container } = render(<Markdown>{"Type `x^2` here."}</Markdown>);
    expect(container.querySelector("code")).toHaveTextContent("x^2");
    expect(container.querySelector("code sup")).toBeNull();
  });
  it("keeps escaped markup as text after formatting", () => {
    const { container } = render(<Markdown>{"x^2 &lt;script&gt;alert(1)&lt;/script&gt;"}</Markdown>);
    expect(container.querySelector("script")).toBeNull();
    expect(container.textContent).toContain("<script>alert(1)</script>");
  });
  it("drops raw HTML", () => {
    const { container } = render(<Markdown>{"Hello <script>alert(1)</script><b>bold</b>"}</Markdown>);
    expect(container.querySelector("script")).toBeNull();
    expect(container.querySelector("b")).toBeNull();
  });

  it("does not render images", () => {
    const { container } = render(<Markdown>{"![x](https://example.com/a.png)"}</Markdown>);
    expect(container.querySelector("img")).toBeNull();
  });

  it("rewrites javascript: links so they have no href", () => {
    const { container } = render(<Markdown>{"[bad](javascript:alert(1))"}</Markdown>);
    expect(container.querySelector("a")).toBeNull();
    expect(container.textContent).toContain("bad");
  });

  it("keeps https links with rel noopener", () => {
    render(<Markdown>{"[ok](https://example.com)"}</Markdown>);
    const link = screen.getByRole("link", { name: "ok" });
    expect(link).toHaveAttribute("href", "https://example.com");
    expect(link.getAttribute("rel")).toContain("noopener");
  });

  it("drops mailto links", () => {
    const { container } = render(<Markdown>{"[m](mailto:a@b.co)"}</Markdown>);
    expect(container.querySelector("a")).toBeNull();
  });
});

describe("MathText", () => {
  it("renders sub and superscripts with the original as visually hidden text", () => {
    const { container } = render(<MathText>{"x_new = (x - 3)^2"}</MathText>);
    expect(container.querySelector("[aria-hidden=\"true\"] sub")).toHaveTextContent("new");
    expect(container.querySelector("[aria-hidden=\"true\"] sup")).toHaveTextContent("2");
    expect(screen.getByText("x_new = (x - 3)^2")).toHaveClass("sr-only");
  });
  it("leaves plain words untouched with no extra wrapper", () => {
    const { container } = render(<MathText>{"Plain words"}</MathText>);
    expect(container.innerHTML).toBe("Plain words");
  });
  it("shows markup as text", () => {
    const { container } = render(<MathText>{"<img src=x onerror=alert(1)> x^2"}</MathText>);
    expect(container.querySelector("img")).toBeNull();
  });
});

describe("Banner", () => {
  it("shows the fallback text with role status", () => {
    render(<Banner variant="fallback" />);
    expect(screen.getByRole("status")).toHaveTextContent("AI unavailable, using built-in content");
  });

  it("uses role alert for errors", () => {
    render(<Banner variant="error">Boom</Banner>);
    expect(screen.getByRole("alert")).toHaveTextContent("Boom");
  });
});

describe("StepHeader", () => {
  it("marks the current step and focuses the heading", () => {
    render(<StepHeader current={2} />);
    const items = screen.getAllByRole("listitem");
    expect(items).toHaveLength(9);
    expect(items[1]).toHaveAttribute("aria-current", "step");
    expect(items[0]).not.toHaveAttribute("aria-current");
    const heading = screen.getByRole("heading", { level: 1 });
    expect(heading).toHaveTextContent("Step 2 of 9: Graph");
    expect(heading).toHaveFocus();
  });

  it("moves focus to the heading when the step changes", () => {
    const { rerender } = render(<StepHeader current={1} />);
    (document.activeElement as HTMLElement).blur();
    rerender(<StepHeader current={3} />);
    expect(screen.getByRole("heading", { level: 1 })).toHaveFocus();
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("About you");
  });
});

describe("StepHeader compact progress", () => {
  it("shows the step count once, as text, and a progress bar that carries the same value", () => {
    render(<StepHeader current={5} />);
    expect(screen.getAllByText(/Step 5 of 9/)).toHaveLength(1);
    const bar = screen.getByRole("progressbar", { name: "Step 5 of 9" });
    expect(bar).toHaveAttribute("aria-valuenow", "5");
    expect(bar).toHaveAttribute("aria-valuemax", "9");
  });
  it("names every step for assistive technology and marks completed ones", () => {
    render(<StepHeader current={3} />);
    const nav = screen.getByRole("navigation", { name: "Progress through the guided flow" });
    const items = screen.getAllByRole("listitem");
    expect(nav).toContainElement(items[0] as HTMLElement);
    expect(items[0]).toHaveTextContent("Material");
    expect(items[0]).toHaveTextContent("(done)");
    expect(items[2]).toHaveAttribute("aria-current", "step");
    expect(items[3]).not.toHaveTextContent("(done)");
  });
  it("no longer renders nine large step buttons or links", () => {
    render(<StepHeader current={5} />);
    expect(screen.queryAllByRole("button")).toHaveLength(0);
  });
});

describe("StepHeader instruction", () => {
  it("shows one plain sentence telling the learner what to do in this step", () => {
    render(<StepHeader current={5} />);
    expect(screen.getByTestId("step-instruction")).toHaveTextContent(/Solve the problem/);
  });
});
