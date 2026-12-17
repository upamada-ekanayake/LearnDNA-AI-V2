"use client";

import { useEffect, useState } from "react";
import Markdown from "@/components/Markdown";
import { nextItem } from "@/lib/api/client";
import { messageOf } from "@/lib/api/message";
import type { Item } from "@/lib/api/types";

export default function ItemPlaceholder({ sessionId }: { sessionId: string }) {
  const [item, setItem] = useState<Item | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const ctrl = new AbortController();
    nextItem(sessionId, ctrl.signal)
      .then(setItem)
      .catch((err: unknown) => {
        if (err instanceof DOMException && err.name === "AbortError") return;
        setError(messageOf(err, "Could not load the next problem. Try again."));
      });
    return () => ctrl.abort();
  }, [sessionId]);

  return (
    <section aria-labelledby="item-heading" className="space-y-3 rounded-lg border-2 border-slate-600 p-4">
      <h2 id="item-heading" className="text-xl font-semibold">
        {item?.label ?? "Problem"}
      </h2>
      <div aria-live="polite">
        {error ? <p role="alert">{error}</p> : null}
        {!item && !error ? <p>Loading the problem.</p> : null}
      </div>
      {item ? (
        <>
          <Markdown>{item.prompt_md}</Markdown>
          <p className="text-sm text-slate-800">Answer form arrives in the next step.</p>
        </>
      ) : null}
    </section>
  );
}
