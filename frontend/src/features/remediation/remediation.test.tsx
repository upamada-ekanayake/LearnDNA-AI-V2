import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as client from "@/lib/api/client";
import { ApiError } from "@/lib/api/client";
import type { Item, ResponseResult } from "@/lib/api/types";
import PracticeView from "./PracticeView";
import RemediationView from "./RemediationView";

vi.mock("@/lib/api/client", async (orig) => {
  const actual = await orig<typeof import("@/lib/api/client")>();
  return {
    ...actual,
    getRemediation: vi.fn(),
    advance: vi.fn(),
    nextItem: vi.fn(),
    previewResponse: vi.fn(),
    submitResponse: vi.fn(),
    submitTeachBack: vi.fn(),
  };
});

const practice: Item = {
  id: "pr1",
  kind: "practice",
  label: "Assisted practice",
  prompt_md: "Compute the update.",
  input_spec: { answer: "number" },
  hints_available: true,
  independent: false,
  hint: "Subtract the gradient.",
};

const graded: ResponseResult = {
  graded: { correct: false, expected_shown: true, expected: 4.5 },
  claims: [],
  conflicts: [],
  fallback_used: false,
  next: { state: "PRACTICING", action: "practice" },
};

async function fill(user: ReturnType<typeof userEvent.setup>) {
  await user.type(screen.getByLabelText("Your answer"), "3");
  await user.type(screen.getByLabelText(/Explain your thinking/), "I subtracted the step");
  await user.click(screen.getByRole("radio", { name: /Somewhat sure/ }));
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(client.advance).mockResolvedValue({ state: "X", next_action: "none", already_applied: false });
  vi.mocked(client.previewResponse).mockResolvedValue({ claims: [], conflicts: [] });
});

describe("RemediationView", () => {
  const rem = {
    id: "r1",
    hypothesis_codes: ["h1"],
    lesson_md: "Move **against** the gradient.",
    practice_items: [],
    origin: "ai" as const,
    ai_generated: true,
  };

  it("shows the AI-generated label and the assisted banner", async () => {
    vi.mocked(client.getRemediation).mockResolvedValue(rem);
    render(<RemediationView sessionId="s" onAdvanced={() => {}} />);
    expect(await screen.findByText("AI-generated")).toBeInTheDocument();
    expect(screen.getByText(/Assisted practice — does not count toward mastery/)).toBeInTheDocument();
    expect(screen.getByText("against")).toBeInTheDocument();
  });

  it("omits the AI-generated label for catalog lessons", async () => {
    vi.mocked(client.getRemediation).mockResolvedValue({ ...rem, origin: "catalog", ai_generated: false });
    render(<RemediationView sessionId="s" onAdvanced={() => {}} />);
    await screen.findByText(/Assisted practice/);
    expect(screen.queryByText("AI-generated")).not.toBeInTheDocument();
  });

  it("starts with the targeted cause in plain words", async () => {
    vi.mocked(client.getRemediation).mockResolvedValue({ ...rem, hypothesis_codes: ["DERIV_ERROR"] });
    render(<RemediationView sessionId="s" onAdvanced={() => {}} />);
    expect(await screen.findByText(/Your answers suggest:/)).toHaveTextContent("Derivative slip");
    expect(screen.queryByText(/DERIV_ERROR/)).not.toBeInTheDocument();
  });
  it("offers the Gradient Descent Lab for an update-direction cause and opens it in place", async () => {
    const user = userEvent.setup();
    vi.mocked(client.getRemediation).mockResolvedValue({ ...rem, hypothesis_codes: ["UPDATE_DIRECTION"] });
    render(<RemediationView sessionId="s" onAdvanced={() => {}} />);
    const toggle = await screen.findByRole("button", { name: "Try it yourself in the lab" });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(screen.getByRole("link", { name: /Open the lab on its own page/ })).toHaveAttribute("href", "/lab");
    await user.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("region", { name: "Gradient Descent Lab" })).toBeInTheDocument();
  });
  it("labels the lab as assisted practice that does not count as mastery, and says what comes next", async () => {
    vi.mocked(client.getRemediation).mockResolvedValue({ ...rem, hypothesis_codes: ["UPDATE_DIRECTION"] });
    render(<RemediationView sessionId="s" onAdvanced={() => {}} />);
    const offer = (await screen.findByRole("group", { name: "Lab: assisted practice" }));
    expect(within(offer).getByText(/Assisted practice, does not count as mastery/)).toBeInTheDocument();
    expect(screen.getByText(/Next: assisted practice, then an independent check/)).toBeInTheDocument();
  });
  it("offers the lab for a derivative cause too", async () => {
    vi.mocked(client.getRemediation).mockResolvedValue({ ...rem, hypothesis_codes: ["DERIV_ERROR"] });
    render(<RemediationView sessionId="s" onAdvanced={() => {}} />);
    expect(await screen.findByRole("button", { name: "Try it yourself in the lab" })).toBeInTheDocument();
  });
  it("does not offer the gradient lab for a probability cause", async () => {
    vi.mocked(client.getRemediation).mockResolvedValue({ ...rem, hypothesis_codes: ["WRONG_SAMPLE_SPACE"] });
    render(<RemediationView sessionId="s" onAdvanced={() => {}} />);
    expect(await screen.findByText(/Your answers suggest:/)).toHaveTextContent("Wrong sample space");
    expect(screen.queryByRole("button", { name: "Try it yourself in the lab" })).not.toBeInTheDocument();
  });
  it("offers the probability lab for a probability cause", async () => {
    const user = userEvent.setup();
    vi.mocked(client.getRemediation).mockResolvedValue({ ...rem, hypothesis_codes: ["CONDITIONAL_REVERSED"] });
    render(<RemediationView sessionId="s" onAdvanced={() => {}} />);
    const toggle = await screen.findByRole("button", { name: "Try it yourself in the probability lab" });
    expect(screen.getByRole("link", { name: /Open the lab on its own page/ })).toHaveAttribute("href", "/probability-lab");
    await user.click(toggle);
    expect(screen.getByRole("region", { name: "Conditional Probability Lab" })).toBeInTheDocument();
  });
  it("omits the cause line for an unknown code", async () => {
    vi.mocked(client.getRemediation).mockResolvedValue(rem);
    render(<RemediationView sessionId="s" onAdvanced={() => {}} />);
    await screen.findByText("AI-generated");
    expect(screen.queryByText(/Your answers suggest/)).not.toBeInTheDocument();
  });
  it("draws the worked example as numbered step cards with the key step marked", async () => {
    vi.mocked(client.getRemediation).mockResolvedValue({
      ...rem,
      lesson_md: "Example: for f(x) = (x - 1)^2 at x = 4, f'(4) = 2 * (4 - 1) = 6. Check the sign: 4 is right of 1.",
    });
    render(<RemediationView sessionId="s" onAdvanced={() => {}} />);
    const list = await screen.findByRole("list", { name: "Worked example steps" });
    const items = within(list).getAllByRole("listitem");
    expect(items).toHaveLength(2);
    const spoken = within(items[0]!).getByText("f'(4) = 2 * (4 - 1) = 6");
    expect(spoken).toHaveClass("sr-only");
    const code = spoken.closest("code");
    expect(code).not.toBeNull();
    expect(code!.querySelector("[aria-hidden='true']")).toHaveTextContent("f\u2032(4) = 2 \u00b7 (4 \u2212 1) = 6");
    expect(within(items[0]!).getByText("Key step")).toBeInTheDocument();
    expect(within(items[1]!).queryByText("Key step")).not.toBeInTheDocument();
  });
  it("shows the assisted label once", async () => {
    vi.mocked(client.getRemediation).mockResolvedValue({
      ...rem,
      assisted_note: "Assisted practice does not count toward mastery.",
    });
    render(<RemediationView sessionId="s" onAdvanced={() => {}} />);
    await screen.findByText("AI-generated");
    expect(screen.getAllByText(/does not count toward mastery/i)).toHaveLength(1);
  });  it("Continue sends remediation_viewed", async () => {
    vi.mocked(client.getRemediation).mockResolvedValue(rem);
    const done = vi.fn();
    const user = userEvent.setup();
    render(<RemediationView sessionId="s" onAdvanced={done} />);
    await user.click(await screen.findByRole("button", { name: /Continue/ }));
    await waitFor(() => expect(client.advance).toHaveBeenCalledWith("s", "remediation_viewed"));
    expect(done).toHaveBeenCalled();
  });
});

describe("PracticeView", () => {
  it("counts a shown hint in hints_used and shows the expected value after submit", async () => {
    vi.mocked(client.nextItem).mockResolvedValue(practice);
    vi.mocked(client.submitResponse).mockResolvedValue(graded);
    const user = userEvent.setup();
    render(<PracticeView sessionId="s" onAdvanced={() => {}} />);
    expect(await screen.findByText(/Assisted practice — does not count toward mastery/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Show hint" }));
    expect(screen.getByText(/Subtract the gradient/)).toBeInTheDocument();
    await fill(user);
    await user.click(screen.getByRole("button", { name: "Submit answer" }));
    await waitFor(() => expect(client.submitResponse).toHaveBeenCalled());
    expect(vi.mocked(client.submitResponse).mock.calls[0]![1].hints_used).toBe(1);
    expect(await screen.findByText(/expected value is 4.5/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Next" })).toBeInTheDocument();
  });

  it("shows a numbered practice card and reveals the hint only on request", async () => {
    vi.mocked(client.nextItem).mockResolvedValue(practice);
    render(<PracticeView sessionId="s" onAdvanced={() => {}} />);
    expect(await screen.findByRole("heading", { name: "Practice problem 1" })).toBeInTheDocument();
    expect(screen.queryByText(/Subtract the gradient/)).not.toBeInTheDocument();
    expect(screen.getAllByText(/does not count toward mastery/i)).toHaveLength(1);
  });  it("sends hints_used 0 when no hint was opened", async () => {
    vi.mocked(client.nextItem).mockResolvedValue(practice);
    vi.mocked(client.submitResponse).mockResolvedValue(graded);
    const user = userEvent.setup();
    render(<PracticeView sessionId="s" onAdvanced={() => {}} />);
    await screen.findByLabelText("Your answer");
    await fill(user);
    await user.click(screen.getByRole("button", { name: "Submit answer" }));
    await waitFor(() => expect(client.submitResponse).toHaveBeenCalled());
    expect(vi.mocked(client.submitResponse).mock.calls[0]![1].hints_used).toBe(0);
  });

  it("offers the optional teach-back card once practice is complete", async () => {
    vi.mocked(client.nextItem).mockRejectedValue(new ApiError("conflict", "All answered", false, null, 409));
    render(<PracticeView sessionId="s" onAdvanced={() => {}} />);
    expect(await screen.findByText("Practice complete")).toBeInTheDocument();
    expect(screen.getByLabelText("Explain it in your own words")).toBeInTheDocument();
    expect(screen.getByText(/It does not count toward your mastery score/)).toBeInTheDocument();
  });
  it("on 409 shows Practice complete and Continue sends practice_done", async () => {
    vi.mocked(client.nextItem).mockRejectedValue(new ApiError("conflict", "All answered", false, null, 409));
    const user = userEvent.setup();
    render(<PracticeView sessionId="s" onAdvanced={() => {}} />);
    expect(await screen.findByText("Practice complete")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /Continue/ }));
    await waitFor(() => expect(client.advance).toHaveBeenCalledWith("s", "practice_done"));
  });

  it("Skip practice sends practice_skipped", async () => {
    vi.mocked(client.nextItem).mockResolvedValue(practice);
    const user = userEvent.setup();
    render(<PracticeView sessionId="s" onAdvanced={() => {}} />);
    await user.click(await screen.findByRole("button", { name: "Skip practice" }));
    await waitFor(() => expect(client.advance).toHaveBeenCalledWith("s", "practice_skipped"));
  });
});
