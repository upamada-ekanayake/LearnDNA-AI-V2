import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as client from "@/lib/api/client";
import type { DemoComparison, DemoStep, DemoSummary } from "@/lib/api/types";
import DemoView from "./DemoView";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/lib/api/client", async (orig) => {
  const actual = await orig<typeof import("@/lib/api/client")>();
  return {
    ...actual,
    createDemoSession: vi.fn(),
    scriptStep: vi.fn(),
    getDemoCompare: vi.fn(),
    getSession: vi.fn(),
    getGraph: vi.fn(),
  };
});

function summary(persona: "A" | "B"): DemoSummary {
  return {
    persona,
    first_answer: 5.4,
    first_reasoning: persona === "A" ? "The derivative is -4." : "The derivative is 4, so I add.",
    claims: [],
    probes: [],
    posterior_history: [],
    conclusion: {
      status: "most_supported",
      top_code: persona === "A" ? "DERIV_ERROR" : "UPDATE_DIRECTION",
      top_label: persona === "A" ? "Derivative slip" : "Update direction",
      posterior: 0.9,
      margin: 0.8,
    },
    remediation: { id: persona, hypothesis_codes: [persona], lesson_title: `Lesson ${persona}` },
    transfer: { subskill_scores: { derivative: "correct" }, verdict: "shown" },
    mastery_before: 0.3,
    mastery_after: 0.6,
    observations: 2,
    state: "COMPLETE",
  };
}
const comparison: DemoComparison = { a: summary("A"), b: summary("B") };
const done: DemoStep = { action_taken: "finish", state: "COMPLETE" };

beforeEach(() => {
  sessionStorage.clear();
  vi.mocked(client.createDemoSession).mockReset();
  vi.mocked(client.createDemoSession).mockImplementation(async (student) => ({
    session_id: student === "A" ? "sa" : "sb",
    token: student === "A" ? "ta" : "tb",
    persona: student,
    state: "ASSESSING",
  }));
  vi.mocked(client.scriptStep).mockReset();
  vi.mocked(client.getDemoCompare).mockReset();
  vi.mocked(client.getDemoCompare).mockResolvedValue(comparison);
});

describe("Run both students", () => {
  it("offers the action before anything is started, with the demo headline", () => {
    render(<DemoView />);
    expect(screen.getByRole("button", { name: "Run both students" })).toBeEnabled();
    expect(screen.getByText("Same wrong answer. Different learning gaps.")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Two-student demo" })).toBeInTheDocument();
  });

  it("creates both sessions, drives each one through the real step API and loads the comparison", async () => {
    vi.mocked(client.scriptStep).mockResolvedValue(done);
    const user = userEvent.setup();
    render(<DemoView />);
    await user.click(screen.getByRole("button", { name: "Run both students" }));
    await waitFor(() => expect(client.getDemoCompare).toHaveBeenCalledWith("sa", "sb"));
    expect(client.createDemoSession).toHaveBeenCalledWith("A");
    expect(client.createDemoSession).toHaveBeenCalledWith("B");
    expect(client.scriptStep).toHaveBeenCalledWith("sa", true);
    expect(client.scriptStep).toHaveBeenCalledWith("sb", true);
    expect(await screen.findByRole("article", { name: "Student A" })).toBeInTheDocument();
    expect(screen.getByRole("article", { name: "Student B" })).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Run progress" })).toHaveTextContent(/Both students finished/);
  });

  it("shows progress for each student while the run is going", async () => {
    let release: (s: DemoStep) => void = () => {};
    vi.mocked(client.scriptStep).mockImplementation(
      () => new Promise<DemoStep>((resolve) => { release = resolve; }),
    );
    const user = userEvent.setup();
    render(<DemoView />);
    await user.click(screen.getByRole("button", { name: "Run both students" }));
    const progress = await screen.findByRole("region", { name: "Run progress" });
    expect(progress).toHaveTextContent(/Running both students/);
    expect(within(progress).getByRole("progressbar", { name: "Student A progress" })).toBeInTheDocument();
    expect(within(progress).getByRole("progressbar", { name: "Student B progress" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Run both students" })).toBeDisabled();
    release(done);
    await waitFor(() => expect(progress).toHaveTextContent(/Both students finished|Running/));
  });

  it("reports which student stopped and keeps the other result, then can run again", async () => {
    vi.mocked(client.scriptStep).mockImplementation(async (id) => {
      if (id === "sb") throw new client.ApiError("server_error", "The server failed.", true, null, 500);
      return done;
    });
    const user = userEvent.setup();
    render(<DemoView />);
    await user.click(screen.getByRole("button", { name: "Run both students" }));
    const progress = await screen.findByRole("region", { name: "Run progress" });
    await waitFor(() => expect(progress).toHaveTextContent(/Student B stopped/));
    expect(progress).not.toHaveTextContent(/Both students finished/);
    expect(screen.getByRole("button", { name: "Run both students" })).toBeEnabled();
  });

  it("keeps manual control and the step log, which stays closed by default", async () => {
    vi.mocked(client.scriptStep).mockResolvedValue(done);
    const user = userEvent.setup();
    render(<DemoView />);
    await user.click(screen.getByRole("button", { name: "Run both students" }));
    await screen.findByRole("article", { name: "Student A" });
    expect(screen.getByRole("button", { name: /Run next step for Student A/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Run to the end for Student B/ })).toBeInTheDocument();
    for (const d of document.querySelectorAll("details")) {
      if (d.querySelector(":scope > summary")?.textContent?.includes("Step log")) expect(d).not.toHaveAttribute("open");
    }
  });

  it("works for the probability family with the family passed to the server", async () => {
    vi.mocked(client.scriptStep).mockResolvedValue(done);
    const user = userEvent.setup();
    render(<DemoView />);
    await user.click(screen.getByRole("radio", { name: "Probability" }));
    await user.click(screen.getByRole("button", { name: "Run both students" }));
    await waitFor(() => expect(client.createDemoSession).toHaveBeenCalledWith("A", undefined, "probability"));
    expect(client.createDemoSession).toHaveBeenCalledWith("B", undefined, "probability");
    await waitFor(() => expect(client.getDemoCompare).toHaveBeenCalled());
  });

  it("explains the demo in a short sequence a judge can read in seconds", () => {
    render(<DemoView />);
    const steps = screen.getByRole("list", { name: "How the demo works" });
    expect(within(steps).getAllByRole("listitem")).toHaveLength(4);
  });
});
