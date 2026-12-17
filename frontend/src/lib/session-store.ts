// The session token lives in sessionStorage only. Never localStorage, never a URL.
const PREFIX = "learndna:token:";

export function tokenKey(sessionId: string): string {
  return `${PREFIX}${sessionId}`;
}

function storage(): Storage | null {
  return typeof window === "undefined" ? null : window.sessionStorage;
}

export function getToken(sessionId: string): string | null {
  return storage()?.getItem(tokenKey(sessionId)) ?? null;
}

export function setToken(sessionId: string, token: string): void {
  storage()?.setItem(tokenKey(sessionId), token);
}

export function clearToken(sessionId: string): void {
  storage()?.removeItem(tokenKey(sessionId));
}
