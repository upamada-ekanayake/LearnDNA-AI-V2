"use client";

import { useEffect, useState } from "react";
import { getDiagnosis } from "@/lib/api/client";
import { messageOf } from "@/lib/api/message";
import type { Diagnosis } from "@/lib/api/types";

/** Loads the diagnosis; re-fetches when `version` changes. */
export function useDiagnosis(sessionId: string, version: number) {
  const [diagnosis, setDiagnosis] = useState<Diagnosis | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    const ctrl = new AbortController();
    getDiagnosis(sessionId, ctrl.signal)
      .then((d) => {
        setDiagnosis(d);
        setError(null);
      })
      .catch((err: unknown) => {
        if (err instanceof DOMException && err.name === "AbortError") return;
        setError(messageOf(err, "Could not load the result. Try again."));
      });
    return () => ctrl.abort();
  }, [sessionId, version]);
  return { diagnosis, error };
}
