import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import EstimateNote from "@/components/EstimateNote";
import { ESTIMATE_WORDING } from "@/lib/copy";
import * as client from "@/lib/api/client";
import type { DemoComparison, DemoStep, DemoSummary, Diagnosis } from "@/lib/api/types";
import ComparisonCards from "@/features/demo/ComparisonCards";
import ComparisonPanel from "@/features/demo/ComparisonPanel";
import DemoView from "@/features/demo/DemoView";
import ConclusionView from "@/features/diagnosis/ConclusionView";
import EvidenceTimeline from "@/features/diagnosis/EvidenceTimeline";
import HypothesisChart from "@/features/diagnosis/HypothesisChart";
import StartPage from "@/features/start/StartPage";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/lib/api/client", async (orig) => {
  const actual = await orig<typeof import("@/lib/api/client")>();
  return { ...actual, createDemoSession: vi.fn(), scriptStep: vi.fn(), getDemoCompare: vi.fn(), getSession: vi.fn(), getGraph: vi.fn() };
});

const WORDING = "Estimate from author-set priors. Not a calibrated or validated confidence.";

function summary(persona: "A" | "B"): DemoSummary {
  return {
    persona,
    first_answer: 5.4,
    first_reasoning: "reasoning",
    claims: [],
    probes: [],
    posterior_history: [],
    conclusion: { status: "most_supported", top_code: "DERIV_ERROR", top_label: "Derivative slip", posterior: 0.9, margin: 0.8 },
    remediation: { id: persona, hypothesis_codes: [persona], lesson_title: `Lesson ${persona}` },
    transfer: { subskill_scores: { derivative: "correct" }, verdict: "shown" },
    mastery_before: 0.3,
    mastery_after: 0.6,
    observations: 2,
    state: "COMPLETE",
  };
}
const comparison: DemoComparison = { a: summary("A"), b: summary("B") };

function diag(history: Diagnosis["posterior_history"]): Diagnosis {
  return {
    status: "most_supported",
    hypotheses: [
      { code: "H1", label: "Adds the gradient", posterior: 0.72, evidence: ["Chose to add the slope"] },
      { code: "H2", label: "Wrong sign on step", posterior: 0.2, evidence: [] },
    ],
    top_code: "H1",
    top_posterior: 0.72,
    margin: 0.52,
    probes_asked: 2,
    probe_budget: 3,
    dispute_probes_granted: 0,
    disputed: false,
    disputes: [],
    posterior_history: history,
    author_estimated_note: null,
  } as unknown as Diagnosis;
}

describe("shared estimate wording", () => {
  it("is one constant rendered by one component", () => {
    expect(ESTIMATE_WORDING).toBe(WORDING);
    render(<EstimateNote />);
    expect(screen.getByText(WORDING)).toBeInTheDocument();
  });
  it("appears in the comparison cards, next to the percentage", () => {
    render(<ComparisonCards data={comparison} labelA="Student A" labelB="Student B" />);
    const a = screen.getByRole("article", { name: "Student A" });
    expect(within(a).getByText(WORDING)).toBeInTheDocument();
  });
  it("appears in the comparison table caption", () => {
    render(<ComparisonPanel data={comparison} labelA="Student A" labelB="Student B" />);
    const table = screen.getByRole("table");
    expect(within(table).getByText(new RegExp(WORDING.replace(/\./g, "\\.")))).toBeInTheDocument();
  });
  it("appears in the hypothesis chart, the evidence timeline and the conclusion", () => {
    const d = diag([
      { step: 1, evidence: "Start", posterior: { H1: 0.4, H2: 0.3 } },
      { step: 2, evidence: "Probe", posterior: { H1: 0.72, H2: 0.2 } },
    ]);
    const { unmount } = render(<HypothesisChart diagnosis={d} />);
    expect(screen.getByText(WORDING)).toBeInTheDocument();
    unmount();
    const t = render(<EvidenceTimeline diagnosis={d} />);
    expect(screen.getByText(WORDING)).toBeInTheDocument();
    t.unmount();
    render(<ConclusionView sessionId="s" diagnosis={d} onChanged={() => {}} />);
    expect(screen.getByText(WORDING)).toBeInTheDocument();
  });
});

describe("evidence timeline wording", () => {
  it("says '1 point', not '1 points'", () => {
    const d = diag([
      { step: 1, evidence: "Start", posterior: { H1: 0.4, H2: 0.3 } },
      { step: 2, evidence: "Probe", posterior: { H1: 0.41, H2: 0.29 } },
    ]);
    render(<EvidenceTimeline diagnosis={d} />);
    expect(screen.queryByText(/\b1 points\b/)).not.toBeInTheDocument();
    expect(screen.getAllByText(/(up|down) 1 point\b/).length).toBeGreaterThan(0);
  });
});

describe("certainty claims", () => {
  it("landing copy says likely learning gaps, not root causes", () => {
    render(<StartPage />);
    expect(screen.queryByText(/root causes/i)).not.toBeInTheDocument();
    expect(screen.getByText(/likely learning gaps/i)).toBeInTheDocument();
  });
  it("demo copy does not say the app finds each reason", () => {
    render(<DemoView />);
    expect(screen.queryByText(/find each reason/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/finds out which reason/i)).not.toBeInTheDocument();
  });
});

describe("demo length on small screens", () => {
  const done: DemoStep = { action_taken: "finish", state: "COMPLETE" };
  const original = window.matchMedia;
  function small(matches: boolean) {
    window.matchMedia = ((q: string) => ({ matches, media: q, addEventListener: () => {}, removeEventListener: () => {}, addListener: () => {}, removeListener: () => {}, onchange: null, dispatchEvent: () => false })) as typeof window.matchMedia;
  }
  beforeEach(() => {
    sessionStorage.clear();
    vi.mocked(client.createDemoSession).mockReset();
    vi.mocked(client.createDemoSession).mockImplementation(async (student) => ({
      session_id: student === "A" ? "sa" : "sb",
      token: "t",
      persona: student,
      state: "ASSESSING",
    }));
    vi.mocked(client.scriptStep).mockReset();
    vi.mocked(client.scriptStep).mockResolvedValue(done);
    vi.mocked(client.getDemoCompare).mockReset();
    vi.mocked(client.getDemoCompare).mockResolvedValue(comparison);
  });
  afterEach(() => {
    window.matchMedia = original;
  });
  async function run() {
    render(<DemoView />);
    await userEvent.click(screen.getByRole("button", { name: "Run both students" }));
    await screen.findByText("Both students finished. The comparison is below.", undefined, { timeout: 4000 });
    await screen.findByText("Show the full comparison table");
  }
  it("collapses the full table and the manual section on a small screen", async () => {
    small(false);
    await run();
    expect(screen.getByText("Show the full comparison table").closest("details")).not.toHaveAttribute("open");
    const manual = screen.getByText(/Manual control and detailed evidence/).closest("details");
    expect(manual).not.toBeNull();
    expect(manual).not.toHaveAttribute("open");
  });
  it("keeps both open on a wide screen", async () => {
    small(true);
    await run();
    expect(screen.getByText("Show the full comparison table").closest("details")).toHaveAttribute("open");
    expect(screen.getByText(/Manual control and detailed evidence/).closest("details")).toHaveAttribute("open");
  });
  it("opens the manual section when the learner chooses Start demo on a small screen", async () => {
    small(false);
    render(<DemoView />);
    await userEvent.click(screen.getByRole("button", { name: "Start demo" }));
    await waitFor(() => expect(screen.getByText(/Manual control and detailed evidence/)).toBeInTheDocument());
    expect(screen.getByText(/Manual control and detailed evidence/).closest("details")).toHaveAttribute("open");
  });
});
