import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

const path = vi.hoisted(() => ({ current: "/" as string | null }));
vi.mock("next/navigation", () => ({ usePathname: () => path.current }));
import AppHeader, { AppShellProvider, useReportStep } from "./AppHeader";

describe("AppHeader", () => {
  it("shows the app name, the tagline and links to the start page and the demo", () => {
    render(<AppHeader />);
    expect(screen.getByRole("banner")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /LearnDNA AI/ })).toHaveAttribute("href", "/");
    expect(screen.getByText(/Discover why you're struggling/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Two-student demo" })).toHaveAttribute("href", "/demo");
  });
});



function Reporter({ step }: { step: number }) {
  useReportStep(step);
  return null;
}

describe("AppHeader journey", () => {
  it("shows where the learner is in the journey once a guided step is reported", () => {
    render(
      <AppShellProvider>
        <AppHeader />
        <Reporter step={5} />
      </AppShellProvider>,
    );
    const nav = screen.getByRole("navigation", { name: "Your journey" });
    expect(nav).toHaveTextContent("Knowledge map");
    expect(nav).toHaveTextContent("My progress");
    const current = nav.querySelector('[aria-current="step"]');
    expect(current).toHaveTextContent("Diagnose");
  });

  it("hides the journey outside the guided flow", () => {
    render(
      <AppShellProvider>
        <AppHeader />
      </AppShellProvider>,
    );
    expect(screen.queryByRole("navigation", { name: "Your journey" })).not.toBeInTheDocument();
  });
});

describe("AppHeader brand and activity", () => {
  it("shows the brand wordmark inside the home link", () => {
    render(<AppHeader />);
    const home = screen.getByRole("link", { name: /LearnDNA AI/ });
    expect(home).toHaveTextContent("LearnDNA");
    expect(home.querySelector("svg")).toHaveAttribute("aria-hidden", "true");
  });
  it("shows the current activity with a progress bar once a guided step is reported", () => {
    render(
      <AppShellProvider>
        <AppHeader />
        <Reporter step={5} />
      </AppShellProvider>,
    );
    expect(screen.getByRole("progressbar", { name: "Journey progress" })).toHaveAttribute("aria-valuenow", "5");
    expect(screen.getByTestId("current-activity")).toHaveTextContent("Diagnose");
  });
  it("closes the mobile menu when a link inside it is chosen", async () => {
    path.current = "/";
    const user = userEvent.setup();
    render(<AppHeader />);
    const button = screen.getByRole("button", { name: "Menu" });
    await user.click(button);
    expect(button).toHaveAttribute("aria-expanded", "true");
    document.addEventListener("click", (e) => e.preventDefault(), { once: true }); // jsdom cannot navigate
    await user.click(screen.getByRole("link", { name: "Two-student demo" }));
    expect(button).toHaveAttribute("aria-expanded", "false");
  });
});

describe("AppHeader navigation", () => {
  it("marks the link for the current page", () => {
    path.current = "/demo";
    render(<AppHeader />);
    expect(screen.getByRole("link", { name: "Two-student demo" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("link", { name: "Overview" })).not.toHaveAttribute("aria-current");
  });
  it("has a keyboard-operable menu button that opens and closes the navigation", async () => {
    path.current = "/";
    const user = userEvent.setup();
    render(<AppHeader />);
    const button = screen.getByRole("button", { name: "Menu" });
    expect(button).toHaveAttribute("aria-expanded", "false");
    expect(button).toHaveAttribute("aria-controls", "site-menu");
    button.focus();
    await user.keyboard("{Enter}");
    expect(button).toHaveAttribute("aria-expanded", "true");
    expect(document.getElementById("site-menu")?.className).not.toMatch(/(^|\s)hidden(\s|$)/);
    await user.keyboard("{Escape}");
    expect(button).toHaveAttribute("aria-expanded", "false");
    expect(button).toHaveFocus();
  });
});
