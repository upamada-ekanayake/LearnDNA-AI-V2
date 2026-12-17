import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as client from "@/lib/api/client";
import type { Item } from "@/lib/api/types";
import SolveForm from "./SolveForm";

vi.mock("@/lib/api/client", async (orig) => {
  const actual = await orig<typeof import("@/lib/api/client")>();
  return { ...actual, previewResponse: vi.fn(), submitResponse: vi.fn() };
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

beforeEach(() => {
  vi.mocked(client.previewResponse).mockReset();
  vi.mocked(client.submitResponse).mockReset();
  vi.mocked(client.previewResponse).mockResolvedValue({ claims: [], conflicts: [] });
});

describe("SolveForm compact answer form", () => {
  it("clears the answer and step values when the whole problem is marked I don't know", async () => {
    const user = userEvent.setup();
    render(<SolveForm sessionId="s" item={item} onNext={vi.fn()} />);
    await user.type(screen.getByLabelText("Your answer"), "4.6");
    await user.type(screen.getByLabelText("Derivative"), "4");
    await user.click(screen.getByRole("radio", { name: "Subtract" }));
    await user.click(screen.getByRole("checkbox", { name: "I don't know (whole problem)" }));
    expect(screen.getByLabelText("Your answer")).toHaveValue(null);
    expect(screen.getByLabelText("Derivative")).toHaveValue(null);
    await user.click(screen.getByRole("checkbox", { name: "I don't know (whole problem)" }));
    expect(screen.getByLabelText("Your answer")).toHaveValue(null);
    expect(screen.getByRole("radio", { name: "Subtract" })).not.toBeChecked();
  });

  it("clears a step value when that step is marked I don't know", async () => {
    const user = userEvent.setup();
    render(<SolveForm sessionId="s" item={item} onNext={vi.fn()} />);
    await user.type(screen.getByLabelText("Derivative"), "4");
    await user.click(screen.getByRole("checkbox", { name: /I don't know.*\(Derivative\)/ }));
    expect(screen.getByLabelText("Derivative")).toBeDisabled();
    expect(screen.getByLabelText("Derivative")).toHaveValue(null);
    await user.click(screen.getByRole("checkbox", { name: /I don't know.*\(Derivative\)/ }));
    expect(screen.getByLabelText("Derivative")).toBeEnabled();
    expect(screen.getByLabelText("Derivative")).toHaveValue(null);
  });

  it("groups the five confidence options under one labelled group with a one-line scale hint", () => {
    render(<SolveForm sessionId="s" item={item} onNext={vi.fn()} />);
    const group = screen.getByRole("group", { name: /How sure are you\?/ });
    expect(group).toBeInTheDocument();
    expect(screen.getAllByRole("radio", { name: /^[1-5] / })).toHaveLength(5);
    expect(screen.getByText("1 is a guess, 5 is very sure")).toBeInTheDocument();
  });

  it("sends only one request when the form is submitted twice while checking", async () => {
    const user = userEvent.setup();
    vi.mocked(client.previewResponse).mockReturnValue(new Promise(() => {}));
    render(<SolveForm sessionId="s" item={item} onNext={vi.fn()} />);
    await user.type(screen.getByLabelText("Your answer"), "2");
    await user.type(screen.getByLabelText(/Explain your thinking/), "I subtracted it.");
    await user.click(screen.getByRole("radio", { name: "3 Somewhat sure" }));
    await user.type(screen.getByLabelText("Derivative"), "4{Enter}");
    await user.type(screen.getByLabelText("Derivative"), "{Enter}");
    await waitFor(() => expect(client.previewResponse).toHaveBeenCalledTimes(1));
  });

  it("puts the answer and the steps in one card so the form stays short", () => {
    render(<SolveForm sessionId="s" item={item} onNext={vi.fn()} />);
    const list = screen.getByRole("list", { name: "Your steps to complete" });
    expect(list.querySelectorAll(":scope > li")).toHaveLength(3);
  });
});
