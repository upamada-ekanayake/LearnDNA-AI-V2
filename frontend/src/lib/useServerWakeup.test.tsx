import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/lib/api/client";
import { WAKING_TEXT, useServerWakeup } from "./useServerWakeup";

const netErr = () => new ApiError("network_error", "Could not reach the server. Check your connection and try again.", true);

describe("useServerWakeup", () => {
  const fetchMock = vi.fn();
  beforeEach(() => {
    vi.useFakeTimers();
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("has the agreed wording", () => {
    expect(WAKING_TEXT).toBe("The demo server is waking up. This can take about a minute on free hosting.");
  });

  it("ignores errors that are not network errors", () => {
    const { result } = renderHook(() => useServerWakeup());
    act(() => {
      expect(result.current.watch(new ApiError("internal", "x"))).toBe(false);
    });
    expect(result.current.waking).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("polls /api/v1/health every 5 seconds and recovers on 200", async () => {
    fetchMock.mockRejectedValueOnce(new TypeError("fail")).mockResolvedValueOnce(new Response("{}", { status: 503 })).mockResolvedValue(new Response("{}", { status: 200 }));
    const onRecovered = vi.fn();
    const { result } = renderHook(() => useServerWakeup(onRecovered));
    act(() => {
      expect(result.current.watch(netErr())).toBe(true);
    });
    expect(result.current.waking).toBe(true);
    expect(fetchMock).not.toHaveBeenCalled();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
    });
    expect(String(fetchMock.mock.calls[0]?.[0])).toMatch(/\/api\/v1\/health$/);
    expect(result.current.waking).toBe(true);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
    });
    expect(result.current.waking).toBe(true);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
    });
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(result.current.waking).toBe(false);
    expect(onRecovered).toHaveBeenCalledTimes(1);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(20000);
    });
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("gives up after 90 seconds without recovering", async () => {
    fetchMock.mockRejectedValue(new TypeError("fail"));
    const onRecovered = vi.fn();
    const { result } = renderHook(() => useServerWakeup(onRecovered));
    act(() => {
      result.current.watch(netErr());
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(89_000);
    });
    expect(result.current.waking).toBe(true);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1_000);
    });
    expect(result.current.waking).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(18);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(30_000);
    });
    expect(fetchMock).toHaveBeenCalledTimes(18);
    expect(onRecovered).not.toHaveBeenCalled();
  });

  it("stops polling when the component unmounts", async () => {
    fetchMock.mockRejectedValue(new TypeError("fail"));
    const { result, unmount } = renderHook(() => useServerWakeup());
    act(() => {
      result.current.watch(netErr());
    });
    unmount();
    await vi.advanceTimersByTimeAsync(20_000);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
