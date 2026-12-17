type Listener = (sessionId: string) => void;

const listeners = new Set<Listener>();

/** Subscribes to "the server rejected this session's token" notices. Returns the unsubscribe function. */
export function onUnauthorized(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function notifyUnauthorized(sessionId: string): void {
  for (const l of [...listeners]) l(sessionId);
}
