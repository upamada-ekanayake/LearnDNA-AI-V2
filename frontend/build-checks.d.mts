export function assertBuildEnv(env: Record<string, string | undefined>): void;
export function buildCsp(opts: { apiBaseUrl: string; dev: boolean }): string;
export function securityHeaders(opts: { apiBaseUrl: string; dev: boolean }): Array<{ key: string; value: string }>;
