import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as client from "@/lib/api/client";
import { ApiError } from "@/lib/api/client";
import type { Item } from "@/lib/api/types";
import SolveForm, { CONFIDENCE_LABELS } from "./SolveForm";
import { useNextItem } from "./useNextItem";

vi.mock("@/lib/api/client", async (orig) => {
  const actual = await orig<typeof import("@/lib/api/client")>();
  return { ...actual, previewResponse: vi.fn(), submitResponse: vi.fn(), nextItem: vi.fn() };
});

const item: Item = {
  id: "d1",
  kind: "diagnostic",
  label: "Diagnostic",
  prompt_md: "Compute **x1**.",
  input_spec: {
    answer: "number",
    step_fields: [
      { key: "derivative", label: "Derivative", required: false },
      { key: "operation", label: "Operation", required: false },
      { key: "result", label: "Result", required: false },
    ],
  },
  hints_available: 0,
  independent: false,
};

const next = { state: "PROBING", action: "answer_probe" as const, item_id: "p1" };
const okResult = {
  graded: { correct: false, expected_shown: true },
  claims: [],
  conflicts: [],
  fallback_used: false,
  next,
};

function lastBody() {
  return vi.mocked(client.submitResponse).mock.calls[0]![1];
}

describe("SolveForm", () => {
  beforeEach(() => {
    vi.mocked(client.previewResponse).mockReset();
    vi.mocked(client.submitResponse).mockReset();
    vi.mocked(client.previewResponse).mockResolvedValue({ claims: [], conflicts: [] });
    vi.mocked(client.submitResponse).mockResolvedValue(okResult);
  });

  it("renders the Markdown prompt and a labelled number answer", () => {
    render(<SolveForm sessionId="s" item={item} onNext={vi.fn()} />);
    expect(screen.getByText("x1").tagName).toBe("STRONG");
    expect(screen.getByLabelText("Your answer")).toHaveAttribute("type", "number");
  });

  it("shows five confidence options with text labels", () => {
    render(<SolveForm sessionId="s" item={item} onNext={vi.fn()} />);
    expect(CONFIDENCE_LABELS[0]).toBe("Guessing");
    expect(CONFIDENCE_LABELS[4]).toBe("Very sure");
    expect(screen.getAllByRole("radio", { name: /^[1-5] / })).toHaveLength(5);
    expect(screen.getByRole("radio", { name: "1 Guessing" })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "5 Very sure" })).toBeInTheDocument();
  });

  it("links the short-reasoning message to the textarea", async () => {
    const user = userEvent.setup();
    render(<SolveForm sessionId="s" item={item} onNext={vi.fn()} />);
    await user.type(screen.getByLabelText("Your answer"), "2");
    await user.type(screen.getByLabelText(/Explain your thinking/), "short");
    await user.click(screen.getByRole("radio", { name: "3 Somewhat sure" }));
    await user.click(screen.getByRole("button", { name: "Submit answer" }));
    const msg = await screen.findByText(/at least 10 characters/, { selector: "p" });
    expect(screen.getByLabelText(/Explain your thinking/)).toHaveAttribute("aria-describedby", msg.id);
    expect(client.submitResponse).not.toHaveBeenCalled();
  });

  it("whole-item I don't know disables the answer, skips the reasoning rule and sends dont_know", async () => {
    const user = userEvent.setup();
    const onNext = vi.fn();
    render(<SolveForm sessionId="s" item={item} onNext={onNext} />);
    await user.click(screen.getByRole("checkbox", { name: "I don't know (whole problem)" }));
    expect(screen.getByLabelText("Your answer")).toBeDisabled();
    await user.click(screen.getByRole("radio", { name: "1 Guessing" }));
    await user.click(screen.getByRole("button", { name: "Submit answer" }));
    await waitFor(() => expect(client.submitResponse).toHaveBeenCalled());
    expect(lastBody()).toMatchObject({ item_id: "d1", answer: null, dont_know: true, confidence: 1 });
    expect(client.previewResponse).not.toHaveBeenCalled();
    expect(onNext).toHaveBeenCalledWith(next);
  });

  it("a step field marked I don't know sends the string dont_know and result follows the answer", async () => {
    const user = userEvent.setup();
    render(<SolveForm sessionId="s" item={item} onNext={vi.fn()} />);
    await user.type(screen.getByLabelText("Your answer"), "2.5");
    await user.type(screen.getByLabelText("Derivative"), "4");
    await user.click(screen.getByRole("checkbox", { name: /I don't know.*\(Operation\)/ }));
    await user.type(screen.getByLabelText(/Explain your thinking/), "I subtracted the step.");
    await user.click(screen.getByRole("radio", { name: "4 Fairly sure" }));
    await user.click(screen.getByRole("button", { name: "Submit answer" }));
    await waitFor(() => expect(client.submitResponse).toHaveBeenCalled());
    expect(lastBody()).toMatchObject({
      answer: 2.5,
      dont_know: false,
      confidence: 4,
      step_fields: { derivative: 4, operation: "dont_know", result: 2.5 },
    });
  });

  it("shows one answer field and sends the answer as step_fields.result", async () => {
    const user = userEvent.setup();
    render(<SolveForm sessionId="s" item={item} onNext={vi.fn()} />);
    expect(screen.queryByLabelText("Result")).not.toBeInTheDocument();
    expect(screen.getAllByRole("spinbutton")).toHaveLength(2);
    await user.type(screen.getByLabelText("Your answer"), "4.6");
    await user.type(screen.getByLabelText("Derivative"), "4");
    await user.click(screen.getByRole("checkbox", { name: /I don't know.*\(Operation\)/ }));
    await user.type(screen.getByLabelText(/Explain your thinking/), "I subtracted the step.");
    await user.click(screen.getByRole("radio", { name: "4 Fairly sure" }));
    await user.click(screen.getByRole("button", { name: "Submit answer" }));
    await waitFor(() => expect(client.submitResponse).toHaveBeenCalled());
    expect(lastBody().step_fields).toEqual({ derivative: 4, operation: "dont_know", result: 4.6 });
  });
  it("renders probability step fields generically from input_spec and still sends result", async () => {
    const user = userEvent.setup();
    const prob: Item = {
      ...item,
      id: "p-d1",
      input_spec: {
        answer: "number",
        step_fields: [
          { key: "numerator", label: "Numerator (favourable outcomes)", required: false },
          { key: "denominator", label: "Denominator (outcomes in the reduced sample space)", required: false },
          { key: "result", label: "P(A | B)", required: false },
        ],
      },
    };
    render(<SolveForm sessionId="s" item={prob} onNext={vi.fn()} />);
    expect(screen.queryByLabelText("P(A | B)")).not.toBeInTheDocument();
    await user.type(screen.getByLabelText("Your answer"), "0.5");
    await user.type(screen.getByLabelText("Numerator (favourable outcomes)"), "2");
    await user.click(screen.getByRole("checkbox", { name: /I don't know.*\(Denominator/ }));
    await user.type(screen.getByLabelText(/Explain your thinking/), "Two of the four outcomes in B.");
    await user.click(screen.getByRole("radio", { name: "3 Somewhat sure" }));
    await user.click(screen.getByRole("button", { name: "Submit answer" }));
    await waitFor(() => expect(client.submitResponse).toHaveBeenCalled());
    expect(lastBody().step_fields).toEqual({ numerator: 2, denominator: "dont_know", result: 0.5 });
  });
  it("sends no result for a whole-problem I don't know", async () => {
    const user = userEvent.setup();
    render(<SolveForm sessionId="s" item={item} onNext={vi.fn()} />);
    await user.click(screen.getByRole("checkbox", { name: "I don't know (whole problem)" }));
    await user.click(screen.getByRole("radio", { name: "1 Guessing" }));
    await user.click(screen.getByRole("button", { name: "Submit answer" }));
    await waitFor(() => expect(client.submitResponse).toHaveBeenCalled());
    expect(lastBody().step_fields).toBeUndefined();
  });
  it("shows conflicts side by side before submitting, and Submit anyway sends", async () => {
    const user = userEvent.setup();
    vi.mocked(client.previewResponse).mockResolvedValue({
      claims: [],
      conflicts: [{ name: "operation", field_value: "subtract", reasoning_value: "add" }],
    });
    render(<SolveForm sessionId="s" item={item} onNext={vi.fn()} />);
    await user.type(screen.getByLabelText("Your answer"), "2");
    await user.type(screen.getByLabelText(/Explain your thinking/), "I added the slope.");
    await user.click(screen.getByRole("radio", { name: "2 Unsure" }));
    await user.click(screen.getByRole("button", { name: "Submit answer" }));
    expect(await screen.findByText(/Your field says/)).toBeInTheDocument();
    expect(screen.getByText(/Your explanation says/)).toBeInTheDocument();
    expect(client.submitResponse).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Submit anyway" }));
    await waitFor(() => expect(client.submitResponse).toHaveBeenCalledTimes(1));
  });

  it("Edit my answer hides the conflict without submitting", async () => {
    const user = userEvent.setup();
    vi.mocked(client.previewResponse).mockResolvedValue({
      claims: [],
      conflicts: [{ name: "operation", field_value: "subtract", reasoning_value: "add" }],
    });
    render(<SolveForm sessionId="s" item={item} onNext={vi.fn()} />);
    await user.type(screen.getByLabelText("Your answer"), "2");
    await user.type(screen.getByLabelText(/Explain your thinking/), "I added the slope.");
    await user.click(screen.getByRole("radio", { name: "2 Unsure" }));
    await user.click(screen.getByRole("button", { name: "Submit answer" }));
    await user.click(await screen.findByRole("button", { name: "Edit my answer" }));
    expect(screen.queryByText(/Your field says/)).not.toBeInTheDocument();
    expect(client.submitResponse).not.toHaveBeenCalled();
  });

  it("numbers the step cards and shows the problem in its own card", () => {
    render(<SolveForm sessionId="s" item={item} onNext={vi.fn()} />);
    expect(screen.getByRole("region", { name: "The problem" })).toHaveTextContent("Compute x1.");
    const steps = screen.getByRole("list", { name: "Your steps to complete" });
    expect(within(steps).getAllByRole("listitem").length).toBeGreaterThanOrEqual(3);
  });
  it("lists the function, x and learning rate in the problem card and keeps it sticky on wide screens", () => {
    const withFacts = { ...item, prompt_md: "Let f(x) = (x - 3)^2, x = 5, learning rate = 0.1. Compute x_new." };
    render(<SolveForm sessionId="s" item={withFacts} onNext={vi.fn()} />);
    const facts = screen.getByLabelText("Key facts");
    expect(facts).toHaveTextContent("f(x) = (x - 3)^2");
    expect(facts).toHaveTextContent("Learning rate");
    expect(facts).toHaveTextContent("0.1");
    expect(screen.getByRole("region", { name: "The problem" }).className).toMatch(/lg:sticky/);
  });
  it("clears an inline error as soon as the field is fixed", async () => {
    const user = userEvent.setup();
    render(<SolveForm sessionId="s" item={item} onNext={vi.fn()} />);
    await user.click(screen.getByRole("button", { name: "Submit answer" }));
    expect(await screen.findByText(/Enter your answer as a number/)).toBeInTheDocument();
    await user.type(screen.getByLabelText("Your answer"), "2");
    expect(screen.queryByText(/Enter your answer as a number/)).not.toBeInTheDocument();
  });
  it("counts the reasoning characters", async () => {
    const user = userEvent.setup();
    render(<SolveForm sessionId="s" item={item} onNext={vi.fn()} />);
    await user.type(screen.getByLabelText(/Explain your thinking/), "abc");
    expect(screen.getByText("3 of 10 characters")).toBeInTheDocument();
  });
  it("shows a calm Checking your reasoning state while the answer is checked", async () => {
    const user = userEvent.setup();
    vi.mocked(client.previewResponse).mockReturnValue(new Promise(() => {}));
    render(<SolveForm sessionId="s" item={item} onNext={vi.fn()} />);
    await user.type(screen.getByLabelText("Your answer"), "2");
    await user.type(screen.getByLabelText(/Explain your thinking/), "I subtracted it.");
    await user.click(screen.getByRole("radio", { name: "3 Somewhat sure" }));
    await user.click(screen.getByRole("button", { name: "Submit answer" }));
    expect(await screen.findByRole("status")).toHaveTextContent("Checking your reasoning");
  });  it("compact mode hides step fields", () => {
    render(<SolveForm sessionId="s" item={item} compact onNext={vi.fn()} />);
    expect(screen.queryByLabelText("Derivative")).not.toBeInTheDocument();
  });
});

describe("useNextItem unsupported concept", () => {
  it("reports unavailable on 409 diagnosis_unavailable", async () => {
    vi.mocked(client.nextItem).mockRejectedValue(new ApiError("diagnosis_unavailable", "x", false, null, 409));
    function T() {
      const s = useNextItem("s");
      return <p>{s.unavailable ? "unavailable" : "waiting"}</p>;
    }
    render(<T />);
    expect(await screen.findByText("unavailable")).toBeInTheDocument();
  });
});


