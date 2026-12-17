/**
 * Build-time checks and security headers, used by next.config.mjs.
 * Kept in its own file so Vitest can test it.
 */

/** @param {string | undefined} value */
function parseHttpOrigin(value) {
  try {
    const url = new URL(String(value));
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    return url.origin;
  } catch {
    return null;
  }
}

/**
 * Throws when the build environment is unsafe.
 * - A production build needs NEXT_PUBLIC_API_BASE_URL, because the value is baked into the browser bundle
 *   and the localhost fallback in src/lib/config.ts would fail for every visitor.
 * - LEARNDNA_IN_PROCESS_BUILD=1 turns off type and lint checks. It must never run on Vercel.
 * @param {Record<string, string | undefined>} env
 */
export function assertBuildEnv(env) {
  if (env.LEARNDNA_IN_PROCESS_BUILD === "1" && env.VERCEL) {
    throw new Error("LEARNDNA_IN_PROCESS_BUILD=1 turns off type and lint checks and must not be set on Vercel.");
  }
  if (env.NODE_ENV === "production") {
    const base = (env.NEXT_PUBLIC_API_BASE_URL ?? "").trim();
    if (!base) {
      throw new Error("NEXT_PUBLIC_API_BASE_URL is required for a production build (the backend URL, for example https://your-api.onrender.com).");
    }
    if (!parseHttpOrigin(base)) {
      throw new Error("NEXT_PUBLIC_API_BASE_URL must be an http(s) URL.");
    }
  }
}

/**
 * @param {{ apiBaseUrl: string, dev: boolean }} opts
 * @returns {string}
 */
export function buildCsp({ apiBaseUrl, dev }) {
  const apiOrigin = parseHttpOrigin(apiBaseUrl);
  const connect = ["'self'", ...(apiOrigin ? [apiOrigin] : [])];
  // Next.js injects inline bootstrap scripts, so script-src needs 'unsafe-inline'. 'unsafe-eval' is for dev only.
  const script = ["'self'", "'unsafe-inline'", ...(dev ? ["'unsafe-eval'"] : [])];
  return [
    "default-src 'self'",
    `script-src ${script.join(" ")}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data:",
    `connect-src ${connect.join(" ")}`,
    "object-src 'none'",
    "base-uri 'self'",
    "frame-ancestors 'none'",
  ].join("; ");
}

/** @param {{ apiBaseUrl: string, dev: boolean }} opts */
export function securityHeaders(opts) {
  return [
    { key: "Content-Security-Policy", value: buildCsp(opts) },
    { key: "X-Content-Type-Options", value: "nosniff" },
    { key: "X-Frame-Options", value: "DENY" },
    { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
    { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
  ];
}
