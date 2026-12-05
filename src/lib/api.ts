import type { Lang, VaccineSessionPayload } from "@/types/contract";
import type { AnalysisResponse } from "@/types/analysis";
import { analysisResponseSchema } from "./analysis-schema";
import { toWirePayload } from "./review";

export const usingMock = process.env.NEXT_PUBLIC_DEMO_MODE === "true";

export type ApiErrorCode =
  | "fictional_data_required"
  | "fictional_booklet_required"
  | "invalid_upload"
  | "upload_too_large"
  | "ocr_unavailable"
  | "ocr_failed"
  | "request_timeout"
  | "invalid_session"
  | "review_required"
  | "evaluation_failed"
  | "evaluation_not_configured"
  | "evaluation_provider_failed"
  | "evaluation_invalid_response"
  | "evaluation_refused"
  | "evidence_unavailable"
  | "demo_upload_unavailable"
  | "network_error";

export class ApiError extends Error {
  constructor(public readonly code: ApiErrorCode) {
    super(code);
  }
}

const ERROR_CODES: ReadonlySet<string> = new Set<ApiErrorCode>([
  "fictional_data_required",
  "fictional_booklet_required",
  "invalid_upload",
  "upload_too_large",
  "ocr_unavailable",
  "ocr_failed",
  "request_timeout",
  "invalid_session",
  "review_required",
  "evaluation_failed",
  "evaluation_not_configured",
  "evaluation_provider_failed",
  "evaluation_invalid_response",
  "evaluation_refused",
  "evidence_unavailable",
  "demo_upload_unavailable",
  "network_error",
]);

export function errorCode(error: unknown): ApiErrorCode {
  return error instanceof ApiError ? error.code : "network_error";
}

async function json<T>(path: string, init: RequestInit, fallback: ApiErrorCode, timeoutMs = 45_000): Promise<T> {
  const timeout = new AbortController();
  const abort = () => timeout.abort();
  const timer = setTimeout(abort, timeoutMs);
  if (init.signal?.aborted) abort();
  init.signal?.addEventListener("abort", abort, { once: true });
  try {
    const response = await fetch(path, { cache: "no-store", ...init, signal: timeout.signal });
    const body: unknown = await response.json().catch(() => null);
    if (!response.ok || !body) {
      const code = typeof body === "object" && body && "error" in body ? body.error : null;
      throw new ApiError(
        typeof code === "string" && ERROR_CODES.has(code) ? (code as ApiErrorCode) : fallback,
      );
    }
    return body as T;
  } catch (error) {
    if (timeout.signal.aborted && !init.signal?.aborted) throw new ApiError("request_timeout");
    throw error;
  } finally {
    clearTimeout(timer);
    init.signal?.removeEventListener("abort", abort);
  }
}

export interface HealthResponse {
  status: string;
  data_freeze_date: string;
}

export async function health(): Promise<HealthResponse> {
  if (usingMock) return { status: "mock", data_freeze_date: "2026-12-02" };
  return json("/api/v1/health", {}, "network_error");
}

export async function extract(
  files: File[],
  ctx: { pharmacy_canton: string; app_language: Lang; patient_language: Lang },
  fictionalDataConfirmed: boolean,
  signal?: AbortSignal,
): Promise<VaccineSessionPayload> {
  if (!fictionalDataConfirmed) throw new ApiError("fictional_data_required");
  if (usingMock) throw new ApiError("demo_upload_unavailable");
  const body = new FormData();
  files.forEach((file) => body.append("images", file));
  body.set("pharmacy_canton", ctx.pharmacy_canton);
  body.set("app_language", ctx.app_language);
  body.set("patient_language", ctx.patient_language);
  body.set("fictional_data_confirmed", "true");
  return json("/api/v1/extract", { method: "POST", body, signal }, "ocr_failed");
}

export async function evaluate(
  session: VaccineSessionPayload,
  signal?: AbortSignal,
  forceMock = false,
): Promise<AnalysisResponse> {
  const wire = toWirePayload(session);
  if (forceMock) {
    const { mockAnalysis } = await import("@/mocks/mockEngine");
    return mockAnalysis(wire);
  }
  const response = await json("/api/v1/evaluate", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(wire),
    signal,
  }, "evaluation_failed", 120_000);
  const checked = analysisResponseSchema.safeParse(response);
  if (!checked.success) throw new ApiError("evaluation_invalid_response");
  return checked.data;
}
