import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as client from "@/lib/api/client";
import type { Profile, TransferVerdict } from "@/lib/api/types";
import ProgressView from "./ProgressView";

vi.mock("@/lib/api/client", async (orig) => {
  const actual = await orig<typeof import("@/lib/api/client")>();
  return { ...actual, getProfile: vi.fn(), advance: vi.fn(), submitTeachBack: vi.fn() };
});

function profile(verdict: TransferVerdict | null): Profile {
  return {
    concepts: [
      {
        concept_id: "gd",
        name: "Gradient descent",
        self_rating: 2,
        mastery: 0.72,
        mastery_state: "developing",
        observations: 3,
        correct: 2,
        low_evidence: true,
        confidence_mean: 3,
        calibration: "confident_error",
      },
      {
        concept_id: "lr",
        name: "Learning rate",
        self_rating: 4,
        mastery: 0.5,
        mastery_state: "developing",
        observations: 4,
        correct: 3,
        low_evidence: false,
        confidence_mean: 2,
        calibration: "underconfident",
      },
    ],
    snapshots: [
      { kind: "baseline", concept_id: "gd", mastery: 0.25, observations: 0, at: "t0" },
      { kind: "after_transfer", concept_id: "gd", mastery: 0.72, observations: 3, at: "t1" },
    ],
    transfer: verdict ? { subskill_scores: {}, verdict } : null,
    diagnosis: { status: "most_supported", top_code: "sign_error" },
    note: "Based on a few answers.",
  };
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(client.advance).mockResolvedValue({ state: "X", next_action: "none", already_applied: false });
});

describe("ProgressView sub-skills use the real backend values", () => {
  it("shows correct, incorrect and could-not-be-checked from string scores", async () => {
    const p = profile("incomplete");
    p.transfer = {
      subskill_scores: { derivative: "correct", update_direction: "incorrect", arithmetic: "not_scored" },
      verdict: "incomplete",
    };
    vi.mocked(client.getProfile).mockResolvedValue(p);
    render(<ProgressView sessionId="s" state="PROFILE_UPDATED" onAdvanced={() => {}} />);
    expect(await screen.findByText(/Derivative: correct/)).toBeInTheDocument();
    expect(screen.getByText(/Update direction: incorrect/)).toBeInTheDocument();
    expect(screen.getByText(/Arithmetic: could not be checked/)).toBeInTheDocument();
  });

  it("never shows a correct check as incorrect when the verdict is shown", async () => {
    const p = profile("shown");
    p.transfer = {
      subskill_scores: { derivative: "correct", update_direction: "correct", arithmetic: "correct" },
      verdict: "shown",
    };
    vi.mocked(client.getProfile).mockResolvedValue(p);
    render(<ProgressView sessionId="s" state="PROFILE_UPDATED" onAdvanced={() => {}} />);
    await screen.findByText(/Derivative: correct/);
    expect(screen.queryByText(/: incorrect/)).not.toBeInTheDocument();
  });
});
describe("ProgressView", () => {
  it("shows before and after cards with percent, observation counts and low evidence", async () => {
    vi.mocked(client.getProfile).mockResolvedValue(profile("not_yet_shown"));
    render(<ProgressView sessionId="s" state="PROFILE_UPDATED" onAdvanced={() => {}} />);
    const before = (await screen.findByRole("heading", { name: "Before" })).parentElement!;
    expect(within(before).getByText("25%")).toBeInTheDocument();
    expect(within(before).getByText("0 observations")).toBeInTheDocument();
    const after = screen.getByRole("heading", { name: "After the independent check" }).parentElement!;
    expect(within(after).getByText("72%")).toBeInTheDocument();
    expect(within(after).getByText("3 observations")).toBeInTheDocument();
    expect(within(after).getByText("enough evidence")).toBeInTheDocument();
    expect(within(before).getByText("self-rating estimate")).toBeInTheDocument();
    expect(screen.getByText("Based on a few answers.")).toBeInTheDocument();
  });
  it("labels evidence by the real rule: fewer than 2 observations is low evidence", async () => {
    const p = profile("shown");
    p.concepts[0]!.observations = 1;
    p.concepts[0]!.low_evidence = true;
    p.concepts[1]!.observations = 2;
    p.concepts[1]!.low_evidence = true; // a stale flag must not override the rule
    p.snapshots[1]!.observations = 1;
    vi.mocked(client.getProfile).mockResolvedValue(p);
    render(<ProgressView sessionId="s" state="PROFILE_UPDATED" onAdvanced={() => {}} />);
    const after = (await screen.findByRole("heading", { name: "After the independent check" })).parentElement!;
    expect(within(after).getByText("low evidence")).toBeInTheDocument();
    const rows = screen.getAllByRole("row");
    expect(within(rows[1]!).getByText("low evidence")).toBeInTheDocument();
    expect(within(rows[2]!).getByText("enough evidence")).toBeInTheDocument();
  });
  it("explains what Before means", async () => {
    vi.mocked(client.getProfile).mockResolvedValue(profile("shown"));
    render(<ProgressView sessionId="s" state="PROFILE_UPDATED" onAdvanced={() => {}} />);
    expect(await screen.findByText(/Before is your own rating/)).toBeInTheDocument();
  });
  it("states the cause once, in one sentence", async () => {
    const p = profile("shown");
    p.diagnosis = { status: "most_supported", top_code: "DERIV_ERROR" };
    vi.mocked(client.getProfile).mockResolvedValue(p);
    render(<ProgressView sessionId="s" state="PROFILE_UPDATED" onAdvanced={() => {}} />);
    expect(await screen.findByText("Your answers suggest: Derivative slip. This is an estimate, not a fact.")).toBeInTheDocument();
    expect(screen.queryByText(/Cause analysis/)).not.toBeInTheDocument();
  });
  it("says so when the cause analysis is inconclusive", async () => {
    const p = profile("shown");
    p.diagnosis = { status: "inconclusive", top_code: null };
    vi.mocked(client.getProfile).mockResolvedValue(p);
    render(<ProgressView sessionId="s" state="PROFILE_UPDATED" onAdvanced={() => {}} />);
    expect(await screen.findByText("Your answers did not point to one clear cause. This is an estimate, not a fact.")).toBeInTheDocument();
  });

  it("shows both calibration notes", async () => {
    vi.mocked(client.getProfile).mockResolvedValue(profile("shown"));
    render(<ProgressView sessionId="s" state="PROFILE_UPDATED" onAdvanced={() => {}} />);
    expect(await screen.findByText(/You were very confident on an answer that was wrong/)).toBeInTheDocument();
    expect(screen.getByText(/underconfident/)).toBeInTheDocument();
  });

  it.each(["not_yet_shown", "incomplete"] as const)("offers Try another round for %s", async (v) => {
    vi.mocked(client.getProfile).mockResolvedValue(profile(v));
    const user = userEvent.setup();
    render(<ProgressView sessionId="s" state="PROFILE_UPDATED" onAdvanced={() => {}} />);
    await user.click(await screen.findByRole("button", { name: "Try another round" }));
    await waitFor(() => expect(client.advance).toHaveBeenCalledWith("s", "start_repeat"));
  });

  it("hides Try another round when the verdict is shown", async () => {
    vi.mocked(client.getProfile).mockResolvedValue(profile("shown"));
    render(<ProgressView sessionId="s" state="PROFILE_UPDATED" onAdvanced={() => {}} />);
    await screen.findByRole("button", { name: "Finish" });
    expect(screen.queryByRole("button", { name: "Try another round" })).not.toBeInTheDocument();
  });

  it("Finish sends finish", async () => {
    vi.mocked(client.getProfile).mockResolvedValue(profile("shown"));
    const user = userEvent.setup();
    render(<ProgressView sessionId="s" state="PROFILE_UPDATED" onAdvanced={() => {}} />);
    await user.click(await screen.findByRole("button", { name: "Finish" }));
    await waitFor(() => expect(client.advance).toHaveBeenCalledWith("s", "finish"));
  });

  it("COMPLETE shows a summary and a link back to start, no action buttons", async () => {
    vi.mocked(client.getProfile).mockResolvedValue(profile("shown"));
    render(<ProgressView sessionId="s" state="COMPLETE" onAdvanced={() => {}} />);
    expect(await screen.findByRole("link", { name: "Back to the start" })).toHaveAttribute("href", "/");
    expect(screen.queryByRole("button", { name: "Finish" })).not.toBeInTheDocument();
  });
});

describe("ProgressView teach-back", () => {
  it("offers teach-back as an optional card that does not count toward mastery", async () => {
    vi.mocked(client.getProfile).mockResolvedValue(profile("shown"));
    render(<ProgressView sessionId="s" state="PROFILE_UPDATED" onAdvanced={() => {}} />);
    expect(await screen.findByRole("heading", { name: "Teach it back (optional)" })).toBeInTheDocument();
    expect(screen.getByText("Teach-back is a practice activity. It does not count toward your mastery score.")).toBeInTheDocument();
  });
});
