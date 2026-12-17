import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as client from "@/lib/api/client";
import { getToken } from "@/lib/session-store";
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

const solveStep = (state: string): DemoStep => ({
  item_id: "i1",
  proposed_response: { answer: 5.4, reasoning: "x_new = 5 - 0.1 * (-4)", confidence: 4, dont_know: false },
  result: {
    graded: { correct: false, expected_shown: false },
    claims: [{ name: "derivative", value: -4, consistent: true, source: "reasoning" }],
    conflicts: [],
    fallback_used: false,
    next: { state, action: "none" },
  },
});

function summary(persona: "A" | "B", cause: string, lesson: string): DemoSummary {
  return {
    persona,
    first_answer: 5.4,
    first_reasoning: persona === "A" ? "x_new = 5 - 0.1 * (-4)" : "x_new = 5 + 0.1 * 4",
    claims: [],
    probes: [{ prompt: `Probe for ${persona}`, answer: "3", outcome_class: "supports_cause" }],
    posterior_history: [],
    conclusion: { status: "most_supported", top_code: persona, top_label: cause, posterior: 0.82, margin: 0.5 },
    remediation: { id: persona, hypothesis_codes: [persona], lesson_title: lesson },
    transfer: { subskill_scores: { derivative: 1, update_direction: 1 }, verdict: "shown" },
    mastery_before: 0.2,
    mastery_after: 0.7,
    observations: 4,
    state: "COMPLETE",
  };
}

const comparison: DemoComparison = {
  a: summary("A", "Derivative sign error", "Lesson on slopes"),
  b: summary("B", "Update direction error", "Lesson on direction"),
};

describe("demo view", () => {
  beforeEach(() => {
    sessionStorage.clear();
    localStorage.clear();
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
    vi.mocked(client.getSession).mockReset();
    vi.mocked(client.getSession).mockResolvedValue({
      state: "ASSESSING",
      target_concept_id: null,
      llm_mode: "rules_only",
      model_calls_used: 0,
    });
  });

  async function start(user = userEvent.setup()) {
    render(<DemoView />);
    await user.click(screen.getByRole("button", { name: "Start demo" }));
    await screen.findByRole("heading", { name: "Student A" });
    return user;
  }

  it("shows the problem and the scripted demonstration label", () => {
    render(<DemoView />);
    expect(
      screen.getByText((_, el) => el?.tagName === "P" && /f\(x\) = \(x - 3\)\^2, x = 5, learning rate 0\.1/.test(el.textContent ?? "")),
    ).toBeInTheDocument();
    expect(screen.getAllByText(/Scripted demonstration/)).toHaveLength(1);
  });
  it("shows the scripted and author-estimated notices once each, even with the comparison open", async () => {
    await start();
    expect(screen.getAllByText(/Scripted demonstration/)).toHaveLength(1);
    expect(screen.getAllByText(/author-estimated numbers/)).toHaveLength(1);
  });

  it("start creates A and B sessions and stores tokens in sessionStorage only", async () => {
    await start();
    expect(client.createDemoSession).toHaveBeenCalledWith("A");
    expect(client.createDemoSession).toHaveBeenCalledWith("B");
    expect(getToken("sa")).toBe("ta");
    expect(getToken("sb")).toBe("tb");
    expect(localStorage.length).toBe(0);
    expect(screen.getByRole("heading", { name: "Student B" })).toBeInTheDocument();
  });

  it("negative control select changes the second persona", async () => {
    const user = userEvent.setup();
    render(<DemoView />);
    await user.selectOptions(screen.getByLabelText(/Negative control \(shows a student who keeps the misconception\)/), "B_retains");
    await user.click(screen.getByRole("button", { name: "Start demo" }));
    await screen.findByRole("heading", { name: /control: B_retains/ });
    expect(client.createDemoSession).toHaveBeenLastCalledWith("B_retains");
  });

  it("run next step posts submit true for that session and logs it", async () => {
    vi.mocked(client.scriptStep).mockResolvedValue(solveStep("PROBING"));
    const user = await start();
    await user.click(screen.getByRole("button", { name: /Run next step for Student B/ }));
    await waitFor(() => expect(client.scriptStep).toHaveBeenCalledWith("sb", true));
    expect(client.scriptStep).toHaveBeenCalledTimes(1);
    expect(await screen.findByText(/Proposed answer: 5\.4\. Reasoning: x_new = 5 - 0\.1 \* \(-4\)\..*derivative = -4.*Next: Answering follow-up questions\./)).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Student B" }).querySelector("strong")).toHaveTextContent("Answering follow-up questions");
    expect(screen.queryByText("PROBING")).not.toBeInTheDocument();
  });

  it("run to the end stops at complete when the server answers 409", async () => {
    vi.mocked(client.scriptStep)
      .mockResolvedValueOnce(solveStep("PROBING"))
      .mockResolvedValueOnce({ action_taken: "finish", state: "PROFILE_UPDATED" })
      .mockRejectedValue(new client.ApiError("invalid_state", "Already complete.", false, null, 409));
    const user = await start();
    await user.click(screen.getByRole("button", { name: /Run to the end for Student A/ }));
    expect(await screen.findByText("The session is complete.")).toBeInTheDocument();
    expect(client.scriptStep).toHaveBeenCalledTimes(3);
    expect(screen.getByRole("button", { name: /Run next step for Student A/ })).toBeDisabled();
  });

  it("run to the end can be stopped", async () => {
    let release: (v: DemoStep) => void = () => {};
    vi.mocked(client.scriptStep).mockImplementation(
      () => new Promise<DemoStep>((resolve) => { release = resolve; }),
    );
    const user = await start();
    await user.click(screen.getByRole("button", { name: /Run to the end for Student A/ }));
    await user.click(await screen.findByRole("button", { name: /Stop Student A/ }));
    release(solveStep("PROBING"));
    expect(await screen.findByText("Stopped.")).toBeInTheDocument();
    expect(client.scriptStep).toHaveBeenCalledTimes(1);
  });

  it("comparison shows the same answer, different causes and sub-skill verdicts", async () => {
    vi.mocked(client.scriptStep).mockResolvedValue({ action_taken: "finish", state: "COMPLETE" });
    const user = await start();
    await user.click(screen.getByRole("button", { name: /Run next step for Student A/ }));
    await user.click(screen.getByRole("button", { name: /Run next step for Student B/ }));
    const table = await screen.findByRole("table");
    expect(client.getDemoCompare).toHaveBeenCalledWith("sa", "sb");
    const first = within(table).getByRole("row", { name: /First answer/ });
    expect(within(first).getAllByText("5.4")).toHaveLength(2);
    expect(within(table).getByText(/Derivative sign error, 82%/)).toBeInTheDocument();
    expect(within(table).getByText(/Update direction error, 82%/)).toBeInTheDocument();
    expect(within(table).getByText("Lesson on slopes")).toBeInTheDocument();
    expect(within(table).getAllByText(/derivative: correct; update direction: correct\. Verdict: shown/)).toHaveLength(2);
    expect(within(table).getAllByText(/20% before, 70% after \(4 observations\)/)).toHaveLength(2);
  });

  it("answer yourself switch mounts the real session flow instead of the script buttons", async () => {
    vi.mocked(client.getSession).mockResolvedValue({
      state: "GRAPH_READY",
      target_concept_id: null,
      llm_mode: "rules_only",
      model_calls_used: 0,
    });
    vi.mocked(client.getGraph).mockResolvedValue({ nodes: [], edges: [] });
    const user = await start();
    await user.click(screen.getByRole("switch", { name: /Answer yourself \(Student A\)/ }));
    expect(await screen.findByRole("heading", { name: "Concepts in your material" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Run next step for Student A/ })).not.toBeInTheDocument();
    await waitFor(() => expect(client.getSession).toHaveBeenCalledWith("sa", expect.anything()));
    expect(screen.getByRole("button", { name: /Run next step for Student B/ })).toBeInTheDocument();
  });

  it("keyboard: controls are reachable by tab and have names", async () => {
    const user = await start();
    const names = [/Start demo|Restart demo/, /Run next step for Student A/, /Run to the end for Student A/];
    for (const n of names) expect(screen.getByRole("button", { name: n })).toBeInTheDocument();
    screen.getByRole("button", { name: "Restart demo" }).focus();
    await user.tab();
    expect(screen.getByText(/Manual control and detailed evidence/).closest("summary")).toHaveFocus();
    await user.tab();
    expect(screen.getByRole("switch", { name: /Answer yourself \(Student A\)/ })).toHaveFocus();
    await user.tab();
    expect(screen.getByRole("button", { name: /Run next step for Student A/ })).toHaveFocus();
    await user.tab();
    expect(screen.getByRole("button", { name: /Run to the end for Student A/ })).toHaveFocus();
  });
  it("has a family selector that defaults to gradient descent", () => {
    render(<DemoView />);
    const group = screen.getByRole("radiogroup", { name: "Topic" });
    expect(within(group).getByRole("radio", { name: "Gradient descent" })).toBeChecked();
    expect(within(group).getByRole("radio", { name: "Probability" })).not.toBeChecked();
  });
  it("probability family creates backend-valid personas A and B with family probability", async () => {
    const user = userEvent.setup();
    vi.mocked(client.createDemoSession).mockImplementation(async (student) => ({
      session_id: student === "A" ? "pa" : "pb",
      token: student === "A" ? "tpa" : "tpb",
      persona: student,
      state: "ASSESSING",
    }));
    render(<DemoView />);
    await user.click(screen.getByRole("radio", { name: "Probability" }));
    expect(screen.queryByLabelText(/Negative control/)).not.toBeInTheDocument();
    expect(screen.getByText(/conditional probability problem/i)).toBeInTheDocument();
    expect(screen.getByText("Same wrong answer. Different learning gaps.")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Start demo" }));
    await screen.findByRole("heading", { name: "Student B" });
    expect(client.createDemoSession).toHaveBeenCalledWith("A", undefined, "probability");
    expect(client.createDemoSession).toHaveBeenCalledWith("B", undefined, "probability");
    expect(screen.queryByRole("heading", { name: /control:/ })).not.toBeInTheDocument();
  });
  it("explains when the server has no probability demo yet", async () => {
    const user = userEvent.setup();
    vi.mocked(client.createDemoSession).mockRejectedValue(new client.ApiError("validation_error", "Invalid request.", false, null, 422));
    render(<DemoView />);
    await user.click(screen.getByRole("radio", { name: "Probability" }));
    await user.click(screen.getByRole("button", { name: "Start demo" }));
    expect(await screen.findByText(/probability demo is not available on this server yet/i)).toBeInTheDocument();
  });
});
