"use client";

import { useEffect, useState } from "react";
import { ApiError, nextItem } from "@/lib/api/client";
import { messageOf } from "@/lib/api/message";
import type { Item } from "@/lib/api/types";

export interface NextItemState {
  item: Item | null;
  error: string | null;
  unavailable: boolean;
}

/** Fetches the next item for the session. A 409 diagnosis_unavailable becomes `unavailable`. */
export function useNextItem(sessionId: string): NextItemState {
  const [state, setState] = useState<NextItemState>({ item: null, error: null, unavailable: false });

  useEffect(() => {
    const ctrl = new AbortController();
    nextItem(sessionId, ctrl.signal)
      .then((item) => setState({ item, error: null, unavailable: false }))
      .catch((err: unknown) => {
        if (err instanceof DOMException && err.name === "AbortError") return;
        if (err instanceof ApiError && err.code === "diagnosis_unavailable") {
          setState({ item: null, error: null, unavailable: true });
        } else {
          setState({ item: null, error: messageOf(err, "Could not load the next problem. Try again."), unavailable: false });
        }
      });
    return () => ctrl.abort();
  }, [sessionId]);

  return state;
}

export function UnavailableNotice() {
  return (
    <p role="status" className="rounded-md border-2 border-slate-600 p-3">
      Diagnosis is not available for this concept yet. You can pick a supported concept or finish. This concept will
      show as &quot;not assessed&quot; in your profile.
    </p>
  );
}
