import { assertBuildEnv, securityHeaders } from "./build-checks.mjs";

// Fail early: a production build needs NEXT_PUBLIC_API_BASE_URL, and the in-process build
// (type and lint checks off) must never run on Vercel.
assertBuildEnv(process.env);

const dev = process.env.NODE_ENV !== "production";
const apiBaseUrl = process.env.NEXT_PUBLIC_API_BASE_URL || "http://localhost:8765";

/**
 * LEARNDNA_IN_PROCESS_BUILD=1 makes `next build` avoid child processes with piped stdio
 * (it uses worker threads instead). The Kiro OS sandbox denies named pipes, so a normal
 * build hangs there. Type checking and linting are then run as separate steps
 * (`npm run typecheck`, `npm run lint`), never skipped. Normal builds are unchanged.
 * @type {import('next').NextConfig}
 */
const inProcess = process.env.LEARNDNA_IN_PROCESS_BUILD === "1";
const nextConfig = {
  reactStrictMode: true,
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders({ apiBaseUrl, dev }) }];
  },
  ...(inProcess
    ? {
        experimental: { workerThreads: true, cpus: 1, webpackBuildWorker: false },
        typescript: { ignoreBuildErrors: true },
        eslint: { ignoreDuringBuilds: true },
      }
    : {}),
};
export default nextConfig;
