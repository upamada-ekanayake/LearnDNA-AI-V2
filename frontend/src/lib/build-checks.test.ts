import { describe, expect, it } from "vitest";
import { assertBuildEnv, buildCsp, securityHeaders } from "../../build-checks.mjs";

describe("assertBuildEnv", () => {
  it("fails a production build when NEXT_PUBLIC_API_BASE_URL is missing", () => {
    expect(() => assertBuildEnv({ NODE_ENV: "production" })).toThrow(/NEXT_PUBLIC_API_BASE_URL/);
    expect(() => assertBuildEnv({ NODE_ENV: "production", NEXT_PUBLIC_API_BASE_URL: "  " })).toThrow(/NEXT_PUBLIC_API_BASE_URL/);
  });

  it("accepts a production build with the variable set", () => {
    expect(() => assertBuildEnv({ NODE_ENV: "production", NEXT_PUBLIC_API_BASE_URL: "https://api.example.com" })).not.toThrow();
  });

  it("does not require the variable in dev or test", () => {
    expect(() => assertBuildEnv({ NODE_ENV: "development" })).not.toThrow();
    expect(() => assertBuildEnv({ NODE_ENV: "test" })).not.toThrow();
    expect(() => assertBuildEnv({})).not.toThrow();
  });

  it("rejects a value that is not an http(s) URL", () => {
    expect(() => assertBuildEnv({ NODE_ENV: "production", NEXT_PUBLIC_API_BASE_URL: "not a url" })).toThrow(/NEXT_PUBLIC_API_BASE_URL/);
  });

  it("refuses LEARNDNA_IN_PROCESS_BUILD=1 on Vercel", () => {
    expect(() => assertBuildEnv({ LEARNDNA_IN_PROCESS_BUILD: "1", VERCEL: "1", NEXT_PUBLIC_API_BASE_URL: "https://a.b" })).toThrow(/Vercel/);
  });

  it("allows LEARNDNA_IN_PROCESS_BUILD=1 off Vercel", () => {
    expect(() => assertBuildEnv({ LEARNDNA_IN_PROCESS_BUILD: "1", NEXT_PUBLIC_API_BASE_URL: "http://localhost:8765", NODE_ENV: "production" })).not.toThrow();
  });
});

describe("buildCsp", () => {
  const csp = buildCsp({ apiBaseUrl: "https://api.example.com/some/path", dev: false });
  const directive = (name: string) => csp.split("; ").find((d) => d.startsWith(`${name} `));

  it("locks down the base directives", () => {
    expect(directive("default-src")).toBe("default-src 'self'");
    expect(directive("object-src")).toBe("object-src 'none'");
    expect(directive("base-uri")).toBe("base-uri 'self'");
    expect(directive("frame-ancestors")).toBe("frame-ancestors 'none'");
    expect(directive("img-src")).toBe("img-src 'self' data:");
    expect(directive("style-src")).toBe("style-src 'self' 'unsafe-inline'");
  });

  it("allows connections only to self and the API origin", () => {
    expect(directive("connect-src")).toBe("connect-src 'self' https://api.example.com");
  });

  it("adds unsafe-eval to script-src only in dev", () => {
    expect(directive("script-src")).toBe("script-src 'self' 'unsafe-inline'");
    expect(buildCsp({ apiBaseUrl: "http://localhost:8765", dev: true })).toContain("script-src 'self' 'unsafe-inline' 'unsafe-eval'");
  });
});

describe("securityHeaders", () => {
  it("returns the fixed header set", () => {
    const h = Object.fromEntries(securityHeaders({ apiBaseUrl: "http://localhost:8765", dev: false }).map((x) => [x.key, x.value]));
    expect(h["X-Content-Type-Options"]).toBe("nosniff");
    expect(h["X-Frame-Options"]).toBe("DENY");
    expect(h["Referrer-Policy"]).toBe("strict-origin-when-cross-origin");
    expect(h["Permissions-Policy"]).toBe("camera=(), microphone=(), geolocation=()");
    expect(h["Content-Security-Policy"]).toContain("connect-src 'self' http://localhost:8765");
  });
});
