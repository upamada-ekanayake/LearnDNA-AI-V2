"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError } from "@/lib/api/client";
import { apiBaseUrl } from "@/lib/config";

export const WAKING_TEXT = "The demo server is waking up. This can take about a minute on free hosting.";
export const WAKE_POLL_MS = 5000;
export const WAKE_MAX_MS = 90_000;

async function healthy(): Promise<boolean> {
  try {
    const res = await fetch(`${apiBaseUrl}/api/v1/health`, { cache: "no-store" });
    return res.status === 200;
  } catch {
    return false;
  }
}

/**
 * Free hosting sleeps when idle. When a call fails with `network_error`, `watch(err)` starts polling the health
 * endpoint every 5 seconds for up to 90 seconds. `waking` is true meanwhile. When health returns 200,
 * `onRecovered` runs and `waking` turns false. After 90 seconds `waking` turns false and the caller's own
 * error message stays.
 */
export function useServerWakeup(onRecovered?: () => void) {
  const [waking, setWaking] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const active = useRef(false);
  const alive = useRef(true);
  const recovered = useRef(onRecovered);
  recovered.current = onRecovered;

  const stop = useCallback(() => {
    active.current = false;
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  }, []);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      stop();
    };
  }, [stop]);

  const watch = useCallback(
    (err: unknown): boolean => {
      if (!(err instanceof ApiError && err.code === "network_error")) return false;
      if (active.current) return true;
      active.current = true;
      setWaking(true);
      let elapsed = 0;
      const tick = () => {
        timer.current = setTimeout(async () => {
          elapsed += WAKE_POLL_MS;
          const ok = await healthy();
          if (!active.current || !alive.current) return;
          if (ok) {
            stop();
            setWaking(false);
            recovered.current?.();
          } else if (elapsed >= WAKE_MAX_MS) {
            stop();
            setWaking(false);
          } else {
            tick();
          }
        }, WAKE_POLL_MS);
      };
      tick();
      return true;
    },
    [stop],
  );

  return { waking, watch };
}
