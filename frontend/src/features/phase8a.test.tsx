import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as client from "@/lib/api/client";
import { notifyUnauthorized } from "@/lib/api/unauthorized";
import { WAKING_TEXT } from "@/lib/useServerWakeup";
import { clearToken, getToken, setToken } from "@/lib/session-store";
import DemoView from "./demo/DemoView";
import SessionDriver from "./session/SessionDriver";
import StartPage from "./start/StartPage";
import { DATA_NOTICE } from "./start/validation";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/lib/api/client", async (orig) => {
  const actual = await orig<typeof import("@/lib/api/client")>();
  return {
    ...actual,
    createSession: vi.fn(),
    createDemoSession: vi.fn(),
    deleteSession: vi.fn(),
    getSession: vi.fn(),
    getGraph: vi.fn(),
    getDemoCompare: vi.fn(),
    scriptStep: vi.fn(),
  };
});

const netErr = () => new client.ApiError("network_error", "Could not reach the server. Check your connection and try again.", true);
const flush = () => act(async () => {
  await vi.advanceTimersByTimeAsync(0);
});
const advance = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });

describe("Phase 8A: provider and hosting notices", () => {
  it("DATA_NOTICE warns that the free-tier provider may keep and review text", () => {
    expect(DATA_NOTICE).toContain("On the free tier the provider may keep and review text you send. Do not enter personal or confidential material.");
  });

  it("the home page shows the temporary-session sentence and the provider warning", () => {
    render(<StartPage />);
    expect(screen.getByText("On this hosted demo, sessions are temporary and can disappear when the server restarts.")).toBeInTheDocument();
    expect(screen.getByText(/may keep and review text you send/)).toBeInTheDocument();
  });
});

describe("Phase 8A: server waking up (home page)", () => {
  const fetchMock = vi.fn();
  beforeEach(() => {
    vi.useFakeTimers();
    sessionStorage.clear();
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
    vi.mocked(client.createSession).mockReset().mockRejectedValue(netErr());
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("shows the waking-up status, disables the buttons, and recovers without a reload", async () => {
    fetchMock.mockRejectedValueOnce(new TypeError("down")).mockResolvedValue(new Response("{}", { status: 200 }));
    render(<StartPage />);
    fireEvent.click(screen.getByRole("button", { name: /built-in sample \(gradient descent\)/ }));
    await flush();
    const status = screen.getByRole("status");
    expect(status).toHaveTextContent(WAKING_TEXT);
    expect(screen.queryByText(/Could not reach the server/)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /built-in sample \(gradient descent\)/ })).toBeDisabled();
    await advance(5000);
    expect(screen.getByRole("button", { name: /built-in sample \(gradient descent\)/ })).toBeDisabled();
    await advance(5000);
    expect(screen.queryByText(WAKING_TEXT)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /built-in sample \(gradient descent\)/ })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Use pasted text" })).toBeEnabled();
  });

  it("keeps the original message after 90 seconds without recovery", async () => {
    fetchMock.mockRejectedValue(new TypeError("down"));
    render(<StartPage />);
    fireEvent.click(screen.getByRole("button", { name: /built-in sample \(probability\)/ }));
    await flush();
    expect(screen.getByText(WAKING_TEXT)).toBeInTheDocument();
    await advance(90_000);
    expect(screen.queryByText(WAKING_TEXT)).not.toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent("Could not reach the server. Check your connection and try again.");
    expect(screen.getByRole("button", { name: /built-in sample \(probability\)/ })).toBeEnabled();
  });

  it("does not show the waking text for other errors", async () => {
    vi.mocked(client.createSession).mockRejectedValue(new client.ApiError("rate_limited", "Too many requests.", true, null, 429));
    render(<StartPage />);
    fireEvent.click(screen.getByRole("button", { name: /built-in sample \(probability\)/ }));
    await flush();
    expect(screen.queryByText(WAKING_TEXT)).not.toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent("Too many requests.");
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("Phase 8A: expired session mid-step", () => {
  beforeEach(() => {
    sessionStorage.clear();
    vi.mocked(client.getSession).mockReset().mockResolvedValue({
      state: "ASSESSING",
      target_concept_id: null,
      llm_mode: "rules_only",
      model_calls_used: 0,
    });
    vi.mocked(client.getGraph).mockReset();
  });

  it("ends on Session not available with a way back when a call gets 401", async () => {
    setToken("s1", "tok");
    render(<SessionDriver sessionId="s1" />);
    await screen.findByTestId("mode-chip");
    clearToken("s1"); // the client clears the token before it notifies
    act(() => notifyUnauthorized("s1"));
    expect(await screen.findByRole("heading", { name: "Session not available" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to the start" })).toHaveAttribute("href", "/");
  });

  it("warns in AI model mode that the provider may keep and review text", async () => {
    setToken("s1", "tok");
    vi.mocked(client.getSession).mockResolvedValue({ state: "ASSESSING", target_concept_id: null, llm_mode: "model", model_calls_used: 0 });
    render(<SessionDriver sessionId="s1" />);
    expect(await screen.findByTestId("mode-chip")).toHaveTextContent(/may keep and review it/);
  });

  it("ignores a 401 for another session", async () => {
    setToken("s1", "tok");
    render(<SessionDriver sessionId="s1" />);
    await screen.findByTestId("mode-chip");
    act(() => notifyUnauthorized("other"));
    expect(screen.queryByRole("heading", { name: "Session not available" })).not.toBeInTheDocument();
    expect(getToken("s1")).toBe("tok");
  });
});

describe("Phase 8A: demo", () => {
  beforeEach(() => {
    sessionStorage.clear();
    vi.mocked(client.createDemoSession).mockReset().mockImplementation(async (student) => ({
      session_id: student === "A" ? "sa" : "sb",
      token: student === "A" ? "ta" : "tb",
      persona: student,
      state: "ASSESSING",
    }));
    vi.mocked(client.getSession).mockReset().mockResolvedValue({
      state: "ASSESSING",
      target_concept_id: null,
      llm_mode: "rules_only",
      model_calls_used: 0,
    });
    vi.mocked(client.getDemoCompare).mockReset();
  });

  it("offers a restart when a demo session expires", async () => {
    render(<DemoView />);
    fireEvent.click(screen.getByRole("button", { name: "Start demo" }));
    await screen.findByRole("button", { name: "Restart demo" });
    act(() => notifyUnauthorized("sb"));
    expect(screen.getByRole("alert")).toHaveTextContent("The demo session expired because the server restarted. Run it again.");
    vi.mocked(client.createDemoSession).mockClear();
    fireEvent.click(screen.getByRole("button", { name: "Run the demo again" }));
    await screen.findByRole("button", { name: "Restart demo" });
    expect(client.createDemoSession).toHaveBeenCalledTimes(2);
    expect(screen.queryByText(/demo session expired/)).not.toBeInTheDocument();
  });

  it("ignores a 401 for an unrelated session", async () => {
    render(<DemoView />);
    fireEvent.click(screen.getByRole("button", { name: "Start demo" }));
    await screen.findByRole("button", { name: "Restart demo" });
    act(() => notifyUnauthorized("zzz"));
    expect(screen.queryByText(/demo session expired/)).not.toBeInTheDocument();
  });
});

describe("Phase 8A: server waking up (demo)", () => {
  const fetchMock = vi.fn();
  beforeEach(() => {
    vi.useFakeTimers();
    sessionStorage.clear();
    fetchMock.mockReset().mockResolvedValue(new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    vi.mocked(client.createDemoSession).mockReset().mockRejectedValueOnce(netErr()).mockRejectedValueOnce(netErr());
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("shows the waking status, disables Run both students, then re-enables it", async () => {
    render(<DemoView />);
    fireEvent.click(screen.getByRole("button", { name: "Run both students" }));
    await flush();
    expect(screen.getAllByRole("status").some((e) => e.textContent?.includes(WAKING_TEXT))).toBe(true);
    expect(screen.getByText(WAKING_TEXT)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Run both students" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Start demo" })).toBeDisabled();
    await advance(5000);
    expect(screen.queryByText(WAKING_TEXT)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Run both students" })).toBeEnabled();
  });
});
