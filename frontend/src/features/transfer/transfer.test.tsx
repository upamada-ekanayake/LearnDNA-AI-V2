import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as client from "@/lib/api/client";
import type { Item, ResponseResult, TransferVerdict } from "@/lib/api/types";
import TransferView from "./TransferView";

vi.mock("@/lib/api/client", async (orig) => {
  const actual = await orig<typeof import("@/lib/api/client")>();
  return { ...actual, nextItem: vi.fn(), previewResponse: vi.fn(), submitResponse: vi.fn() };
});

const item: Item = {
  id: "t1",
  kind: "transfer",
  label: "Independent check",
  prompt_md: "A new problem.",
  input_spec: {
    answer: "number",
    step_fields: [
      { key: "derivative", label: "Derivative", required: true },
      { key: "operation", label: "Operation", required: true },
      { key: "result", label: "Result", required: true },
    ],
  },
  hints_available: false,
  independent: true,
};

function result(verdict: TransferVerdict, sub: Record<string, string>): ResponseResult {
  return {
    graded: { correct: verdict === "shown", expected_shown: false, verdict, subskills: sub as never },
    claims: [],
    conflicts: [],
    fallback_used: false,
    next: { state: "PROFILE_UPDATED", action: "view_progress" },
  };
}

async function submitAll(user: ReturnType<typeof userEvent.setup>) {
  await user.type(screen.getByLabelText("Your answer"), "3");
  await user.type(screen.getByLabelText("Derivative"), "2");
  await user.click(screen.getByRole("radio", { name: "Subtract" }));
  await user.type(screen.getByLabelText(/Explain your thinking/), "I followed the steps");
  await user.click(screen.getByRole("radio", { name: /Somewhat sure/ }));
  await user.click(screen.getByRole("button", { name: "Submit answer" }));
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(client.nextItem).mockResolvedValue(item);
  vi.mocked(client.previewResponse).mockResolvedValue({ claims: [], conflicts: [] });
});

describe("TransferView", () => {
  it("is labelled no hints and has no hint button", async () => {
    render(<TransferView sessionId="s" onAdvanced={() => {}} />);
    expect(await screen.findByRole("heading", { name: "Independent check — no hints" })).toBeInTheDocument();
    await screen.findByLabelText("Derivative");
    expect(screen.queryByRole("button", { name: /hint/i })).not.toBeInTheDocument();
  });

  it("never shows a hint or an expected answer, even if the item carries one", async () => {
    vi.mocked(client.nextItem).mockResolvedValue({ ...item, hint: "SECRET HINT TEXT" });
    vi.mocked(client.submitResponse).mockResolvedValue({
      ...result("not_yet_shown", { derivative: "incorrect" }),
      graded: { correct: false, expected_shown: true, expected: 777.5, verdict: "not_yet_shown", subskills: { derivative: "incorrect" } },
    });
    const user = userEvent.setup();
    render(<TransferView sessionId="s" onAdvanced={() => {}} />);
    await screen.findByLabelText("Derivative");
    expect(screen.queryByText(/SECRET HINT TEXT/)).not.toBeInTheDocument();
    await submitAll(user);
    await screen.findByText("Result of the independent check");
    expect(screen.queryByText(/777\.5/)).not.toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/SECRET HINT TEXT/);
  });
  it("states that assisted practice is separate and this check is what counts", async () => {
    render(<TransferView sessionId="s" onAdvanced={() => {}} />);
    expect(await screen.findByText(/No hints and no answers are shown/)).toBeInTheDocument();
  });
  it("requires the derivative and operation steps unless I don't know, and takes the result from the answer", async () => {
    const user = userEvent.setup();
    render(<TransferView sessionId="s" onAdvanced={() => {}} />);
    await user.type(await screen.findByLabelText("Your answer"), "3");
    await user.type(screen.getByLabelText(/Explain your thinking/), "I followed the steps");
    await user.click(screen.getByRole("radio", { name: /Somewhat sure/ }));
    await user.click(screen.getByRole("button", { name: "Submit answer" }));
    expect(await screen.findByText(/Derivative: fill this in or tick I don't know/)).toBeInTheDocument();
    expect(screen.getByText(/Operation: fill this in/)).toBeInTheDocument();
    expect(screen.queryByText(/Result: fill this in/)).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Result")).not.toBeInTheDocument();
    expect(client.submitResponse).not.toHaveBeenCalled();
    expect(screen.queryByText(/Not yet shown/)).not.toBeInTheDocument();
  });

  it("accepts I don't know for each step", async () => {
    vi.mocked(client.submitResponse).mockResolvedValue(result("incomplete", {}));
    const user = userEvent.setup();
    render(<TransferView sessionId="s" onAdvanced={() => {}} />);
    await user.type(await screen.findByLabelText("Your answer"), "3");
    for (const box of screen.getAllByRole("checkbox", { name: /I don't know \(/ })) await user.click(box);
    await user.type(screen.getByLabelText(/Explain your thinking/), "I followed the steps");
    await user.click(screen.getByRole("radio", { name: /Somewhat sure/ }));
    await user.click(screen.getByRole("button", { name: "Submit answer" }));
    await waitFor(() => expect(client.submitResponse).toHaveBeenCalled());
  });

  it("sends dont_know for each unknown step and the answer as the result", async () => {
    vi.mocked(client.submitResponse).mockResolvedValue(result("incomplete", {}));
    const user = userEvent.setup();
    render(<TransferView sessionId="s" onAdvanced={() => {}} />);
    await user.type(await screen.findByLabelText("Your answer"), "3");
    await user.click(screen.getByRole("checkbox", { name: /I don't know \(Derivative\)/ }));
    await user.click(screen.getByRole("checkbox", { name: /I don't know \(Operation\)/ }));
    await user.type(screen.getByLabelText(/Explain your thinking/), "I followed the steps");
    await user.click(screen.getByRole("radio", { name: /Somewhat sure/ }));
    await user.click(screen.getByRole("button", { name: "Submit answer" }));
    await waitFor(() => expect(client.submitResponse).toHaveBeenCalled());
    expect(vi.mocked(client.submitResponse).mock.calls[0]![1].step_fields).toEqual({
      derivative: "dont_know",
      operation: "dont_know",
      result: 3,
    });
  });

  it("shown: success wording and per-sub-skill text labels", async () => {
    vi.mocked(client.submitResponse).mockResolvedValue(
      result("shown", { derivative: "correct", update_direction: "correct", arithmetic: "correct" }),
    );
    const user = userEvent.setup();
    render(<TransferView sessionId="s" onAdvanced={() => {}} />);
    await screen.findByLabelText("Derivative");
    await submitAll(user);
    expect(await screen.findByText("The skills were answered correctly on a new problem.")).toBeInTheDocument();
    expect(vi.mocked(client.submitResponse).mock.calls[0]![1].step_fields).toEqual({
      derivative: 2,
      operation: "subtract",
      result: 3,
    });
    expect(screen.getByText(/Derivative: Correct/)).toBeInTheDocument();
    expect(screen.getByText(/Update direction: Correct/)).toBeInTheDocument();
    expect(screen.getByText(/Arithmetic: Correct/)).toBeInTheDocument();
  });

  it("not_yet_shown: not shown wording, never success", async () => {
    vi.mocked(client.submitResponse).mockResolvedValue(
      result("not_yet_shown", { derivative: "correct", update_direction: "incorrect", arithmetic: "correct" }),
    );
    const user = userEvent.setup();
    render(<TransferView sessionId="s" onAdvanced={() => {}} />);
    await screen.findByLabelText("Derivative");
    await submitAll(user);
    expect(await screen.findByText("Not yet shown.")).toBeInTheDocument();
    expect(screen.getByText(/Update direction: Not correct/)).toBeInTheDocument();
    expect(screen.queryByText(/answered correctly on a new problem/)).not.toBeInTheDocument();
  });

  it("incomplete: incomplete wording, never success, lists not scored", async () => {
    vi.mocked(client.submitResponse).mockResolvedValue(
      result("incomplete", { derivative: "correct", update_direction: "not_scored", arithmetic: "not_scored" }),
    );
    const user = userEvent.setup();
    render(<TransferView sessionId="s" onAdvanced={() => {}} />);
    await screen.findByLabelText("Derivative");
    await submitAll(user);
    expect(await screen.findByText("Incomplete, some steps could not be checked.")).toBeInTheDocument();
    expect(screen.getAllByText(/Not scored/)).toHaveLength(2);
    expect(screen.queryByText(/answered correctly on a new problem/)).not.toBeInTheDocument();
  });
});
