import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as client from "@/lib/api/client";
import type { Diagnosis } from "@/lib/api/types";
import ConclusionView, { DISPUTE_EXPLANATION } from "./ConclusionView";
import HypothesisChart from "./HypothesisChart";

vi.mock("@/lib/api/client", async (orig) => {
  const actual = await orig<typeof import("@/lib/api/client")>();
  return { ...actual, disputeDiagnosis: vi.fn(), advance: vi.fn() };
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

describe("ConclusionView", () => {
  beforeEach(() => {
    vi.mocked(client.disputeDiagnosis).mockReset();
    vi.mocked(client.advance).mockReset();
    vi.mocked(client.disputeDiagnosis).mockResolvedValue(diag({ disputed: true }));
    vi.mocked(client.advance).mockResolvedValue({ state: "REMEDIATING", next_action: "view_remediation", already_applied: false });
  });

  it("shows the most supported cause, evidence and the estimate note", () => {
    const { container } = render(<ConclusionView sessionId="s" diagnosis={diag()} onChanged={vi.fn()} />);
    expect(
      screen.getByText("Most supported cause: Adds the gradient (72%, based on 2 probe answers)"),
    ).toBeInTheDocument();
    expect(screen.getByText("Chose to add the slope")).toBeInTheDocument();
    expect(
      screen.getByText("This is an estimate from a short interaction, not a formal assessment."),
    ).toBeInTheDocument();
    expect(container.textContent).not.toMatch(BANNED);
  });

  it("shows the inconclusive wording with both causes", () => {
    const { container } = render(
      <ConclusionView sessionId="s" diagnosis={diag({ status: "inconclusive", top_code: null })} onChanged={vi.fn()} />,
    );
    expect(screen.getByText("Inconclusive: Adds the gradient (72%) or Wrong sign on step (20%)")).toBeInTheDocument();
    expect(container.textContent).not.toMatch(BANNED);
  });

  it("shows Disputed by the student and avoids banned words", () => {
    const { container } = render(<ConclusionView sessionId="s" diagnosis={diag({ disputed: true })} onChanged={vi.fn()} />);
    expect(screen.getByText("Disputed by the student")).toBeInTheDocument();
    expect(container.textContent).not.toMatch(BANNED);
  });

  it("dispute copy says the percentages do not change", () => {
    render(<ConclusionView sessionId="s" diagnosis={diag()} onChanged={vi.fn()} />);
    expect(screen.getByText(DISPUTE_EXPLANATION)).toBeInTheDocument();
    expect(DISPUTE_EXPLANATION).toMatch(/does not change the percentages/);
    expect(DISPUTE_EXPLANATION).toMatch(/up to 2 more questions/);
  });

  it("dispute calls the endpoint with the optional note", async () => {
    const user = userEvent.setup();
    const onChanged = vi.fn();
    render(<ConclusionView sessionId="s" diagnosis={diag()} onChanged={onChanged} />);
    await user.click(screen.getByRole("button", { name: "This doesn't match my thinking" }));
    await user.type(screen.getByLabelText(/What does not match/), "I used a different rule");
    await user.click(screen.getByRole("button", { name: "Send my disagreement" }));
    await waitFor(() => expect(client.disputeDiagnosis).toHaveBeenCalledWith("s", "I used a different rule"));
    expect(onChanged).toHaveBeenCalled();
  });

  it("Continue sends to_remediation", async () => {
    const user = userEvent.setup();
    const onChanged = vi.fn();
    render(<ConclusionView sessionId="s" diagnosis={diag()} onChanged={onChanged} />);
    await user.click(screen.getByRole("button", { name: "Continue" }));
    await waitFor(() => expect(client.advance).toHaveBeenCalledWith("s", "to_remediation"));
    expect(onChanged).toHaveBeenCalled();
  });
});

describe("HypothesisChart", () => {
  it("has an image summary and a text table equivalent", () => {
    render(<HypothesisChart diagnosis={diag()} />);
    expect(screen.getByRole("img", { name: /Adds the gradient 72%/ })).toBeInTheDocument();
    const table = screen.getByRole("table");
    expect(within(table).getByText("72%")).toBeInTheDocument();
    expect(within(table).getByText("Wrong sign on step")).toBeInTheDocument();
  });

  it("shows the author-estimate note and steps through history", async () => {
    const user = userEvent.setup();
    render(<HypothesisChart diagnosis={diag()} />);
    expect(screen.getByText(/estimated by the content author/)).toBeInTheDocument();
    expect(screen.getByText(/Step 2 of 2/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Earlier step" }));
    expect(screen.getByText(/Step 1 of 2/)).toBeInTheDocument();
    expect(within(screen.getByRole("table")).getByText("40%")).toBeInTheDocument();
  });
});
