import { render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import * as client from "@/lib/api/client";
import type { Diagnosis } from "@/lib/api/types";
import ConclusionView from "./ConclusionView";
import DiagnosisStage from "./DiagnosisStage";
import EvidenceTimeline from "./EvidenceTimeline";

vi.mock("@/lib/api/client", async (orig) => {
  const actual = await orig<typeof import("@/lib/api/client")>();
  return { ...actual, getDiagnosis: vi.fn(), disputeDiagnosis: vi.fn(), advance: vi.fn() };
});

const BANNED = /\b(diagnosed|proven|certain|guaranteed)\b/i;

function diag(over: Partial<Diagnosis> = {}): Diagnosis {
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
    posterior_history: [
      { step: 1, evidence: "Wrong first answer", posterior: { H1: 0.4, H2: 0.3 } },
      { step: 2, evidence: "Probe 1", posterior: { H1: 0.72, H2: 0.2 } },
    ],
    author_estimated_note: "Probabilities are estimated by the content author, not measured from data.",
    ...over,
  };
}

describe("EvidenceTimeline", () => {
  it("lists one step per recorded update with the evidence that caused it", () => {
    render(<EvidenceTimeline diagnosis={diag()} />);
    const list = screen.getByRole("list", { name: "How each answer moved the estimate" });
    const items = within(list).getAllByRole("listitem");
    expect(items).toHaveLength(2);
    expect(items[0]).toHaveTextContent("Wrong first answer");
    expect(items[1]).toHaveTextContent("Probe 1");
  });

  it("computes the movement from the real posterior history, in words", () => {
    render(<EvidenceTimeline diagnosis={diag()} />);
    const items = within(screen.getByRole("list", { name: "How each answer moved the estimate" })).getAllByRole("listitem");
    expect(items[0]).toHaveTextContent("Starting estimate");
    expect(items[1]).toHaveTextContent("Adds the gradient");
    expect(items[1]).toHaveTextContent("up 32 points");
    expect(items[1]).toHaveTextContent("Wrong sign on step");
    expect(items[1]).toHaveTextContent("down 10 points");
  });

  it("names the biggest shift", () => {
    render(<EvidenceTimeline diagnosis={diag()} />);
    expect(screen.getByText(/Biggest shift: Adds the gradient, up 32 points at Probe 1/)).toBeInTheDocument();
  });

  it("keeps the author-estimate wording and never claims calibrated confidence", () => {
    const { container } = render(<EvidenceTimeline diagnosis={diag()} />);
    expect(screen.getByText(/estimated by the content author/)).toBeInTheDocument();
    expect(container.textContent).not.toMatch(BANNED);
    expect(container.textContent).not.toMatch(/calibrated confidence(?! )/i);
  });

  it("shows an honest empty state when no updates were recorded", () => {
    render(<EvidenceTimeline diagnosis={diag({ posterior_history: [] })} />);
    expect(screen.getByText(/No answers have updated the estimate yet/)).toBeInTheDocument();
    expect(screen.queryByRole("list", { name: "How each answer moved the estimate" })).not.toBeInTheDocument();
  });
});

describe("ConclusionView experience", () => {
  it("explains why, lists alternatives and names the targeted next action", () => {
    render(<ConclusionView sessionId="s" diagnosis={diag()} onChanged={vi.fn()} />);
    expect(screen.getByRole("heading", { name: "Why the system reached this" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Other explanations still in play" })).toBeInTheDocument();
    const others = screen.getByRole("list", { name: "Other possible causes" });
    expect(within(others).getByText(/Wrong sign on step/)).toBeInTheDocument();
    expect(within(others).getByText(/20%/)).toBeInTheDocument();
    const next = screen.getByRole("region", { name: "Targeted next action" });
    expect(next).toHaveTextContent(/lesson targeted at this cause/);
    expect(next).toHaveTextContent(/assisted practice/i);
  });

  it("does not name a single cause or lesson when the result is inconclusive", () => {
    render(<ConclusionView sessionId="s" diagnosis={diag({ status: "inconclusive", top_code: null })} onChanged={vi.fn()} />);
    expect(screen.getByText(/The evidence is not enough to pick one cause/)).toBeInTheDocument();
    const next = screen.getByRole("region", { name: "Targeted next action" });
    expect(next).not.toHaveTextContent(/lesson targeted/i);
  });

  it("says plainly when no evidence line was recorded for the top cause", () => {
    const d = diag();
    d.hypotheses[0]!.evidence = [];
    render(<ConclusionView sessionId="s" diagnosis={d} onChanged={vi.fn()} />);
    expect(screen.getByText(/No single answer was recorded as evidence/)).toBeInTheDocument();
  });
});

describe("DiagnosisStage details", () => {
  it("keeps the full distribution table inside a collapsed details element once concluded", async () => {
    vi.mocked(client.getDiagnosis).mockResolvedValue(diag());
    const { container } = render(
      <DiagnosisStage sessionId="s" mode="concluded" version={0} onChanged={vi.fn()} onNext={vi.fn()} />,
    );
    await screen.findByRole("heading", { name: "Why the system reached this" });
    const details = container.querySelector("details");
    expect(details).not.toBeNull();
    expect(details).not.toHaveAttribute("open");
    expect(within(details as HTMLElement).getByText("Detailed distributions and calculations")).toBeInTheDocument();
    expect(details?.querySelector("table")).not.toBeNull();
  });
});
