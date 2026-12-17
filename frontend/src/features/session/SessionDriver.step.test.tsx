import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as client from "@/lib/api/client";
import { setToken } from "@/lib/session-store";
import SessionDriver from "./SessionDriver";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/lib/api/client", async (orig) => {
  const actual = await orig<typeof import("@/lib/api/client")>();
  return { ...actual, getSession: vi.fn(), getGraph: vi.fn(), putBaseline: vi.fn(), getTeaching: vi.fn(), advance: vi.fn() };
});

const session = (state: string) => ({
  state,
  target_concept_id: null,
  llm_mode: "rules_only" as const,
  model_calls_used: 0,
});

describe("session driver stepper reflects the baseline form (P6-3)", () => {
  beforeEach(() => {
    sessionStorage.clear();
    setToken("s1", "t");
    vi.mocked(client.getSession).mockResolvedValue(session("GRAPH_READY") as never);
    vi.mocked(client.getGraph).mockResolvedValue({
      nodes: [
        {
          id: "c1",
          name: "Gradient",
          definition: "Slope.",
          sourced: true,
          layer: 0,
          x: 0,
          y: 0,
          mastery_state: "not_assessed",
          mastery: null,
          observations: 0,
          confidence_mean: null,
          self_rating: null,
          supported: true,
        },
      ],
      edges: [],
    });
    vi.mocked(client.putBaseline).mockResolvedValue({ supported: true, beginner: false } as never);
  });

  it("starts at step 2, moves to step 3 when the learner answers 'About you', and step 4 once the gate shows", async () => {
    const user = userEvent.setup();
    render(<SessionDriver sessionId="s1" />);
    expect(await screen.findByRole("heading", { level: 1 })).toHaveTextContent("Step 2 of 9: Graph");
    await user.click(await screen.findByRole("radio", { name: /3/ }));
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Step 3 of 9: About you");
    await user.click(screen.getByRole("button", { name: "Continue" }));
    expect(await screen.findByRole("button", { name: /start/i })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Step 4 of 9: Learn");
  });
});
