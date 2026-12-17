import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as client from "@/lib/api/client";
import { getToken, setToken } from "@/lib/session-store";
import SessionDriver from "./SessionDriver";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
vi.mock("@/lib/api/client", async (orig) => {
  const actual = await orig<typeof import("@/lib/api/client")>();
  return { ...actual, getSession: vi.fn(), getGraph: vi.fn(), deleteSession: vi.fn() };
});

describe("session driver", () => {
  beforeEach(() => {
    sessionStorage.clear();
    push.mockReset();
    vi.mocked(client.getSession).mockResolvedValue({
      state: "GRAPH_READY",
      target_concept_id: null,
      llm_mode: "rules_only",
      model_calls_used: 0,
    });
    vi.mocked(client.getGraph).mockResolvedValue({
      nodes: [
        {
          id: "c1",
          name: "Gradient",
          definition: "Slope of a function.",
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
    vi.mocked(client.deleteSession).mockReset();
    vi.mocked(client.deleteSession).mockResolvedValue(undefined);
  });

  it("without a token shows a message and a link back", async () => {
    render(<SessionDriver sessionId="nope" />);
    expect(await screen.findByText(/not found in this browser tab/i)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to the start" })).toHaveAttribute("href", "/");
  });

  it("shows the mode once, as a small chip, and never the scripted wording", async () => {
    setToken("s1", "t");
    render(<SessionDriver sessionId="s1" />);
    await screen.findByRole("button", { name: /Gradient/ });
    expect(screen.getAllByText("Built-in only mode. No text leaves this app.")).toHaveLength(1);
    expect(screen.getByTestId("mode-chip")).toBeInTheDocument();
    expect(screen.queryByText(/Scripted demonstration/i)).not.toBeInTheDocument();
  });
  it("lists concepts with mastery labels", async () => {
    setToken("s1", "t");
    render(<SessionDriver sessionId="s1" />);
    expect(await screen.findByRole("button", { name: /Gradient/ })).toBeInTheDocument();
    expect(screen.getByText(/Not assessed yet/)).toBeInTheDocument();
  });

  it("does not show a delete panel on the page, only a session settings button", async () => {
    setToken("s1", "t");
    render(<SessionDriver sessionId="s1" />);
    await screen.findByRole("button", { name: /Gradient/ });
    expect(screen.getByRole("button", { name: "Session settings" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Delete session" })).not.toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Delete this session" })).not.toBeInTheDocument();
  });

  it("asks for confirmation, then deletes, clears the token and goes home", async () => {
    const user = userEvent.setup();
    setToken("s1", "t");
    render(<SessionDriver sessionId="s1" />);
    await screen.findByRole("button", { name: /Gradient/ });
    await user.click(screen.getByRole("button", { name: "Session settings" }));
    await user.click(screen.getByRole("button", { name: "Delete session" }));
    expect(client.deleteSession).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Yes, delete" }));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/"));
    expect(client.deleteSession).toHaveBeenCalledWith("s1");
    expect(getToken("s1")).toBeNull();
  });

  it("cancel keeps the session", async () => {
    const user = userEvent.setup();
    setToken("s1", "t");
    render(<SessionDriver sessionId="s1" />);
    await screen.findByRole("button", { name: /Gradient/ });
    await user.click(screen.getByRole("button", { name: "Session settings" }));
    await user.click(screen.getByRole("button", { name: "Delete session" }));
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(client.deleteSession).not.toHaveBeenCalled();
    expect(getToken("s1")).toBe("t");
  });
});

describe("session driver errors", () => {
  it("offers a retry and a way back when the session cannot be loaded", async () => {
    const user = userEvent.setup();
    setToken("s9", "t");
    vi.mocked(client.getSession).mockRejectedValueOnce(new client.ApiError("internal", "The server is busy.", true, null, 500));
    vi.mocked(client.getSession).mockResolvedValue({
      state: "GRAPH_READY",
      target_concept_id: null,
      llm_mode: "rules_only",
      model_calls_used: 0,
    });
    vi.mocked(client.getGraph).mockResolvedValue({ nodes: [], edges: [] });
    render(<SessionDriver sessionId="s9" />);
    expect(await screen.findByText(/The server is busy/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to the start" })).toHaveAttribute("href", "/");
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("heading", { name: "Concepts in your material" })).toBeInTheDocument();
    expect(screen.queryByText(/The server is busy/)).not.toBeInTheDocument();
  });

  it("announces loading with text and a spinner that is hidden from screen readers", async () => {
    setToken("s9", "t");
    vi.mocked(client.getSession).mockReturnValue(new Promise(() => {}));
    render(<SessionDriver sessionId="s9" />);
    expect(await screen.findByText("Loading your session.")).toBeInTheDocument();
    expect(screen.getByTestId("spinner")).toHaveAttribute("aria-hidden", "true");
  });
});
