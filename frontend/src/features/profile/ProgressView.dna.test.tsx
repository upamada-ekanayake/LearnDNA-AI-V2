import { render, screen, within } from "@testing-library/react";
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
        low_evidence: false,
        confidence_mean: 3,
        calibration: null,
      },
      {
        concept_id: "lr",
        name: "Learning rate",
        self_rating: null,
        mastery: null,
        mastery_state: "not_assessed",
        observations: 0,
        correct: 0,
        low_evidence: true,
        confidence_mean: null,
        calibration: null,
      },
    ],
    snapshots: [
      { kind: "baseline", concept_id: "gd", mastery: 0.25, observations: 0, at: "t0" },
      { kind: "after_transfer", concept_id: "gd", mastery: 0.72, observations: 3, at: "t1" },
    ],
    transfer: verdict ? { subskill_scores: { derivative: "correct" }, verdict } : null,
    diagnosis: { status: "most_supported", top_code: "DERIV_ERROR" },
    note: "",
  };
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(client.advance).mockResolvedValue({ state: "X", next_action: "none", already_applied: false });
});

async function open(p: Profile, state = "PROFILE_UPDATED") {
  vi.mocked(client.getProfile).mockResolvedValue(p);
  render(<ProgressView sessionId="s" state={state} onAdvanced={() => {}} />);
  return screen.findByRole("list", { name: "Learning DNA skill profile" });
}

const rows = (list: HTMLElement) => Array.from(list.querySelectorAll<HTMLElement>(":scope > li"));

describe("ProgressView Learning DNA profile", () => {
  it("lists every concept with three clearly separate kinds of information", async () => {
    const list = await open(profile("not_yet_shown"));
    const items = rows(list);
    expect(items).toHaveLength(2);
    const gd = items[0]!;
    expect(within(gd).getByText("You said")).toBeInTheDocument();
    expect(within(gd).getByText("Estimated mastery")).toBeInTheDocument();
    expect(within(gd).getByText("Independently shown")).toBeInTheDocument();
    expect(gd).toHaveTextContent("Heard of it (2 of 5)");
    expect(gd).toHaveTextContent("72%");
    expect(gd).toHaveTextContent("Your own rating. It is not evidence.");
    expect(gd).toHaveTextContent("An estimate from your answers, not a test score.");
    expect(gd).toHaveTextContent("Not yet shown.");
  });

  it("shows before and after estimates as the two real values, with no invented gain", async () => {
    const list = await open(profile("shown"));
    const gd = rows(list)[0]!;
    expect(gd).toHaveTextContent("Estimate before: 25%");
    expect(gd).toHaveTextContent("Estimate after: 72%");
    expect(list.textContent).not.toMatch(/47|improv|gain|increase/i);
  });

  it("does not claim an independent result for a concept that was not checked", async () => {
    const list = await open(profile("shown"));
    const lr = rows(list)[1]!;
    expect(lr).toHaveTextContent("No self-rating");
    expect(lr).toHaveTextContent("Not assessed yet");
    expect(lr).toHaveTextContent("Not independently checked yet");
    expect(lr).not.toHaveTextContent("answered correctly");
  });

  it("names the identified gap as an estimate and recommends a next action from the verdict", async () => {
    await open(profile("not_yet_shown"));
    const gap = screen.getByRole("region", { name: "Identified gap" });
    expect(gap).toHaveTextContent("Derivative slip");
    expect(gap).toHaveTextContent(/estimate/i);
    const next = screen.getByRole("region", { name: "Recommended next action" });
    expect(next).toHaveTextContent(/Try another round/);
  });

  it("recommends finishing or choosing another concept once the skill was shown", async () => {
    await open(profile("shown"));
    expect(screen.getByRole("region", { name: "Recommended next action" })).toHaveTextContent(/another concept/);
  });

  it("asks for the independent check when none was done", async () => {
    await open(profile(null));
    expect(screen.getByRole("region", { name: "Recommended next action" })).toHaveTextContent(/independent check/);
  });

  it("says no single gap was found when the diagnosis was inconclusive", async () => {
    const p = profile("shown");
    p.diagnosis = { status: "inconclusive", top_code: null };
    await open(p);
    expect(screen.getByRole("region", { name: "Identified gap" })).toHaveTextContent(/No single gap/);
  });

  it("shows an honest empty state when nothing has been assessed", async () => {
    const p = profile(null);
    p.concepts = [];
    p.snapshots = [];
    p.diagnosis = null;
    vi.mocked(client.getProfile).mockResolvedValue(p);
    render(<ProgressView sessionId="s" state="PROFILE_UPDATED" onAdvanced={() => {}} />);
    expect(await screen.findByText(/No skills have been assessed yet/)).toBeInTheDocument();
    expect(screen.queryByRole("list", { name: "Learning DNA skill profile" })).not.toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Identified gap" })).toHaveTextContent(/No diagnosis was recorded/);
  });

  it("labels teach-back as assisted evidence that does not count as mastery", async () => {
    await open(profile("shown"));
    expect(screen.getByText("Assisted evidence, not mastery")).toBeInTheDocument();
  });
});
