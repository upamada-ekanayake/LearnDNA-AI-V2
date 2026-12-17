import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import SkipLink from "@/components/SkipLink";
import { TAGLINE } from "@/lib/copy";
import Page from "./page";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

describe("home page", () => {
  it("renders the hero heading and the tagline constant", () => {
    render(<Page />);
    expect(screen.getByRole("heading", { level: 1, name: "Same wrong answer. Different learning gap." })).toBeInTheDocument();
    expect(TAGLINE).toBe("Don't just study harder. Discover why you're struggling.");
  });

  it("has exactly one h1 and one main landmark", () => {
    render(<Page />);
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    expect(screen.getAllByRole("main")).toHaveLength(1);
  });

  it("offers the sample as a start action", () => {
    render(<Page />);
    expect(screen.getByRole("button", { name: "Use the built-in sample (gradient descent)" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Use the built-in sample (probability)" })).toBeInTheDocument();
  });

  it("describes what the app does", () => {
    render(<Page />);
    expect(screen.getByText(/likely learning gaps/i)).toBeInTheDocument();
  });
});

describe("skip link", () => {
  it("is an anchor to #main-content that comes before main", () => {
    const { container } = render(
      <>
        <SkipLink />
        <Page />
      </>,
    );
    const link = screen.getByRole("link", { name: "Skip to main content" });
    expect(link).toHaveAttribute("href", "#main-content");
    const main = screen.getByRole("main");
    expect(main).toHaveAttribute("id", "main-content");
    expect(link.compareDocumentPosition(main) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(container.querySelector("a, button, input, select, textarea, [tabindex]")).toBe(link);
  });
});

describe("config", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it("defaults apiBaseUrl to localhost:8765", async () => {
    vi.stubEnv("NEXT_PUBLIC_API_BASE_URL", "");
    vi.resetModules();
    const { apiBaseUrl } = await import("@/lib/config");
    expect(apiBaseUrl).toBe("http://localhost:8765");
  });

  it("uses NEXT_PUBLIC_API_BASE_URL when set", async () => {
    vi.stubEnv("NEXT_PUBLIC_API_BASE_URL", "https://api.example.test");
    vi.resetModules();
    const { apiBaseUrl } = await import("@/lib/config");
    expect(apiBaseUrl).toBe("https://api.example.test");
  });
});
