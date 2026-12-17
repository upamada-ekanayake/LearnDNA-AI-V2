import { apiBaseUrl } from "@/lib/config";
import { clearToken, getToken } from "@/lib/session-store";
import { notifyUnauthorized } from "./unauthorized";
import type {
  AdvanceEvent,
  AdvanceResult,
  ApiErrorBody,
  BaselineRequest,
  BaselineResult,
  ConceptDetail,
  Diagnosis,
  CreatedSession,
  DemoComparison,
  DemoCreated,
  DemoFamily,
  ConceptMapping,
  TeachBackResult,
  DemoPersona,
  DemoStep,
  Graph,
  Item,
  Job,
  PreviewResult,
  Profile,
  Remediation,
  ResponseBody,
  ResponseResult,
  LlmMode,
  MaterialRequest,
  ProviderStatus,
  Session,
  Teaching,
} from "./types";

const BASE = "/api/v1";

export class ApiError extends Error {
  readonly code: string;
  readonly retryable: boolean;
  readonly fallback: string | null;
  readonly status: number;

  constructor(code: string, message: string, retryable = false, fallback: string | null = null, status = 0) {
    super(message);
    this.name = "ApiError";
    this.code = code;
    this.retryable = retryable;
    this.fallback = fallback;
    this.status = status;
  }
}

function isErrorBody(value: unknown): value is ApiErrorBody {
  if (typeof value !== "object" || value === null || !("error" in value)) return false;
  const err = (value as { error: unknown }).error;
  return typeof err === "object" && err !== null && typeof (err as { code?: unknown }).code === "string";
}

async function toApiError(res: Response): Promise<ApiError> {
  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    body = null;
  }
  if (isErrorBody(body)) {
    const e = body.error;
    return new ApiError(e.code, e.message, Boolean(e.retryable), e.fallback ?? null, res.status);
  }
  return new ApiError("internal", "Unexpected response from the server.", res.status >= 500, null, res.status);
}

interface RequestOptions {
  method?: string;
  body?: unknown;
  sessionId?: string;
  signal?: AbortSignal;
}

async function request<T>(path: string, opts: RequestOptions = {}): Promise<T> {
  const headers: Record<string, string> = { Accept: "application/json" };
  if (opts.sessionId) {
    const token = getToken(opts.sessionId);
    if (token) headers["X-Session-Token"] = token;
  }
  const init: RequestInit = { method: opts.method ?? "GET", headers };
  if (opts.body !== undefined) {
    headers["Content-Type"] = "application/json";
    init.body = JSON.stringify(opts.body);
  }
  if (opts.signal) init.signal = opts.signal;

  let res: Response;
  try {
    res = await fetch(`${apiBaseUrl}${BASE}${path}`, init);
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") throw err;
    throw new ApiError("network_error", "Could not reach the server. Check your connection and try again.", true);
  }
  if (res.status === 401) {
    if (opts.sessionId) clearToken(opts.sessionId);
    const e = await toApiError(res);
    if (opts.sessionId) notifyUnauthorized(opts.sessionId);
    throw new ApiError("unauthorized", e.message, false, null, 401);
  }
  if (!res.ok) throw await toApiError(res);
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

export function createSession(llmMode?: LlmMode, signal?: AbortSignal): Promise<CreatedSession> {
  return request<CreatedSession>("/sessions", {
    method: "POST",
    body: llmMode ? { llm_mode: llmMode } : {},
    ...(signal ? { signal } : {}),
  });
}

export function getSession(id: string, signal?: AbortSignal): Promise<Session> {
  return request<Session>(`/sessions/${encodeURIComponent(id)}`, { sessionId: id, ...(signal ? { signal } : {}) });
}

export function deleteSession(id: string, signal?: AbortSignal): Promise<void> {
  return request<void>(`/sessions/${encodeURIComponent(id)}`, {
    method: "DELETE",
    sessionId: id,
    ...(signal ? { signal } : {}),
  });
}

export function submitMaterial(id: string, material: MaterialRequest, signal?: AbortSignal): Promise<{ job_id: string }> {
  return request<{ job_id: string }>(`/sessions/${encodeURIComponent(id)}/material`, {
    method: "POST",
    body: material,
    sessionId: id,
    ...(signal ? { signal } : {}),
  });
}

export async function submitPdf(id: string, file: File, signal?: AbortSignal): Promise<{ job_id: string }> {
  const headers: Record<string, string> = { Accept: "application/json" };
  const token = getToken(id);
  if (token) headers["X-Session-Token"] = token;
  const form = new FormData();
  form.append("file", file);
  const init: RequestInit = { method: "POST", headers, body: form };
  if (signal) init.signal = signal;
  let res: Response;
  try {
    res = await fetch(`${apiBaseUrl}${BASE}/sessions/${encodeURIComponent(id)}/material`, init);
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") throw err;
    throw new ApiError("network_error", "Could not reach the server. Check your connection and try again.", true);
  }
  if (res.status === 401) {
    clearToken(id);
    notifyUnauthorized(id);
    throw new ApiError("unauthorized", "Your session is no longer valid.", false, null, 401);
  }
  if (!res.ok) throw await toApiError(res);
  return (await res.json()) as { job_id: string };
}

export function getJob(id: string, jobId: string, signal?: AbortSignal): Promise<Job> {
  return request<Job>(`/sessions/${encodeURIComponent(id)}/jobs/${encodeURIComponent(jobId)}`, {
    sessionId: id,
    ...(signal ? { signal } : {}),
  });
}

export interface PollOptions {
  signal?: AbortSignal;
  initialDelayMs?: number;
  maxDelayMs?: number;
  maxAttempts?: number;
  onUpdate?: (job: Job) => void;
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException("Aborted", "AbortError"));
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new DOMException("Aborted", "AbortError"));
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

/** Polls a job with exponential backoff until it is done or failed. */
export async function pollJob(id: string, jobId: string, opts: PollOptions = {}): Promise<Job> {
  const { signal, initialDelayMs = 400, maxDelayMs = 3000, maxAttempts = 120, onUpdate } = opts;
  let delay = initialDelayMs;
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    const job = await getJob(id, jobId, signal);
    onUpdate?.(job);
    if (job.status !== "running") return job;
    await sleep(delay, signal);
    delay = Math.min(delay * 1.5, maxDelayMs);
  }
  throw new ApiError("timeout", "Reading the material is taking too long. Try again.", true);
}

export function getGraph(id: string, signal?: AbortSignal): Promise<Graph> {
  return request<Graph>(`/sessions/${encodeURIComponent(id)}/graph`, { sessionId: id, ...(signal ? { signal } : {}) });
}

export function getConcept(id: string, conceptId: string, signal?: AbortSignal): Promise<ConceptDetail> {
  return request<ConceptDetail>(`/sessions/${encodeURIComponent(id)}/concepts/${encodeURIComponent(conceptId)}`, {
    sessionId: id,
    ...(signal ? { signal } : {}),
  });
}

export function getProviderStatus(signal?: AbortSignal): Promise<ProviderStatus> {
  return request<ProviderStatus>("/provider/status", signal ? { signal } : {});
}

export function putBaseline(id: string, body: BaselineRequest, signal?: AbortSignal): Promise<BaselineResult> {
  return request<BaselineResult>(`/sessions/${encodeURIComponent(id)}/baseline`, {
    method: "PUT",
    body,
    sessionId: id,
    ...(signal ? { signal } : {}),
  });
}

export function getTeaching(id: string, signal?: AbortSignal): Promise<Teaching> {
  return request<Teaching>(`/sessions/${encodeURIComponent(id)}/teaching`, {
    sessionId: id,
    ...(signal ? { signal } : {}),
  });
}

export function advance(id: string, event: AdvanceEvent, signal?: AbortSignal): Promise<AdvanceResult> {
  return request<AdvanceResult>(`/sessions/${encodeURIComponent(id)}/advance`, {
    method: "POST",
    body: { event },
    sessionId: id,
    ...(signal ? { signal } : {}),
  });
}

export function nextItem(id: string, signal?: AbortSignal): Promise<Item> {
  return request<Item>(`/sessions/${encodeURIComponent(id)}/items/next`, {
    method: "POST",
    body: {},
    sessionId: id,
    ...(signal ? { signal } : {}),
  });
}
export function previewResponse(id: string, body: ResponseBody, signal?: AbortSignal): Promise<PreviewResult> {
  return request<PreviewResult>(`/sessions/${encodeURIComponent(id)}/responses/preview`, {
    method: "POST",
    body,
    sessionId: id,
    ...(signal ? { signal } : {}),
  });
}

export function submitResponse(id: string, body: ResponseBody, signal?: AbortSignal): Promise<ResponseResult> {
  return request<ResponseResult>(`/sessions/${encodeURIComponent(id)}/responses`, {
    method: "POST",
    body,
    sessionId: id,
    ...(signal ? { signal } : {}),
  });
}

export function getDiagnosis(id: string, signal?: AbortSignal): Promise<Diagnosis> {
  return request<Diagnosis>(`/sessions/${encodeURIComponent(id)}/diagnosis`, {
    sessionId: id,
    ...(signal ? { signal } : {}),
  });
}

export function disputeDiagnosis(id: string, note?: string, signal?: AbortSignal): Promise<Diagnosis> {
  return request<Diagnosis>(`/sessions/${encodeURIComponent(id)}/diagnosis/dispute`, {
    method: "POST",
    body: note ? { note } : {},
    sessionId: id,
    ...(signal ? { signal } : {}),
  });
}

export function getRemediation(id: string, signal?: AbortSignal): Promise<Remediation> {
  return request<Remediation>(`/sessions/${encodeURIComponent(id)}/remediation`, {
    sessionId: id,
    ...(signal ? { signal } : {}),
  });
}

export function getProfile(id: string, signal?: AbortSignal): Promise<Profile> {
  return request<Profile>(`/sessions/${encodeURIComponent(id)}/profile`, {
    sessionId: id,
    ...(signal ? { signal } : {}),
  });
}
export function createDemoSession(student: DemoPersona, signal?: AbortSignal, family?: DemoFamily): Promise<DemoCreated> {
  return request<DemoCreated>("/demo/sessions", {
    method: "POST",
    body: family && family !== "gradient_descent" ? { student, family } : { student },
    ...(signal ? { signal } : {}),
  });
}

export function scriptStep(id: string, submit: boolean, signal?: AbortSignal): Promise<DemoStep> {
  return request<DemoStep>(`/demo/sessions/${encodeURIComponent(id)}/script-step`, {
    method: "POST",
    body: { submit },
    sessionId: id,
    ...(signal ? { signal } : {}),
  });
}

export async function getDemoCompare(a: string, b: string, signal?: AbortSignal): Promise<DemoComparison> {
  const headers: Record<string, string> = { Accept: "application/json" };
  const ta = getToken(a);
  const tb = getToken(b);
  if (ta) headers["X-Session-Token-A"] = ta;
  if (tb) headers["X-Session-Token-B"] = tb;
  const init: RequestInit = { method: "GET", headers };
  if (signal) init.signal = signal;
  let res: Response;
  try {
    res = await fetch(`${apiBaseUrl}${BASE}/demo/compare?a=${encodeURIComponent(a)}&b=${encodeURIComponent(b)}`, init);
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") throw err;
    throw new ApiError("network_error", "Could not reach the server. Check your connection and try again.", true);
  }
  if (!res.ok) throw await toApiError(res);
  return (await res.json()) as DemoComparison;
}

export async function confirmMapping(id: string, conceptId: string, catalogId: string, signal?: AbortSignal): Promise<ConceptMapping> {
  const res = await request<{ concept_id: string; supported: boolean; mapping: ConceptMapping }>(`/sessions/${encodeURIComponent(id)}/concepts/${encodeURIComponent(conceptId)}/mapping/confirm`, {
    method: "POST",
    body: { catalog_id: catalogId },
    sessionId: id,
    ...(signal ? { signal } : {}),
  });
  return res.mapping;
}

export function submitTeachBack(id: string, text: string, signal?: AbortSignal): Promise<TeachBackResult> {
  return request<TeachBackResult>(`/sessions/${encodeURIComponent(id)}/teachback`, {
    method: "POST",
    body: { text },
    sessionId: id,
    ...(signal ? { signal } : {}),
  });
}

