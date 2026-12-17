import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import * as client from "@/lib/api/client";
import { setToken } from "@/lib/session-store";
import type { Item, Session } from "@/lib/api/types";
import SessionDriver from "./SessionDriver";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/lib/api/client", async (orig) => {
  const actual = await orig<typeof import("@/lib/api/client")>();
  return {
    ...actual,
    getSession: vi.fn(),
    getGraph: vi.fn(),
    getDiagnosis: vi.fn(),
    nextItem: vi.fn(),
    previewResponse: vi.fn(),
    submitResponse: vi.fn(),
  };
});

const probe: Item = {
  id: "p1",
  kind: "probe",
  label: "Probe",
  prompt_md: "Compute 2 + 2.",
  input_spec: { answer: "number" },
  hints_available: 0,
  independent: true,
};

describe("session driver after the last probe", () => {
  it("does not ask for another probe until the new session state has loaded", async () => {
    setToken("s1", "t");
    const user = userEvent.setup();
    let release: (s: Session) => void = () => {};
    vi.mocked(client.getSession)
      .mockResolvedValueOnce({ state: "PROBING", target_concept_id: null, llm_mode: "rules_only", model_calls_used: 0 })
      .mockReturnValueOnce(new Promise<Session>((r) => (release = r)));
    vi.mocked(client.getDiagnosis).mockRejectedValue(new Error("not needed"));
    vi.mocked(client.nextItem).mockResolvedValue(probe);
    vi.mocked(client.previewResponse).mockResolvedValue({ claims: [], conflicts: [] });
    vi.mocked(client.submitResponse).mockResolvedValue({
      graded: { correct: true, expected_shown: false },
      claims: [],
      conflicts: [],
      fallback_used: false,
      next: { state: "CONCLUDED", action: "view_conclusion" },
    });
    render(<SessionDriver sessionId="s1" />);
    await user.type(await screen.findByLabelText("Your answer"), "4");
    await user.type(screen.getByLabelText(/Explain your thinking/), "I added the numbers.");
    await user.click(screen.getByRole("radio", { name: "4 Fairly sure" }));
    await user.click(screen.getByRole("button", { name: "Submit answer" }));
    await waitFor(() => expect(client.submitResponse).toHaveBeenCalled());
    await waitFor(() => expect(client.getSession).toHaveBeenCalledTimes(2));
    expect(client.nextItem).toHaveBeenCalledTimes(1);
    release({ state: "CONCLUDED", target_concept_id: null, llm_mode: "rules_only", model_calls_used: 0 });
  });
});