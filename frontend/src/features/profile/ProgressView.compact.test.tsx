import { render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as client from "@/lib/api/client";
import type { Profile, ProfileConcept } from "@/lib/api/types";
import ProgressView from "./ProgressView";

vi.mock("@/lib/api/client", async (orig) => {
  const actual = await orig<typeof import("@/lib/api/client")>();
  return { ...actual, getProfile: vi.fn(), advance: vi.fn(), submitTeachBack: vi.fn() };
});

const concept = (id: string, name: string, over: Partial<ProfileConcept> = {}): ProfileConcept => ({
  concept_id: id,
  name,
  self_rating: null,
  mastery: null,
  mastery_state: "not_assessed",
  observations: 0,
  correct: 0,
  low_evidence: true,
  confidence_mean: null,
  calibration: null,
  ...over,
});

function profile(concepts: ProfileConcept[]): Profile {
  return { concepts, snapshots: [], transfer: null, diagnosis: null, note: null } as unknown as Profile;
}

beforeEach(() => {
  vi.resetAllMocks();
});

describe("ProgressView compact layout (P6-8)", () => {
  it("does not render an empty 'All concepts' table when there are no concepts", async () => {
    vi.mocked(client.getProfile).mockResolvedValue(profile([]));
    render(<ProgressView sessionId="s" state="PROFILE_UPDATED" onAdvanced={() => {}} />);
    await screen.findByText(/No skills have been assessed yet/);
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
  });

  it("gives assessed concepts a full card and each not-assessed concept one compact line", async () => {
    vi.mocked(client.getProfile).mockResolvedValue(
      profile([
        concept("n1", "Loss surface"),
        concept("gd", "Gradient descent", { mastery: 0.6, mastery_state: "developing", observations: 3, correct: 2, self_rating: 3 }),
        concept("n2", "Momentum"),
      ]),
    );
    render(<ProgressView sessionId="s" state="PROFILE_UPDATED" onAdvanced={() => {}} />);
    const dna = await screen.findByRole("list", { name: "Learning DNA skill profile" });
    const items = within(dna).getAllByRole("listitem");
    expect(items).toHaveLength(3);
    expect(items[0]).toHaveTextContent("Gradient descent");
    expect(items[0]).toHaveTextContent("Estimated mastery");
    for (const [i, name] of [[1, "Loss surface"], [2, "Momentum"]] as const) {
      expect(items[i]).toHaveTextContent(name);
      expect(items[i]).toHaveTextContent("Not assessed yet");
      expect(items[i]).not.toHaveTextContent("Estimated mastery");
    }
    expect(screen.getAllByText("Momentum")).toHaveLength(1);
  });
});
